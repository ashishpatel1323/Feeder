package com.nononsenseapps.feeder.ui.compose.youtube

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.outlined.FilterList
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TriStateCheckbox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

private val KINDS =
    listOf(
        VideoKind.ALL to R.string.youtube_kind_all,
        VideoKind.VIDEOS to R.string.youtube_kind_videos,
        VideoKind.SHORTS to R.string.youtube_kind_shorts,
    )
private val STATUSES =
    listOf(
        WatchStatus.ALL to R.string.youtube_status_all,
        WatchStatus.UNWATCHED to R.string.youtube_status_unwatched,
        WatchStatus.IN_PROGRESS to R.string.youtube_status_in_progress,
        WatchStatus.WATCHED to R.string.youtube_status_watched,
    )

/** The Filter button in the top bar: tonal while the panel or sheet is open, a badge with how many filters are on. */
@Composable
fun FilterButton(
    open: Boolean,
    active: Int,
    onClick: () -> Unit,
) {
    val label = stringResource(if (open) R.string.youtube_hide_filters else R.string.youtube_show_filters)
    val icon: @Composable () -> Unit = {
        BadgedBox(badge = { if (active > 0) Badge(containerColor = MaterialTheme.colorScheme.primary) { Text("$active") } }) {
            Icon(Icons.Outlined.FilterList, contentDescription = label)
        }
    }
    if (open) {
        FilledTonalIconButton(onClick = onClick) { icon() }
    } else {
        IconButton(onClick = onClick, colors = IconButtonDefaults.iconButtonColors()) { icon() }
    }
}

/** "In progress · Shorts · 2 folders": what the filters leave in, for the list header. */
@Composable
fun filterSummary(state: YouTubeViewState): String {
    val res = LocalContext.current.resources
    val parts = mutableListOf<String>()
    if (state.status != WatchStatus.ALL) parts += stringResource(STATUSES.first { it.first == state.status }.second)
    if (state.kind != VideoKind.ALL) parts += stringResource(KINDS.first { it.first == state.kind }.second)
    when (state.picked.size) {
        0 -> {}
        1 -> parts += state.picked.first()
        else -> parts += res.getQuantityString(R.plurals.youtube_folders_picked, state.picked.size, state.picked.size)
    }
    return parts.joinToString(" · ")
}

/**
 * Type (Videos and Shorts / Videos / Shorts), Status (All / Unwatched / In progress / Watched) and
 * Folders (All folders, then each), every choice with how many videos it would show.
 */
@Composable
fun FilterOptions(
    state: YouTubeViewState,
    onKind: (VideoKind) -> Unit,
    onStatus: (WatchStatus) -> Unit,
    onFolders: (List<String>) -> Unit,
    onEditFolders: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val l = state.listing
    Column(modifier) {
        SectionLabel(stringResource(R.string.youtube_filter_type))
        KINDS.forEach { (kind, label) ->
            RadioOption(stringResource(label), l.kindCounts[kind] ?: 0, state.kind == kind) { onKind(kind) }
        }
        HorizontalDivider(Modifier.padding(vertical = FeederTokens.Space.xs))
        SectionLabel(stringResource(R.string.youtube_filter_status))
        STATUSES.forEach { (status, label) ->
            RadioOption(stringResource(label), l.statusCounts[status] ?: 0, state.status == status) { onStatus(status) }
        }
        HorizontalDivider(Modifier.padding(vertical = FeederTokens.Space.xs))
        Row(verticalAlignment = Alignment.CenterVertically) {
            SectionLabel(stringResource(R.string.youtube_filter_folders), Modifier.weight(1f))
            TextButton(onClick = onEditFolders) { Text(stringResource(R.string.youtube_edit_folders)) }
        }
        CheckOption(stringResource(R.string.youtube_all_folders), l.folderCounts[""] ?: 0, state.picked.isEmpty()) { onFolders(emptyList()) }
        state.groups.forEach { g ->
            val on = g in state.picked
            CheckOption(g, l.folderCounts[g] ?: 0, on) {
                onFolders(state.groups.filter { if (it == g) !on else it in state.picked })
            }
        }
        state.lastRefreshed?.let {
            Text(
                stringResource(R.string.youtube_last_refreshed, ageText(it)),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
            )
        }
    }
}

@Composable
private fun SectionLabel(
    text: String,
    modifier: Modifier = Modifier,
) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
    )
}

@Composable
private fun OptionRow(
    label: String,
    count: Int,
    on: Boolean,
    modifier: Modifier,
    control: @Composable () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .padding(horizontal = FeederTokens.Space.sm)
                .clip(RoundedCornerShape(FeederTokens.Radius.sm))
                .then(if (on) Modifier.background(MaterialTheme.colorScheme.secondaryContainer) else Modifier)
                .padding(end = FeederTokens.Space.md),
    ) {
        control()
        Text(
            label,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text("$count", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun RadioOption(
    label: String,
    count: Int,
    on: Boolean,
    onClick: () -> Unit,
) = OptionRow(label, count, on, Modifier.selectable(selected = on, role = Role.RadioButton, onClick = onClick)) {
    RadioButton(selected = on, onClick = null, modifier = Modifier.padding(start = FeederTokens.Space.sm))
}

@Composable
private fun CheckOption(
    label: String,
    count: Int,
    on: Boolean,
    onClick: () -> Unit,
) = OptionRow(label, count, on, Modifier.toggleable(value = on, role = Role.Checkbox, onValueChange = { onClick() })) {
    Checkbox(checked = on, onCheckedChange = null, modifier = Modifier.padding(start = FeederTokens.Space.sm))
}

/** Phones: the filters in a bottom sheet, with Reset on top and "Show N videos" at the bottom. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FilterSheet(
    state: YouTubeViewState,
    viewModel: YouTubeViewModel,
    onEditFolders: () -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.navigationBarsPadding()) {
            FilterTitle(state, viewModel::resetFilters, null)
            FilterOptions(
                state = state,
                onKind = viewModel::setKind,
                onStatus = viewModel::setStatus,
                onFolders = viewModel::selectGroups,
                onEditFolders = onEditFolders,
                modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
            )
            val n = state.videos.size + state.shorts.size
            Button(
                onClick = onDismiss,
                modifier = Modifier.fillMaxWidth().padding(FeederTokens.Space.lg),
            ) { Text(pluralStringResource(R.plurals.youtube_show_n_videos, n, n)) }
        }
    }
}

/** Tablets: the filters in a column beside the list, folded away with the chevron or the Filter button. */
@Composable
fun FilterPanel(
    state: YouTubeViewState,
    viewModel: YouTubeViewModel,
    onEditFolders: () -> Unit,
    onHide: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.width(280.dp)) {
        FilterTitle(state, viewModel::resetFilters, onHide)
        FilterOptions(
            state = state,
            onKind = viewModel::setKind,
            onStatus = viewModel::setStatus,
            onFolders = viewModel::selectGroups,
            onEditFolders = onEditFolders,
            modifier = Modifier.verticalScroll(rememberScrollState()).padding(bottom = FeederTokens.Space.lg),
        )
    }
}

@Composable
private fun FilterTitle(
    state: YouTubeViewState,
    onReset: () -> Unit,
    onHide: (() -> Unit)?,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs),
    ) {
        Text(stringResource(R.string.youtube_filters), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        if (state.activeFilters > 0) TextButton(onClick = onReset) { Text(stringResource(R.string.youtube_filters_reset)) }
        onHide?.let {
            IconButton(onClick = it) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = stringResource(R.string.youtube_hide_filters))
            }
        }
    }
}

/**
 * Above the list: "Select all N" (everything the filters show; with part picked, a dash) and, on the
 * right, what the filters leave in as a chip that opens them.
 */
@Composable
fun ListHeader(
    state: YouTubeViewState,
    selected: Int,
    onSelectAll: () -> Unit,
    onClear: () -> Unit,
    onOpenFilters: () -> Unit,
) {
    val total = state.videos.size + state.shorts.size
    val box =
        when {
            selected == 0 -> ToggleableState.Off
            selected >= total -> ToggleableState.On
            else -> ToggleableState.Indeterminate
        }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = FeederTokens.Space.xs, end = FeederTokens.Space.md),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier =
                Modifier
                    .clip(RoundedCornerShape(FeederTokens.Radius.sm))
                    .clickable(role = Role.Checkbox, enabled = total > 0) { if (box == ToggleableState.On) onClear() else onSelectAll() }
                    .padding(end = FeederTokens.Space.sm),
        ) {
            TriStateCheckbox(state = box, onClick = null, modifier = Modifier.padding(FeederTokens.Space.sm))
            Text(
                stringResource(R.string.youtube_select_all_n, total),
                style = MaterialTheme.typography.titleSmall,
            )
        }
        Spacer(Modifier.weight(1f))
        val summary = filterSummary(state)
        if (summary.isNotEmpty()) {
            SuggestionChip(
                onClick = onOpenFilters,
                label = { Text(summary, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.padding(start = FeederTokens.Space.sm),
            )
        }
    }
}

/** The empty list when the filters leave nothing in. */
@Composable
fun NoMatch(onReset: () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(FeederTokens.Space.xl), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(stringResource(R.string.youtube_no_match), color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = onReset) { Text(stringResource(R.string.youtube_reset_filters)) }
        }
    }
}
