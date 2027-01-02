package com.nononsenseapps.feeder.ui.compose.feedarticle

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Podcasts
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.outlined.Bedtime
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Article
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.model.PodcastPlayerState
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.audiobooks.ListenShare
import com.nononsenseapps.feeder.model.history.ItemHistory
import com.nononsenseapps.feeder.ui.compose.audiobooks.ListenShareSheet
import com.nononsenseapps.feeder.ui.compose.audiobooks.ListenSummary
import com.nononsenseapps.feeder.ui.compose.audiobooks.PLAYER_SLEEP_MINUTES
import com.nononsenseapps.feeder.ui.compose.audiobooks.PlayerHeader
import com.nononsenseapps.feeder.ui.compose.audiobooks.PlayerSeekBar
import com.nononsenseapps.feeder.ui.compose.audiobooks.PlayerSwitch
import com.nononsenseapps.feeder.ui.compose.audiobooks.PlayerTransport
import com.nononsenseapps.feeder.ui.compose.audiobooks.SleepMenuButton
import com.nononsenseapps.feeder.ui.compose.audiobooks.SpeedButton
import com.nononsenseapps.feeder.ui.compose.history.HistoryDays
import com.nononsenseapps.feeder.ui.compose.history.HistoryGraphCard
import com.nononsenseapps.feeder.ui.compose.history.rememberHistory
import com.nononsenseapps.feeder.ui.compose.audiobooks.rememberMinute
import com.nononsenseapps.feeder.ui.compose.audiobooks.rememberWebCover
import com.nononsenseapps.feeder.ui.compose.feed.PlainTooltipBox
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import com.nononsenseapps.feeder.ui.compose.transcript.TranscriptPanel
import kotlinx.coroutines.flow.emptyFlow
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance

@Composable
fun HideablePodcastPlayer(
    visibleState: MutableTransitionState<Boolean>,
    viewState: PodcastPlayerState,
    onPlay: () -> Unit,
    onPause: () -> Unit,
    onStop: () -> Unit,
    onSeekBack: () -> Unit,
    onSeekForward: () -> Unit,
    onSeekTo: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    AnimatedVisibility(
        modifier = modifier,
        visibleState = visibleState,
        enter = slideInVertically(initialOffsetY = { it }, animationSpec = tween(256)),
        exit = slideOutVertically(targetOffsetY = { it }, animationSpec = tween(256)),
    ) {
        PodcastPlayerBar(
            viewState = viewState,
            onPlay = onPlay,
            onPause = onPause,
            onStop = onStop,
            onSeekBack = onSeekBack,
            onSeekForward = onSeekForward,
            onSeekTo = onSeekTo,
        )
    }
}

/**
 * The podcast player: a Material 3 mini player docked at the bottom (artwork, title, progress,
 * back 10 s and a large play/pause). Tapping it opens the Now playing sheet with the full controls.
 * [onSeekForward] is kept for callers; forward is 30 s here, as podcast apps do.
 */
@Suppress("UNUSED_PARAMETER")
@Composable
fun PodcastPlayerBar(
    viewState: PodcastPlayerState,
    onPlay: () -> Unit,
    onPause: () -> Unit,
    onStop: () -> Unit,
    onSeekBack: () -> Unit,
    onSeekForward: () -> Unit,
    onSeekTo: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val di = LocalDI.current
    val holder: PodcastPlayerStateHolder by di.instance()
    val repository: Repository by di.instance()
    val itemId = viewState.itemId
    val article by remember(itemId) {
        if (itemId != null) repository.getArticleFlow(itemId) else emptyFlow()
    }.collectAsState(initial = null)
    // The episode's picture, else its feed's (the same one Android's media card shows)
    val artwork by produceState<String?>(null, article?.id, article?.image?.url) {
        val a = article
        value = a?.image?.url?.takeIf { it.isNotBlank() } ?: a?.let { repository.getFeed(it.feedId)?.imageUrl?.toString() }
    }
    var expanded by rememberSaveable { mutableStateOf(false) }
    val onToggle = { if (viewState.isPlaying || viewState.isLoading) onPause() else onPlay() }

    MiniPlayer(
        viewState = viewState,
        article = article,
        artwork = artwork,
        onOpen = { expanded = true },
        onToggle = onToggle,
        onSeekBack = onSeekBack,
        modifier = modifier,
    )

    if (expanded) {
        NowPlayingSheet(
            viewState = viewState,
            article = article,
            artwork = artwork,
            historyKey = holder.info?.key,
            onDismiss = { expanded = false },
            onToggle = onToggle,
            onSeekBack = onSeekBack,
            onSeekForward = { holder.seekBy(30_000) },
            onSeekTo = onSeekTo,
            onSpeed = { holder.setSpeed(it) },
            onSleep = { holder.setSleepTimer(it) },
            onStop = {
                expanded = false
                onStop()
            },
        )
    }
}

@Composable
private fun MiniPlayer(
    viewState: PodcastPlayerState,
    article: Article?,
    artwork: String?,
    onOpen: () -> Unit,
    onToggle: () -> Unit,
    onSeekBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val openLabel = stringResource(R.string.player_open_now_playing)
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        shape = RoundedCornerShape(20.dp),
        shadowElevation = 3.dp,
        modifier =
            modifier
                .navigationBarsPadding()
                .padding(horizontal = FeederTokens.Space.sm, vertical = FeederTokens.Space.sm)
                .fillMaxWidth(),
    ) {
        Column {
            ProgressLine(viewState)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .clickable(onClickLabel = openLabel, onClick = onOpen)
                        .padding(FeederTokens.Space.sm),
            ) {
                Artwork(artwork, size = 48.dp, corner = FeederTokens.Radius.md)
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = article?.title?.ifBlank { null } ?: stringResource(R.string.item_now_playing),
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text =
                            viewState.errorMessage
                                ?: listOfNotNull(
                                    article?.feedDisplayTitle?.ifBlank { null },
                                    "${clock(viewState.positionMillis)} / ${clock(viewState.durationMillis)}",
                                ).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = if (viewState.errorMessage != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                PlainTooltipBox(tooltip = { Text(stringResource(R.string.seek_back_10_seconds)) }) {
                    IconButton(onClick = onSeekBack, enabled = viewState.canSeek) {
                        Icon(Icons.Default.Replay10, contentDescription = stringResource(R.string.seek_back_10_seconds))
                    }
                }
                PlayPauseButton(
                    playing = viewState.isPlaying || viewState.isLoading,
                    onClick = onToggle,
                    width = 56.dp,
                    height = 48.dp,
                    iconSize = 24.dp,
                )
            }
        }
    }
}

/** A thin bar along the mini player's top edge; indeterminate while loading. */
@Composable
private fun ProgressLine(viewState: PodcastPlayerState) {
    val modifier = Modifier.fillMaxWidth().height(4.dp)
    if (viewState.isLoading || viewState.isBuffering) {
        LinearProgressIndicator(modifier = modifier, gapSize = 0.dp)
    } else {
        LinearProgressIndicator(
            progress = { fraction(viewState) },
            modifier = modifier,
            gapSize = 0.dp,
            drawStopIndicator = {},
            trackColor = MaterialTheme.colorScheme.outlineVariant,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun NowPlayingSheet(
    viewState: PodcastPlayerState,
    article: Article?,
    artwork: String?,
    historyKey: String?,
    onDismiss: () -> Unit,
    onToggle: () -> Unit,
    onSeekBack: () -> Unit,
    onSeekForward: () -> Unit,
    onSeekTo: (Int) -> Unit,
    onSpeed: (Float) -> Unit,
    onSleep: (Int?) -> Unit,
    onStop: () -> Unit,
) {
    // P2: Transcript and Chapters are tabs at the foot of the sheet; the open one replaces the artwork
    var tab by rememberSaveable { mutableStateOf(NowPlayingTab.NONE) }
    val showTranscript = tab == NowPlayingTab.TRANSCRIPT || tab == NowPlayingTab.CHAPTERS
    var menuOpen by remember { mutableStateOf(false) }
    var sharing by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val cover = rememberWebCover(artwork)
    // Listening at a glance, as on the audiobook player: this episode's place, and the minutes of
    // every podcast played (this week, streak, last 14 days), from the plays and pauses in History
    val historyStore = remember { ItemHistory.get(context) }
    val allEvents by historyStore.events.collectAsState()
    val podcastEvents = remember(allEvents) { allEvents.filter { it.c == ItemHistory.PODCAST } }
    val minute = rememberMinute()
    val stats =
        ListenShare.stats(
            podcastEvents,
            f = fraction(viewState).toDouble(),
            atMs = viewState.positionMillis.toLong(),
            lengthMs = viewState.durationMillis.toLong(),
            chapters = emptyList(),
            chapter = null,
            speed = viewState.speed,
            now = minute,
        )
    val title = article?.title.orEmpty()
    val feedTitle = article?.feedDisplayTitle.orEmpty()
    if (sharing) {
        ListenShareSheet(title, feedTitle, stats, cover?.asAndroidBitmap(), onDismiss = { sharing = false })
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(horizontal = FeederTokens.Space.xl)
                    .padding(bottom = FeederTokens.Space.lg),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                PlainTooltipBox(tooltip = { Text(stringResource(R.string.player_collapse)) }) {
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.KeyboardArrowDown, contentDescription = stringResource(R.string.player_collapse))
                    }
                }
                Text(
                    stringResource(R.string.item_now_playing),
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
                val shareLabel = stringResource(R.string.listen_share)
                PlainTooltipBox(tooltip = { Text(shareLabel) }) {
                    IconButton(onClick = { sharing = true }, enabled = article != null) {
                        Icon(Icons.Default.Share, contentDescription = shareLabel)
                    }
                }
                Box {
                    PlainTooltipBox(tooltip = { Text(stringResource(R.string.player_more_options)) }) {
                        IconButton(onClick = { menuOpen = true }) {
                            Icon(Icons.Default.MoreVert, contentDescription = stringResource(R.string.player_more_options))
                        }
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.player_stop_and_close)) },
                            leadingIcon = { Icon(Icons.Default.Close, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onStop()
                            },
                        )
                    }
                }
            }

            val itemId = viewState.itemId
            if (showTranscript && itemId != null) {
                TranscriptPanel(
                    itemId = itemId,
                    positionMs = viewState.positionMillis.toLong(),
                    onSeek = { onSeekTo(it.toInt()) },
                    // Chapters: the feed's chapters, or 5-minute blocks named by their first words
                    chapters = if (tab == NowPlayingTab.CHAPTERS) emptyList() else null,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 200.dp, max = 320.dp).padding(vertical = FeederTokens.Space.sm),
                )
            }

            // The audiobook player's header: picture beside the title and the show
            PlayerHeader(
                cover = cover,
                title = title,
                subtitle = feedTitle,
                chapterNo = "",
                chapterName = null,
                modifier = Modifier.padding(top = FeederTokens.Space.sm),
            )

            // The audiobook player's seek bar, buttons and Speed / Sleep pills
            val playing = viewState.isPlaying || viewState.isLoading
            PlayerSeekBar(
                positionMs = viewState.positionMillis.toLong(),
                lengthMs = viewState.durationMillis.toLong(),
                playing = viewState.isPlaying,
                enabled = viewState.canSeek,
                resetKey = viewState.audioUrl,
                onSeek = { onSeekTo(it.toInt()) },
                modifier = Modifier.padding(top = FeederTokens.Space.md),
            )

            viewState.errorMessage?.let {
                Text(
                    it,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(top = FeederTokens.Space.xs),
                )
            }

            PlayerTransport(
                playing = playing,
                playLabel = stringResource(if (playing) R.string.pause_audio else R.string.play_audio),
                enabled = viewState.canSeek,
                // A podcast has no chapters to step through: previous goes back to the start
                prevLabel = stringResource(R.string.player_restart),
                prevEnabled = viewState.canSeek,
                nextLabel = stringResource(R.string.audiobook_next_chapter),
                nextEnabled = false,
                onPrev = { onSeekTo(0) },
                onBack = onSeekBack,
                onToggle = onToggle,
                onAhead = onSeekForward,
                onNext = {},
            )

            Row(horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm), modifier = Modifier.padding(top = FeederTokens.Space.lg)) {
                SpeedButton(viewState.speed, enabled = true, onPick = onSpeed)
                val sleepLeft = sleepMinutesLeft(viewState)
                SleepMenuButton(if (sleepLeft != null) stringResource(R.string.player_sleep_left, sleepLeft) else stringResource(R.string.audiobook_sleep)) { close ->
                    PLAYER_SLEEP_MINUTES.forEach { m ->
                        DropdownMenuItem(text = { Text(stringResource(R.string.audiobook_sleep_minutes, m)) }, onClick = {
                            close()
                            onSleep(m)
                        })
                    }
                    if (sleepLeft != null) {
                        DropdownMenuItem(text = { Text(stringResource(R.string.audiobook_sleep_off)) }, onClick = {
                            close()
                            onSleep(null)
                        })
                    }
                }
            }

            // The audiobook player's listening card
            if (article != null) ListenSummary(stats, Modifier.padding(top = FeederTokens.Space.xl))

            if (itemId != null) {
                // The audiobook player's switch; tapping the open one closes it. History is the
                // audiobook's History tab: the listening graph and every play and pause of this episode
                val tabs = listOf(NowPlayingTab.TRANSCRIPT, NowPlayingTab.CHAPTERS, NowPlayingTab.HISTORY)
                PlayerSwitch(
                    labels = listOf(stringResource(R.string.transcript), stringResource(R.string.player_chapters), stringResource(R.string.history)),
                    selected = tabs.indexOf(tab),
                    onSelect = { i -> tab = if (tab == tabs[i]) NowPlayingTab.NONE else tabs[i] },
                )
                if (tab == NowPlayingTab.HISTORY && historyKey != null) {
                    HistoryGraphCard(ItemHistory.PODCAST, historyKey, bookLengthMs = viewState.durationMillis.toLong())
                    HistoryDays(rememberHistory(ItemHistory.PODCAST, historyKey), R.string.history_empty_audio) { e ->
                        e.x.substringAfter(':').toLongOrNull()?.let { onSeekTo(it.toInt()) }
                    }
                }
            }
        }
    }
}

/** Play/pause whose corners tighten while playing, as Material 3 Expressive buttons do. */
@Composable
private fun PlayPauseButton(
    playing: Boolean,
    onClick: () -> Unit,
    width: Dp,
    height: Dp,
    iconSize: Dp,
) {
    val corner by animateDpAsState(if (playing) height / 3 else height / 2, label = "playCorner")
    val label = stringResource(if (playing) R.string.pause_audio else R.string.play_audio)
    PlainTooltipBox(tooltip = { Text(label) }) {
        FilledIconButton(
            onClick = onClick,
            shape = RoundedCornerShape(corner),
            modifier = Modifier.size(width = width, height = height),
        ) {
            Icon(
                if (playing) Icons.Default.Pause else Icons.Default.PlayArrow,
                contentDescription = label,
                modifier = Modifier.size(iconSize),
            )
        }
    }
}

/** The episode's image, or the podcast icon on a tinted tile. [size] null = square filling the width. */
@Composable
private fun Artwork(
    url: String?,
    size: Dp?,
    corner: Dp,
    modifier: Modifier = Modifier,
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier =
            modifier
                .then(if (size != null) Modifier.size(size) else Modifier.aspectRatio(1f))
                .clip(RoundedCornerShape(corner))
                .background(MaterialTheme.colorScheme.secondaryContainer),
    ) {
        Icon(
            Icons.Default.Podcasts,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSecondaryContainer,
            modifier = Modifier.size(if (size != null) size / 2 else 96.dp),
        )
        url?.let { url ->
            AsyncImage(
                model = url,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

private fun fraction(s: PodcastPlayerState): Float = if (s.durationMillis > 0) (s.positionMillis.toFloat() / s.durationMillis).coerceIn(0f, 1f) else 0f

private fun sleepMinutesLeft(s: PodcastPlayerState): Int? {
    val end = s.sleepEndsAtMillis ?: return null
    val ms = end - System.currentTimeMillis()
    return if (ms > 0) ((ms + 59_999) / 60_000).toInt() else null
}

private fun clock(totalMillis: Int): String {
    val totalSeconds = (totalMillis / 1000).coerceAtLeast(0)
    val hours = totalSeconds / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60
    return if (hours > 0) "%d:%02d:%02d".format(hours, minutes, seconds) else "%d:%02d".format(minutes, seconds)
}

private enum class NowPlayingTab { NONE, TRANSCRIPT, CHAPTERS, HISTORY }
