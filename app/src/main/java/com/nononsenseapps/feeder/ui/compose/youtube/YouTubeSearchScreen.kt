package com.nononsenseapps.feeder.ui.compose.youtube

import com.nononsenseapps.feeder.util.pushRecentShortcut
import com.nononsenseapps.feeder.util.HomeShortcut
import com.nononsenseapps.feeder.util.AddToHomeScreenMenuItem
import androidx.compose.ui.platform.LocalContext
import androidx.compose.material3.DropdownMenu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.youtube.RelatedVideo
import com.nononsenseapps.feeder.model.youtube.SearchChannel
import com.nononsenseapps.feeder.model.youtube.SearchFilter
import com.nononsenseapps.feeder.model.youtube.SearchItem
import com.nononsenseapps.feeder.model.youtube.YouTubeStreams
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import kotlinx.coroutines.flow.distinctUntilChanged
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance

/**
 * Search all of YouTube, like Flow and NewPipe: a search field, All / Videos / Channels, then the
 * results in YouTube's order (Shorts and other shelves left out). A video plays in the YouTube
 * tab's own player; a channel opens its page, and Subscribe adds its feed, as everywhere else.
 */
@Composable
fun YouTubeSearchScreen(
    viewModel: YouTubeSearchViewModel,
    subscriptions: YouTubeViewModel,
    onBack: () -> Unit,
    onOpenVideo: (videoId: String) -> Unit,
    onOpenChannel: (channelId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsState()
    val subs by subscriptions.viewState.collectAsState()
    val streams: YouTubeStreams by LocalDI.current.instance()
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(subscriptions) { subscriptions.messages.collect { snackbar.showSnackbar(it) } }
    var text by rememberSaveable { mutableStateOf(state.query) }
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    // A new search starts with the keyboard up
    LaunchedEffect(Unit) { if (state.query.isEmpty()) focus.requestFocus() }
    val listState = rememberLazyListState()
    LoadMoreAtEnd(listState, state.items.size, viewModel::loadMore)
    val submit: (String) -> Unit = { q ->
        text = q
        focusManager.clearFocus()
        viewModel.search(q)
    }

    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .windowInsetsPadding(WindowInsets.statusBars)
                        .padding(horizontal = FeederTokens.Space.xs, vertical = FeederTokens.Space.sm),
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.go_back))
                }
                TextField(
                    value = text,
                    onValueChange = { text = it },
                    placeholder = { Text(stringResource(R.string.youtube_search_hint)) },
                    singleLine = true,
                    shape = CircleShape,
                    colors =
                        TextFieldDefaults.colors(
                            focusedIndicatorColor = Color.Transparent,
                            unfocusedIndicatorColor = Color.Transparent,
                        ),
                    trailingIcon = {
                        if (text.isNotEmpty()) {
                            IconButton(onClick = {
                                text = ""
                                focus.requestFocus()
                            }) {
                                Icon(Icons.Default.Close, contentDescription = stringResource(R.string.youtube_clear))
                            }
                        }
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { submit(text) }),
                    modifier =
                        Modifier
                            .weight(1f)
                            .padding(end = FeederTokens.Space.sm)
                            .focusRequester(focus),
                )
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = FeederTokens.Space.lg),
            ) {
                SearchFilter.entries.forEach { f ->
                    FilterChip(
                        selected = state.filter == f,
                        onClick = { viewModel.setFilter(f) },
                        label = { Text(stringResource(f.label)) },
                    )
                }
            }
            when {
                state.query.isEmpty() || (text != state.query && state.items.isEmpty() && !state.loading) ->
                    RecentSearches(state.recent, onPick = submit, onForget = viewModel::forget)
                state.failed -> Failed(onRetry = { viewModel.search(state.query) })
                !state.loading && state.items.isEmpty() -> Message(stringResource(R.string.youtube_no_results))
                else ->
                    LazyColumn(
                        state = listState,
                        contentPadding = PaddingValues(bottom = FeederTokens.Space.lg),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        items(state.items, key = { it.key }) { item ->
                            when (item) {
                                is SearchItem.Video ->
                                    SearchVideoRow(
                                        video = item.video,
                                        onClick = {
                                            streams.prefetch(listOf(item.video.videoId))
                                            onOpenVideo(item.video.videoId)
                                        },
                                        onOpenChannel = item.video.channelId?.let { id -> { onOpenChannel(id) } },
                                    )
                                is SearchItem.Channel ->
                                    SearchChannelRow(
                                        channel = item.channel,
                                        feedId = subs.feedIdForChannel(item.channel.channelId),
                                        onClick = { onOpenChannel(item.channel.channelId) },
                                        subscriptions = subscriptions,
                                    )
                            }
                        }
                        if (state.loading) item(key = "loading") { Loading() }
                    }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }
}

/**
 * A channel's page: banner, picture, name, @handle, subscribers and Subscribe, then its newest
 * videos (more load as the list is scrolled). A video plays in the YouTube tab's player.
 */
@Composable
fun YouTubeChannelScreen(
    channelId: String,
    viewModel: YouTubeChannelViewModel,
    subscriptions: YouTubeViewModel,
    onBack: () -> Unit,
    onOpenVideo: (videoId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    LaunchedEffect(channelId) { viewModel.load(channelId) }
    val state by viewModel.state.collectAsState()
    val subs by subscriptions.viewState.collectAsState()
    val streams: YouTubeStreams by LocalDI.current.instance()
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(subscriptions) { subscriptions.messages.collect { snackbar.showSnackbar(it) } }
    val listState = rememberLazyListState()
    LoadMoreAtEnd(listState, state.videos.size, viewModel::loadMore)
    val page = state.page
    // Listed under "recently opened" on the Feeder icon's long-press menu
    val context = LocalContext.current
    LaunchedEffect(page?.title) {
        if (page != null) context.pushRecentShortcut(HomeShortcut.channel(channelId, page.title, page.avatar))
    }

    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .windowInsetsPadding(WindowInsets.statusBars)
                        .padding(horizontal = FeederTokens.Space.xs, vertical = FeederTokens.Space.xs),
            ) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.go_back))
                }
                Text(
                    page?.title ?: "",
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (page != null) {
                    var menu by remember { mutableStateOf(false) }
                    Box {
                        IconButton(onClick = { menu = true }) {
                            Icon(Icons.Default.MoreVert, contentDescription = stringResource(R.string.more_options))
                        }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            AddToHomeScreenMenuItem(
                                shortcut = { HomeShortcut.channel(channelId, page.title, page.avatar) },
                                onDismissMenu = { menu = false },
                            )
                        }
                    }
                }
            }
            when {
                state.failed -> Failed(onRetry = { viewModel.load(channelId) })
                page == null -> Loading()
                else ->
                    LazyColumn(
                        state = listState,
                        contentPadding = PaddingValues(bottom = FeederTokens.Space.lg),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        item(key = "header") {
                            Column(Modifier.padding(bottom = FeederTokens.Space.sm)) {
                                if (page.banner != null) {
                                    AsyncImage(
                                        model = page.banner,
                                        contentDescription = null,
                                        contentScale = ContentScale.Crop,
                                        modifier =
                                            Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = FeederTokens.Space.lg)
                                                .aspectRatio(6.2f)
                                                .clipToRounded(),
                                    )
                                }
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.lg),
                                    modifier = Modifier.padding(FeederTokens.Space.lg),
                                ) {
                                    ChannelAvatar(page.title, page.avatar, 72.dp)
                                    Column(Modifier.weight(1f)) {
                                        Text(page.title, style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        val line = listOfNotNull(page.handle, page.subscribersText, page.videosText).joinToString(" · ")
                                        if (line.isNotEmpty()) {
                                            Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                }
                                if (!page.description.isNullOrBlank()) {
                                    var expanded by rememberSaveable { mutableStateOf(false) }
                                    Text(
                                        page.description,
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = if (expanded) Int.MAX_VALUE else 2,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier =
                                            Modifier
                                                .fillMaxWidth()
                                                .clickable { expanded = !expanded }
                                                .padding(horizontal = FeederTokens.Space.lg),
                                    )
                                }
                                Box(Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.md)) {
                                    SubscribeButton(
                                        name = page.title,
                                        feedId = subs.feedIdForChannel(page.channelId),
                                        onUnsubscribe = subscriptions::unsubscribe,
                                        onSubscribe = { subscriptions.addChannel(page.channelId) },
                                        statsFor = subscriptions::statsFor,
                                    )
                                }
                                Text(
                                    stringResource(R.string.youtube_filter_videos),
                                    style = MaterialTheme.typography.titleMedium,
                                    modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.xs),
                                )
                            }
                        }
                        items(state.videos, key = { it.videoId }) { video ->
                            SearchVideoRow(
                                video = video,
                                showChannel = false,
                                onClick = {
                                    streams.prefetch(listOf(video.videoId))
                                    onOpenVideo(video.videoId)
                                },
                                onOpenChannel = null,
                            )
                        }
                        if (state.loading) item(key = "loading") { Loading() }
                    }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }
}

/** A video result: thumbnail with its length, then title, channel, views and age. */
@Composable
private fun SearchVideoRow(
    video: RelatedVideo,
    onClick: () -> Unit,
    onOpenChannel: (() -> Unit)?,
    showChannel: Boolean = true,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
        modifier =
            Modifier
                .fillMaxWidth()
                .clickable(onClick = onClick)
                .padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
    ) {
        VideoThumbnail(
            url = video.thumbnail ?: youtubeThumbnail(video.videoId),
            badge = video.durationText.ifBlank { null },
            progress = 0f,
            modifier = Modifier.width(168.dp).aspectRatio(16f / 9f),
        )
        Column(Modifier.weight(1f)) {
            Text(video.title, style = MaterialTheme.typography.titleSmall, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (showChannel && video.channel.isNotBlank()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier =
                        Modifier
                            .padding(top = 4.dp)
                            .then(if (onOpenChannel != null) Modifier.clickable(onClick = onOpenChannel) else Modifier),
                ) {
                    ChannelAvatar(video.channel, video.channelAvatar, 20.dp)
                    Text(
                        video.channel,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            val meta = listOf(video.viewsText, video.ageText).filter { it.isNotBlank() }.joinToString(" · ")
            if (meta.isNotEmpty()) {
                Text(
                    meta,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

/** A channel result: picture, name, @handle and subscribers, and Subscribe. */
@Composable
private fun SearchChannelRow(
    channel: SearchChannel,
    feedId: Long?,
    onClick: () -> Unit,
    subscriptions: YouTubeViewModel,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
        modifier =
            Modifier
                .fillMaxWidth()
                .clickable(onClick = onClick)
                .padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.md),
    ) {
        // Lined up with the video thumbnails' middle
        Box(Modifier.widthIn(min = 168.dp), contentAlignment = Alignment.Center) {
            ChannelAvatar(channel.title, channel.avatar, 72.dp)
        }
        Column(Modifier.weight(1f)) {
            Text(channel.title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            listOfNotNull(channel.handle, channel.subscribersText).forEach {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
            Box(Modifier.padding(top = FeederTokens.Space.xs)) {
                SubscribeButton(
                    name = channel.title,
                    feedId = feedId,
                    onUnsubscribe = subscriptions::unsubscribe,
                    onSubscribe = { subscriptions.addChannel(channel.channelId) },
                    statsFor = subscriptions::statsFor,
                    compact = true,
                )
            }
        }
    }
}

@Composable
private fun RecentSearches(
    recent: List<String>,
    onPick: (String) -> Unit,
    onForget: (String) -> Unit,
) {
    if (recent.isEmpty()) {
        Message(stringResource(R.string.youtube_search_empty), icon = true)
        return
    }
    LazyColumn(Modifier.fillMaxSize()) {
        item {
            Text(
                stringResource(R.string.youtube_recent_searches),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.md),
            )
        }
        items(recent, key = { it }) { q ->
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .clickable { onPick(q) }
                        .padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs),
            ) {
                Icon(Icons.Outlined.History, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(q, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = FeederTokens.Space.lg))
                IconButton(onClick = { onForget(q) }) {
                    Icon(Icons.Default.Close, contentDescription = stringResource(R.string.youtube_forget_search, q), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun LoadMoreAtEnd(
    listState: LazyListState,
    count: Int,
    loadMore: () -> Unit,
) {
    LaunchedEffect(listState, count) {
        snapshotFlow {
            listState.layoutInfo.visibleItemsInfo
                .lastOrNull()
                ?.index ?: 0
        }.distinctUntilChanged()
            .collect { last -> if (count > 0 && last >= count - 5) loadMore() }
    }
}

@Composable
private fun Loading() {
    Box(Modifier.fillMaxWidth().padding(FeederTokens.Space.xl), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

@Composable
private fun Failed(onRetry: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.fillMaxWidth().padding(FeederTokens.Space.xl),
    ) {
        Text(stringResource(R.string.youtube_search_failed), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = onRetry) { Text(stringResource(R.string.youtube_try_again)) }
    }
}

@Composable
private fun Message(
    text: String,
    icon: Boolean = false,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.fillMaxWidth().padding(FeederTokens.Space.xl),
    ) {
        if (icon) {
            Icon(
                Icons.Outlined.Search,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(48.dp).padding(bottom = FeederTokens.Space.sm),
            )
        }
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun Modifier.clipToRounded(): Modifier = clip(androidx.compose.foundation.shape.RoundedCornerShape(FeederTokens.Radius.md))

private val SearchFilter.label: Int
    get() =
        when (this) {
            SearchFilter.ALL -> R.string.youtube_filter_all
            SearchFilter.VIDEOS -> R.string.youtube_filter_videos
            SearchFilter.CHANNELS -> R.string.youtube_filter_channels
        }
