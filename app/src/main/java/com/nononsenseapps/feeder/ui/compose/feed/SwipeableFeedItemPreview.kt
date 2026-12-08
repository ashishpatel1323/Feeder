package com.nononsenseapps.feeder.ui.compose.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.FeedListLayout
import com.nononsenseapps.feeder.archmodel.SwipeAsRead
import com.nononsenseapps.feeder.model.ListOgImages
import com.nononsenseapps.feeder.model.playlists.ItemKind
import com.nononsenseapps.feeder.model.playlists.itemSeconds
import com.nononsenseapps.feeder.ui.compose.components.safeSemantics
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListFilter
import com.nononsenseapps.feeder.ui.compose.feedarticle.onlyUnread
import com.nononsenseapps.feeder.ui.compose.item.ItemRow
import com.nononsenseapps.feeder.ui.compose.item.ItemRowActions
import com.nononsenseapps.feeder.ui.compose.item.ItemRowModel
import com.nononsenseapps.feeder.ui.compose.item.SwipeToReadOrSave
import com.nononsenseapps.feeder.ui.compose.item.ageText
import com.nononsenseapps.feeder.ui.compose.item.rememberItemPlayer
import com.nononsenseapps.feeder.ui.compose.item.rememberItemProgress
import com.nononsenseapps.feeder.ui.compose.theme.LocalDimens
import com.nononsenseapps.feeder.util.logDebug
import kotlinx.coroutines.launch
import org.kodein.di.compose.LocalDI
import org.kodein.di.direct
import org.kodein.di.instance

private const val LOG_TAG = "FEEDER_SWIPEITEM"

/**
 * OnSwipe takes a boolean parameter of the current read state of the item - so that it can be
 * called multiple times by several DisposableEffects.
 */
@Composable
fun SwipeableFeedItemPreview(
    onSwipe: (Boolean) -> Unit,
    filter: FeedListFilter,
    item: FeedListItem,
    showThumbnail: Boolean,
    swipeAsRead: SwipeAsRead,
    onMarkAboveAsRead: () -> Unit,
    onMarkBelowAsRead: () -> Unit,
    onToggleBookmark: () -> Unit,
    onShareItem: () -> Unit,
    onItemClick: () -> Unit,
    onOpenFeedItemInReader: () -> Unit,
    onOpenFeedItemInCustomTab: () -> Unit,
    onOpenFeedItemInBrowser: () -> Unit,
    modifier: Modifier = Modifier,
    swipeEnabled: Boolean = true,
    // Offered as a TalkBack action; deleting is otherwise in the selection bar and on the article screen
    onDelete: (() -> Unit)? = null,
    // Multi-select: "Select" on the row (or a long press) starts it, then taps add or remove articles
    selectionMode: Boolean = false,
    selected: Boolean = false,
    onToggleSelect: (() -> Unit)? = null,
    // How the list is laid out (View sheet); Column is the thumbnail row
    layout: FeedListLayout = FeedListLayout.COLUMN,
    // Read aloud (articles), from Expanded's button and the ⋮ sheet
    onListen: () -> Unit = onOpenFeedItemInReader,
    // Marks everything published before this article as read (⋮ sheet)
    onMarkOlderAsRead: () -> Unit = onMarkBelowAsRead,
    // The article open in the reader pane beside the list
    highlighted: Boolean = false,
) {
    val coroutineScope = rememberCoroutineScope()
    val addToPlaylist = com.nononsenseapps.feeder.ui.compose.playlists.LocalAddToPlaylist.current

    val toggleReadStatusLabel = stringResource(R.string.toggle_read_status)
    val openFeedItemInReaderLabel = stringResource(R.string.open_article_in_reader)
    val openFeedItemInCustomTabLabel = stringResource(R.string.open_article_in_custom_tab)
    val openFeedItemInBrowserLabel = stringResource(R.string.open_article_in_default_browser)
    val saveArticleLabel = stringResource(R.string.save_article)
    val unSaveArticleLabel = stringResource(R.string.unsave_article)
    val markAboveAsReadLabel = stringResource(R.string.mark_items_above_as_read)
    val markBelowAsReadLabel = stringResource(R.string.mark_items_below_as_read)
    val shareLabel = stringResource(R.string.share)
    val deleteLabel = stringResource(R.string.swipe_to_delete_article)

    val unreadLabel = stringResource(R.string.unread_adjective)
    val alreadyReadLabel = stringResource(R.string.read_adjective)
    val readStatusLabel = if (item.unread) unreadLabel else alreadyReadLabel

    val dimens = LocalDimens.current
    var showActions by rememberSaveable(item.id) { mutableStateOf(false) }
    val listenLabel = stringResource(R.string.row_listen)
    val markOlderLabel = stringResource(R.string.row_mark_older_read)
    val playlistLabel = stringResource(R.string.add_to_playlist_menu)

    SwipeToReadOrSave(
        read = !item.unread,
        saved = item.bookmarked,
        kind = item.kind,
        swipeAsRead = swipeAsRead,
        onToggleRead = {
            logDebug(LOG_TAG, "onSwipe ${item.unread}")
            onSwipe(item.unread)
        },
        onToggleSave = {
            logDebug(LOG_TAG, "onSave ${item.id}")
            onToggleBookmark()
        },
        resetKey = filter,
        staysAfterRead = !filter.onlyUnread,
        enabled = swipeEnabled && !selectionMode,
        modifier =
            modifier
                .then(if (layout == FeedListLayout.CARD) Modifier else Modifier.width(dimens.maxContentWidth))
                .combinedClickable(
                    // Long press starts multi-select (bulk actions and Delete are in the selection bar)
                    onLongClick = onToggleSelect,
                    onClick = {
                        if (selectionMode && onToggleSelect != null) {
                            onToggleSelect()
                        } else {
                            onItemClick()
                        }
                    },
                ).safeSemantics {
                    stateDescription = readStatusLabel
                    customActions =
                        listOf(
                            CustomAccessibilityAction(toggleReadStatusLabel) {
                                coroutineScope.launch {
                                    onSwipe(item.unread)
                                }
                                true
                            },
                            CustomAccessibilityAction(openFeedItemInReaderLabel) {
                                onOpenFeedItemInReader()
                                true
                            },
                            CustomAccessibilityAction(openFeedItemInCustomTabLabel) {
                                onOpenFeedItemInCustomTab()
                                true
                            },
                            CustomAccessibilityAction(openFeedItemInBrowserLabel) {
                                onOpenFeedItemInBrowser()
                                true
                            },
                            CustomAccessibilityAction(
                                when (item.bookmarked) {
                                    true -> unSaveArticleLabel
                                    false -> saveArticleLabel
                                },
                            ) {
                                onToggleBookmark()
                                true
                            },
                            CustomAccessibilityAction(markAboveAsReadLabel) {
                                onMarkAboveAsRead()
                                true
                            },
                            CustomAccessibilityAction(markBelowAsReadLabel) {
                                onMarkBelowAsRead()
                                true
                            },
                            CustomAccessibilityAction(shareLabel) {
                                onShareItem()
                                true
                            },
                            CustomAccessibilityAction(markOlderLabel) {
                                onMarkOlderAsRead()
                                true
                            },
                        ) +
                        listOfNotNull(
                            CustomAccessibilityAction(listenLabel) {
                                onListen()
                                true
                            }.takeIf { item.kind == ItemKind.ARTICLE },
                            addToPlaylist?.let { add ->
                                CustomAccessibilityAction(playlistLabel) {
                                    add(item.id, item.title)
                                    true
                                }
                            },
                        ) +
                        listOfNotNull(
                            onDelete?.let { delete ->
                                CustomAccessibilityAction(deleteLabel) {
                                    delete()
                                    true
                                }
                            },
                        )
                },
        overlay = {
            if (selected) {
                Box(
                    contentAlignment = Alignment.TopEnd,
                    modifier =
                        Modifier
                            .matchParentSize()
                            .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.16f))
                            .border(2.dp, MaterialTheme.colorScheme.primary, MaterialTheme.shapes.medium)
                            .padding(8.dp),
                ) {
                    Icon(
                        Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
            }
        },
    ) { swipeRowModifier, onContentLayout ->
        val rowModifier =
            if (highlighted) swipeRowModifier.background(MaterialTheme.colorScheme.secondaryContainer) else swipeRowModifier
        val progress = rememberItemProgress(item.id, item.videoKey)
        val kind = item.kind
        // No picture in the feed: picture layouts ask for the page's og:image once the row is shown
        if (showThumbnail && layout != FeedListLayout.LIST && item.image == null && kind == ItemKind.ARTICLE) {
            val di = LocalDI.current
            LaunchedEffect(item.id) {
                di.direct.instance<ListOgImages>().request(item.id, item.link)
            }
        }
        val itemPlayer = rememberItemPlayer()
        val playingHere = itemPlayer.isPlaying(item.id)
        val model =
            ItemRowModel(
                id = item.id,
                title = item.title.ifBlank { item.snippet },
                feedTitle = item.feedTitle,
                age = remember(item.rawPubDate) { ageText(item.rawPubDate?.toInstant()?.toEpochMilli()) }.ifBlank { item.pubDate },
                kind = kind,
                lengthSeconds =
                    itemSeconds(
                        kind = kind,
                        wordCount = item.wordCount,
                        enclosureDuration = item.enclosureDuration,
                        positionLength = progress?.lengthSeconds,
                    ),
                read = !item.unread,
                saved = item.bookmarked,
                image = if (showThumbnail) item.image?.url else null,
                progress = progress,
            )
        val onPrimary = {
            when {
                selectionMode && onToggleSelect != null -> onToggleSelect()
                kind == ItemKind.PODCAST && item.enclosureLink != null ->
                    itemPlayer.togglePodcast(item.id, item.enclosureLink, progress)
                else -> onOpenFeedItemInReader()
            }
        }
        val pauseLabel = if (playingHere) stringResource(R.string.item_action_pause) else null
        val pauseIcon = if (playingHere) Icons.Default.Pause else null
        val buttons =
            FeedRowButtons(
                onPrimary = onPrimary,
                onListen = { if (selectionMode && onToggleSelect != null) onToggleSelect() else onListen() },
                onToggleSave = { if (selectionMode && onToggleSelect != null) onToggleSelect() else onToggleBookmark() },
                onToggleRead = { if (selectionMode && onToggleSelect != null) onToggleSelect() else onSwipe(item.unread) },
                onMore = { if (selectionMode && onToggleSelect != null) onToggleSelect() else showActions = true },
                primaryLabel = pauseLabel,
                primaryIcon = pauseIcon,
            )
        // The row open in the reader pane: its text takes the highlight's own colours (in Paper the
        // highlight is black, so the text turns white)
        val colors = MaterialTheme.colorScheme
        val rowColors =
            if (highlighted) {
                colors.copy(
                    surface = colors.secondaryContainer,
                    onSurface = colors.onSecondaryContainer,
                    onSurfaceVariant = colors.onSecondaryContainer,
                )
            } else {
                colors
            }
        MaterialTheme(colorScheme = rowColors) {
            when (layout) {
                FeedListLayout.LIST -> FeedListRow(model, buttons, modifier = rowModifier, onContentLayout = onContentLayout)
                FeedListLayout.EXPANDED -> FeedExpandedCard(model, item.snippet, buttons, modifier = rowModifier, onContentLayout = onContentLayout)
                FeedListLayout.MAGAZINE -> FeedMagazineRow(model, item.snippet, buttons, modifier = rowModifier, onContentLayout = onContentLayout)
                FeedListLayout.CARD -> FeedGridCard(model, buttons, modifier = rowModifier, onContentLayout = onContentLayout)
                FeedListLayout.COLUMN ->
                    ItemRow(
                        model = model,
                        actions =
                            ItemRowActions(
                                onPrimary = onPrimary,
                                onToggleSave = onToggleBookmark,
                                onPlaylist = addToPlaylist?.let { add -> { add(item.id, item.title) } },
                                onToggleRead = { onSwipe(item.unread) },
                                onDelete = onDelete,
                            ),
                        primaryLabel = pauseLabel,
                        primaryIcon = pauseIcon,
                        onContentLayout = onContentLayout,
                        // Mark read and Save, as on every other layout
                        trailing = {
                            ReadButton(model.kind, model.read, buttons.onToggleRead)
                            SaveButton(model.saved, buttons.onToggleSave)
                        },
                        // The parent above offers them (with Share, Read above/below…)
                        accessibilityActions = false,
                        modifier = rowModifier,
                    )
            }
        }
        if (showActions) {
            FeedRowActionsSheet(
                model = model,
                onDismiss = { showActions = false },
                onPrimary = onPrimary,
                onListen = onListen,
                onToggleSave = onToggleBookmark,
                onToggleRead = { onSwipe(item.unread) },
                onMarkOlderAsRead = onMarkOlderAsRead,
                onAddToPlaylist = addToPlaylist?.let { add -> { add(item.id, item.title) } },
                onOpenOriginal = onOpenFeedItemInBrowser,
                onShare = onShareItem,
                onDelete = onDelete,
                primaryLabel = pauseLabel,
            )
        }
    }
}
