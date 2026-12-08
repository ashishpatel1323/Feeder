package com.nononsenseapps.feeder.ui.compose.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Headphones
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.OLDER_THAN_DAYS
import com.nononsenseapps.feeder.model.playlists.ItemKind
import com.nononsenseapps.feeder.model.playlists.lengthText
import com.nononsenseapps.feeder.ui.compose.components.safeSemantics
import com.nononsenseapps.feeder.ui.compose.item.DeleteIcon
import com.nononsenseapps.feeder.ui.compose.item.ItemRowModel
import com.nononsenseapps.feeder.ui.compose.item.PlaylistIcon
import com.nononsenseapps.feeder.ui.compose.item.displayName
import com.nononsenseapps.feeder.ui.compose.item.icon
import com.nononsenseapps.feeder.ui.compose.item.label
import com.nononsenseapps.feeder.ui.compose.item.markReadIcon
import com.nononsenseapps.feeder.ui.compose.item.markReadLabel
import com.nononsenseapps.feeder.ui.compose.item.percentPlayedLabel
import com.nononsenseapps.feeder.ui.compose.item.primaryLabel
import com.nononsenseapps.feeder.ui.compose.item.saveIcon
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

/**
 * What a row in the List, Expanded, Card and Magazine layouts can do from its own buttons. The
 * rest (Share, Delete…) is in the ⋮ sheet ([onMore]), the swipes and TalkBack actions.
 */
@Immutable
class FeedRowButtons(
    // Play/Resume/Watch for episodes and videos, Read for articles
    val onPrimary: () -> Unit,
    // Read aloud, for articles (Expanded's main button)
    val onListen: () -> Unit,
    val onToggleSave: () -> Unit,
    val onToggleRead: () -> Unit,
    val onMore: () -> Unit,
    // "Pause" while this one plays
    val primaryLabel: String? = null,
    val primaryIcon: ImageVector? = null,
)

/** Feed · type · age · length (or "42% played"), one line. */
@Composable
private fun metaText(
    model: ItemRowModel,
    withKind: Boolean = true,
): String {
    val length = lengthText(model.kind, model.lengthSeconds, model.progress)
    return listOfNotNull(
        model.feedTitle.ifBlank { null },
        model.kind.displayName().takeIf { withKind },
        percentPlayedLabel(model.kind, model.progress, model.lengthSeconds),
        model.age.ifBlank { null },
        length?.label(),
    ).joinToString(" · ")
}

@Composable
private fun RowTitle(
    model: ItemRowModel,
    maxLines: Int,
    style: androidx.compose.ui.text.TextStyle = MaterialTheme.typography.titleMedium,
) {
    Text(
        text = model.title.ifBlank { stringResource(R.string.item_untitled) },
        style = style,
        fontWeight = if (model.read) FontWeight.Normal else FontWeight.Medium,
        color = if (model.read) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
private fun Meta(
    text: String,
    modifier: Modifier = Modifier,
) {
    if (text.isNotEmpty()) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = modifier,
        )
    }
}

@Composable
private fun Snippet(
    text: String,
    maxLines: Int,
) {
    if (text.isNotBlank()) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * The quick Mark read button, beside Save: an outlined check, a filled green check once read
 * (tapping it again marks it unread).
 */
@Composable
internal fun ReadButton(
    kind: ItemKind,
    read: Boolean,
    onClick: () -> Unit,
) {
    val label = markReadLabel(kind, read)
    PlainTooltipBox(tooltip = { Text(label) }) {
        IconButton(onClick = onClick) {
            Icon(
                if (read) Icons.Filled.CheckCircle else Icons.Outlined.CheckCircle,
                contentDescription = label,
                tint = if (read) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** The quick Save button: an outlined bookmark, filled once saved. */
@Composable
internal fun SaveButton(
    saved: Boolean,
    onClick: () -> Unit,
) {
    val label = stringResource(if (saved) R.string.row_unsave else R.string.row_save)
    PlainTooltipBox(tooltip = { Text(label) }) {
        IconButton(onClick = onClick) {
            Icon(
                saveIcon(saved),
                contentDescription = label,
                tint = if (saved) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun MoreButton(
    title: String,
    onClick: () -> Unit,
) {
    val label = stringResource(R.string.row_more_actions, title)
    IconButton(onClick = onClick) {
        Icon(Icons.Default.MoreVert, contentDescription = label, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The round tonal Play/Resume/Watch button of episodes and videos. Articles have none. */
@Composable
private fun PlayButton(
    model: ItemRowModel,
    buttons: FeedRowButtons,
) {
    if (model.kind == ItemKind.ARTICLE) return
    val label = buttons.primaryLabel ?: primaryLabel(model.kind, model.progress)
    PlainTooltipBox(tooltip = { Text(label) }) {
        FilledTonalIconButton(onClick = buttons.onPrimary, shape = CircleShape, modifier = Modifier.size(40.dp)) {
            Icon(buttons.primaryIcon ?: Icons.Default.PlayArrow, contentDescription = label)
        }
    }
}

@Composable
private fun Thumb(
    model: ItemRowModel,
    modifier: Modifier = Modifier,
    iconSize: androidx.compose.ui.unit.Dp = 28.dp,
) {
    Box(modifier = modifier.background(MaterialTheme.colorScheme.surfaceVariant)) {
        Icon(
            model.kind.icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.align(Alignment.Center).size(iconSize),
        )
        if (model.image != null) {
            AsyncImage(model = model.image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
    }
}

/** Reports where the swipeable part (image and text) is, so the buttons keep their taps. */
private fun Modifier.swipeArea(onContentLayout: ((Int, Int, Int, Int) -> Unit)?): Modifier =
    if (onContentLayout == null) {
        this
    } else {
        onGloballyPositioned {
            val p = it.positionInParent()
            onContentLayout(p.x.toInt(), p.y.toInt(), it.size.width, it.size.height)
        }
    }

/**
 * List layout: dense rows. Unread dot, one meta line (feed · type · age), a two-line title, Play
 * for episodes and videos, the quick Save button and ⋮.
 */
@Composable
fun FeedListRow(
    model: ItemRowModel,
    buttons: FeedRowButtons,
    modifier: Modifier = Modifier,
    onContentLayout: ((Int, Int, Int, Int) -> Unit)? = null,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            modifier
                .fillMaxWidth()
                .padding(start = FeederTokens.Space.md, end = FeederTokens.Space.xs, top = FeederTokens.Space.sm, bottom = FeederTokens.Space.sm),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
            modifier = Modifier.weight(1f).swipeArea(onContentLayout),
        ) {
            // Unread dot; read rows keep the space so titles line up
            Box(
                modifier =
                    Modifier
                        .size(8.dp)
                        .then(
                            if (model.read) {
                                Modifier
                            } else {
                                Modifier.background(MaterialTheme.colorScheme.primary, CircleShape)
                            },
                        ),
            )
            Column(verticalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.weight(1f)) {
                Meta(metaText(model))
                RowTitle(model, maxLines = 2)
            }
        }
        PlayButton(model, buttons)
        ReadButton(model.kind, model.read, buttons.onToggleRead)
        SaveButton(model.saved, buttons.onToggleSave)
        MoreButton(model.title, buttons.onMore)
    }
}

/**
 * Expanded layout: a card with the image, meta line, title and opening text, then a Listen (or
 * Play/Watch) button, Save and ⋮.
 */
@Composable
fun FeedExpandedCard(
    model: ItemRowModel,
    snippet: String,
    buttons: FeedRowButtons,
    modifier: Modifier = Modifier,
    onContentLayout: ((Int, Int, Int, Int) -> Unit)? = null,
) {
    Box(modifier = modifier.fillMaxWidth().padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm)) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(FeederTokens.Radius.md))
                    .background(MaterialTheme.colorScheme.surfaceContainerLow)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(FeederTokens.Radius.md)),
        ) {
            Column(modifier = Modifier.fillMaxWidth().swipeArea(onContentLayout)) {
                if (model.image != null) {
                    Thumb(model, modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f))
                }
                Column(
                    verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.xs),
                    modifier = Modifier.padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, top = FeederTokens.Space.md),
                ) {
                    Meta(metaText(model))
                    RowTitle(model, maxLines = 3, style = MaterialTheme.typography.titleLarge)
                    Snippet(snippet, maxLines = 3)
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth().padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs, top = FeederTokens.Space.sm, bottom = FeederTokens.Space.sm),
            ) {
                val article = model.kind == ItemKind.ARTICLE
                val label = if (article) stringResource(R.string.row_listen) else buttons.primaryLabel ?: primaryLabel(model.kind, model.progress)
                FilledTonalButton(onClick = if (article) buttons.onListen else buttons.onPrimary) {
                    Icon(
                        if (article) Icons.Outlined.Headphones else buttons.primaryIcon ?: Icons.Default.PlayArrow,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(FeederTokens.Space.sm))
                    Text(label)
                }
                Spacer(Modifier.weight(1f))
                ReadButton(model.kind, model.read, buttons.onToggleRead)
                SaveButton(model.saved, buttons.onToggleSave)
                MoreButton(model.title, buttons.onMore)
            }
        }
    }
}

/**
 * Magazine layout: title and opening text with the image on the right, then the meta line, Play
 * for episodes and videos, Save and ⋮.
 */
@Composable
fun FeedMagazineRow(
    model: ItemRowModel,
    snippet: String,
    buttons: FeedRowButtons,
    modifier: Modifier = Modifier,
    onContentLayout: ((Int, Int, Int, Int) -> Unit)? = null,
) {
    Column(
        modifier =
            modifier
                .fillMaxWidth()
                .padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs, top = FeederTokens.Space.md, bottom = FeederTokens.Space.xs),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
            modifier = Modifier.fillMaxWidth().padding(end = FeederTokens.Space.md).swipeArea(onContentLayout),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.xs), modifier = Modifier.weight(1f)) {
                RowTitle(model, maxLines = 3)
                Snippet(snippet, maxLines = 3)
            }
            if (model.image != null) {
                Thumb(
                    model,
                    modifier =
                        Modifier
                            .width(112.dp)
                            .height(84.dp)
                            .clip(RoundedCornerShape(FeederTokens.Radius.md)),
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Meta(metaText(model), modifier = Modifier.weight(1f))
            PlayButton(model, buttons)
            ReadButton(model.kind, model.read, buttons.onToggleRead)
            SaveButton(model.saved, buttons.onToggleSave)
            MoreButton(model.title, buttons.onMore)
        }
    }
}

/** Card layout: one card of the grid. Image, title and meta line, then Play, Save and ⋮. */
@Composable
fun FeedGridCard(
    model: ItemRowModel,
    buttons: FeedRowButtons,
    modifier: Modifier = Modifier,
    onContentLayout: ((Int, Int, Int, Int) -> Unit)? = null,
) {
    Column(
        modifier =
            modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(FeederTokens.Radius.md))
                .background(MaterialTheme.colorScheme.surfaceContainerLow)
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(FeederTokens.Radius.md)),
    ) {
        Column(modifier = Modifier.fillMaxWidth().swipeArea(onContentLayout)) {
            Thumb(model, modifier = Modifier.fillMaxWidth().aspectRatio(4f / 3f), iconSize = 36.dp)
            Column(
                verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.xs),
                modifier = Modifier.padding(start = FeederTokens.Space.md, end = FeederTokens.Space.md, top = FeederTokens.Space.sm),
            ) {
                RowTitle(model, maxLines = 3, style = MaterialTheme.typography.titleSmall)
                Text(
                    text = metaText(model, withKind = false),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.End,
            modifier = Modifier.fillMaxWidth().padding(end = FeederTokens.Space.xs),
        ) {
            if (!model.read) {
                Box(
                    Modifier
                        .padding(start = FeederTokens.Space.md)
                        .size(8.dp)
                        .background(MaterialTheme.colorScheme.primary, CircleShape),
                )
            }
            Spacer(Modifier.weight(1f))
            PlayButton(model, buttons)
            ReadButton(model.kind, model.read, buttons.onToggleRead)
            SaveButton(model.saved, buttons.onToggleSave)
            MoreButton(model.title, buttons.onMore)
        }
    }
}

/** One line of a bottom sheet of actions: icon and label, red for Delete. */
@Composable
fun SheetAction(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
) {
    val color = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    ListItem(
        headlineContent = { Text(label, color = color) },
        leadingContent = { Icon(icon, contentDescription = null, tint = if (danger) color else MaterialTheme.colorScheme.onSurfaceVariant) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = modifier.clickable(onClick = onClick),
    )
}

/**
 * The ⋮ sheet of a row: Listen or Play, Save, Mark read/unread, Mark older as read, Add to
 * playlist, Open original page, Share, and Delete last in red (with Undo).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedRowActionsSheet(
    model: ItemRowModel,
    onDismiss: () -> Unit,
    onPrimary: () -> Unit,
    onListen: () -> Unit,
    onToggleSave: () -> Unit,
    onToggleRead: () -> Unit,
    onMarkOlderAsRead: () -> Unit,
    onAddToPlaylist: (() -> Unit)?,
    onOpenOriginal: () -> Unit,
    onShare: () -> Unit,
    onDelete: (() -> Unit)?,
    primaryLabel: String? = null,
) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        val run: (() -> Unit) -> () -> Unit = { action ->
            {
                onDismiss()
                action()
            }
        }
        Column(modifier = Modifier.fillMaxWidth().padding(bottom = FeederTokens.Space.lg)) {
            Text(
                text = model.title.ifBlank { stringResource(R.string.item_untitled) },
                style = MaterialTheme.typography.titleMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier =
                    Modifier
                        .padding(horizontal = FeederTokens.Space.xl, vertical = FeederTokens.Space.sm)
                        .safeSemantics { heading() },
            )
            if (model.kind == ItemKind.ARTICLE) {
                SheetAction(Icons.Outlined.Headphones, stringResource(R.string.row_listen), run(onListen))
            } else {
                SheetAction(Icons.Default.PlayArrow, primaryLabel ?: primaryLabel(model.kind, model.progress), run(onPrimary))
            }
            SheetAction(
                saveIcon(model.saved),
                stringResource(if (model.saved) R.string.row_unsave else R.string.row_save),
                run(onToggleSave),
            )
            SheetAction(markReadIcon(model.read), markReadLabel(model.kind, model.read), run(onToggleRead))
            SheetAction(Icons.Outlined.History, stringResource(R.string.row_mark_older_read), run(onMarkOlderAsRead))
            onAddToPlaylist?.let { SheetAction(PlaylistIcon, stringResource(R.string.add_to_playlist_menu), run(it)) }
            SheetAction(Icons.AutoMirrored.Outlined.OpenInNew, stringResource(R.string.row_open_original), run(onOpenOriginal))
            SheetAction(Icons.Default.Share, stringResource(R.string.share), run(onShare))
            onDelete?.let { SheetAction(DeleteIcon, stringResource(R.string.action_delete_article), run(it), danger = true) }
        }
    }
}

/**
 * The sheet of the Mark all as read button: everything in this list, or what was published more
 * than a day … two weeks ago. Read marks are synced like any other.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarkAsReadSheet(
    onDismiss: () -> Unit,
    onMarkAll: () -> Unit,
    onMarkOlderThan: (days: Int) -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(modifier = Modifier.fillMaxWidth().padding(bottom = FeederTokens.Space.lg)) {
            Text(
                text = stringResource(R.string.mark_read_sheet_title),
                style = MaterialTheme.typography.titleMedium,
                modifier =
                    Modifier
                        .padding(horizontal = FeederTokens.Space.xl, vertical = FeederTokens.Space.sm)
                        .safeSemantics { heading() },
            )
            SheetAction(Icons.Default.DoneAll, stringResource(R.string.mark_read_all_in_list), {
                onDismiss()
                onMarkAll()
            })
            OLDER_THAN_DAYS.forEach { days ->
                SheetAction(Icons.Outlined.History, stringResource(olderThanLabel(days)), {
                    onDismiss()
                    onMarkOlderThan(days)
                })
            }
        }
    }
}

private fun olderThanLabel(days: Int): Int =
    when (days) {
        1 -> R.string.mark_read_older_day
        2 -> R.string.mark_read_older_two_days
        3 -> R.string.mark_read_older_three_days
        7 -> R.string.mark_read_older_week
        else -> R.string.mark_read_older_two_weeks
    }
