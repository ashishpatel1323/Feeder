package com.nononsenseapps.feeder.ui.compose.feedarticle

import android.content.Context
import android.util.Log
import androidx.compose.runtime.Immutable
import androidx.compose.ui.text.AnnotatedString
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.application
import androidx.lifecycle.viewModelScope
import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Article
import com.nononsenseapps.feeder.archmodel.Enclosure
import com.nononsenseapps.feeder.archmodel.ItemOpener
import com.nononsenseapps.feeder.archmodel.LinkOpener
import com.nononsenseapps.feeder.archmodel.OpenAISettings
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.archmodel.TextToDisplay
import com.nononsenseapps.feeder.archmodel.TranslationApiSettings
import com.nononsenseapps.feeder.background.runOnceRssSync
import com.nononsenseapps.feeder.base.DIAwareViewModel
import com.nononsenseapps.feeder.blob.blobFile
import com.nononsenseapps.feeder.blob.blobFullFile
import com.nononsenseapps.feeder.blob.blobFullInputStream
import com.nononsenseapps.feeder.blob.blobInputStream
import com.nononsenseapps.feeder.db.room.FeedItemForFetching
import com.nononsenseapps.feeder.db.room.ID_UNSET
import com.nononsenseapps.feeder.localtranslation.BergamotModelDownloadProgress
import com.nononsenseapps.feeder.localtranslation.BergamotModelManager
import com.nononsenseapps.feeder.localtranslation.LocalTranslator
import com.nononsenseapps.feeder.model.ArticleTranslation
import com.nononsenseapps.feeder.model.BergamotRuntimeDownloadRequiredException
import com.nononsenseapps.feeder.model.FeedParserError
import com.nononsenseapps.feeder.model.FullTextParser
import com.nononsenseapps.feeder.model.FullTextTooLarge
import com.nononsenseapps.feeder.model.HttpError
import com.nononsenseapps.feeder.model.LocaleOverride
import com.nononsenseapps.feeder.model.NoBody
import com.nononsenseapps.feeder.model.NoUrl
import com.nononsenseapps.feeder.model.NotHTML
import com.nononsenseapps.feeder.model.PlaybackStatus
import com.nononsenseapps.feeder.model.PodcastPlayerState
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.ReadAloudProgress
import com.nononsenseapps.feeder.model.ReadAloudQueue
import com.nononsenseapps.feeder.model.SpeechSegment
import com.nononsenseapps.feeder.model.SystemTranslationSettingsRequiredException
import com.nononsenseapps.feeder.model.TTSStateHolder
import com.nononsenseapps.feeder.model.ThumbnailImage
import com.nononsenseapps.feeder.model.TranslationManager
import com.nononsenseapps.feeder.model.UnsupportedContentType
import com.nononsenseapps.feeder.model.html.HtmlLinearizer
import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.offline.OfflineFiles
import com.nononsenseapps.feeder.model.youtube.youtubeVideoId
import com.nononsenseapps.feeder.openai.OpenAIApi
import com.nononsenseapps.feeder.openai.canSummarize
import com.nononsenseapps.feeder.openai.canUseAsTranslationApi
import com.nononsenseapps.feeder.openai.isLocalTranslation
import com.nononsenseapps.feeder.ui.compose.feed.speechOffsetOfSentence
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechHighlight
import com.nononsenseapps.feeder.ui.compose.readaloud.WordModeState
import com.nononsenseapps.feeder.ui.compose.readaloud.speechText
import com.nononsenseapps.feeder.ui.compose.rsvp.SPEED_READING_PREFS
import com.nononsenseapps.feeder.ui.compose.rsvp.SilentSpeedReadState
import com.nononsenseapps.feeder.ui.compose.rsvp.SilentSpeedReader
import com.nononsenseapps.feeder.ui.compose.rsvp.millisLeft
import com.nononsenseapps.feeder.ui.compose.rsvp.sentenceEndFrom
import com.nononsenseapps.feeder.ui.compose.rsvp.sentenceStartOf
import com.nononsenseapps.feeder.ui.compose.rsvp.wordEnd
import com.nononsenseapps.feeder.ui.compose.text.htmlToAnnotatedString
import com.nononsenseapps.feeder.ui.text.MarkdownToHtmlConverter
import com.nononsenseapps.feeder.util.Either
import com.nononsenseapps.feeder.util.FilePathProvider
import com.nononsenseapps.feeder.util.ToastMaker
import com.nononsenseapps.feeder.util.logDebug
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.jsoup.Jsoup
import org.kodein.di.DI
import org.kodein.di.instance
import java.io.FileNotFoundException
import java.time.ZonedDateTime
import java.util.Locale

class ArticleViewModel(
    di: DI,
    private val state: SavedStateHandle,
) : DIAwareViewModel(di) {
    private val repository: Repository by instance()
    private val ttsStateHolder: TTSStateHolder by instance()
    val readAloudProgress = ttsStateHolder.progress

    // Speed reading runs inside the read-aloud player: the big word follows the voice, and with the
    // voice muted a timer moves through the words instead, as fast as you like
    private val speedReadingPrefs = application.getSharedPreferences(SPEED_READING_PREFS, Context.MODE_PRIVATE)
    private val silentReader = SilentSpeedReader(viewModelScope, speedReadingPrefs)
    private val voiceMuted = MutableStateFlow(false)
    private val showWord = MutableStateFlow(speedReadingPrefs.getBoolean(PREF_SHOW_WORD, false))

    // Unmuted while paused: the voice continues from here on the next play
    private var resumeVoiceFrom: Int? = null

    val speechHighlight =
        combine(readAloudProgress, silentReader.state, voiceMuted) { progress, silent, muted ->
            if (muted && silent.active) {
                silent.toHighlight()
            } else {
                progress.segment
                    ?.takeIf { progress.articleId == itemId && progress.error == null }
                    ?.let { SpeechHighlight(progress.text, it, progress.focusRequestId, progress.followSpokenText, progress.word) }
            }
        }.distinctUntilChanged()

    /** The big word in the read-aloud player and the muted speed reader's position. */
    val wordMode: StateFlow<WordModeState> =
        combine(readAloudProgress, silentReader.state, voiceMuted, showWord) { progress, silent, muted, show ->
            WordModeState(
                showWord = show,
                muted = muted,
                word = if (muted) silent.word?.text.orEmpty() else progress.voicedWord(),
                wpm = silent.wpm,
                wordIndex = silent.index,
                wordCount = silent.words.size,
                millisLeft = if (muted) silent.words.millisLeft(silent.index, silent.wpm) else 0L,
                silentPlaying = muted && silent.playing,
            )
        }.stateIn(viewModelScope, SharingStarted.Eagerly, WordModeState())

    init {
        // Read aloud stopped from elsewhere (the notification, another screen): end the silent reader too
        viewModelScope.launch {
            ttsStateHolder.ttsState.collect { if (it == PlaybackStatus.STOPPED && voiceMuted.value) endSilentReading() }
        }
    }

    val isReadingAloudHere =
        readAloudProgress
            .map { it.articleId == itemId && it.error == null }
            .distinctUntilChanged()

    // The original web page shown in place of the reader view, with its own text to read aloud
    private val _showOriginalPage = MutableStateFlow(state["showOriginalPage"] ?: false)
    val showOriginalPage: StateFlow<Boolean> = _showOriginalPage.asStateFlow()
    private var originalPageText: String? = null

    // Play was pressed before the original page reported its text; reading starts once it does
    private var playWhenOriginalPageReady = false

    fun toggleOriginalPage() {
        val show = !_showOriginalPage.value
        state["showOriginalPage"] = show
        _showOriginalPage.value = show
        originalPageText = null
        playWhenOriginalPageReady = false
    }

    /** The visible text of the original page, in the order the page script reports offsets in. */
    fun setOriginalPageText(text: String) {
        originalPageText = text.takeIf { it.isNotBlank() }
        if (playWhenOriginalPageReady && _showOriginalPage.value) {
            originalPageText?.let {
                playWhenOriginalPageReady = false
                readAloud(it)
            }
        }
    }

    fun ttsSeekTo(positionMillis: Long) = ttsStateHolder.seekTo(positionMillis)

    fun ttsSetSpeed(speed: Float) = ttsStateHolder.setSpeed(speed)

    fun ttsDiagnostics(): String = ttsStateHolder.diagnostics()

    fun ttsFocusSpokenText(): Long? {
        if (voiceMuted.value) {
            silentReader.setFollow(true)
            return itemId
        }
        return ttsStateHolder.requestSpokenTextFocus()
    }

    fun ttsStopFollowing() {
        silentReader.setFollow(false)
        ttsStateHolder.stopFollowingSpokenText()
    }

    private val readAloudQueue: ReadAloudQueue by instance()

    /** Previous / next article for the player's up-next strip. */
    val readAloudNeighbors = readAloudQueue.neighbors

    val readAloudAutoContinue = readAloudQueue.autoContinue

    /** Articles read aloud by previous / next or auto-continue, for the screen to open. */
    val readAloudOpenArticle = readAloudQueue.openArticle

    fun ttsSkipArticle(next: Boolean) {
        // The next article is read aloud with the voice on
        endSilentReading()
        readAloudQueue.skip(next)
    }

    fun ttsSetAutoContinue(value: Boolean) = readAloudQueue.setAutoContinue(value)

    /** Bold word starts ("fast reading"), shown in the reader. */
    val fastReading = repository.fastReading

    fun setFastReading(value: Boolean) = repository.setFastReading(value)

    private val podcastPlayerStateHolder: PodcastPlayerStateHolder by instance()
    private val fullTextParser: FullTextParser by instance()
    private val offlineFiles: OfflineFiles by instance()
    private val filePathProvider: FilePathProvider by instance()
    private val openAIApi: OpenAIApi by instance()
    private val toastMaker: ToastMaker by instance()
    private val translationManager: TranslationManager by instance()
    private val bergamotModelManager: BergamotModelManager by instance()
    private val localTranslator: LocalTranslator by instance()

    // Use this for actions which should complete even if app goes off screen
    private val applicationCoroutineScope: ApplicationCoroutineScope by instance()

    val itemId: Long =
        state["itemId"]
            ?: throw IllegalArgumentException("Missing itemId in savedState")

    val scrollPosition: Int get() =
        state["scrollPosition"] ?: 0

    private val _swipeNeighbors = MutableStateFlow(ArticleSwipeNeighbors())

    /** The articles before and after this one in the list the user opened it from. */
    val swipeNeighbors: StateFlow<ArticleSwipeNeighbors> = _swipeNeighbors.asStateFlow()

    init {
        viewModelScope.launch {
            val (previous, next) = repository.getArticleSwipeNeighbors(itemId)
            _swipeNeighbors.value = ArticleSwipeNeighbors(previousId = previous, nextId = next)
        }
    }

    init {
        // A feed set to open articles as "Web page" starts on the article's own page
        if (!state.contains("showOriginalPage")) {
            viewModelScope.launch {
                val webPage = repository.getArticleOpener(itemId) == ItemOpener.WEB_PAGE && !repository.getLink(itemId).isNullOrBlank()
                if (webPage && !state.contains("showOriginalPage")) {
                    state["showOriginalPage"] = true
                    _showOriginalPage.value = true
                }
            }
        }
    }

    private val articleFlow =
        repository
            .getArticleFlow(itemId)
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.Eagerly,
                initialValue = null,
            )

    private val textToDisplay = MutableStateFlow(TextToDisplay.CONTENT)
    private val displayFullTextOverride = MutableStateFlow<Boolean?>(null)

    // Bumped by Try again, so the full text is fetched once more
    private val fullTextRetry = MutableStateFlow(0)

    init {
        viewModelScope.launch {
            // Read aloud moved here with previous / next: show the full text it is reading
            readAloudQueue.fullTextArticleId.collect { articleId ->
                if (articleId == itemId && displayFullTextOverride.value != true) {
                    textToDisplay.update { TextToDisplay.LOADING_FULLTEXT }
                    displayFullTextOverride.value = true
                }
            }
        }
    }

    private val articleContentFlow: StateFlow<LinearArticle> =
        combine(
            articleFlow,
            displayFullTextOverride,
            fullTextRetry,
        ) { article, fullTextOverride, _ ->
            article?.let {
                it to (fullTextOverride ?: it.fullTextByDefault)
            }
        }.filterNotNull()
            .map { (article, displayFullText) ->
                parseArticleContent(article, displayFullText)
            }.stateIn(
                scope = viewModelScope,
                started = SharingStarted.Eagerly,
                initialValue = LinearArticle(emptyList()),
            )

    private val toolbarVisible = MutableStateFlow(state["toolbarMenuVisible"] ?: false)
    private val openAiSummary = MutableStateFlow<OpenAISummaryState>(OpenAISummaryState.Empty)
    private val showTranslatedContent = MutableStateFlow(false)
    private val translatedArticleContent = MutableStateFlow(LinearArticle(emptyList()))
    private val articleTranslationState = MutableStateFlow<ArticleTranslationState>(ArticleTranslationState.Empty)
    private var handledInitialOpenActions = false

    fun saveScrollPosition(pos: Int) {
        state["scrollPosition"] = pos
    }

    private val isFullText: Boolean
        get() = displayFullTextOverride.value ?: articleFlow.value?.fullTextByDefault ?: false

    val viewState: StateFlow<ArticleScreenViewState> =
        combine(
            articleFlow,
            textToDisplay,
            articleContentFlow,
            translatedArticleContent,
            toolbarVisible,
            repository.linkOpener,
            repository.useDetectLanguage,
            ttsStateHolder.ttsState,
            ttsStateHolder.availableLanguages,
            repository.openAISettings,
            repository.translationApiSettings,
            repository.preferredTranslationLanguage,
            openAiSummary,
            showTranslatedContent,
            articleTranslationState,
            bergamotModelManager.downloadProgress,
            podcastPlayerStateHolder.playerState,
            repository.useInAppAudioPlayer,
        ) { params ->
            val article = params[0] as Article?
            val textToDisplay = params[1] as TextToDisplay
            val articleContent = params[2] as LinearArticle
            val translatedArticleContent = params[3] as LinearArticle
            val toolbarVisible = params[4] as Boolean
            val linkOpener = params[5] as LinkOpener
            val useDetectLanguage = params[6] as Boolean
            val ttsState = params[7] as PlaybackStatus

            @Suppress("UNCHECKED_CAST")
            val ttsLanguages = params[8] as List<Locale>

            val summarySettings = params[9] as OpenAISettings
            val translationSettings = params[10] as TranslationApiSettings
            val preferredTranslationLanguage = (params[11] as String).trim()
            val openAiSummary = params[12] as OpenAISummaryState
            val showTranslated = params[13] as Boolean
            val translationState = params[14] as ArticleTranslationState
            val translationDownloadProgress = params[15] as BergamotModelDownloadProgress?
            val podcastPlayerState = params[16] as PodcastPlayerState
            val useInAppAudioPlayer = params[17] as Boolean
            val currentTranslation =
                (translationState as? ArticleTranslationState.Result)
                    ?.takeIf { it.isFullText == isFullText }
            val alreadyInPreferredLanguage =
                (translationState as? ArticleTranslationState.AlreadyInPreferredLanguage)
                    ?.takeIf { it.isFullText == isFullText }
            val isShowingTranslated = showTranslated && currentTranslation != null
            val canRequestTranslation =
                translationSettings.canUseAsTranslationApi &&
                    preferredTranslationLanguage.isNotBlank() &&
                    !article?.link.isNullOrEmpty()

            ArticleState(
                useDetectLanguage = useDetectLanguage,
                isBottomBarVisible = ttsState != PlaybackStatus.STOPPED || podcastPlayerState.isVisible,
                isTTSPlaying = ttsState == PlaybackStatus.PLAYING,
                podcastPlayerState = podcastPlayerState,
                useInAppAudioPlayer = useInAppAudioPlayer,
                ttsLanguages = ttsLanguages,
                articleFeedUrl = article?.feedUrl,
                articleId = itemId,
                articleLink = article?.link,
                articleFeedId = article?.feedId ?: ID_UNSET,
                textToDisplay = textToDisplay,
                linkOpener = linkOpener,
                pubDate = article?.pubDate,
                author = article?.author,
                enclosure = article?.enclosure ?: Enclosure(),
                articleTitle = if (isShowingTranslated) currentTranslation.translatedTitle else article?.title ?: "",
                showToolbarMenu = toolbarVisible,
                feedDisplayTitle = article?.feedDisplayTitle ?: "",
                isBookmarked = article?.bookmarked == true,
                isUnread = article?.isUnread == true,
                wordCount =
                    if (isFullText) {
                        article?.wordCountFull ?: 0
                    } else {
                        article?.wordCount ?: 0
                    },
                image = article?.image,
                showSummarize = summarySettings.canSummarize && !article?.link.isNullOrEmpty(),
                openAiSummary = openAiSummary,
                showTranslate = isShowingTranslated || (canRequestTranslation && alreadyInPreferredLanguage == null),
                isShowingTranslated = isShowingTranslated,
                isTranslationLoading = translationState is ArticleTranslationState.Loading,
                translationModelDownloadProgress = translationDownloadProgress,
                translationSourceLanguage = currentTranslation?.sourceLanguage ?: alreadyInPreferredLanguage?.sourceLanguage.orEmpty(),
                systemTranslationSettingsMessage =
                    (translationState as? ArticleTranslationState.SystemSettingsRequired)
                        ?.message
                        .orEmpty(),
                showBergamotRuntimeDownloadPrompt = translationState is ArticleTranslationState.RuntimeDownloadRequired,
                articleContent = if (isShowingTranslated) translatedArticleContent else articleContent,
                youtubeId = article?.youtubeId,
                articleKey = article?.articleKey ?: "",
                enclosureDuration = article?.enclosureDuration,
            )
        }.stateIn(
            scope = viewModelScope,
            started = SharingStarted.Eagerly,
            initialValue = ArticleState(),
        )

    init {
        viewModelScope.launch {
            articleFlow.collect { article ->
                val feedId = article?.item?.feedId ?: return@collect
                if (handledInitialOpenActions) {
                    return@collect
                }
                handledInitialOpenActions = true

                val feed = repository.getFeed(feedId)
                if (feed?.summarizeOnOpen == true && repository.openAISettings.value.canSummarize) {
                    summarize()
                }

                if (
                    repository.translateArticlesByDefault.value &&
                    canTranslateArticles() &&
                    canStartAutomaticArticleTranslation(article)
                ) {
                    showTranslatedContent.value = true
                    translateCurrentArticle()
                }
            }
        }

        viewModelScope.launch {
            combine(
                articleFlow,
                displayFullTextOverride,
                repository.translationApiSettings,
                repository.preferredTranslationLanguage,
            ) { article, fullTextOverride, settings, targetLanguage ->
                val currentArticle = article ?: return@combine null
                val fullText = fullTextOverride ?: currentArticle.fullTextByDefault
                if (!settings.canUseAsTranslationApi || targetLanguage.trim().isBlank() || currentArticle.link.isNullOrBlank()) {
                    return@combine null
                }
                ArticleLanguageCheck(
                    article = currentArticle,
                    isFullText = fullText,
                )
            }.collectLatest { request ->
                if (request == null) {
                    clearAlreadyInPreferredLanguageState()
                    return@collectLatest
                }

                val html =
                    loadArticleHtmlForLanguageDetection(
                        article = request.article,
                        fullText = request.isFullText,
                    ) ?: run {
                        clearAlreadyInPreferredLanguageState(request.isFullText)
                        return@collectLatest
                    }

                val sourceLanguage =
                    detectArticleAlreadyInPreferredLanguage(
                        article = request.article,
                        fullText = request.isFullText,
                        html = html,
                    )

                if (sourceLanguage != null) {
                    setAlreadyInPreferredLanguage(
                        sourceLanguage = sourceLanguage,
                        isFullText = request.isFullText,
                    )
                } else {
                    clearAlreadyInPreferredLanguageState(request.isFullText)
                }
            }
        }
    }

    /** Whether the full article (rather than the feed's text) is shown, for the ⋮ menu's check mark. */
    val showingFullText: StateFlow<Boolean> =
        combine(articleFlow, displayFullTextOverride) { article, override ->
            override ?: article?.fullTextByDefault ?: false
        }.stateIn(viewModelScope, SharingStarted.Eagerly, false)

    fun retryFullText() {
        textToDisplay.update { TextToDisplay.LOADING_FULLTEXT }
        displayFullTextOverride.value = true
        fullTextRetry.value += 1
    }

    fun toggleFullText() {
        // Using as general loading text
        textToDisplay.update { TextToDisplay.LOADING_FULLTEXT }
        displayFullTextOverride.value = displayFullTextOverride.value?.not() ?: articleFlow.value?.fullTextByDefault?.not() ?: true
        // Audio prepared for the other version of the text would no longer match what is shown
        if (readAloudProgress.value.articleId == itemId) {
            ttsStateHolder.stop()
        }
        if (showTranslatedContent.value) {
            translateCurrentArticle()
        }
    }

    private suspend fun parseArticleContent(
        article: Article,
        fullText: Boolean,
    ): LinearArticle {
        logDebug(LOG_TAG, "parseArticleContent(${article.id}, $fullText)")
        return try {
            withContext(Dispatchers.IO) {
                offlineFiles.restoreFullText(article.id)
                // Offline mode: without a downloaded full text, show the feed text instead of fetching
                val useFullText =
                    fullText &&
                        !(repository.offlineMode.value && !blobFullFile(article.id, filePathProvider.fullArticleDir).isFile)
                val htmlLinearizer =
                    HtmlLinearizer(
                        tooLargeText = application.getString(R.string.failed_to_fetch_full_article_too_large),
                        openInBrowserText = application.getString(R.string.open_in_web_view),
                        articleLink = article.link ?: "",
                    )
                when (useFullText) {
                    false -> {
                        if (blobFile(article.id, filePathProvider.articleDir).isFile) {
                            try {
                                blobInputStream(article.id, filePathProvider.articleDir)
                                    .use {
                                        htmlLinearizer.linearize(
                                            inputStream = it,
                                            baseUrl = article.feedUrl ?: "",
                                        )
                                    }.also {
                                        textToDisplay.update { TextToDisplay.CONTENT }
                                    }
                            } catch (e: Exception) {
                                // EOFException is possible
                                Log.e(LOG_TAG, "Could not open blob", e)
                                textToDisplay.update { TextToDisplay.FAILED_TO_LOAD_FULLTEXT }
                                LinearArticle(elements = emptyList())
                            }
                        } else {
                            Log.e(LOG_TAG, "No default file to parse. Attempting to fetch feed again")
                            // Should not happen but keeping this as a fallback (nothing is fetched in Offline mode)
                            runOnceRssSync(
                                di = di,
                                feedId = article.feedId,
                                forceNetwork = true,
                                triggeredByUser = true,
                            )
                            textToDisplay.update { TextToDisplay.CONTENT }
                            htmlLinearizer.linearize(
                                "Sorry, due to a coding oversight, " +
                                    "the full offline version of this article has been permanently deleted, " +
                                    "see <a href=\"https://github.com/spacecowboy/Feeder/issues/443\">feeder#443</a> " +
                                    "for updates on this issue<br/><br/>" +
                                    article.snippet,
                                article.feedUrl ?: "",
                            )
                        }
                    }

                    true -> {
                        if (!blobFullFile(article.id, filePathProvider.fullArticleDir).isFile) {
                            // If the fulltext file is missing, try to fetch it
                            when (val err = retrieveFullText(article.id).leftOrNull()) {
                                null -> {
                                    // Success. Do nothing yet
                                    null
                                }
                                is NoBody -> TextToDisplay.FAILED_MISSING_BODY
                                is NoUrl -> TextToDisplay.FAILED_MISSING_LINK
                                is UnsupportedContentType -> TextToDisplay.FAILED_NOT_HTML
                                is NotHTML -> TextToDisplay.FAILED_NOT_HTML
                                is FullTextTooLarge -> TextToDisplay.FAILED_FULLTEXT_TOO_LARGE
                                is HttpError -> if (err.code in BLOCKED_HTTP_CODES) TextToDisplay.FAILED_BLOCKED else TextToDisplay.FAILED_TO_LOAD_FULLTEXT
                                else -> TextToDisplay.FAILED_TO_LOAD_FULLTEXT
                            }?.let { errorText ->
                                textToDisplay.update { errorText }
                            }
                        }
                        if (blobFullFile(article.id, filePathProvider.fullArticleDir).isFile) {
                            try {
                                blobFullInputStream(article.id, filePathProvider.fullArticleDir)
                                    .use {
                                        htmlLinearizer.linearize(
                                            inputStream = it,
                                            baseUrl = article.feedUrl ?: "",
                                        )
                                    }.also {
                                        textToDisplay.update { TextToDisplay.CONTENT }
                                    }
                            } catch (e: Exception) {
                                // EOFException is possible
                                Log.e(LOG_TAG, "Could not open blob", e)
                                textToDisplay.update { TextToDisplay.FAILED_TO_LOAD_FULLTEXT }
                                LinearArticle(elements = emptyList())
                            }
                        } else {
                            // Error text should already be set above
                            LinearArticle(elements = emptyList())
                        }
                    }
                }
            }
        } catch (t: Throwable) {
            Log.e(LOG_TAG, "Error parsing article", t)
            LinearArticle(elements = emptyList())
        }
    }

    private suspend fun retrieveFullText(itemId: Long): Either<FeedParserError, Unit> =
        withContext(Dispatchers.IO) {
            logDebug(LOG_TAG, "loadFullTextThenDisplayIt($itemId)")
            if (blobFullFile(itemId, filePathProvider.fullArticleDir).isFile) {
                logDebug(LOG_TAG, "Fulltext file exists")
                return@withContext Either.Right(Unit)
            }

            logDebug(LOG_TAG, "Fulltext file does not exist")
            val link = repository.getLink(itemId)
            return@withContext fullTextParser.parseFullArticleIfMissing(
                object : FeedItemForFetching {
                    override val id = itemId
                    override val link = link
                },
            )
        }

    fun markAsUnread() {
        applicationCoroutineScope.launch {
            repository.markAsUnread(itemId)
        }
    }

    /** Mark read / Mark unread (Mark played, Mark watched) on the article screen's action row. */
    fun toggleRead() {
        applicationCoroutineScope.launch {
            if (viewState.value.isUnread) repository.markAsReadAndNotified(itemId) else repository.markAsUnread(itemId)
        }
    }

    fun setBookmarked(bookmarked: Boolean) =
        applicationCoroutineScope.launch {
            repository.setBookmarked(itemId, bookmarked)
        }

    /** Deletes this article for good, on every device. */
    fun deleteForGood() =
        applicationCoroutineScope.launch {
            repository.deleteArticlesForGood(listOf(itemId))
        }

    fun setToolbarMenuVisible(visible: Boolean) {
        state["toolbarMenuVisible"] = visible
        toolbarVisible.update { visible }
    }

    // Which version of the article (full text, translated, original page) read aloud was last started with from here
    private var spokenVersion: Triple<Boolean, Boolean, Boolean>? = null

    private fun displayedVersion() = Triple(isFullText, viewState.value.isShowingTranslated, _showOriginalPage.value)

    // Read exactly what is on screen (feed text, full text, translation or original page) so highlights match it
    private fun displayedSpeechText(): String? {
        if (_showOriginalPage.value) return originalPageText
        return viewState.value
            .takeIf { it.textToDisplay == TextToDisplay.CONTENT }
            ?.articleContent
            ?.speechText()
            ?.takeIf { it.isNotBlank() }
    }

    private fun readAloud(
        text: String,
        startOffset: Int = 0,
    ) {
        spokenVersion = displayedVersion()
        ttsStateHolder.tts(
            textArray = listOf(AnnotatedString(text)),
            useDetectLanguage = repository.useDetectLanguage.value,
            articleId = itemId,
            title = viewState.value.articleTitle,
            author = viewState.value.author.orEmpty(),
            feedTitle = viewState.value.feedDisplayTitle,
            startOffset = startOffset,
        )
    }

    /** Starts or moves read aloud to [speechOffset] in the text shown on screen. */
    fun ttsReadFrom(speechOffset: Int) {
        if (voiceMuted.value) {
            silentReader.jumpToOffset(speechOffset)
            silentReader.setFollow(true)
            return
        }
        resumeVoiceFrom = null
        val text = displayedSpeechText() ?: return
        stopPodcastPlayback()
        if (!ttsStateHolder.playFromPreparedText(itemId, text, speechOffset)) {
            readAloud(text, speechOffset)
        }
    }

    fun ttsPlay() {
        if (voiceMuted.value) {
            silentReader.play()
            return
        }
        resumeVoiceFrom?.let {
            ttsReadFrom(it)
            return
        }
        stopPodcastPlayback()
        val displayedText = displayedSpeechText()
        val displayedVersion = displayedVersion()
        // A session started from another screen is resumed; one started here only if the same version is shown
        val sameVersion = spokenVersion == null || spokenVersion == displayedVersion
        if (sameVersion && ttsStateHolder.resumeIfPausedOn(itemId)) {
            return
        }
        if (_showOriginalPage.value && displayedText == null) {
            // Reading the reader text here would match nothing on the page
            playWhenOriginalPageReady = true
            return
        }
        if (displayedText != null) {
            readAloud(displayedText)
            return
        }
        spokenVersion = displayedVersion
        viewModelScope.launch(Dispatchers.IO) {
            val feedItem = repository.getCurrentArticle() ?: return@launch
            val article = Article(feedItem)
            val readFullText = displayFullTextOverride.value ?: (feedItem.fullTextByDefault && youtubeVideoId(feedItem.link) == null)
            val textToRead =
                if (showTranslatedContent.value) {
                    Either.catching<TSSError, List<AnnotatedString>>(
                        onCatch = {
                            when (it) {
                                is FileNotFoundException -> TTSFileNotFound
                                else -> TTSUnknownError
                            }
                        },
                    ) {
                        htmlToAnnotatedString(
                            inputStream = loadTranslatedArticle(article, readFullText).translatedHtml.byteInputStream(),
                            baseUrl = feedItem.feedUrl.toString(),
                        )
                    }
                } else {
                    when (readFullText) {
                        false ->
                            Either.catching<TSSError, List<AnnotatedString>>(
                                onCatch = {
                                    when (it) {
                                        is FileNotFoundException -> TTSFileNotFound
                                        else -> TTSUnknownError
                                    }
                                },
                            ) {
                                blobInputStream(article.id, filePathProvider.articleDir).use {
                                    htmlToAnnotatedString(
                                        inputStream = it,
                                        baseUrl = feedItem.feedUrl.toString(),
                                    )
                                }
                            }

                        true ->
                            Either.catching<TSSError, List<AnnotatedString>>(
                                onCatch = {
                                    when (it) {
                                        is FileNotFoundException -> TTSFileNotFound
                                        else -> TTSUnknownError
                                    }
                                },
                            ) {
                                blobFullInputStream(article.id, filePathProvider.fullArticleDir).use {
                                    htmlToAnnotatedString(
                                        inputStream = it,
                                        baseUrl = feedItem.feedUrl.toString(),
                                    )
                                }
                            }
                    }
                }

            // TODO show error some message
            textToRead.onRight {
                ttsStateHolder.tts(
                    textArray = it,
                    useDetectLanguage = repository.useDetectLanguage.value,
                    articleId = itemId,
                    title = viewState.value.articleTitle,
                    author = viewState.value.author.orEmpty(),
                    feedTitle = viewState.value.feedDisplayTitle,
                )
            }
        }
    }

    fun ttsPause() {
        if (voiceMuted.value) {
            silentReader.pause()
        } else {
            ttsStateHolder.pause()
        }
    }

    fun ttsStop() {
        endSilentReading()
        ttsStateHolder.stop()
    }

    /** Swiping to another article stops reading this one aloud (a playlist plays on). */
    fun ttsLeaveArticle(targetId: Long) {
        if (targetId == itemId || readAloudProgress.value.articleId != itemId) return
        if (voiceMuted.value) endSilentReading()
        ttsStateHolder.stopOnLeavingArticle()
    }

    private fun endSilentReading() {
        silentReader.stop()
        voiceMuted.value = false
        resumeVoiceFrom = null
    }

    fun setShowWord(show: Boolean) {
        showWord.value = show
        speedReadingPrefs.edit().putBoolean(PREF_SHOW_WORD, show).apply()
    }

    /**
     * Muting hands the position over to the silent speed reader; unmuting gives it back to the
     * voice, which continues from the word reached.
     */
    fun setVoiceMuted(muted: Boolean) {
        if (muted == voiceMuted.value) return
        if (muted) {
            val progress = readAloudProgress.value
            if (progress.articleId != itemId || progress.text.isBlank()) return
            val offset = progress.word?.start ?: progress.segment?.start ?: 0
            val wasPlaying = viewState.value.isTTSPlaying
            ttsStateHolder.pause()
            silentReader.start(progress.text, offset, play = wasPlaying)
            voiceMuted.value = true
        } else {
            val silent = silentReader.state.value
            val offset = silent.word?.start ?: 0
            val wasPlaying = silent.playing
            silentReader.stop()
            voiceMuted.value = false
            if (wasPlaying) ttsReadFrom(offset) else resumeVoiceFrom = offset
        }
    }

    fun speedReadSetWpm(wpm: Int) = silentReader.setWpm(wpm)

    fun speedReadSkipWords(count: Int) = silentReader.skipWords(count)

    fun speedReadJumpToWord(index: Int) = silentReader.jumpTo(index)

    /** The top bar's speed-read button: shows the big word, and starts reading aloud if it isn't yet. */
    fun startSpeedReading() {
        setShowWord(true)
        if (!viewState.value.isBottomBarVisible || readAloudProgress.value.articleId != itemId) ttsPlay()
    }

    fun openPodcastPlayer(link: String) {
        if (link.isBlank()) {
            return
        }

        ttsStop()
        podcastPlayerStateHolder.playLink(link, itemId)
    }

    fun podcastPlay() {
        podcastPlayerStateHolder.play()
    }

    fun podcastPause() {
        podcastPlayerStateHolder.pause()
    }

    fun stopPodcastPlayback() {
        podcastPlayerStateHolder.stop()
    }

    fun podcastSeekBy(deltaMillis: Int) {
        podcastPlayerStateHolder.seekBy(deltaMillis)
    }

    fun podcastSeekTo(positionMillis: Int) {
        podcastPlayerStateHolder.seekTo(positionMillis)
    }

    fun ttsSkipNext() {
        ttsStateHolder.skipNext()
    }

    fun ttsOnSelectLanguage(lang: LocaleOverride) {
        ttsStateHolder.setLanguage(lang)
    }

    fun summarize() {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                openAiSummary.value = OpenAISummaryState.Loading
                val content = loadArticleContent()
                val summaryResult = openAIApi.summarize(content, repository.openAISettings.value)
                val annotatedStrings = convertSummaryToAnnotatedStrings(summaryResult)
                openAiSummary.value =
                    OpenAISummaryState.Result(
                        value = summaryResult,
                        annotatedStrings = annotatedStrings,
                    )
            } catch (e: Exception) {
                val errorResult = OpenAIApi.SummaryResult.Error(content = e.message ?: "Unknown error")
                val annotatedStrings = convertSummaryToAnnotatedStrings(errorResult)
                openAiSummary.value =
                    OpenAISummaryState.Result(
                        value = errorResult,
                        annotatedStrings = annotatedStrings,
                    )
            }
        }
    }

    fun translate() {
        if (showTranslatedContent.value) {
            showTranslatedContent.value = false
            return
        }
        showTranslatedContent.value = true
        translateCurrentArticle()
    }

    private fun translateCurrentArticle() {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val targetLanguage = repository.preferredTranslationLanguage.value.trim()
                if (targetLanguage.isBlank()) {
                    toastMaker.makeToast(R.string.set_translation_language_first)
                    clearTranslatedContent()
                    return@launch
                }

                val article = articleFlow.value ?: return@launch
                val fullText = isFullText
                if (!repository.translationApiSettings.value.canUseAsTranslationApi) {
                    clearTranslatedContent()
                    return@launch
                }

                val html = loadArticleHtml(article, fullText)
                val sourceLanguage =
                    detectArticleAlreadyInPreferredLanguage(
                        article = article,
                        fullText = fullText,
                        html = html,
                    )
                if (sourceLanguage != null) {
                    setAlreadyInPreferredLanguage(
                        sourceLanguage = sourceLanguage,
                        isFullText = fullText,
                    )
                    return@launch
                }

                articleTranslationState.value = ArticleTranslationState.Loading
                val translation =
                    translationManager.getOrTranslateArticle(
                        itemId = article.id,
                        title = article.title,
                        html = html,
                        isFullText = fullText,
                    ) ?: throw IllegalStateException("Translation failed")

                translatedArticleContent.value =
                    HtmlLinearizer(
                        tooLargeText = application.getString(R.string.failed_to_fetch_full_article_too_large),
                        openInBrowserText = application.getString(R.string.open_in_web_view),
                        articleLink = article.link ?: "",
                    ).linearize(
                        translation.translatedHtml,
                        article.feedUrl ?: "",
                    )
                articleTranslationState.value =
                    ArticleTranslationState.Result(
                        translatedTitle = translation.translatedTitle,
                        sourceLanguage = translation.sourceLanguage,
                        isFullText = fullText,
                    )
            } catch (e: SystemTranslationSettingsRequiredException) {
                showTranslatedContent.value = false
                translatedArticleContent.value = LinearArticle(emptyList())
                articleTranslationState.value =
                    ArticleTranslationState.SystemSettingsRequired(
                        e.message ?: "Translation model required",
                    )
            } catch (e: BergamotRuntimeDownloadRequiredException) {
                showTranslatedContent.value = false
                translatedArticleContent.value = LinearArticle(emptyList())
                articleTranslationState.value = ArticleTranslationState.RuntimeDownloadRequired
            } catch (e: Exception) {
                clearTranslatedContent()
                toastMaker.makeToast(e.message ?: "Translation failed")
            }
        }
    }

    private suspend fun canStartAutomaticArticleTranslation(article: Article): Boolean {
        val settings = repository.translationApiSettings.value
        if (!settings.isLocalTranslation) {
            return true
        }

        val targetLanguage = repository.preferredTranslationLanguage.value.trim()
        if (targetLanguage.isBlank()) {
            return false
        }

        val fullText = article.fullTextByDefault
        val html = loadArticleHtml(article, fullText)

        val hasCachedTranslation =
            translationManager.hasCachedTranslatedArticle(
                itemId = article.id,
                title = article.title,
                html = html,
                isFullText = fullText,
                settings = settings,
                targetLanguage = targetLanguage,
            )
        if (hasCachedTranslation) {
            return true
        }

        return runCatching {
            localTranslator.canTranslateWithoutBergamotDownload(
                content = html,
                targetLanguage = targetLanguage,
                preserveHtml = true,
            )
        }.getOrDefault(false)
    }

    private suspend fun loadTranslatedArticle(
        article: Article,
        fullText: Boolean,
    ): ArticleTranslation =
        translationManager.getOrTranslateArticle(
            itemId = article.id,
            title = article.title,
            html = loadArticleHtml(article, fullText),
            isFullText = fullText,
        ) ?: throw IllegalStateException("Translation failed")

    private suspend fun convertSummaryToAnnotatedStrings(summaryResult: OpenAIApi.SummaryResult): List<AnnotatedString> =
        withContext(Dispatchers.Default) {
            return@withContext when (summaryResult) {
                is OpenAIApi.SummaryResult.Success -> {
                    val markdownConverter = MarkdownToHtmlConverter()
                    val htmlContent = markdownConverter.convertToHtml(summaryResult.content)
                    htmlToAnnotatedString(htmlContent.byteInputStream(), "")
                }
                is OpenAIApi.SummaryResult.Error -> {
                    // For error messages, create a simple AnnotatedString directly
                    // without going through markdown/HTML conversion
                    listOf(AnnotatedString(summaryResult.content))
                }
            }
        }

    private suspend fun loadArticleContent(): String {
        val viewState = viewState.value
        val blobFile = blobFullFile(viewState.articleId, filePathProvider.fullArticleDir)
        val contentStream =
            if (blobFile.isFile) {
                blobFullInputStream(viewState.articleId, filePathProvider.fullArticleDir)
            } else {
                fullTextParser
                    .parseFullArticleIfMissing(
                        object : FeedItemForFetching {
                            override val id = viewState.articleId
                            override val link = viewState.articleLink
                        },
                    ).let {
                        val error = it.leftOrNull()
                        if (error == null) {
                            blobFullInputStream(viewState.articleId, filePathProvider.fullArticleDir)
                        } else {
                            throw IllegalStateException("Cannot load article: ${error.description}", error.throwable)
                        }
                    }
            }

        return Jsoup.parse(contentStream, null, viewState.articleFeedUrl ?: "").body().text()
    }

    private suspend fun detectArticleAlreadyInPreferredLanguage(
        article: Article,
        fullText: Boolean,
        html: String,
    ): String? =
        translationManager.detectArticleAlreadyInTargetLanguage(
            itemId = article.id,
            title = article.title,
            html = html,
            isFullText = fullText,
        )

    private suspend fun loadArticleHtml(
        article: Article,
        fullText: Boolean,
    ): String =
        withContext(Dispatchers.IO) {
            when (fullText) {
                false -> readArticleBlobIfPresent(article.id) ?: article.snippet

                true -> {
                    val cachedHtml = readFullArticleBlobIfPresent(article.id)
                    if (cachedHtml != null) {
                        return@withContext cachedHtml
                    }

                    val error = retrieveFullText(article.id).leftOrNull()
                    if (error != null) {
                        throw IllegalStateException("Cannot load article: ${error.description}", error.throwable)
                    }
                    readFullArticleBlobIfPresent(article.id)
                        ?: throw IllegalStateException("Cannot load article")
                }
            }
        }

    private suspend fun loadArticleHtmlForLanguageDetection(
        article: Article,
        fullText: Boolean,
    ): String? =
        withContext(Dispatchers.IO) {
            when (fullText) {
                false -> readArticleBlobIfPresent(article.id) ?: article.snippet.takeIf(String::isNotBlank)
                true -> readFullArticleBlobIfPresent(article.id)
            }
        }

    private fun readArticleBlobIfPresent(itemId: Long): String? =
        blobFile(itemId, filePathProvider.articleDir)
            .takeIf { it.isFile }
            ?.let {
                blobInputStream(itemId, filePathProvider.articleDir).bufferedReader().use { reader ->
                    reader.readText()
                }
            }

    private fun readFullArticleBlobIfPresent(itemId: Long): String? =
        blobFullFile(itemId, filePathProvider.fullArticleDir)
            .takeIf { it.isFile }
            ?.let {
                blobFullInputStream(itemId, filePathProvider.fullArticleDir).bufferedReader().use { reader ->
                    reader.readText()
                }
            }

    private fun canTranslateArticles(): Boolean =
        repository.translationApiSettings.value.canUseAsTranslationApi &&
            repository.preferredTranslationLanguage.value
                .trim()
                .isNotBlank()

    private fun setAlreadyInPreferredLanguage(
        sourceLanguage: String,
        isFullText: Boolean,
    ) {
        showTranslatedContent.value = false
        translatedArticleContent.value = LinearArticle(emptyList())
        articleTranslationState.value =
            ArticleTranslationState.AlreadyInPreferredLanguage(
                sourceLanguage = sourceLanguage,
                isFullText = isFullText,
            )
    }

    private fun clearAlreadyInPreferredLanguageState(isFullText: Boolean? = null) {
        val currentState = articleTranslationState.value as? ArticleTranslationState.AlreadyInPreferredLanguage ?: return
        if (isFullText == null || currentState.isFullText == isFullText) {
            articleTranslationState.value = ArticleTranslationState.Empty
        }
    }

    private fun clearTranslatedContent() {
        showTranslatedContent.value = false
        translatedArticleContent.value = LinearArticle(emptyList())
        articleTranslationState.value = ArticleTranslationState.Empty
    }

    fun dismissSystemTranslationSettingsPrompt() {
        if (articleTranslationState.value is ArticleTranslationState.SystemSettingsRequired) {
            articleTranslationState.value = ArticleTranslationState.Empty
        }
    }

    fun downloadBergamotRuntimeAndTranslate() {
        articleTranslationState.value = ArticleTranslationState.Loading
        viewModelScope.launch(Dispatchers.IO) {
            if (bergamotModelManager.downloadRuntime()) {
                showTranslatedContent.value = true
                translateCurrentArticle()
            } else {
                clearTranslatedContent()
                toastMaker.makeToast(R.string.bergamot_runtime_download_failed)
            }
        }
    }

    fun dismissBergamotRuntimeDownloadPrompt() {
        if (articleTranslationState.value is ArticleTranslationState.RuntimeDownloadRequired) {
            articleTranslationState.value = ArticleTranslationState.Empty
        }
    }

    // Opened from a flip card that was being read aloud: go on reading the full article from the
    // sentence the card had reached, once the article text is on screen. Last in the class, so
    // everything reading aloud uses is set up first.
    init {
        ttsStateHolder.takeHandoff(itemId)?.let { handoff ->
            viewModelScope.launch {
                val text =
                    withTimeoutOrNull(HANDOFF_TEXT_WAIT_MS) {
                        viewState.map { displayedSpeechText() }.filterNotNull().first()
                    }
                // Stopped or another article started meanwhile
                if (readAloudProgress.value.articleId != itemId) return@launch
                if (text == null) {
                    ttsStateHolder.stop()
                    return@launch
                }
                val offset = handoff.sentence?.let { speechOffsetOfSentence(text, it) } ?: 0
                stopPodcastPlayback()
                readAloud(text, offset)
            }
        }
    }

    companion object {
        private const val LOG_TAG = "FEEDER_ArticleVM"

        // Long enough to download the full text of a slow page
        private const val HANDOFF_TEXT_WAIT_MS = 30_000L
    }
}

private data class ArticleState(
    override val useDetectLanguage: Boolean = false,
    override val isBottomBarVisible: Boolean = false,
    override val isTTSPlaying: Boolean = false,
    override val podcastPlayerState: PodcastPlayerState = PodcastPlayerState(),
    override val useInAppAudioPlayer: Boolean = true,
    override val ttsLanguages: List<Locale> = emptyList(),
    override val articleFeedUrl: String? = null,
    override val articleId: Long = ID_UNSET,
    override val articleLink: String? = null,
    override val articleFeedId: Long = ID_UNSET,
    override val textToDisplay: TextToDisplay = TextToDisplay.CONTENT,
    override val linkOpener: LinkOpener = LinkOpener.CUSTOM_TAB,
    override val pubDate: ZonedDateTime? = null,
    override val author: String? = null,
    override val enclosure: Enclosure = Enclosure(),
    override val articleTitle: String = "",
    override val showToolbarMenu: Boolean = false,
    override val feedDisplayTitle: String = "",
    override val isBookmarked: Boolean = false,
    override val isUnread: Boolean = true,
    override val keyHolder: ArticleItemKeyHolder = RotatingArticleItemKeyHolder,
    override val wordCount: Int = 0,
    override val image: ThumbnailImage? = null,
    override val showSummarize: Boolean = false,
    override val openAiSummary: OpenAISummaryState = OpenAISummaryState.Empty,
    override val showTranslate: Boolean = false,
    override val isShowingTranslated: Boolean = false,
    override val isTranslationLoading: Boolean = false,
    override val translationModelDownloadProgress: BergamotModelDownloadProgress? = null,
    override val translationSourceLanguage: String = "",
    override val systemTranslationSettingsMessage: String = "",
    override val showBergamotRuntimeDownloadPrompt: Boolean = false,
    override val articleContent: LinearArticle = LinearArticle(emptyList()),
    override val youtubeId: String? = null,
    override val articleKey: String = "",
    override val enclosureDuration: Long? = null,
) : ArticleScreenViewState

@Immutable
interface ArticleScreenViewState {
    /** YouTube video of the article link: played at the top of the article */
    val youtubeId: String?

    /** feedUrl + "\n" + guid, as in sync */
    val articleKey: String

    /** Episode length in seconds from the feed, null when not given */
    val enclosureDuration: Long?
    val useDetectLanguage: Boolean
    val isBottomBarVisible: Boolean
    val isTTSPlaying: Boolean
    val podcastPlayerState: PodcastPlayerState
    val useInAppAudioPlayer: Boolean
    val ttsLanguages: List<Locale>
    val articleFeedUrl: String?
    val articleId: Long
    val articleLink: String?
    val articleFeedId: Long
    val textToDisplay: TextToDisplay
    val linkOpener: LinkOpener
    val pubDate: ZonedDateTime?
    val author: String?
    val enclosure: Enclosure
    val articleTitle: String
    val showToolbarMenu: Boolean
    val feedDisplayTitle: String
    val isBookmarked: Boolean
    val isUnread: Boolean
    val keyHolder: ArticleItemKeyHolder
    val wordCount: Int
    val image: ThumbnailImage?
    val showSummarize: Boolean
    val openAiSummary: OpenAISummaryState
    val showTranslate: Boolean
    val isShowingTranslated: Boolean
    val isTranslationLoading: Boolean
    val translationModelDownloadProgress: BergamotModelDownloadProgress?
    val translationSourceLanguage: String
    val systemTranslationSettingsMessage: String
    val showBergamotRuntimeDownloadPrompt: Boolean
    val articleContent: LinearArticle
}

sealed interface OpenAISummaryState {
    data object Empty : OpenAISummaryState

    data object Loading : OpenAISummaryState

    data class Result(
        val value: OpenAIApi.SummaryResult,
        val annotatedStrings: List<AnnotatedString>,
    ) : OpenAISummaryState
}

sealed interface ArticleTranslationState {
    data object Empty : ArticleTranslationState

    data object Loading : ArticleTranslationState

    data class AlreadyInPreferredLanguage(
        val sourceLanguage: String,
        val isFullText: Boolean,
    ) : ArticleTranslationState

    data class SystemSettingsRequired(
        val message: String,
    ) : ArticleTranslationState

    data object RuntimeDownloadRequired : ArticleTranslationState

    data class Result(
        val translatedTitle: String,
        val sourceLanguage: String,
        val isFullText: Boolean,
    ) : ArticleTranslationState
}

private data class ArticleLanguageCheck(
    val article: Article,
    val isFullText: Boolean,
)

interface ArticleItemKeyHolder {
    fun getAndIncrementKey(): Any
}

object RotatingArticleItemKeyHolder : ArticleItemKeyHolder {
    private var key: Long = 0L

    override fun getAndIncrementKey(): Long = key++
}

sealed class TSSError

data object TTSFileNotFound : TSSError()

data object TTSUnknownError : TSSError()

private const val PREF_SHOW_WORD = "show_word"

/** The word being spoken, for the big word in the player. */
private fun ReadAloudProgress.voicedWord(): String {
    val range = word ?: segment ?: return ""
    val start = range.start.coerceIn(0, text.length)
    val end = if (word != null) range.end.coerceIn(start, text.length) else wordEnd(text, start)
    return text.substring(start, end).trim()
}

/** The muted speed reader's word and sentence, highlighted in the article like read aloud's. */
private fun SilentSpeedReadState.toHighlight(): SpeechHighlight? {
    val current = word ?: return null
    val first = words[words.sentenceStartOf(index)]
    val last = words[words.sentenceEndFrom(index)]
    return SpeechHighlight(
        text = text,
        segment = SpeechSegment(first.start, wordEnd(text, last.start)),
        focusRequestId = if (follow) focusRequest else 0L,
        followSpokenText = follow,
        word = SpeechSegment(current.start, wordEnd(text, current.start)),
    )
}

// Answers a site gives an app it won't serve: login walls, bot checks (Ars Technica's AWS WAF
// captcha comes back as 405) and rate limits. The in-app web page usually still works.
internal val BLOCKED_HTTP_CODES = setOf(401, 403, 405, 429)
