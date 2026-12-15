package com.nononsenseapps.feeder.ui.compose.feed

import android.util.Log
import android.util.LruCache
import androidx.compose.runtime.Immutable
import androidx.compose.ui.text.AnnotatedString
import androidx.lifecycle.viewModelScope
import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.base.DIAwareViewModel
import com.nononsenseapps.feeder.blob.blobFile
import com.nononsenseapps.feeder.blob.blobFullFile
import com.nononsenseapps.feeder.blob.blobFullInputStream
import com.nononsenseapps.feeder.blob.blobInputStream
import com.nononsenseapps.feeder.db.room.FeedItemForFetching
import com.nononsenseapps.feeder.model.FullTextParser
import com.nononsenseapps.feeder.model.PlaybackStatus
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.TTSStateHolder
import com.nononsenseapps.feeder.model.html.HtmlLinearizer
import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.offline.OfflineFiles
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechHighlight
import com.nononsenseapps.feeder.ui.compose.readaloud.speechText
import com.nononsenseapps.feeder.util.FilePathProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import org.kodein.di.DI
import org.kodein.di.instance
import java.io.InputStream
import java.time.Instant

/** The stack being gone through. Its articles are the ones unread when it opened. */
@Immutable
data class CatchUpSession(
    val opening: String,
    val items: Map<Long, FeedListItem>,
    val state: CatchUpState,
)

/** A card's text; [loadingFullText] while the article's own page is still being fetched. */
@Immutable
data class CatchUpText(
    val article: LinearArticle,
    val loadingFullText: Boolean = false,
)

/** The card being read aloud, and the sentence and word it has reached. */
@Immutable
data class CatchUpSpeech(
    val itemId: Long,
    val highlight: SpeechHighlight?,
)

/**
 * Catch up's stack, kept while the screen is rotated. Cards are saved and marked read with the
 * same calls as everywhere else, so they sync the same way.
 */
class CatchUpViewModel(
    di: DI,
) : DIAwareViewModel(di) {
    private val repository: Repository by instance()
    private val applicationCoroutineScope: ApplicationCoroutineScope by instance()
    private val filePathProvider: FilePathProvider by instance()
    private val fullTextParser: FullTextParser by instance()
    private val offlineFiles: OfflineFiles by instance()
    private val ttsStateHolder: TTSStateHolder by instance()
    private val podcastPlayer: PodcastPlayerStateHolder by instance()

    private val _session = MutableStateFlow<CatchUpSession?>(null)
    val session: StateFlow<CatchUpSession?> = _session

    // Saves, read marks and their undo reach the database in the order they were made
    private val writes = Mutex()

    private var loading: Job? = null
    private var opening: String? = null

    /**
     * Opens the stack with the unread ones of [load]. [opening] is new every time Catch up is opened
     * and the same after a rotation: only then is the stack kept. A stack, or a list still loading,
     * from an earlier opening is dropped, as it can be another feed's.
     */
    fun start(
        opening: String,
        load: suspend () -> List<FeedListItem>,
        onEmpty: () -> Unit,
    ) {
        if (opening == this.opening) return
        loading?.cancel()
        stopListening()
        _session.value = null
        this.opening = opening
        loading =
            viewModelScope.launch {
                val items = load().filter { it.unread }
                // A load that doesn't notice it was cancelled must not open its list either
                ensureActive()
                if (items.isEmpty()) {
                    onEmpty()
                } else {
                    _session.value =
                        CatchUpSession(
                            opening = opening,
                            items = items.associateBy { it.id },
                            state = CatchUpState.start(items.map { CatchUpCard(it.id, it.primarySortTime) }),
                        )
                }
            }
    }

    fun decide(
        ids: List<Long>,
        decision: CatchUpDecision,
    ) {
        val current = _session.value ?: return
        if (ids.isEmpty()) return
        stopMedia(ids)
        _session.value = current.copy(state = current.state.decide(ids, decision))
        write {
            if (decision == CatchUpDecision.SAVE) {
                for (id in ids) repository.setBookmarked(id, true)
            }
            repository.markAsReadAndNotified(ids)
        }
    }

    fun undo() {
        val current = _session.value ?: return
        val ids = current.state.steps.lastOrNull() ?: return
        stopListening()
        val wasSaved = ids.filter { current.state.decided[it] == CatchUpDecision.SAVE && current.items[it]?.bookmarked == false }
        _session.value = current.copy(state = current.state.undo())
        write {
            for (id in wasSaved) repository.setBookmarked(id, false)
            repository.markAsUnread(ids)
        }
    }

    fun toggleSort() {
        val current = _session.value ?: return
        stopListening()
        _session.value =
            current.copy(
                state =
                    current.state.sorted(
                        cards = current.state.order.mapNotNull { id -> current.items[id]?.let { CatchUpCard(id, it.primarySortTime) } },
                        oldestFirst = !current.state.oldestFirst,
                    ),
            )
    }

    /** Leaving: once everything is written, what was read here leaves the Unread list. */
    fun close() {
        loading?.cancel()
        loading = null
        opening = null
        stopListening()
        // Left while the list was loading: nothing was read
        if (_session.value == null) return
        _session.value = null
        texts.evictAll()
        write { repository.setMinReadTime(Instant.now()) }
    }

    override fun onCleared() {
        stopListening()
        super.onCleared()
    }

    private fun write(block: suspend () -> Unit) {
        // Undispatched, so they queue for the lock in the order they were called
        applicationCoroutineScope.launch(start = CoroutineStart.UNDISPATCHED) {
            writes.withLock { block() }
        }
    }

    // Read aloud: only when asked for, and it stops with its card

    private var listeningTo: Long? = null
    private var navigatorBefore: TTSStateHolder.ArticleNavigator? = null

    // Reading ends with the card: the lock screen's next and previous have nowhere to go
    private val cardOnly =
        object : TTSStateHolder.ArticleNavigator {
            override fun hasPrevious() = false

            override fun hasNext() = false

            override fun previous() = Unit

            override fun next() = Unit

            override fun onArticleFinished(articleId: Long) = Unit
        }

    /** The card being read aloud, null when none is. */
    val speech: Flow<CatchUpSpeech?> =
        combine(ttsStateHolder.ttsState, ttsStateHolder.progress) { status, progress ->
            val id = progress.articleId
            if (status != PlaybackStatus.PLAYING || id == null || id != listeningTo || progress.error != null) {
                null
            } else {
                CatchUpSpeech(
                    itemId = id,
                    highlight = progress.segment?.let { SpeechHighlight(progress.text, it, progress.focusRequestId, progress.followSpokenText, progress.word) },
                )
            }
        }.distinctUntilChanged()

    fun listen(item: FeedListItem) {
        val text = texts.get(item.id)?.article?.speechText() ?: item.snippet
        stopListening()
        podcastPlayer.pause()
        navigatorBefore = ttsStateHolder.articleNavigator
        ttsStateHolder.articleNavigator = cardOnly
        listeningTo = item.id
        ttsStateHolder.tts(
            textArray = listOf(AnnotatedString(item.title), AnnotatedString(text)),
            useDetectLanguage = repository.useDetectLanguage.value,
            articleId = item.id,
            title = item.title,
            feedTitle = item.feedTitle,
        )
    }

    fun stopListening() {
        val id = listeningTo ?: return
        listeningTo = null
        if (ttsStateHolder.articleNavigator === cardOnly) ttsStateHolder.articleNavigator = navigatorBefore
        navigatorBefore = null
        if (ttsStateHolder.progress.value.articleId == id) ttsStateHolder.stop()
    }

    fun stopFollowingSpeech() {
        if (listeningTo != null) ttsStateHolder.stopFollowingSpokenText()
    }

    // An episode playing on a card stops with it too
    private fun stopMedia(ids: List<Long>) {
        stopListening()
        if (podcastPlayer.playerState.value.let { it.isVisible && it.itemId in ids }) podcastPlayer.stop()
    }

    // The text of the cards, the same the reader shows

    private val texts = LruCache<Long, CatchUpText>(12)

    // Going through the cards fast should not start a page download for every one at once
    private val fetches = Semaphore(2)

    fun cachedText(itemId: Long): CatchUpText? = texts.get(itemId)

    /** The feed's text, then the article's own page for feeds set to full text, as the reader does. */
    fun textOf(item: FeedListItem): Flow<CatchUpText> =
        flow {
            texts.get(item.id)?.takeUnless { it.loadingFullText }?.let {
                emit(it)
                return@flow
            }
            val article = repository.getArticle(item.id)
            val link = article?.link ?: item.link
            val baseUrl = article?.feedUrl ?: link ?: ""
            val wantsFullText = repository.shouldDisplayFullTextForItemByDefault(item.id)

            suspend fun keep(text: CatchUpText) {
                texts.put(item.id, text)
                emit(text)
            }
            if (wantsFullText) offlineFiles.restoreFullText(item.id)
            val fullFile = blobFullFile(item.id, filePathProvider.fullArticleDir)
            if (wantsFullText && fullFile.isFile) {
                readText(link, baseUrl) { blobFullInputStream(item.id, filePathProvider.fullArticleDir) }?.let {
                    keep(CatchUpText(it))
                    return@flow
                }
            }
            val feedText =
                (if (blobFile(item.id, filePathProvider.articleDir).isFile) readText(link, baseUrl) { blobInputStream(item.id, filePathProvider.articleDir) } else null)
                    ?: readText(link, baseUrl) { item.snippet.byteInputStream() }
                    ?: LinearArticle(emptyList())
            if (!wantsFullText || link == null || repository.offlineMode.value) {
                keep(CatchUpText(feedText))
                return@flow
            }
            keep(CatchUpText(feedText, loadingFullText = true))
            fetches.withPermit {
                fullTextParser.parseFullArticleIfMissing(
                    object : FeedItemForFetching {
                        override val id = item.id
                        override val link = link
                    },
                )
            }
            // The feed's text stays when the page can't be fetched
            val fullText = if (fullFile.isFile) readText(link, baseUrl) { blobFullInputStream(item.id, filePathProvider.fullArticleDir) } else null
            keep(CatchUpText(fullText ?: feedText))
        }.flowOn(Dispatchers.IO)

    private fun readText(
        link: String?,
        baseUrl: String,
        open: () -> InputStream,
    ): LinearArticle? =
        try {
            val linearizer =
                HtmlLinearizer(
                    tooLargeText = getApplication<android.app.Application>().getString(R.string.failed_to_fetch_full_article_too_large),
                    openInBrowserText = getApplication<android.app.Application>().getString(R.string.open_in_web_view),
                    articleLink = link ?: "",
                )
            open().use { linearizer.linearize(inputStream = it, baseUrl = baseUrl) }.takeIf { it.elements.isNotEmpty() }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(LOG_TAG, "Could not read an article's text", e)
            null
        }

    companion object {
        private const val LOG_TAG = "FEEDER_CATCHUP"
    }
}
