package com.nononsenseapps.feeder.ui.compose.feed

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.paging.compose.LazyPagingItems
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Precision
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.db.room.ID_UNSET
import com.nononsenseapps.feeder.model.PlaybackStatus
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.TTSStateHolder
import com.nononsenseapps.feeder.model.ThumbnailImage
import com.nononsenseapps.feeder.model.playlists.ItemKind
import com.nononsenseapps.feeder.model.playlists.itemSeconds
import com.nononsenseapps.feeder.model.youtube.VideoPositions
import com.nononsenseapps.feeder.model.youtube.youtubeVideoId
import com.nononsenseapps.feeder.ui.compose.empty.NothingToRead
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedScreenViewState
import com.nononsenseapps.feeder.ui.compose.feedarticle.TranslatedFeedCards
import com.nononsenseapps.feeder.ui.compose.feedarticle.YouTubeVideoBlock
import com.nononsenseapps.feeder.ui.compose.item.ItemActionButton
import com.nononsenseapps.feeder.ui.compose.item.ItemContentActionRow
import com.nononsenseapps.feeder.ui.compose.item.ItemContentActions
import com.nononsenseapps.feeder.ui.compose.item.ItemHeader
import com.nononsenseapps.feeder.ui.compose.item.PodcastMediaBlock
import com.nononsenseapps.feeder.ui.compose.item.primaryIcon
import com.nononsenseapps.feeder.ui.compose.item.primaryLabel
import com.nononsenseapps.feeder.ui.compose.item.rememberItemPlayer
import com.nononsenseapps.feeder.ui.compose.item.rememberItemProgress
import com.nononsenseapps.feeder.ui.compose.playlists.LocalAddToPlaylist
import com.nononsenseapps.feeder.ui.compose.theme.FeederDarkColors
import com.nononsenseapps.feeder.util.ActivityLauncher
import com.nononsenseapps.feeder.util.stripTrackingParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

private const val FLIP_PREFS = "feeder_flip_mode"
private const val FLIP_PREFS_ENABLED = "enabled"
private const val FLIP_PREFS_READ_ALOUD = "read_aloud"

// Starts reading without waiting for a slow page download; the full text restarts it when it arrives
private const val READ_ALOUD_TEXT_WAIT_MS = 3_000L

// Smaller images look bad stretched over a whole page, so those articles are laid out like text-only ones
private const val MIN_FLIP_IMAGE_SIZE = 300

private val FlipGreen = Color(0xFF1B6D3C)
private val FlipGreenDark = Color(0xFF0B3A20)
private val FlipBackground = Color(0xFF0D0F0E)
private val FlipAccent = Color(0xFFA5F4B8)
private val FlipSummary = Color(0xFFE9DDFF)

/** Whether the article list is shown as flip pages instead of a list. One setting for every feed. */
@Stable
class FlipModePreference(
    private val context: Context,
) {
    private val prefs = context.getSharedPreferences(FLIP_PREFS, Context.MODE_PRIVATE)

    var enabled by mutableStateOf(prefs.getBoolean(FLIP_PREFS_ENABLED, false))
        private set

    /** Reads each card aloud as it comes on screen. On until the user turns it off. */
    var readAloud by mutableStateOf(prefs.getBoolean(FLIP_PREFS_READ_ALOUD, true))
        private set

    fun set(value: Boolean) {
        enabled = value
        prefs.edit().putBoolean(FLIP_PREFS_ENABLED, value).apply()
    }

    fun changeReadAloud(value: Boolean) {
        readAloud = value
        prefs.edit().putBoolean(FLIP_PREFS_READ_ALOUD, value).apply()
    }
}

@Composable
fun rememberFlipModePreference(): FlipModePreference {
    val context = LocalContext.current.applicationContext
    return remember(context) { FlipModePreference(context) }
}

internal fun ThumbnailImage.isLargeEnoughForFlip(): Boolean =
    (width ?: MIN_FLIP_IMAGE_SIZE) >= MIN_FLIP_IMAGE_SIZE &&
        (height ?: MIN_FLIP_IMAGE_SIZE) >= MIN_FLIP_IMAGE_SIZE / 2

/**
 * Splits the list into flip pages, keeping the list order. Every article gets a page of its own, so
 * there is room for its text.
 *
 * Returns the item indices on each page.
 */
internal fun <T> buildFlipPages(items: List<T>): List<List<Int>> = items.indices.map { listOf(it) }

@Composable
fun FeedFlipContent(
    viewState: FeedScreenViewState,
    pagedFeedItems: LazyPagingItems<FeedListItem>,
    translatedFeedCards: TranslatedFeedCards,
    onTranslateFeedCard: (FeedListItem) -> Unit,
    markAsUnread: (Long, Boolean) -> Unit,
    onSetBookmark: (Long, Boolean) -> Unit,
    onItemClick: (Long) -> Unit,
    onOpenNavDrawer: () -> Unit,
    onAddFeed: () -> Unit,
    onExit: () -> Unit,
    modifier: Modifier = Modifier,
    onDeleteItem: ((Long) -> Unit)? = null,
    snackbarHostState: SnackbarHostState? = null,
    /**
     * Leaving flip mode with these articles on screen, unread: they count as read. Null marks
     * them read with [markAsUnread].
     */
    onLeaveReading: ((List<Long>) -> Unit)? = null,
) {
    // Full screen until the user leaves flip mode
    ImmersiveSystemBars()
    val exitEmpty: () -> Unit = {
        onLeaveReading?.invoke(emptyList())
        onExit()
    }
    BackHandler(onBack = exitEmpty)

    if (!viewState.haveVisibleFeedItems) {
        Box(modifier = modifier.fillMaxSize()) {
            NothingToRead(
                modifier = Modifier,
                onOpenOtherFeed = onOpenNavDrawer,
                onAddFeed = onAddFeed,
            )
            FlipCloseButton(
                onExit = exitEmpty,
                tint = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.align(Alignment.TopStart),
            )
            // Keeps Undo reachable after deleting the last article
            if (snackbarHostState != null) {
                SnackbarHost(
                    hostState = snackbarHostState,
                    modifier =
                        Modifier
                            .align(Alignment.BottomCenter)
                            .padding(bottom = 24.dp),
                )
            }
        }
        return
    }

    val activityLauncher: ActivityLauncher by LocalDI.current.instance()
    val podcastPlayer: PodcastPlayerStateHolder by LocalDI.current.instance()
    val videoPositions: VideoPositions by LocalDI.current.instance()
    val addToPlaylist = LocalAddToPlaylist.current
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    // Items whose episode or video was started here (id to when): their page waits for the media
    // to end before auto-turning, instead of turning when the card has been read aloud
    val mediaStarted = remember { mutableStateMapOf<Long, Long>() }
    val flipCardTexts: FlipCardTexts by LocalDI.current.instance()
    val ttsStateHolder: TTSStateHolder by LocalDI.current.instance()
    val flipPreference = rememberFlipModePreference()
    val readAloud = flipPreference.readAloud
    val flipScope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current

    val snapshot = pagedFeedItems.itemSnapshotList
    val pages =
        remember(snapshot) {
            buildFlipPages(snapshot)
        }
    val currentPages by rememberUpdatedState(pages)
    val pagerState = rememberPagerState { currentPages.size }
    // Set when "Read full article" hands reading over to the article screen, which goes on from the
    // same sentence; leaving flip view then must not stop it
    val handedOff = remember { AtomicBoolean(false) }

    // While cards are read aloud, the lock screen's next/previous and the end of a card turn the
    // pages here instead of opening the next article in the reader
    if (readAloud) {
        DisposableEffect(ttsStateHolder) {
            val previousNavigator = ttsStateHolder.articleNavigator

            fun idOnPage(page: Int): Long? =
                currentPages.getOrNull(page)?.firstOrNull()?.let { index ->
                    if (index < pagedFeedItems.itemCount) pagedFeedItems.peek(index)?.id else null
                }

            fun turnTo(page: Int) {
                flipScope.launch {
                    if (page in 0 until pagerState.pageCount) pagerState.animateScrollToPage(page)
                }
            }
            ttsStateHolder.articleNavigator =
                object : TTSStateHolder.ArticleNavigator {
                    override fun hasPrevious(): Boolean = pagerState.settledPage > 0

                    override fun hasNext(): Boolean = pagerState.settledPage < pagerState.pageCount - 1

                    override fun previous() = turnTo(pagerState.settledPage - 1)

                    override fun next() = turnTo(pagerState.settledPage + 1)

                    // A card the user already flipped away from can finish speaking late; only the
                    // card on screen turns the page
                    override fun onArticleFinished(articleId: Long) {
                        val settled = pagerState.settledPage
                        if (idOnPage(settled) == articleId && articleId !in mediaStarted) turnTo(settled + 1)
                    }
                }
            onDispose {
                ttsStateHolder.articleNavigator = previousNavigator
                if (!handedOff.getAndSet(false)) ttsStateHolder.stop()
            }
        }
    }

    // Articles the user chose to keep unread here, so flipping past them does not mark them read again
    var keptUnread by rememberSaveable { mutableStateOf(LongArray(0)) }
    // First article on the page being read. When marking articles as read removes them from the
    // list (Unread tab), the pages shift and the pager is moved back to this article.
    var anchorId by rememberSaveable { mutableLongStateOf(ID_UNSET) }

    fun idsOnPage(page: Int): List<FeedListItem> =
        currentPages.getOrNull(page).orEmpty().mapNotNull { index ->
            if (index < pagedFeedItems.itemCount) pagedFeedItems.peek(index) else null
        }

    // Set while the pager is moved back to the anchor, which is not the user flipping
    val anchorCorrection = remember { AtomicBoolean(false) }

    // Leaving flip mode: the article on screen was read too, like the ones flipped past
    val exitFlip: () -> Unit = {
        val onScreen =
            idsOnPage(pagerState.settledPage)
                .filter { it.unread && it.id !in keptUnread }
                .map { it.id }
        val leave = onLeaveReading
        if (leave != null) {
            leave(onScreen)
        } else {
            onScreen.forEach { markAsUnread(it, false) }
        }
        onExit()
    }
    BackHandler(onBack = exitFlip)

    val currentReadAloud by rememberUpdatedState(readAloud)
    LaunchedEffect(pagerState) {
        var previous = pagerState.settledPage
        snapshotFlow { pagerState.settledPage }.collect { page ->
            if (anchorCorrection.getAndSet(false)) {
                previous = page
                return@collect
            }
            if (page != previous) {
                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                // An article read aloud from the card left behind (opened and listened to, then
                // back here) stops; flip's own read aloud moves on to the new card by itself
                if (!currentReadAloud) {
                    val leftIds = idsOnPage(previous).map { it.id }
                    if (ttsStateHolder.progress.value.articleId in leftIds) {
                        ttsStateHolder.stopOnLeavingArticle(stayingOn = idsOnPage(page).map { it.id })
                    }
                }
            }
            // Flipping forward marks the pages that were flipped past as read; flipping back
            // marks the page that was left, since it was on screen too
            val passedPages = if (page > previous) previous until page else if (page < previous) previous..previous else IntRange.EMPTY
            for (passed in passedPages) {
                idsOnPage(passed).forEach { item ->
                    if (item.unread && item.id !in keptUnread) {
                        markAsUnread(item.id, false)
                    }
                }
            }
            previous = page
            idsOnPage(page).firstOrNull()?.let { anchorId = it.id }
        }
    }

    LaunchedEffect(pages) {
        if (anchorId == ID_UNSET || pagerState.isScrollInProgress) return@LaunchedEffect
        val anchorPage =
            pages.indexOfFirst { page ->
                page.any { index -> index < pagedFeedItems.itemCount && pagedFeedItems.peek(index)?.id == anchorId }
            }
        if (anchorPage >= 0 && anchorPage != pagerState.settledPage) {
            anchorCorrection.set(true)
            pagerState.scrollToPage(anchorPage)
        }
    }

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .background(FlipBackground),
    ) {
        VerticalPager(
            state = pagerState,
            beyondViewportPageCount = 1,
            modifier = Modifier.fillMaxSize(),
        ) { pageIndex ->
            val index = currentPages.getOrNull(pageIndex)?.firstOrNull()
            // get() rather than peek() so paging loads more articles as the user flips
            val loadedItem = if (index != null && index < pagedFeedItems.itemCount) pagedFeedItems[index] else null
            if (loadedItem != null) {
                LaunchedEffect(
                    loadedItem.id,
                    loadedItem.title,
                    loadedItem.snippet,
                    translatedFeedCards.generation,
                    onTranslateFeedCard,
                ) {
                    onTranslateFeedCard(loadedItem)
                }
            }
            val item = loadedItem?.let { translatedFeedCards.merge(it) }
            // Kept out of PageTurn, which draws the card twice (once per half), so both halves show the
            // same text and summary
            val cardState =
                if (item != null) {
                    rememberFlipCardState(
                        item = item,
                        translated = item != loadedItem,
                        active = pagerState.settledPage == pageIndex,
                        flipCardTexts = flipCardTexts,
                    )
                } else {
                    null
                }
            // What read aloud speaks for the card: its title, then the text or the summary it shows
            val spokenParts =
                if (item != null && cardState != null) {
                    listOf(item.title) +
                        when (val body = cardState.body) {
                            is CardBody.Summary -> body.bullets
                            else -> listOf(cardState.bodyText)
                        }
                } else {
                    emptyList()
                }
            // The sentence and word being spoken, highlighted on the card like in the reader
            val spokenRanges by remember(item?.id, spokenParts) {
                ttsStateHolder.progress
                    .map { progress ->
                        if (item != null && progress.articleId == item.id && progress.error == null) {
                            spokenRangesOf(spokenParts, progress.text, progress.segment, progress.word)
                        } else {
                            emptyList()
                        }
                    }.distinctUntilChanged()
            }.collectAsState(initial = emptyList())
            if (readAloud && item != null && cardState != null && pagerState.settledPage == pageIndex) {
                LaunchedEffect(item.id, spokenParts, cardState.loaded) {
                    handedOff.set(false)
                    // The previous card stops at once, also while this one is still loading
                    ttsStateHolder.stop()
                    if (!cardState.loaded) delay(READ_ALOUD_TEXT_WAIT_MS)
                    ttsStateHolder.tts(
                        textArray = spokenParts.map { AnnotatedString(it) },
                        useDetectLanguage = true,
                        articleId = item.id,
                        title = item.title,
                        feedTitle = item.feedTitle,
                    )
                }
            }
            // Auto-turn on a media page: once its episode or video has played to the end
            val startedAt = item?.let { mediaStarted[it.id] }
            if (readAloud && item != null && startedAt != null && pagerState.settledPage == pageIndex) {
                LaunchedEffect(item.id, startedAt) {
                    when (item.kind) {
                        ItemKind.PODCAST ->
                            podcastPlayer.playerState.first { p ->
                                p.itemId == item.id &&
                                    !p.isPlaying &&
                                    !p.isLoading &&
                                    p.durationMillis > 0 &&
                                    p.positionMillis >= p.durationMillis - 1_000
                            }
                        ItemKind.YOUTUBE ->
                            videoPositions.all.first { all ->
                                all[item.videoKey]?.let { it.ts >= startedAt && VideoPositions.isWatched(it) } == true
                            }
                        ItemKind.ARTICLE -> awaitCancellation()
                    }
                    if (pageIndex + 1 < pagerState.pageCount) pagerState.animateScrollToPage(pageIndex + 1)
                }
            }
            PageTurn(
                // How far this page is from the settled position: 0 on screen, 1 flipped away above,
                // -1 waiting below. Read in the draw phase so flipping does not recompose.
                offset = { (pagerState.currentPage - pageIndex) + pagerState.currentPageOffsetFraction },
            ) { live ->
                if (item == null || cardState == null) {
                    Box(
                        modifier =
                            Modifier
                                .fillMaxSize()
                                .background(FlipBackground),
                    )
                } else {
                    val kept = item.id in keptUnread
                    FlipArticleCard(
                        item = item,
                        state = cardState,
                        live = live,
                        keptUnread = kept,
                        spokenRanges = spokenRanges,
                        onOpen = {
                            // While this card is read aloud, the article goes on from the same sentence
                            val progress = ttsStateHolder.progress.value
                            if (readAloud &&
                                progress.articleId == item.id &&
                                progress.error == null &&
                                ttsStateHolder.ttsState.value == PlaybackStatus.PLAYING
                            ) {
                                val sentence =
                                    if (cardState.body is CardBody.Summary) {
                                        null
                                    } else {
                                        spokenBodySentence(spokenParts, progress.text, progress.segment)
                                    }
                                handedOff.set(true)
                                ttsStateHolder.handOff(item.id, sentence)
                            }
                            onItemClick(item.id)
                        },
                        onToggleRead = {
                            if (item.unread || kept) {
                                // Mark read (played, watched) now
                                keptUnread = keptUnread.filter { it != item.id }.toLongArray()
                                markAsUnread(item.id, false)
                            } else {
                                // Mark unread, and keep it so flipping past does not mark it read again
                                keptUnread = keptUnread + item.id
                                markAsUnread(item.id, true)
                            }
                        },
                        onMediaStart = {
                            if (item.id !in mediaStarted) mediaStarted[item.id] = System.currentTimeMillis()
                            // The episode or video plays instead of the card being read aloud
                            ttsStateHolder.stop()
                        },
                        onPlaylist = addToPlaylist?.let { add -> { add(item.id, item.title) } },
                        onOriginal =
                            item.link?.let { link ->
                                { activityLauncher.openLinkInCustomTab(link, toolbarColor) }
                            },
                        onToggleBookmark = { onSetBookmark(item.id, !item.bookmarked) },
                        onDelete = onDeleteItem?.let { delete -> { delete(item.id) } },
                        onShare = {
                            val intent =
                                Intent.createChooser(
                                    Intent(Intent.ACTION_SEND).apply {
                                        if (item.link != null) {
                                            putExtra(Intent.EXTRA_TEXT, stripTrackingParameters(item.link))
                                        }
                                        putExtra(Intent.EXTRA_TITLE, item.title)
                                        type = "text/plain"
                                    },
                                    null,
                                )
                            activityLauncher.startActivity(
                                openAdjacentIfSuitable = false,
                                intent = intent,
                            )
                        },
                    )
                }
            }
        }

        // Thin reading progress line along the top edge
        if (pages.isNotEmpty()) {
            Box(
                modifier =
                    Modifier
                        .align(Alignment.TopStart)
                        .fillMaxWidth((pagerState.currentPage + 1).toFloat() / pages.size)
                        .height(2.dp)
                        .background(Color.White.copy(alpha = 0.85f)),
            )
        }

        // Delete shows its Undo snackbar here, as the list screen's host is not composed in flip view
        if (snackbarHostState != null) {
            SnackbarHost(
                hostState = snackbarHostState,
                modifier =
                    Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 96.dp),
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier =
                Modifier
                    .align(Alignment.TopStart)
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Top)),
        ) {
            FlipCloseButton(onExit = exitFlip, tint = Color.White)
            Spacer(modifier = Modifier.weight(1f))
            // Always visible, so reading aloud is one tap to turn off or on
            FlipReadAloudToggle(
                on = readAloud,
                onToggle = {
                    if (readAloud) ttsStateHolder.stop()
                    flipPreference.changeReadAloud(!readAloud)
                },
            )
            if (pages.isNotEmpty()) {
                Text(
                    text = "${pagerState.currentPage + 1} / ${pages.size}",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color.White.copy(alpha = 0.85f),
                    modifier =
                        Modifier
                            .padding(end = 14.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.Black.copy(alpha = 0.35f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun FlipCloseButton(
    onExit: () -> Unit,
    tint: Color,
    modifier: Modifier = Modifier,
) {
    IconButton(
        onClick = onExit,
        modifier = modifier.padding(6.dp),
    ) {
        Icon(
            Icons.Default.Close,
            contentDescription = stringResource(R.string.exit_flip_view),
            tint = tint,
            modifier =
                Modifier
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.35f))
                    .padding(6.dp)
                    .size(20.dp),
        )
    }
}

@Composable
private fun FlipReadAloudToggle(
    on: Boolean,
    onToggle: () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .padding(end = 8.dp)
                .clip(CircleShape)
                .background(if (on) Color.White.copy(alpha = 0.22f) else Color.Black.copy(alpha = 0.35f))
                .toggleable(value = on, role = Role.Switch, onValueChange = { onToggle() })
                .padding(horizontal = 10.dp, vertical = 6.dp),
    ) {
        Icon(
            imageVector = if (on) Icons.AutoMirrored.Filled.VolumeUp else Icons.AutoMirrored.Filled.VolumeOff,
            contentDescription = null,
            tint = if (on) FlipAccent else Color.White,
            modifier = Modifier.size(18.dp),
        )
        Spacer(modifier = Modifier.width(6.dp))
        Text(
            text = stringResource(if (on) R.string.flip_read_aloud_on else R.string.flip_read_aloud_off),
            style = MaterialTheme.typography.labelMedium,
            color = if (on) FlipAccent else Color.White,
        )
    }
}

/** Hides the status and navigation bars while in composition; a swipe from the edge shows them briefly. */
@Composable
private fun ImmersiveSystemBars() {
    val view = LocalView.current
    DisposableEffect(view) {
        val window = view.context.findActivity()?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
        controller?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsetsCompat.Type.systemBars())
        onDispose {
            controller?.show(WindowInsetsCompat.Type.systemBars())
        }
    }
}

private tailrec fun Context.findActivity(): Activity? =
    when (this) {
        is Activity -> this
        is ContextWrapper -> baseContext.findActivity()
        else -> null
    }

private val TopHalf =
    object : Shape {
        override fun createOutline(
            size: Size,
            layoutDirection: LayoutDirection,
            density: Density,
        ): Outline = Outline.Rectangle(Rect(0f, 0f, size.width, size.height / 2f))
    }

private val BottomHalf =
    object : Shape {
        override fun createOutline(
            size: Size,
            layoutDirection: LayoutDirection,
            density: Density,
        ): Outline = Outline.Rectangle(Rect(0f, size.height / 2f, size.width, size.height))
    }

/**
 * Turns pages like paper folded at the middle. Every page is pinned in place (the pager would slide
 * it) and drawn as two halves. A page above the current one (offset > 0) swings its bottom half up
 * over the fold; a page below (offset < 0) swings its top half down. Each moving half disappears
 * once it is edge-on, where the neighbouring page's half takes over, so a flip reads as one leaf
 * turning over. The halves under the turning leaf are shaded to give it depth.
 *
 * At rest the page is drawn once (live = true), so a video player on it exists only once. The
 * card's state lives in FlipCardState, so starting the content afresh in each branch is intended.
 */
@Suppress("ktlint:compose:content-slot-reused")
@Composable
private fun PageTurn(
    offset: () -> Float,
    content: @Composable (live: Boolean) -> Unit,
) {
    // The page whose leaf is turning has to draw above its neighbours
    val onTop by remember { derivedStateOf { abs(offset()) < 0.5f } }
    // A page at rest is drawn once, so a video player on it exists only once and takes taps
    val atRest by remember { derivedStateOf { offset() == 0f } }
    if (atRest) {
        Box(modifier = Modifier.fillMaxSize().zIndex(1f)) { content(true) }
        return
    }
    val density = LocalDensity.current.density
    Box(
        modifier =
            Modifier
                .fillMaxSize()
                .zIndex(if (onTop) 1f else 0f)
                .graphicsLayer {
                    val o = offset()
                    translationY = o * size.height
                    alpha = if (abs(o) >= 1f) 0f else 1f
                },
    ) {
        for (top in listOf(true, false)) {
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            val o = offset()
                            val moving = if (top) o < 0f else o > 0f
                            cameraDistance = 16f * density
                            transformOrigin = TransformOrigin(0.5f, 0.5f)
                            clip = true
                            shape = if (top) TopHalf else BottomHalf
                            rotationX = if (moving) 180f * o else 0f
                            alpha = if (moving && abs(o) >= 0.5f) 0f else 1f
                        },
            ) {
                content(false)
                Box(
                    modifier =
                        Modifier
                            .fillMaxSize()
                            .graphicsLayer {
                                val o = abs(offset())
                                val moving = if (top) offset() < 0f else offset() > 0f
                                alpha = if (moving) (o * 0.9f).coerceAtMost(0.45f) else o * 0.55f
                            }.background(Color.Black),
                )
            }
        }
    }
}

/**
 * The text and summary shown on one card. One owner per article, because the page is drawn twice
 * while it turns.
 */
@Stable
private class FlipCardState(
    private val itemId: Long,
    initialText: String,
    private val flipCardTexts: FlipCardTexts,
    private val scope: CoroutineScope,
    private val failedText: String,
) {
    var bodyText by mutableStateOf(initialText)

    // Video page: the player is shown in place of the text
    var watching by mutableStateOf(false)

    // Episode page: the transcript is shown under the player
    var showTranscript by mutableStateOf(false)

    // The longer article text has been looked up (it may still be the snippet if there is none)
    var loaded by mutableStateOf(false)
    var body by mutableStateOf<CardBody>(CardBody.Text)
        private set

    // Shared by both halves of the page, so they scroll together
    val summaryScroll = ScrollState(0)

    // Moved by read aloud to keep the spoken line on screen; the pager takes the user's swipes
    val textScroll = ScrollState(0)

    fun summarize(item: FeedListItem) {
        val cached = flipCardTexts.cachedSummary(itemId)
        if (cached != null) {
            body = CardBody.Summary(cached)
            return
        }
        body = CardBody.Summarizing
        scope.launch {
            body =
                try {
                    CardBody.Summary(
                        flipCardTexts.summarize(
                            itemId = itemId,
                            title = item.title,
                            link = item.link,
                            fallback = bodyText,
                        ),
                    )
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    CardBody.Failed(failedText.format(e.message ?: ""))
                }
        }
    }

    fun showText() {
        body = CardBody.Text
    }
}

@Composable
private fun rememberFlipCardState(
    item: FeedListItem,
    translated: Boolean,
    active: Boolean,
    flipCardTexts: FlipCardTexts,
): FlipCardState {
    val scope = rememberCoroutineScope()
    val offline by flipCardTexts.offlineMode.collectAsState()
    val failedText = stringResource(R.string.flip_summary_failed)
    val state =
        remember(item.id) {
            FlipCardState(
                itemId = item.id,
                initialText = flipCardTexts.cachedText(item.id) ?: item.snippet,
                flipCardTexts = flipCardTexts,
                scope = scope,
                failedText = failedText,
            )
        }
    // The feed snippet is cut at 200 characters, so the longer article text is loaded for the card.
    // A translated card keeps its translated snippet. Loading again when the card comes on screen
    // or Offline mode is turned off retries a page that could not be fetched before; text that was
    // loaded in full comes straight from the cache.
    LaunchedEffect(item.id, translated, item.snippet, active, offline) {
        state.loaded = false
        state.bodyText =
            if (translated) {
                item.snippet
            } else {
                flipCardTexts.cardText(itemId = item.id, link = item.link, fallback = item.snippet)
            }
        state.loaded = true
    }
    return state
}

/** What the body of a card shows below the title. */
private sealed interface CardBody {
    data object Text : CardBody

    data object Summarizing : CardBody

    data class Summary(
        val bullets: List<String>,
    ) : CardBody

    data class Failed(
        val message: String,
    ) : CardBody
}

@Composable
private fun FlipArticleCard(
    item: FeedListItem,
    state: FlipCardState,
    keptUnread: Boolean,
    spokenRanges: List<SpokenRanges?>,
    // False while the page turns (drawn as two halves): no video player then
    live: Boolean,
    onOpen: () -> Unit,
    onToggleRead: () -> Unit,
    onToggleBookmark: () -> Unit,
    onDelete: (() -> Unit)?,
    onShare: () -> Unit,
    onMediaStart: () -> Unit,
    modifier: Modifier = Modifier,
    onPlaylist: (() -> Unit)? = null,
    onOriginal: (() -> Unit)? = null,
) {
    val kind = item.kind
    val progress = rememberItemProgress(item.id, item.videoKey)
    val lengthSeconds =
        itemSeconds(
            kind = kind,
            wordCount = item.wordCount,
            enclosureDuration = item.enclosureDuration,
            positionLength = progress?.lengthSeconds,
        )
    val player = rememberItemPlayer()
    // Watch on a video page swaps the text for the player; kept in the card state so both halves
    // of a turning page agree
    val watching = state.watching
    var showTranscript by state::showTranscript
    // Play on an episode page counts as starting its media, for auto-turn
    val playingHere = player.isPlaying(item.id)
    val currentOnMediaStart by rememberUpdatedState(onMediaStart)
    LaunchedEffect(playingHere) { if (playingHere) currentOnMediaStart() }
    val image = item.image?.takeIf { it.isLargeEnoughForFlip() && !watching }
    val context = LocalContext.current
    val body = state.body
    val bodyText = state.bodyText

    BoxWithConstraints(
        modifier =
            modifier
                .fillMaxSize()
                .background(FlipBackground)
                .clickable(onClick = onOpen),
    ) {
        // The photo takes about a third of the page, leaving room for the article text below it
        val photoHeight = maxHeight * 0.36f
        if (image != null) {
            val request =
                remember(image.url) {
                    ImageRequest
                        .Builder(context)
                        .data(image.url)
                        .precision(Precision.INEXACT)
                        .build()
                }
            // A blurred copy tints the rest of the page with the photo's colours
            AsyncImage(
                model = request,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier =
                    Modifier
                        .fillMaxSize()
                        .blur(28.dp),
            )
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .background(Color.Black.copy(alpha = 0.55f)),
            )
            AsyncImage(
                model = request,
                contentDescription = stringResource(id = R.string.article_image),
                contentScale = ContentScale.Crop,
                alignment = Alignment.TopCenter,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .height(photoHeight),
            )
            // Keeps the white text readable: dark under the controls at the top, then the photo
            // fades into near black where the text starts
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0f to Color.Black.copy(alpha = 0.30f),
                                0.10f to Color.Transparent,
                                0.24f to Color.Transparent,
                                0.38f to Color.Black.copy(alpha = 0.90f),
                                1f to Color.Black.copy(alpha = 0.96f),
                            ),
                        ),
            )
        } else {
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .background(Brush.linearGradient(listOf(FlipGreen, FlipGreenDark))),
            )
        }

        // The shared item view (same header, media block and labeled actions as the article
        // screen), in the app's dark colours since Flip is always dark
        MaterialTheme(colorScheme = FeederDarkColors) {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier =
                    Modifier
                        .fillMaxSize()
                        .padding(
                            start = 16.dp,
                            end = 16.dp,
                            // Text-only cards (and a video being watched) start under the close button; image cards just above
                            // the bottom of the photo
                            top = if (image != null && !watching) photoHeight - 36.dp else 100.dp,
                            // Clear of the gesture area at the bottom of the screen
                            bottom = 28.dp,
                        ),
            ) {
                ItemHeader(
                    kind = kind,
                    title = item.title,
                    feedTitle = item.feedTitle,
                    date = item.pubDate,
                    lengthSeconds = lengthSeconds,
                    progress = progress,
                    modifier = Modifier.padding(horizontal = 4.dp),
                    titleContent = {
                        Text(
                            text = highlightSpoken(item.title, spokenRanges.getOrNull(0)),
                            fontFamily = FontFamily.Serif,
                            fontWeight = FontWeight.Bold,
                            fontSize = if (image != null) 25.sp else 27.sp,
                            lineHeight = if (image != null) 31.sp else 33.sp,
                            color = Color.White,
                            maxLines = if (kind == ItemKind.ARTICLE) 4 else 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                    },
                )
                if (kind == ItemKind.PODCAST && item.enclosureLink != null) {
                    PodcastMediaBlock(
                        itemId = item.id,
                        link = item.enclosureLink,
                        lengthSeconds = lengthSeconds,
                        image = item.image?.url ?: item.feedImageUrl?.toString(),
                        progress = progress,
                        showTranscript = showTranscript,
                        player = player,
                    )
                }
                // Fills the space between the header and the buttons; text that does not fit is cut off
                Box(
                    modifier =
                        Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .clipToBounds()
                            .then(if (watching) Modifier else Modifier.fadeBottomEdge())
                            .padding(horizontal = 4.dp),
                ) {
                    val videoId = youtubeVideoId(item.link)
                    if (watching && live && videoId != null) {
                        YouTubeVideoBlock(
                            videoId = videoId,
                            articleKey = item.videoKey,
                            title = item.title,
                            itemId = item.id,
                            link = item.link,
                            isBookmarked = item.bookmarked,
                            onToggleBookmark = onToggleBookmark,
                            modifier = Modifier.verticalScroll(rememberScrollState()),
                        )
                    } else {
                        when (val current = body) {
                            CardBody.Text ->
                                SpokenBodyText(
                                    text = bodyText,
                                    spoken = spokenRanges.getOrNull(1),
                                    scroll = state.textScroll,
                                )

                            CardBody.Summarizing ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    CircularProgressIndicator(
                                        color = FlipSummary,
                                        strokeWidth = 2.dp,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(10.dp))
                                    Text(
                                        text = stringResource(R.string.summarizing),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = Color.White.copy(alpha = 0.86f),
                                    )
                                }

                            is CardBody.Summary ->
                                // Scrolls when a long title leaves too little room for all three bullets
                                SummaryBullets(
                                    bullets = current.bullets,
                                    spokenRanges = spokenRanges.drop(1),
                                    modifier = Modifier.verticalScroll(state.summaryScroll),
                                )

                            is CardBody.Failed ->
                                Text(
                                    text = current.message,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Color.White.copy(alpha = 0.86f),
                                )
                        }
                    }
                }
                ItemContentActionRow(
                    actions =
                        ItemContentActions(
                            kind = kind,
                            saved = item.bookmarked,
                            read = !item.unread && !keptUnread,
                            onToggleSave = onToggleBookmark,
                            onToggleRead = onToggleRead,
                            onPlaylist = onPlaylist,
                            onSummarize = {
                                when (body) {
                                    is CardBody.Summary -> state.showText()
                                    CardBody.Summarizing -> Unit
                                    else -> state.summarize(item)
                                }
                            },
                            summarizeLabel =
                                when (body) {
                                    CardBody.Text -> stringResource(R.string.summarize)
                                    CardBody.Summarizing -> stringResource(R.string.summarizing)
                                    is CardBody.Summary -> stringResource(R.string.show_text)
                                    is CardBody.Failed -> stringResource(R.string.flip_summary_retry)
                                },
                            onShare = onShare,
                            onOriginal = onOriginal,
                            onDelete = onDelete,
                            onTranscript = { showTranscript = !showTranscript },
                            transcriptShown = showTranscript,
                        ),
                    leading = {
                        when {
                            kind == ItemKind.YOUTUBE && !watching ->
                                ItemActionButton(
                                    icon = primaryIcon(kind),
                                    label = primaryLabel(kind, progress),
                                    onClick = {
                                        state.watching = true
                                        onMediaStart()
                                    },
                                    primary = true,
                                )
                            kind == ItemKind.PODCAST -> Unit
                            else ->
                                ItemActionButton(
                                    icon = Icons.AutoMirrored.Filled.ArrowForward,
                                    label = stringResource(R.string.read_full_article),
                                    onClick = onOpen,
                                    primary = kind == ItemKind.ARTICLE,
                                )
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun SummaryBullets(
    bullets: List<String>,
    spokenRanges: List<SpokenRanges?>,
    modifier: Modifier = Modifier,
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier =
            modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(Color.Black.copy(alpha = 0.22f))
                .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Outlined.AutoAwesome,
                contentDescription = null,
                tint = FlipSummary,
                modifier = Modifier.size(14.dp),
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = stringResource(R.string.flip_summary_label),
                style = MaterialTheme.typography.labelMedium,
                color = FlipSummary,
            )
        }
        bullets.forEachIndexed { index, bullet ->
            Row {
                Box(
                    modifier =
                        Modifier
                            .padding(top = 8.dp, end = 10.dp)
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(FlipSummary),
                )
                Text(
                    text = highlightSpoken(bullet, spokenRanges.getOrNull(index)),
                    fontSize = 15.5.sp,
                    lineHeight = 23.sp,
                    color = Color.White,
                )
            }
        }
    }
}

// The sentence being read aloud gets a soft band, the word a solid mark, like in the reader
private val SpokenSentenceBackground = Color.White.copy(alpha = 0.16f)
private val SpokenWordBackground = FlipAccent
private val SpokenWordForeground = FlipGreenDark

private fun highlightSpoken(
    text: String,
    spoken: SpokenRanges?,
): AnnotatedString {
    if (spoken == null || text.isEmpty()) return AnnotatedString(text)
    return buildAnnotatedString {
        append(text)
        spoken.sentence?.let {
            addStyle(SpanStyle(background = SpokenSentenceBackground), it.first, (it.last + 1).coerceAtMost(text.length))
        }
        spoken.word?.let {
            addStyle(
                SpanStyle(background = SpokenWordBackground, color = SpokenWordForeground),
                it.first,
                (it.last + 1).coerceAtMost(text.length),
            )
        }
    }
}

/**
 * The card's article text. While it is read aloud the spoken part is highlighted, and the text
 * moves up when reading reaches a line below the bottom of the card.
 */
@Composable
private fun SpokenBodyText(
    text: String,
    spoken: SpokenRanges?,
    scroll: ScrollState,
) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val follow = spoken?.word ?: spoken?.sentence
    val line =
        layout?.let { result ->
            if (follow != null && result.layoutInput.text.length == text.length && text.isNotEmpty()) {
                result.getLineForOffset(follow.first.coerceIn(0, text.length - 1))
            } else {
                null
            }
        }
    LaunchedEffect(line, scroll.viewportSize) {
        val result = layout ?: return@LaunchedEffect
        if (line == null || scroll.viewportSize == 0) return@LaunchedEffect
        val top = result.getLineTop(line).toInt()
        val bottom = result.getLineBottom(line).toInt()
        val viewport = scroll.viewportSize
        // Leaves room for the faded bottom edge, and keeps a line of what was just read above
        if (bottom > scroll.value + viewport - viewport / 6 || top < scroll.value) {
            scroll.animateScrollTo((top - viewport / 5).coerceIn(0, scroll.maxValue))
        }
    }
    Text(
        text = highlightSpoken(text, spoken),
        fontSize = 15.sp,
        lineHeight = 22.sp,
        color = Color.White.copy(alpha = 0.86f),
        onTextLayout = { layout = it },
        modifier = Modifier.verticalScroll(scroll, enabled = false),
    )
}

/** Fades out text cut off at the bottom of its box, instead of an ellipsis. */
private fun Modifier.fadeBottomEdge(): Modifier =
    graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            val fade = 28.dp.toPx()
            drawRect(
                brush =
                    Brush.verticalGradient(
                        0f to Color.Black,
                        1f to Color.Transparent,
                        startY = size.height - fade,
                        endY = size.height,
                    ),
                blendMode = BlendMode.DstIn,
            )
        }
