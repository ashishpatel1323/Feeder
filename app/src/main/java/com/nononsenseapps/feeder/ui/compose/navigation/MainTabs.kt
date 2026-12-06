package com.nononsenseapps.feeder.ui.compose.navigation

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.automirrored.outlined.QueueMusic
import androidx.compose.material.icons.filled.AutoStories
import androidx.compose.material.icons.filled.DynamicFeed
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Subscriptions
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.BorderColor
import androidx.compose.material.icons.filled.DownloadForOffline
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ViewAgenda
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.DynamicFeed
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Subscriptions
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.BorderColor
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarDefaults
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.db.room.ID_ALL_FEEDS
import com.nononsenseapps.feeder.db.room.ID_SAVED_ARTICLES
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The app's places: each can sit in the bottom bar or in the More sheet (Customize tab bar). There
 * is no Library: Saved, Highlights, Downloads and Settings are tabs of their own.
 */
enum class MainTab {
    /** Home shelves (redesign): the first tab */
    HOME,
    FEEDS,
    YOUTUBE,
    PLAYLISTS,

    /** Ebooks, Audiobooks, ZIM and Player, as subtabs of one destination */
    BOOKS,
    SAVED,
    HIGHLIGHTS,
    DOWNLOADS,
    HISTORY,

    /** Search everything (and browse), as a tab; from More it opens full screen */
    SEARCH,

    /** Settings, as a tab; from More it opens full screen */
    SETTINGS,
}

/** Bar tab names saved before Books existed: each of them is Books now. */
private val OLD_BOOK_TABS = setOf("EBOOKS", "AUDIOBOOKS", "ZIM")

/** Library (gone) was mostly Saved. */
private const val OLD_LIBRARY_TAB = "LIBRARY"

/**
 * Which tabs the bottom bar shows, in order (Customize tab bar). At most [MAX] tabs, at least one,
 * then always More: More opens a sheet with every tab left out, then Customize.
 */
object BottomBarTabs {
    private const val PREFS = "main_tabs"
    // v2: the redesign starts everyone on Home, Feeds, Library, Search once (Library is Saved now)
    private const val KEY = "bar_tabs_v2"

    /** At most this many tabs in the bar, not counting More. */
    const val MAX = 4
    val DEFAULT = listOf(MainTab.HOME, MainTab.FEEDS, MainTab.SAVED, MainTab.SEARCH)

    private val _tabs = MutableStateFlow<List<MainTab>?>(null)

    fun tabs(context: Context): StateFlow<List<MainTab>?> {
        if (_tabs.value == null) {
            val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            _tabs.value = parse(saved)
        }
        return _tabs.asStateFlow()
    }

    fun set(
        context: Context,
        tabs: List<MainTab>,
    ) {
        val clean = normalize(tabs)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString(KEY, clean.joinToString(",") { it.name }) }
        _tabs.value = clean
    }

    /** Saved order, without unknown names, at most [MAX] tabs (a fifth tab saved before More existed moves to More). */
    fun parse(saved: String?): List<MainTab> =
        if (saved.isNullOrBlank()) {
            DEFAULT
        } else {
            normalize(
                saved.split(',').mapNotNull { raw ->
                    val name = raw.trim()
                    when (name) {
                        in OLD_BOOK_TABS -> MainTab.BOOKS
                        OLD_LIBRARY_TAB -> MainTab.SAVED
                        else -> MainTab.entries.firstOrNull { it.name == name }
                    }
                },
            )
        }

    fun normalize(tabs: List<MainTab>): List<MainTab> {
        val distinct = tabs.distinct()
        if (distinct.isEmpty()) return DEFAULT
        return distinct.take(MAX)
    }

    /** The tabs in the More sheet: every tab not in [bar], in the usual order. */
    fun more(bar: List<MainTab>): List<MainTab> = MainTab.entries.filter { it !in bar }

    /**
     * Customize tab bar's plus: [tab] goes to the end of the bar. When the bar is full, its last tab
     * makes room and moves to More.
     */
    fun add(
        bar: List<MainTab>,
        tab: MainTab,
    ): List<MainTab> {
        if (tab in bar) return bar
        val room = if (bar.size >= MAX) bar.dropLast(1) else bar
        return room + tab
    }

    /** Customize tab bar's minus: [tab] moves to More. The last tab can't be removed. */
    fun remove(
        bar: List<MainTab>,
        tab: MainTab,
    ): List<MainTab> = if (bar.size <= 1) bar else bar - tab
}

/** The Feeds tab's views: Latest, By feed (the tiles) and Discover. */
enum class FeedsView { LATEST, BY_FEED, DISCOVER }

/**
 * Which tab a screen belongs to, or null for screens that show no bottom bar (reader, settings,
 * search...). A tab left out of [bar] lights up More (see [MainBottomBar]).
 */
fun NavBackStackEntry.mainTab(bar: List<MainTab> = BottomBarTabs.DEFAULT): MainTab? = mainTabOf(destination.route, arguments?.getLong("id"), bar)

/** [mainTab] for a route ([feedId] is the feed page's id argument). */
fun mainTabOf(
    route: String?,
    feedId: Long?,
    bar: List<MainTab>,
): MainTab? {
    return when (route) {
        HomeDestination.route -> MainTab.FEEDS
        FeedDestination.route ->
            if (feedId == ID_SAVED_ARTICLES) MainTab.SAVED else MainTab.FEEDS
        DiscoverDestination.route -> MainTab.FEEDS
        PlaylistsDestination.route -> MainTab.PLAYLISTS
        DownloadsDestination.route -> MainTab.DOWNLOADS
        HighlightsDestination.route -> MainTab.HIGHLIGHTS
        YouTubeDestination.route -> MainTab.YOUTUBE
        BooksDestination.route, MediaDestination.route -> MainTab.BOOKS
        HistoryDestination.route -> MainTab.HISTORY
        ShelvesDestination.route -> MainTab.HOME
        // Search is a full screen of its own unless it's a tab
        GlobalSearchDestination.route -> if (MainTab.SEARCH in bar) MainTab.SEARCH else null
        SettingsDestination.route -> if (MainTab.SETTINGS in bar) MainTab.SETTINGS else null
        else -> null
    }
}

/** Screens that show no mini player of their own, so the bottom bar shows it above the tabs. */
fun NavBackStackEntry.wantsSharedMiniPlayer(): Boolean =
    when (destination.route) {
        HomeDestination.route,
        DiscoverDestination.route,
        DownloadsDestination.route,
        HighlightsDestination.route,
        MediaDestination.route,
        YouTubeDestination.route,
        BooksDestination.route,
        HistoryDestination.route,
        ShelvesDestination.route,
        -> true
        else -> false
    }

/** The Feeds tab opens on the view used last: the tile grid (By feed, the default) or Latest. */
object FeedsViewPreference {
    private const val PREFS = "main_tabs"
    private const val KEY_LATEST = "feeds_view_latest"

    fun isLatest(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_LATEST, false)

    fun setLatest(
        context: Context,
        latest: Boolean,
    ) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putBoolean(KEY_LATEST, latest) }
}

private val latestRoute = "feed?id=$ID_ALL_FEEDS&tag="
private val savedRoute = "feed?id=$ID_SAVED_ARTICLES&tag="

/**
 * Switches the Feeds tab between Latest, By feed and Discover. Home stays under the other two, so
 * Back returns to the tiles. Discover isn't remembered as the tab's start view.
 */
fun NavController.showFeedsView(
    context: Context,
    view: FeedsView,
) {
    if (view == FeedsView.DISCOVER) {
        navigate(DiscoverDestination.route) {
            popUpTo(HomeDestination.route) { saveState = true }
            launchSingleTop = true
        }
        return
    }
    val latest = view == FeedsView.LATEST
    FeedsViewPreference.setLatest(context, latest)
    if (latest) {
        navigate(latestRoute) {
            popUpTo(HomeDestination.route) { saveState = true }
            launchSingleTop = true
        }
    } else if (!popBackStack(HomeDestination.route, inclusive = false, saveState = true)) {
        HomeDestination.navigate(this)
    }
}

/**
 * Opens [tab]. Playlists and Books keep where they were (scroll, open playlist);
 * the Feeds tab and tapping the current tab go back to that tab's first screen.
 */
fun NavController.openTab(
    context: Context,
    tab: MainTab,
    current: MainTab?,
    bar: List<MainTab> = BottomBarTabs.DEFAULT,
) {
    val now = if (dropOtherTabsScreens(bar)) currentBackStackEntry?.mainTab(bar) else current
    if (tab == MainTab.FEEDS) {
        showFeedsView(context, if (FeedsViewPreference.isLatest(context)) FeedsView.LATEST else FeedsView.BY_FEED)
        return
    }
    val root =
        when (tab) {
            MainTab.YOUTUBE -> YouTubeDestination.route
            MainTab.PLAYLISTS -> "playlists"
            MainTab.SAVED -> savedRoute
            MainTab.HIGHLIGHTS -> HighlightsDestination.route
            MainTab.DOWNLOADS -> DownloadsDestination.route
            MainTab.SETTINGS -> SettingsDestination.route
            MainTab.BOOKS -> BooksDestination.ROOT
            MainTab.HISTORY -> HistoryDestination.route
            MainTab.FEEDS -> HomeDestination.route
            MainTab.HOME -> ShelvesDestination.route
            MainTab.SEARCH -> GlobalSearchDestination.route
        }
    if (tab == now) {
        val rootRoute =
            when (tab) {
                MainTab.PLAYLISTS -> PlaylistsDestination.route
                MainTab.BOOKS -> BooksDestination.route
                else -> root
            }
        // The tab's root may have left the stack (Feeds pops to Home)
        if (popBackStack(rootRoute, inclusive = false)) return
    }
    navigate(root) {
        popUpTo(HomeDestination.route) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

/**
 * Where another tab's screens start in [tabs] (the tabs of the screens above Feeds' tiles, oldest
 * first), or -1 when they all belong to one tab. Screens with no tab (reader, settings) don't count.
 */
fun foreignScreensStart(tabs: List<MainTab?>): Int {
    val first = tabs.firstOrNull { it != null } ?: return -1
    return tabs.indexOfFirst { it != null && it != first }
}

/**
 * Closes screens of another tab that were opened on top of this tab's screens (Home > All books,
 * Home > a playlist). Switching tabs saves the whole stack under the tab's first screen, so they
 * came back with it: tapping Home showed Books or the playlist again instead of Home.
 * True when it closed any.
 */
private fun NavController.dropOtherTabsScreens(bar: List<MainTab>): Boolean {
    val stack = currentBackStack.value.filter { it.destination.route != null }
    val above = stack.drop(stack.indexOfLast { it.destination.route == HomeDestination.route } + 1)
    val at = foreignScreensStart(above.map { it.mainTab(bar) })
    if (at <= 0) return false
    repeat(above.size - at) { popBackStack() }
    return true
}

/**
 * The bottom bar: the picked tabs, then More. More opens the More sheet and reads Less while it is
 * open; it is also lit while a tab from the sheet is on screen.
 */
@Composable
fun MainBottomBar(
    current: MainTab?,
    onSelect: (MainTab) -> Unit,
    moreOpen: Boolean,
    onMore: () -> Unit,
    modifier: Modifier = Modifier,
    tabs: List<MainTab> = BottomBarTabs.DEFAULT,
    windowInsets: WindowInsets = NavigationBarDefaults.windowInsets,
) {
    NavigationBar(modifier, windowInsets = windowInsets) {
        tabs.forEach { tab ->
            val selected = tab == current && !moreOpen
            val (filled, outlined, label) = tab.look()
            NavigationBarItem(
                selected = selected,
                onClick = { onSelect(tab) },
                icon = { Icon(if (selected) filled else outlined, contentDescription = null) },
                label = { BarLabel(stringResource(label)) },
            )
        }
        val moreSelected = moreOpen || (current != null && current !in tabs)
        NavigationBarItem(
            selected = moreSelected,
            onClick = onMore,
            icon = {
                Icon(
                    if (moreOpen) Icons.Filled.ExpandMore else if (moreSelected) Icons.Filled.MoreHoriz else Icons.Outlined.MoreHoriz,
                    contentDescription = null,
                )
            },
            label = { BarLabel(stringResource(if (moreOpen) R.string.tab_less else R.string.tab_more)) },
        )
    }
}

/** A long label shrinks a little instead of wrapping. */
@Composable
internal fun BarLabel(text: String) {
    Text(
        text,
        maxLines = 1,
        softWrap = false,
        autoSize = TextAutoSize.StepBased(minFontSize = 9.sp, maxFontSize = MaterialTheme.typography.labelMedium.fontSize),
    )
}

internal fun MainTab.look(): Triple<ImageVector, ImageVector, Int> =
    when (this) {
        MainTab.HOME -> Triple(Icons.Filled.Home, Icons.Outlined.Home, R.string.tab_home)
        MainTab.SEARCH -> Triple(Icons.Filled.Search, Icons.Outlined.Search, R.string.tab_search)
        MainTab.FEEDS -> Triple(Icons.Filled.DynamicFeed, Icons.Outlined.DynamicFeed, R.string.tab_feeds)
        MainTab.PLAYLISTS -> Triple(Icons.AutoMirrored.Filled.QueueMusic, Icons.AutoMirrored.Outlined.QueueMusic, R.string.playlists)
        MainTab.YOUTUBE -> Triple(Icons.Filled.Subscriptions, Icons.Outlined.Subscriptions, R.string.tab_youtube)
        MainTab.BOOKS -> Triple(Icons.Filled.AutoStories, Icons.Outlined.AutoStories, R.string.tab_books)
        MainTab.SAVED -> Triple(Icons.Filled.Bookmark, Icons.Outlined.BookmarkBorder, R.string.tab_saved)
        MainTab.HIGHLIGHTS -> Triple(Icons.Filled.BorderColor, Icons.Outlined.BorderColor, R.string.highlights)
        MainTab.DOWNLOADS -> Triple(Icons.Filled.DownloadForOffline, Icons.Outlined.DownloadForOffline, R.string.downloads)
        MainTab.HISTORY -> Triple(Icons.Filled.History, Icons.Outlined.History, R.string.tab_history)
        MainTab.SETTINGS -> Triple(Icons.Filled.Settings, Icons.Outlined.Settings, R.string.action_settings)
    }

/** What the tab screens need from the app shell, so they don't each take these as parameters. */
@Stable
class MainNav(
    val openSearch: () -> Unit,
    val showFeedsView: (view: FeedsView) -> Unit,
) {
    /** Screens that cover everything (Flip, car mode) hide the bottom bar while they are shown. */
    var hiders by mutableIntStateOf(0)
}

val LocalMainNav = staticCompositionLocalOf { MainNav(openSearch = {}, showFeedsView = {}) }

/** Hides the bottom bar while this is in the composition. */
@Composable
fun HideMainBar() {
    val nav = LocalMainNav.current
    DisposableEffect(nav) {
        nav.hiders++
        onDispose { nav.hiders-- }
    }
}

/**
 * The top bar of every tab: one tap opens global search. [leading] replaces the search icon
 * (the Latest list puts its drawer button there); [actions] go at the end.
 */
@Composable
fun GlobalSearchTopBar(
    modifier: Modifier = Modifier,
    leading: (@Composable () -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val nav = LocalMainNav.current
    Surface(
        onClick = nav.openSearch,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier =
            modifier
                .windowInsetsPadding(WindowInsets.statusBars)
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .fillMaxWidth()
                .height(56.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 4.dp, end = 4.dp)) {
            if (leading != null) {
                leading()
            } else {
                Spacer(Modifier.width(12.dp))
                Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(24.dp))
                Spacer(Modifier.width(12.dp))
            }
            Text(
                stringResource(R.string.search_everything),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            actions()
        }
    }
}

/** Latest | By feed | Discover, under the Feeds tab's search bar (Discover has it on top). */
@Composable
fun FeedsViewSwitch(
    view: FeedsView,
    modifier: Modifier = Modifier,
) {
    val nav = LocalMainNav.current
    val options =
        listOf(
            Triple(FeedsView.LATEST, Icons.Default.ViewAgenda, R.string.feeds_view_latest),
            Triple(FeedsView.BY_FEED, Icons.Default.GridView, R.string.feeds_view_by_feed),
            Triple(FeedsView.DISCOVER, Icons.Default.Explore, R.string.discover),
        )
    Column(modifier.fillMaxWidth().padding(PaddingValues(start = 16.dp, end = 16.dp, bottom = 8.dp))) {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            options.forEachIndexed { k, (v, icon, label) ->
                SegmentedButton(
                    selected = view == v,
                    onClick = { if (view != v) nav.showFeedsView(v) },
                    shape = SegmentedButtonDefaults.itemShape(k, options.size),
                    icon = { SegmentedButtonDefaults.Icon(view == v) { Icon(icon, null, Modifier.size(18.dp)) } },
                    // Six tabs share the width: a long label (Audiobooks) shrinks a little instead of wrapping
                    label = {
                        Text(
                            stringResource(label),
                            maxLines = 1,
                            softWrap = false,
                            autoSize = TextAutoSize.StepBased(minFontSize = 9.sp, maxFontSize = MaterialTheme.typography.labelMedium.fontSize),
                        )
                    },
                )
            }
        }
    }
}
