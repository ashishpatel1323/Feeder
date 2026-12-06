package com.nononsenseapps.feeder.ui.compose.navigation

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material.icons.filled.RemoveCircle
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.ui.MainActivityViewModel
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode

/** Customize tab bar (from the More sheet, or Settings). */
data object BottomBarTabsDestination : NavigationDestination(
    path = "settings/bottombar",
    navArguments = emptyList(),
    deepLinks = emptyList(),
) {
    fun navigate(navController: NavController) {
        navController.navigate(path) { launchSingleTop = true }
    }

    @Composable
    override fun RegisterScreen(
        navController: NavController,
        backStackEntry: NavBackStackEntry,
        navDrawerListState: LazyListState,
        mainActivityViewModel: MainActivityViewModel,
    ) {
        BottomBarTabsScreen(onNavigateUp = { navController.popBackStack() })
    }
}

/**
 * Customize tab bar: a live preview of the bar, then "In tab bar" (up to four, minus moves a tab to
 * More, drag the handle or TalkBack's move up/down to reorder) and "In More menu" (plus adds a tab;
 * when the bar is full its last tab moves to More). Reset goes back to Home, Feeds, Library, Search.
 * Every change is saved at once.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BottomBarTabsScreen(
    onNavigateUp: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val bar = BottomBarTabs.tabs(context).collectAsState().value ?: BottomBarTabs.DEFAULT
    val more = BottomBarTabs.more(bar)

    fun save(tabs: List<MainTab>) = BottomBarTabs.set(context, tabs)

    var dragging by remember { mutableStateOf<MainTab?>(null) }
    var dragOffset by remember { mutableFloatStateOf(0f) }
    val listState = rememberLazyListState()
    val moveUp = stringResource(R.string.bottom_bar_move_up)
    val moveDown = stringResource(R.string.bottom_bar_move_down)
    val paper = LocalPaperMode.current

    fun move(
        tab: MainTab,
        by: Int,
    ) {
        val now = BottomBarTabs.tabs(context).value ?: return
        val i = now.indexOf(tab)
        val j = (i + by).coerceIn(0, now.lastIndex)
        if (i < 0 || i == j) return
        save(now.toMutableList().apply { add(j, removeAt(i)) })
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.customize_tab_bar)) },
                navigationIcon = {
                    IconButton(onClick = onNavigateUp) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.go_back))
                    }
                },
                actions = {
                    TextButton(onClick = { save(BottomBarTabs.DEFAULT) }, enabled = bar != BottomBarTabs.DEFAULT) {
                        Text(stringResource(R.string.reset))
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(state = listState, modifier = Modifier.padding(padding).fillMaxSize()) {
            item(key = "preview") {
                val names = (bar.map { stringResource(it.look().third) } + stringResource(R.string.tab_more)).joinToString(", ")
                val previewLabel = stringResource(R.string.tab_bar_preview, names)
                Surface(
                    shape = MaterialTheme.shapes.large,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier =
                        Modifier
                            .padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm)
                            .fillMaxWidth()
                            .clearAndSetSemantics { contentDescription = previewLabel },
                ) {
                    MainBottomBar(
                        current = bar.first(),
                        tabs = bar,
                        moreOpen = false,
                        onMore = {},
                        onSelect = {},
                        windowInsets = WindowInsets(0),
                    )
                }
            }
            item(key = "bar-head") {
                SectionHeader(
                    stringResource(R.string.in_tab_bar),
                    stringResource(R.string.in_tab_bar_count, bar.size, BottomBarTabs.MAX),
                )
            }
            itemsIndexed(bar, key = { _, t -> "bar-" + t.name }) { index, tab ->
                val (_, outlined, label) = tab.look()
                val name = stringResource(label)
                val isDragged = dragging == tab
                ListItem(
                    leadingContent = {
                        // The last tab stays: the bar is never only More
                        IconButton(onClick = { save(BottomBarTabs.remove(bar, tab)) }, enabled = bar.size > 1) {
                            Icon(
                                Icons.Filled.RemoveCircle,
                                contentDescription = stringResource(R.string.move_to_more, name),
                                tint = if (bar.size > 1) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.38f),
                            )
                        }
                    },
                    headlineContent = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(outlined, contentDescription = null)
                            Text(name, modifier = Modifier.padding(start = FeederTokens.Space.lg))
                        }
                    },
                    trailingContent = {
                        Icon(
                            Icons.Default.DragHandle,
                            contentDescription = stringResource(R.string.bottom_bar_reorder),
                            modifier =
                                Modifier
                                    .padding(FeederTokens.Space.sm)
                                    .pointerInput(tab) {
                                        detectDragGesturesAfterLongPress(
                                            onDragStart = {
                                                dragging = tab
                                                dragOffset = 0f
                                            },
                                            onDragEnd = {
                                                dragging = null
                                                dragOffset = 0f
                                            },
                                            onDragCancel = {
                                                dragging = null
                                                dragOffset = 0f
                                            },
                                            onDrag = { change, amount ->
                                                change.consume()
                                                dragOffset += amount.y
                                                val height =
                                                    listState.layoutInfo.visibleItemsInfo
                                                        .firstOrNull { it.key == "bar-" + tab.name }
                                                        ?.size
                                                        ?.toFloat() ?: return@detectDragGesturesAfterLongPress
                                                if (dragOffset > height / 2) {
                                                    move(tab, 1)
                                                    dragOffset -= height
                                                } else if (dragOffset < -height / 2) {
                                                    move(tab, -1)
                                                    dragOffset += height
                                                }
                                            },
                                        )
                                    },
                        )
                    },
                    colors =
                        if (isDragged && !paper) {
                            ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh)
                        } else {
                            ListItemDefaults.colors()
                        },
                    modifier =
                        Modifier
                            .graphicsLayer { translationY = if (isDragged) dragOffset else 0f }
                            .semantics {
                                customActions =
                                    listOfNotNull(
                                        if (index > 0) {
                                            CustomAccessibilityAction(moveUp) {
                                                move(tab, -1)
                                                true
                                            }
                                        } else {
                                            null
                                        },
                                        if (index < bar.lastIndex) {
                                            CustomAccessibilityAction(moveDown) {
                                                move(tab, 1)
                                                true
                                            }
                                        } else {
                                            null
                                        },
                                    )
                            },
                )
            }
            item(key = "more-head") {
                SectionHeader(stringResource(R.string.in_more_menu), null)
            }
            itemsIndexed(more, key = { _, t -> "more-" + t.name }) { _, tab ->
                val (_, outlined, label) = tab.look()
                val name = stringResource(label)
                ListItem(
                    leadingContent = {
                        IconButton(onClick = { save(BottomBarTabs.add(bar, tab)) }) {
                            Icon(
                                Icons.Filled.AddCircle,
                                contentDescription = stringResource(R.string.add_to_tab_bar, name),
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        }
                    },
                    headlineContent = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(outlined, contentDescription = null)
                            Text(name, modifier = Modifier.padding(start = FeederTokens.Space.lg))
                        }
                    },
                )
            }
            item(key = "help") {
                Text(
                    stringResource(R.string.customize_tab_bar_help, BottomBarTabs.MAX),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.lg),
                )
            }
        }
    }
}

@Composable
private fun SectionHeader(
    title: String,
    trailing: String?,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, top = FeederTokens.Space.lg, bottom = FeederTokens.Space.xs),
    ) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        if (trailing != null) {
            Text(trailing, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
