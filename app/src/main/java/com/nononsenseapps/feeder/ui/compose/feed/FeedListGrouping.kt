package com.nononsenseapps.feeder.ui.compose.feed

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ViewList
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Newspaper
import androidx.compose.material.icons.outlined.ViewColumn
import androidx.compose.material.icons.outlined.ViewDay
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.DateBucket
import com.nononsenseapps.feeder.archmodel.DateBucketKey
import com.nononsenseapps.feeder.archmodel.FeedListGrouping
import com.nononsenseapps.feeder.archmodel.FeedListLayout
import com.nononsenseapps.feeder.archmodel.SortingOptions
import com.nononsenseapps.feeder.ui.compose.components.safeSemantics
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListFilter
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListFilterCallback
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListShow
import com.nononsenseapps.feeder.ui.compose.feedarticle.show
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Key used to remember which groups are collapsed. Includes the grouping so a key from one
 * grouping never collapses a group of another.
 */
fun collapseKey(
    grouping: FeedListGrouping,
    groupKey: String,
): String = "${grouping.name}:$groupKey"

/**
 * Texts the header helpers need, resolved from resources once per composition.
 */
data class GroupHeaderLabels(
    val today: String,
    val yesterday: String,
    val thisWeek: String = "This week",
    val lastWeek: String = "Last week",
    val earlierThisMonth: String = "Earlier this month",
    val lastMonth: String = "Last month",
    val untagged: String,
    val quickReads: String,
    val mediumReads: String,
    val longReads: String,
    val unknownSite: String,
    val noFeed: String,
)

@Composable
fun rememberGroupHeaderLabels(): GroupHeaderLabels =
    GroupHeaderLabels(
        today = stringResource(R.string.today),
        yesterday = stringResource(R.string.yesterday),
        thisWeek = stringResource(R.string.group_this_week),
        lastWeek = stringResource(R.string.group_last_week),
        earlierThisMonth = stringResource(R.string.group_earlier_this_month),
        lastMonth = stringResource(R.string.group_last_month),
        untagged = stringResource(R.string.group_untagged),
        quickReads = stringResource(R.string.group_quick_reads),
        mediumReads = stringResource(R.string.group_medium_reads),
        longReads = stringResource(R.string.group_long_reads),
        unknownSite = stringResource(R.string.group_unknown_site),
        noFeed = stringResource(R.string.group_no_feed),
    )

@Composable
fun rememberGroupHeaderText(
    item: FeedListItem,
    grouping: FeedListGrouping,
): String =
    groupHeaderText(
        grouping = grouping,
        groupKey = item.groupKey,
        feedTitle = item.feedTitle,
        labels = rememberGroupHeaderLabels(),
        locale = LocalConfiguration.current.locales.get(0),
    )

/**
 * The header shown for a group, from the group key the database computed for the article.
 */
internal fun groupHeaderText(
    grouping: FeedListGrouping,
    groupKey: String,
    feedTitle: String,
    labels: GroupHeaderLabels,
    locale: Locale,
): String =
    when (grouping) {
        FeedListGrouping.NONE -> ""
        FeedListGrouping.DATE ->
            DateBucketKey.parse(groupKey)?.let { dateHeaderText(it, labels, locale) } ?: groupKey
        FeedListGrouping.FEED -> feedTitle.ifBlank { labels.noFeed }
        FeedListGrouping.TAG -> groupKey.ifBlank { labels.untagged }
        FeedListGrouping.LENGTH ->
            when (groupKey) {
                "0" -> labels.quickReads
                "1" -> labels.mediumReads
                else -> labels.longReads
            }
        FeedListGrouping.SITE -> groupKey.ifBlank { labels.unknownSite }
    }

/**
 * Header of a Mail-style date group. Today and Yesterday also show the date; months of this
 * year show the month name and older months add the year.
 */
internal fun dateHeaderText(
    key: DateBucketKey,
    labels: GroupHeaderLabels,
    locale: Locale,
): String {
    val day = { DateTimeFormatter.ofPattern("EEE, d MMM", locale).format(key.start) }
    return when (key.bucket) {
        DateBucket.TODAY -> "${labels.today} · ${day()}"
        DateBucket.YESTERDAY -> "${labels.yesterday} · ${day()}"
        DateBucket.THIS_WEEK -> labels.thisWeek
        DateBucket.LAST_WEEK -> labels.lastWeek
        DateBucket.THIS_MONTH -> labels.earlierThisMonth
        DateBucket.LAST_MONTH -> labels.lastMonth
        DateBucket.MONTH -> DateTimeFormatter.ofPattern("LLLL", locale).format(key.start)
        DateBucket.OLDER_MONTH -> DateTimeFormatter.ofPattern("LLLL yyyy", locale).format(key.start)
    }
}

/**
 * Section header shown above the first article of each group: a full-width shaded band with
 * the group's name, its unread count, a mark-as-read button and a chevron. Tapping it collapses
 * or expands the group; a long press collapses or expands every group.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun FeedListGroupHeader(
    text: String,
    collapsed: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
    unreadCount: Int = 0,
    onMarkGroupAsRead: () -> Unit = {},
    onToggleAll: () -> Unit = {},
) {
    val expandedString = stringResource(R.string.group_expanded)
    val collapsedString = stringResource(R.string.group_collapsed)
    val toggleAllLabel = stringResource(R.string.group_toggle_all)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                .combinedClickable(
                    onClick = onToggle,
                    onLongClick = onToggleAll,
                    onLongClickLabel = toggleAllLabel,
                ).padding(start = 16.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
    ) {
        Column(
            modifier =
                Modifier
                    .weight(1f)
                    .padding(vertical = 8.dp)
                    .safeSemantics(mergeDescendants = true) {
                        heading()
                        stateDescription = if (collapsed) collapsedString else expandedString
                        role = Role.Button
                    },
        ) {
            Text(
                text = text,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (unreadCount > 0) {
                Text(
                    text = stringResource(R.string.group_unread_count, unreadCount),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                    maxLines = 1,
                )
            }
        }
        if (unreadCount > 0) {
            IconButton(onClick = onMarkGroupAsRead) {
                Icon(
                    Icons.Default.DoneAll,
                    contentDescription = stringResource(R.string.group_mark_as_read, text),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Icon(
            if (collapsed) Icons.Default.ExpandMore else Icons.Default.ExpandLess,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 8.dp),
        )
    }
}

private val SortingOptions.shortStringId: Int
    get() =
        when (this) {
            SortingOptions.NEWEST_FIRST -> R.string.sort_newest_short
            SortingOptions.OLDEST_FIRST -> R.string.sort_oldest_short
            SortingOptions.SHORTEST_FIRST -> R.string.sort_shortest_short
            SortingOptions.LONGEST_FIRST -> R.string.sort_longest_short
        }

private val FeedListGrouping.shortStringId: Int
    get() =
        when (this) {
            FeedListGrouping.LENGTH -> R.string.group_by_length_short
            else -> stringId
        }

private val FeedListShow.stringId: Int
    get() =
        when (this) {
            FeedListShow.UNREAD -> R.string.show_unread
            FeedListShow.ALL -> R.string.show_all
            FeedListShow.SAVED -> R.string.show_saved
            FeedListShow.DOWNLOADED -> R.string.show_downloaded
        }

/** Order of the group options in the sort and group sheet. */
private val GROUPING_ORDER =
    listOf(
        FeedListGrouping.NONE,
        FeedListGrouping.DATE,
        FeedListGrouping.FEED,
        FeedListGrouping.TAG,
        FeedListGrouping.SITE,
        FeedListGrouping.LENGTH,
    )

/**
 * The one line of filters under the top bar: the "N Unread | All | Saved" switch (Saved replaced
 * its own tab), a removable Downloaded chip while that is shown (picked in ⋮), the Offline chip while
 * offline, Today, and the View chip that opens the View sheet (layout, sort and group).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedListFilterBar(
    filter: FeedListFilter,
    filterCallback: FeedListFilterCallback,
    grouping: FeedListGrouping,
    sorting: SortingOptions,
    onSelectGrouping: (FeedListGrouping) -> Unit,
    onSelectSorting: (SortingOptions) -> Unit,
    modifier: Modifier = Modifier,
    showTabs: Boolean = true,
    unreadCount: Int = 0,
    downloadedCount: Int = 0,
    offlineMode: Boolean = false,
    layout: FeedListLayout = FeedListLayout.COLUMN,
    onSelectLayout: (FeedListLayout) -> Unit = {},
) {
    var showSheet by rememberSaveable { mutableStateOf(false) }
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
    ) {
        if (showTabs) {
            UnreadAllSwitch(
                current = filter.show,
                unreadCount = unreadCount,
                onSelect = filterCallback::setShow,
            )
            if (filter.show == FeedListShow.DOWNLOADED) {
                val label = stringResource(filter.show.stringId)
                val clear = stringResource(R.string.clear_filter, label)
                FilterChip(
                    selected = true,
                    onClick = { filterCallback.setShow(FeedListShow.UNREAD) },
                    label = {
                        Text(
                            if (filter.show == FeedListShow.DOWNLOADED && downloadedCount > 0) {
                                stringResource(R.string.filter_show_with_count, label, downloadedCount)
                            } else {
                                label
                            },
                            maxLines = 1,
                        )
                    },
                    trailingIcon = {
                        Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
                    },
                    modifier = Modifier.safeSemantics { contentDescription = clear },
                )
            }
        }
        if (offlineMode) {
            FilterChip(
                selected = true,
                onClick = { filterCallback.setOfflineMode(false) },
                label = { Text(stringResource(R.string.offline_mode), maxLines = 1) },
                leadingIcon = {
                    Icon(Icons.Default.CloudOff, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
                },
                trailingIcon = {
                    Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize))
                },
            )
        }
        FilterChip(
            selected = filter.today,
            onClick = { filterCallback.setToday(!filter.today) },
            label = { Text(stringResource(R.string.today)) },
            leadingIcon =
                if (filter.today) {
                    { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                } else {
                    null
                },
        )
        val viewLabel = stringResource(R.string.view_chip)
        val layoutLabel = stringResource(layout.stringId)
        val sortLabel = stringResource(sorting.shortStringId)
        val groupLabel = stringResource(grouping.shortStringId)
        AssistChip(
            onClick = { showSheet = true },
            label = { Text(viewLabel, maxLines = 1) },
            leadingIcon = {
                Icon(layout.icon, contentDescription = null, modifier = Modifier.size(AssistChipDefaults.IconSize))
            },
            trailingIcon = {
                Icon(Icons.Default.ArrowDropDown, contentDescription = null, modifier = Modifier.size(AssistChipDefaults.IconSize))
            },
            modifier =
                Modifier.safeSemantics {
                    contentDescription = "$viewLabel: $layoutLabel, $sortLabel, $groupLabel"
                },
        )
    }

    if (showSheet) {
        ModalBottomSheet(
            onDismissRequest = { showSheet = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .padding(start = 24.dp, end = 24.dp, bottom = 32.dp),
            ) {
                LayoutTiles(selected = layout, onSelect = onSelectLayout)
                SheetChoiceChips(
                    title = stringResource(R.string.sort),
                    options = SortingOptions.entries,
                    selected = sorting,
                    label = { stringResource(it.shortStringId) },
                    onSelect = onSelectSorting,
                )
                SheetChoiceChips(
                    title = stringResource(R.string.group_by),
                    options = GROUPING_ORDER,
                    selected = grouping,
                    label = { stringResource(it.shortStringId) },
                    onSelect = onSelectGrouping,
                )
            }
        }
    }
}

/** Icon of a layout, on its tile and on the View chip. */
val FeedListLayout.icon: ImageVector
    get() =
        when (this) {
            FeedListLayout.LIST -> Icons.AutoMirrored.Outlined.ViewList
            FeedListLayout.EXPANDED -> Icons.Outlined.ViewDay
            FeedListLayout.COLUMN -> Icons.Outlined.ViewColumn
            FeedListLayout.CARD -> Icons.Outlined.GridView
            FeedListLayout.MAGAZINE -> Icons.Outlined.Newspaper
        }

/**
 * "24 Unread | All articles": the usual Show choice as a two-part segmented button. Neither part
 * is chosen while Saved or Downloaded is shown (those are in ⋮ and show their own chip).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun UnreadAllSwitch(
    current: FeedListShow,
    unreadCount: Int,
    onSelect: (FeedListShow) -> Unit,
) {
    val label = stringResource(R.string.show_switch_label)
    SingleChoiceSegmentedButtonRow(
        modifier =
            Modifier
                .height(FeederTokens.chipHeight)
                .safeSemantics { contentDescription = label },
    ) {
        val options = listOf(FeedListShow.UNREAD, FeedListShow.ALL, FeedListShow.SAVED)
        options.forEachIndexed { index, option ->
            SegmentedButton(
                selected = current == option,
                onClick = { onSelect(option) },
                shape = SegmentedButtonDefaults.itemShape(index = index, count = options.size),
                icon = {},
                // Three choices now (Unread | All | Saved): tighter padding keeps "189 Unread" whole
                contentPadding = PaddingValues(horizontal = 10.dp),
                colors =
                    SegmentedButtonDefaults.colors(
                        activeContainerColor = MaterialTheme.colorScheme.secondaryContainer,
                        activeContentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                    ),
                label = {
                    Text(
                        when (option) {
                            FeedListShow.UNREAD ->
                                if (unreadCount > 0) stringResource(R.string.show_unread_count, unreadCount) else stringResource(R.string.show_unread)
                            FeedListShow.SAVED -> stringResource(R.string.show_saved)
                            else -> stringResource(R.string.show_all)
                        },
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 1,
                        softWrap = false,
                    )
                },
            )
        }
    }
}

/** The five layouts as tiles: icon above the name, the chosen one filled (inverted on Paper). */
@Composable
private fun LayoutTiles(
    selected: FeedListLayout,
    onSelect: (FeedListLayout) -> Unit,
) {
    val selectedString = stringResource(androidx.compose.ui.R.string.selected)
    val notSelectedString = stringResource(androidx.compose.ui.R.string.not_selected)
    Column(modifier = Modifier.padding(vertical = 8.dp)) {
        Text(
            stringResource(R.string.layout_heading),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 8.dp).safeSemantics { heading() },
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FeedListLayout.entries.forEach { option ->
                val on = option == selected
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier =
                        Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(FeederTokens.Radius.md))
                            .background(if (on) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent)
                            .border(
                                1.dp,
                                if (on) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.outlineVariant,
                                RoundedCornerShape(FeederTokens.Radius.md),
                            ).clickable { onSelect(option) }
                            .padding(vertical = 10.dp)
                            .safeSemantics(mergeDescendants = true) {
                                stateDescription = if (on) selectedString else notSelectedString
                                role = Role.RadioButton
                            },
                ) {
                    val ink = if (on) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
                    Icon(option.icon, contentDescription = null, tint = ink)
                    Text(
                        stringResource(option.stringId),
                        style = MaterialTheme.typography.labelMedium,
                        color = ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T> SheetChoiceChips(
    title: String,
    options: List<T>,
    selected: T,
    label: @Composable (T) -> String,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) {
    val selectedString = stringResource(androidx.compose.ui.R.string.selected)
    val notSelectedString = stringResource(androidx.compose.ui.R.string.not_selected)
    Column(modifier = modifier.padding(vertical = 8.dp)) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier =
                Modifier
                    .padding(bottom = 8.dp)
                    .safeSemantics { heading() },
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            options.forEach { option ->
                val isSelected = option == selected
                FilterChip(
                    selected = isSelected,
                    onClick = { onSelect(option) },
                    label = { Text(label(option)) },
                    leadingIcon =
                        if (isSelected) {
                            { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                        } else {
                            null
                        },
                    modifier =
                        Modifier.safeSemantics {
                            stateDescription = if (isSelected) selectedString else notSelectedString
                            role = Role.RadioButton
                        },
                )
            }
        }
    }
}
