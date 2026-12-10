package com.nononsenseapps.feeder.ui.compose.youtube

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.material3.Checkbox
import androidx.compose.material3.VerticalDivider
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.Folder
import com.nononsenseapps.feeder.model.playlists.ItemKind
import com.nononsenseapps.feeder.ui.compose.feed.ReadButton
import com.nononsenseapps.feeder.ui.compose.feed.SaveButton
import com.nononsenseapps.feeder.ui.compose.utils.LocalWindowSizeMetrics
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ViewList
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Subscriptions
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.youtube.VideoDetails
import com.nononsenseapps.feeder.model.youtube.YouTubeStreams
import com.nononsenseapps.feeder.model.youtube.youtubeWatchUrl
import com.nononsenseapps.feeder.ui.compose.components.DeleteRequest
import com.nononsenseapps.feeder.ui.compose.components.DeleteScope
import com.nononsenseapps.feeder.ui.compose.components.rememberDeleteConfirmer
import com.nononsenseapps.feeder.ui.compose.feed.FeedSelection
import com.nononsenseapps.feeder.ui.compose.feed.FeedSelectionBar
import com.nononsenseapps.feeder.ui.compose.feedarticle.openInYouTubeApp
import com.nononsenseapps.feeder.ui.compose.item.markReadIcon
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance

/**
 * The YouTube tab, after Flow's Subscriptions: folder chips, when the feeds were last fetched, a
 * Shorts shelf, then every video of the YouTube feeds, newest first, as rows or big cards.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SubscriptionsScreen(
    viewModel: YouTubeViewModel,
    onOpenVideo: (VideoRow) -> Unit,
    onOpenShorts: (VideoRow) -> Unit,
    onManage: () -> Unit,
    modifier: Modifier = Modifier,
    onSearch: () -> Unit = onManage,
) {
    val state by viewModel.viewState.collectAsState()
    val streams: YouTubeStreams by LocalDI.current.instance()
    // Opens the connection to YouTube before the first video is tapped
    LaunchedEffect(Unit) { streams.warmUp() }
    val open: (VideoRow) -> Unit = { row ->
        streams.prefetch(listOf(row.videoId))
        onOpenVideo(row)
    }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(viewModel) { viewModel.messages.collect { snackbar.showSnackbar(it) } }
    val actions = rememberVideoActions(viewModel, state, snackbar)
    var editGroups by rememberSaveable { mutableStateOf(false) }
    val gridState = rememberLazyGridState()

    // Lengths and views of the rows on screen (and the next few) are looked up as they show
    LaunchedEffect(gridState, state.videos, state.shorts) {
        snapshotFlow {
            gridState.layoutInfo.visibleItemsInfo
                .lastOrNull()
                ?.index ?: 0
        }.distinctUntilChanged()
            .collect { last ->
                viewModel.onRowsShown(state.shorts.take(12) + state.videos.take(last + 20))
            }
    }
    // The first few videos on screen start at once when tapped: their streams are fetched ahead
    LaunchedEffect(gridState, state.videos) {
        snapshotFlow {
            gridState.layoutInfo.visibleItemsInfo
                .firstOrNull()
                ?.index ?: 0
        }.distinctUntilChanged()
            .collectLatest { first ->
                delay(PREFETCH_SETTLE_MS)
                streams.prefetch(
                    state.videos
                        .drop((first - 1).coerceAtLeast(0))
                        .take(PREFETCH_ROWS)
                        .map { it.videoId },
                )
            }
    }

    // Tablets: the filters in a column beside the list that folds away; phones: a bottom sheet
    val wide = LocalWindowSizeMetrics.current.widthSizeClass == WindowWidthSizeClass.Expanded
    var panel by rememberSaveable { mutableStateOf(true) }
    var sheet by rememberSaveable { mutableStateOf(false) }
    val filtersOpen = if (wide) panel else sheet
    val toggleFilters = { if (wide) panel = !panel else sheet = !sheet }
    val shortsOnly = state.kind == VideoKind.SHORTS
    val shown = state.shorts + state.videos

    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            SubscriptionsTopBar(
                grid = state.grid,
                onToggleGrid = viewModel::toggleGrid,
                onSearch = onSearch,
                onManage = onManage,
                onRefresh = viewModel::refresh,
                onEditFolders = { editGroups = true },
                filter = {
                    if (state.hasChannels) FilterButton(open = filtersOpen, active = state.activeFilters, onClick = toggleFilters)
                },
            )
            Row(Modifier.fillMaxSize()) {
                if (wide && panel && state.hasChannels) {
                    FilterPanel(state, viewModel, onEditFolders = { editGroups = true }, onHide = { panel = false }, modifier = Modifier.fillMaxHeight())
                    VerticalDivider()
                }
                PullToRefreshBox(
                    isRefreshing = state.refreshing,
                    onRefresh = viewModel::refresh,
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                ) {
                    if (state.loaded && !state.hasChannels) {
                        EmptySubscriptions(onManage)
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Adaptive(if (shortsOnly) 140.dp else if (state.grid) 320.dp else 480.dp),
                            state = gridState,
                            // Room for the selection bar, so the last rows can still be picked
                            contentPadding = PaddingValues(bottom = if (actions.selection.active) 200.dp else FeederTokens.Space.lg),
                            horizontalArrangement = if (shortsOnly) Arrangement.spacedBy(FeederTokens.Space.sm) else Arrangement.Start,
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            item(key = "header", span = { GridItemSpan(maxLineSpan) }) {
                                ListHeader(
                                    state = state,
                                    selected = actions.selection.ids.size,
                                    onSelectAll = { actions.onSelectIds(shown.map { it.item.id }.toSet()) },
                                    onClear = actions.selection.onClear,
                                    onOpenFilters = { if (wide) panel = true else sheet = true },
                                )
                            }
                            if (shortsOnly) {
                                items(state.shorts, key = { it.item.id }) { row ->
                                    ShortTile(
                                        row = row,
                                        onOpen = {
                                            streams.prefetch(listOf(row.videoId))
                                            onOpenShorts(row)
                                        },
                                        actions = actions,
                                        modifier = Modifier.padding(bottom = FeederTokens.Space.md),
                                    )
                                }
                            } else if (state.shorts.isNotEmpty()) {
                                item(key = "shorts", span = { GridItemSpan(maxLineSpan) }) {
                                    ShortsShelf(
                                        shorts = state.shorts,
                                        total = state.listing.shorts.size,
                                        onSeeAll = { viewModel.setKind(VideoKind.SHORTS) },
                                        onOpen = { row ->
                                            streams.prefetch(listOf(row.videoId))
                                            onOpenShorts(row)
                                        },
                                        actions = actions,
                                    )
                                }
                            }
                            if (!shortsOnly) {
                                items(state.videos, key = { it.item.id }) { row ->
                                    if (state.grid) {
                                        VideoCard(row, onClick = { open(row) }, actions = actions)
                                    } else {
                                        VideoListRow(row, onClick = { open(row) }, actions = actions)
                                    }
                                }
                            }
                            if (state.loaded && shown.isEmpty()) {
                                item(key = "none", span = { GridItemSpan(maxLineSpan) }) { NoMatch(viewModel::resetFilters) }
                            }
                        }
                    }
                }
            }
        }
        Column(Modifier.align(Alignment.BottomCenter)) {
            SnackbarHost(snackbar)
            // Long press or a check box picks videos; the same bar as in Feeds, plus Save
            if (actions.selection.active) FeedSelectionBar(actions.selection)
        }
    }

    if (sheet && !wide) {
        FilterSheet(state, viewModel, onEditFolders = { editGroups = true }, onDismiss = { sheet = false })
    }

    if (editGroups) {
        GroupsDialog(
            state = state,
            onSave = viewModel::saveGroup,
            onDelete = viewModel::deleteGroup,
            onDismiss = { editGroups = false },
        )
    }
}

@Composable
private fun SubscriptionsTopBar(
    grid: Boolean,
    onToggleGrid: () -> Unit,
    onSearch: () -> Unit,
    onManage: () -> Unit,
    onRefresh: () -> Unit,
    onEditFolders: () -> Unit,
    filter: @Composable () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.statusBars)
                .height(64.dp)
                .padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs),
    ) {
        Text(
            stringResource(R.string.youtube_subscriptions),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.weight(1f),
        )
        IconButton(onClick = onSearch) {
            Icon(Icons.Outlined.Search, contentDescription = stringResource(R.string.youtube_search_youtube))
        }
        filter()
        Box {
            IconButton(onClick = { menu = true }) {
                Icon(Icons.Default.MoreVert, contentDescription = stringResource(R.string.more_options))
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                val close = { menu = false }
                MenuEntry(
                    stringResource(if (grid) R.string.youtube_view_list else R.string.youtube_view_grid),
                    if (grid) Icons.AutoMirrored.Filled.ViewList else Icons.Default.GridView,
                    close,
                    action = onToggleGrid,
                )
                MenuEntry(stringResource(R.string.youtube_refresh), Icons.Default.Refresh, close, action = onRefresh)
                MenuEntry(stringResource(R.string.youtube_edit_folders), Icons.Outlined.Folder, close, action = onEditFolders)
                MenuEntry(stringResource(R.string.youtube_manage_subscriptions), Icons.Outlined.Subscriptions, close, action = onManage)
            }
        }
    }
}

@Composable
private fun ShortsShelf(
    shorts: List<VideoRow>,
    total: Int,
    onSeeAll: () -> Unit,
    onOpen: (VideoRow) -> Unit,
    actions: VideoActions,
) {
    Column(Modifier.padding(top = FeederTokens.Space.sm)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth().padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.sm),
        ) {
            Text(
                stringResource(R.string.youtube_shorts),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(vertical = FeederTokens.Space.sm),
            )
            if (total > shorts.size) {
                TextButton(onClick = onSeeAll) { Text(stringResource(R.string.youtube_shorts_n_of_m, shorts.size, total)) }
            }
            Spacer(Modifier.weight(1f))
            // Full screen, swiping up and down through the shelf like YouTube Shorts
            TextButton(onClick = { shorts.firstOrNull()?.let(onOpen) }) {
                Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(FeederTokens.Space.xs))
                Text(stringResource(R.string.youtube_shorts_play_all))
            }
        }
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
            contentPadding = PaddingValues(horizontal = FeederTokens.Space.lg),
        ) {
            items(shorts, key = { it.item.id }) { row ->
                ShortTile(row, onOpen = { onOpen(row) }, actions = actions, modifier = Modifier.width(132.dp))
            }
        }
        Spacer(Modifier.height(FeederTokens.Space.md))
        HorizontalDivider()
    }
}

/** One Short: tall thumbnail with its check box, title, views and ⋮. */
@Composable
private fun ShortTile(
    row: VideoRow,
    onOpen: () -> Unit,
    actions: VideoActions,
    modifier: Modifier = Modifier,
) {
    VideoPressable(row, onClick = onOpen, actions = actions, modifier = modifier) { press, slots ->
        Column(press) {
            Box {
                VideoThumbnail(
                    url = youtubeThumbnail(row.videoId, large = true),
                    badge = null,
                    progress = row.progress,
                    modifier = Modifier.fillMaxWidth().aspectRatio(9f / 16f),
                )
                slots.check(Modifier.align(Alignment.TopStart))
            }
            Row {
                Column(Modifier.weight(1f).padding(top = FeederTokens.Space.xs)) {
                    Text(
                        row.item.title,
                        style = MaterialTheme.typography.bodyMedium,
                        color = titleColor(row),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    row.views?.let {
                        Text(
                            stringResource(R.string.video_views, VideoDetails.compactCount(it)),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                slots.more()
            }
        }
    }
}

/** List mode: check box, thumbnail, then title, channel and views · age, with Mark watched, Save and ⋮ under them. */
@Composable
fun VideoListRow(
    row: VideoRow,
    onClick: () -> Unit,
    actions: VideoActions,
    modifier: Modifier = Modifier,
) {
    VideoPressable(row, onClick, actions, modifier.fillMaxWidth()) { press, slots ->
        Row(
            horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
            modifier =
                press
                    .fillMaxWidth()
                    .padding(start = FeederTokens.Space.xs, end = FeederTokens.Space.xs, top = FeederTokens.Space.sm),
        ) {
            slots.check(Modifier.padding(top = FeederTokens.Space.md))
            VideoThumbnail(
                url = youtubeThumbnail(row.videoId),
                badge = durationBadge(row),
                progress = row.progress,
                corner = FeederTokens.Radius.sm,
                modifier = Modifier.width(144.dp).aspectRatio(16f / 9f),
            )
            Column(Modifier.weight(1f)) {
                Text(
                    row.item.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = titleColor(row),
                    fontWeight = titleWeight(row),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    row.channel,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
                Text(
                    viewsAndAge(row),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ProgressText(row, Modifier.weight(1f))
                    slots.buttons()
                }
            }
        }
    }
}

/** Grid mode: a big thumbnail (check box on it), then the avatar beside title and meta, then Mark watched, Save and ⋮. */
@Composable
fun VideoCard(
    row: VideoRow,
    onClick: () -> Unit,
    actions: VideoActions,
    modifier: Modifier = Modifier,
) {
    VideoPressable(row, onClick, actions, modifier.fillMaxWidth()) { press, slots ->
        Column(
            modifier =
                press
                    .fillMaxWidth()
                    .padding(bottom = FeederTokens.Space.md),
        ) {
            Box {
                VideoThumbnail(
                    url = youtubeThumbnail(row.videoId, large = true),
                    badge = durationBadge(row),
                    progress = row.progress,
                    corner = 0.dp,
                    modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f),
                )
                slots.check(Modifier.align(Alignment.TopStart))
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
                modifier = Modifier.padding(start = FeederTokens.Space.md, end = FeederTokens.Space.xs, top = FeederTokens.Space.md),
            ) {
                ChannelAvatar(row.channel, row.channelAvatar, 36.dp)
                Column(Modifier.weight(1f)) {
                    Text(
                        row.item.title,
                        style = MaterialTheme.typography.titleSmall,
                        color = titleColor(row),
                        fontWeight = titleWeight(row),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        listOf(row.channel, viewsAndAge(row)).filter { it.isNotBlank() }.joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        ProgressText(row, Modifier.weight(1f))
                        slots.buttons()
                    }
                }
            }
        }
    }
}

/** "42% watched" while a video is part watched. */
@Composable
private fun ProgressText(
    row: VideoRow,
    modifier: Modifier = Modifier,
) {
    Box(modifier) {
        if (row.progress > 0f && row.progress < 1f) {
            Text(
                stringResource(R.string.youtube_percent_watched, (row.progress * 100).toInt()),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
            )
        }
    }
}

/**
 * What can be done to the videos, which are Feeder articles: the same as in Feeds (Save, Mark
 * watched, Delete, Share, Read above/below), from a row's ⋮ menu or by long-pressing into
 * multi-select ([selection], shown in Feeds' selection bar).
 */
@Immutable
class VideoActions(
    val selection: FeedSelection,
    val onToggleSave: (VideoRow) -> Unit,
    val onToggleRead: (VideoRow) -> Unit,
    val onShare: (VideoRow) -> Unit,
    val onOpenInYouTube: (VideoRow) -> Unit,
    val onDelete: (VideoRow) -> Unit,
    /** Select all: replaces the selection with these. */
    val onSelectIds: (Set<Long>) -> Unit,
)

/** The YouTube tab's [VideoActions], through the same repository calls (and delete confirmation) as Feeds. */
@Composable
private fun rememberVideoActions(
    viewModel: YouTubeViewModel,
    state: YouTubeViewState,
    snackbar: SnackbarHostState,
): VideoActions {
    val context = LocalContext.current
    val resources = context.resources
    val scope = rememberCoroutineScope()
    val undoText = stringResource(R.string.undo_delete_article)
    val deleteConfirmer = rememberDeleteConfirmer()
    var selectedIds by remember { mutableStateOf(emptySet<Long>()) }
    LaunchedEffect(state.picked, state.status, state.kind) { selectedIds = emptySet() }
    BackHandler(enabled = selectedIds.isNotEmpty()) { selectedIds = emptySet() }

    val rows = state.videos + state.shorts

    fun rowOf(id: Long) = rows.firstOrNull { it.item.id == id }

    fun deleteNow(ids: List<Long>) {
        scope.launch {
            val deleted = viewModel.deleteForGood(ids)
            snackbar.currentSnackbarData?.dismiss()
            val result =
                snackbar.showSnackbar(
                    message = resources.getQuantityString(R.plurals.n_articles_deleted_everywhere, ids.size, ids.size),
                    actionLabel = undoText,
                    duration = SnackbarDuration.Short,
                )
            if (result == SnackbarResult.ActionPerformed) viewModel.undoDelete(deleted)
        }
    }

    // As in Feeds: one video has Undo, so it goes without asking; several ask first
    fun delete(ids: List<Long>) {
        if (ids.isEmpty()) return
        if (ids.size == 1) return deleteNow(ids)
        deleteConfirmer.ask(
            DeleteRequest(
                title = R.string.confirm_delete_title_articles,
                itemName = resources.getQuantityString(R.plurals.confirm_delete_n_articles, ids.size, ids.size),
                scope = DeleteScope.ALL_DEVICES,
                onConfirm = { deleteNow(ids) },
            ),
        )
    }

    fun share(row: VideoRow) {
        val intent =
            Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, youtubeWatchUrl(row.videoId))
                putExtra(Intent.EXTRA_SUBJECT, row.item.title)
            }
        context.startActivity(Intent.createChooser(intent, null))
    }

    val selection =
        FeedSelection(
            ids = selectedIds,
            onToggle = { id -> selectedIds = if (id in selectedIds) selectedIds - id else selectedIds + id },
            onClear = { selectedIds = emptySet() },
            onMarkRead = { read ->
                viewModel.setRead(selectedIds, read)
                selectedIds = emptySet()
            },
            onDelete = {
                delete(selectedIds.toList())
                selectedIds = emptySet()
            },
            onMarkAboveAsRead = { id ->
                viewModel.markAboveAsRead(id)
                selectedIds = emptySet()
            },
            onMarkBelowAsRead = { id ->
                viewModel.markBelowAsRead(id)
                selectedIds = emptySet()
            },
            onShare = { id -> rowOf(id)?.let(::share) },
            onOpenInBrowser = { id -> rowOf(id)?.let { openInYouTubeApp(context, youtubeWatchUrl(it.videoId)) } },
            onSave = { save ->
                viewModel.setSaved(selectedIds, save)
                selectedIds = emptySet()
            },
            allSaved = selectedIds.isNotEmpty() && selectedIds.all { id -> rowOf(id)?.item?.bookmarked == true },
        )
    return VideoActions(
        selection = selection,
        onToggleSave = { row -> viewModel.setSaved(listOf(row.item.id), !row.item.bookmarked) },
        onToggleRead = { row -> viewModel.setRead(listOf(row.item.id), row.item.readTime == null) },
        onShare = ::share,
        onOpenInYouTube = { row -> openInYouTubeApp(context, youtubeWatchUrl(row.videoId)) },
        onDelete = { row -> delete(listOf(row.item.id)) },
        onSelectIds = { ids -> selectedIds = ids },
    )
}

/** Watched videos look like read articles in Feeds: the title goes grey. */
@Composable
private fun titleColor(row: VideoRow) = if (row.item.readTime != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface

private fun titleWeight(row: VideoRow) = if (row.item.readTime != null) FontWeight.Normal else FontWeight.Medium

/**
 * Tap opens the video; long press starts multi-select (then taps pick more). [content] gets the
 * modifier that handles the presses and the ⋮ button (Save, Mark watched, Share, Open in YouTube,
 * Delete) to place; every action is a TalkBack action too.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun VideoPressable(
    row: VideoRow,
    onClick: () -> Unit,
    actions: VideoActions,
    modifier: Modifier = Modifier,
    content: @Composable (press: Modifier, slots: TileSlots) -> Unit,
) {
    val selection = actions.selection
    val selected = row.item.id in selection.ids
    val saved = row.item.bookmarked
    val read = row.item.readTime != null
    var menu by remember { mutableStateOf(false) }
    val saveLabel = stringResource(if (saved) R.string.item_action_unsave else R.string.action_save)
    val readLabel = stringResource(if (read) R.string.item_action_mark_unread else R.string.item_action_mark_watched)
    val shareLabel = stringResource(R.string.share)
    val openLabel = stringResource(R.string.open_in_youtube_app)
    val deleteLabel = stringResource(R.string.action_delete_article)
    val selectLabel = stringResource(R.string.select_article)
    val more: @Composable () -> Unit = {
        Box {
            IconButton(onClick = { menu = true }) {
                Icon(Icons.Default.MoreVert, contentDescription = stringResource(R.string.more_options))
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                val close = { menu = false }
                MenuEntry(saveLabel, if (saved) Icons.Filled.Bookmark else Icons.Outlined.BookmarkBorder, close) { actions.onToggleSave(row) }
                MenuEntry(readLabel, markReadIcon(read), close) { actions.onToggleRead(row) }
                MenuEntry(shareLabel, Icons.Default.Share, close) { actions.onShare(row) }
                MenuEntry(openLabel, Icons.Default.OpenInBrowser, close) { actions.onOpenInYouTube(row) }
                MenuEntry(selectLabel, Icons.Outlined.CheckCircle, close) { selection.onToggle(row.item.id) }
                HorizontalDivider()
                MenuEntry(deleteLabel, Icons.Outlined.Delete, close, danger = true) { actions.onDelete(row) }
            }
        }
    }
    val check: @Composable (Modifier) -> Unit = { m ->
        // On a thumbnail it sits on a light disc so it shows on dark pictures too
        Box(m.padding(FeederTokens.Space.xs).background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f), CircleShape)) {
            Checkbox(checked = selected, onCheckedChange = { selection.onToggle(row.item.id) })
        }
    }
    val buttons: @Composable () -> Unit = {
        ReadButton(ItemKind.YOUTUBE, read) { actions.onToggleRead(row) }
        SaveButton(saved) { actions.onToggleSave(row) }
        more()
    }
    Box(modifier) {
        content(
            Modifier
                .then(if (selected) Modifier.background(MaterialTheme.colorScheme.secondaryContainer) else Modifier)
                .semantics {
                    this.selected = selected
                    customActions =
                        listOf(
                            CustomAccessibilityAction(saveLabel) {
                                actions.onToggleSave(row)
                                true
                            },
                            CustomAccessibilityAction(readLabel) {
                                actions.onToggleRead(row)
                                true
                            },
                            CustomAccessibilityAction(shareLabel) {
                                actions.onShare(row)
                                true
                            },
                            CustomAccessibilityAction(selectLabel) {
                                selection.onToggle(row.item.id)
                                true
                            },
                            CustomAccessibilityAction(deleteLabel) {
                                actions.onDelete(row)
                                true
                            },
                        )
                }.combinedClickable(
                    onClick = { if (selection.active) selection.onToggle(row.item.id) else onClick() },
                    onLongClick = { selection.onToggle(row.item.id) },
                ),
            TileSlots(check, buttons, more),
        )
    }
}

/** What a tile places: its check box, Mark watched + Save + ⋮, or ⋮ alone (Shorts). */
@Immutable
private class TileSlots(
    val check: @Composable (Modifier) -> Unit,
    val buttons: @Composable () -> Unit,
    val more: @Composable () -> Unit,
)

@Composable
private fun MenuEntry(
    label: String,
    icon: ImageVector,
    onClose: () -> Unit,
    danger: Boolean = false,
    action: () -> Unit,
) {
    val color = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
    DropdownMenuItem(
        text = { Text(label, color = if (danger) MaterialTheme.colorScheme.error else Color.Unspecified) },
        leadingIcon = { Icon(icon, contentDescription = null, tint = color) },
        onClick = {
            onClose()
            action()
        },
    )
}

@Composable
private fun EmptySubscriptions(onManage: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier.fillMaxSize().padding(FeederTokens.Space.xl),
    ) {
        Icon(Icons.Outlined.Subscriptions, contentDescription = null, modifier = Modifier.size(48.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            stringResource(R.string.youtube_empty_title),
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.padding(top = FeederTokens.Space.lg),
        )
        Text(
            stringResource(R.string.youtube_empty_text),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = FeederTokens.Space.sm, bottom = FeederTokens.Space.lg),
        )
        Button(onClick = onManage) { Text(stringResource(R.string.youtube_add_channels)) }
    }
}

/** Rows whose streams are fetched ahead, from the first one on screen. */
private const val PREFETCH_ROWS = 3

/** Scrolling settles this long before prefetching: no requests for rows flung past. */
private const val PREFETCH_SETTLE_MS = 600L
