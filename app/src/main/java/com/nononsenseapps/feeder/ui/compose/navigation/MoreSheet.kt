package com.nononsenseapps.feeder.ui.compose.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import kotlin.math.roundToInt

/**
 * The More sheet: slides up from the bottom bar (whose More reads Less meanwhile) and holds every
 * tab left out of the bar as a grid, then Customize and Settings. The bar stays visible and usable
 * under it; tapping outside, Back, or dragging the sheet down closes it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BoxScope.MoreSheet(
    visible: Boolean,
    current: MainTab?,
    tabs: List<MainTab>,
    onOpen: (MainTab) -> Unit,
    onCustomize: () -> Unit,
    onSettings: () -> Unit,
    onDismiss: () -> Unit,
) {
    BackHandler(enabled = visible, onBack = onDismiss)
    // Paper (e-ink): no motion
    val paper = LocalPaperMode.current
    AnimatedVisibility(
        visible = visible,
        enter = if (paper) EnterTransition.None else fadeIn(),
        exit = if (paper) ExitTransition.None else fadeOut(),
        modifier = Modifier.matchParentSize(),
    ) {
        Box(
            Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.scrim.copy(alpha = if (paper) 0f else 0.32f))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss),
        )
    }
    AnimatedVisibility(
        visible = visible,
        enter = if (paper) EnterTransition.None else slideInVertically { it },
        exit = if (paper) ExitTransition.None else slideOutVertically { it },
        modifier = Modifier.align(Alignment.BottomCenter),
    ) {
        var drag by remember { mutableFloatStateOf(0f) }
        val closeAt = with(LocalDensity.current) { 72.dp.toPx() }
        val title = stringResource(R.string.tab_more)
        Surface(
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            tonalElevation = if (paper) 0.dp else 1.dp,
            border = if (paper) androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline) else null,
            modifier =
                Modifier
                    .widthIn(max = 640.dp)
                    .fillMaxWidth()
                    .offset { IntOffset(0, drag.roundToInt()) }
                    .draggable(
                        orientation = Orientation.Vertical,
                        state = rememberDraggableState { d -> drag = (drag + d).coerceAtLeast(0f) },
                        onDragStopped = {
                            if (drag > closeAt) onDismiss()
                            drag = 0f
                        },
                    ).semantics { paneTitle = title },
        ) {
            Column(Modifier.padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, bottom = FeederTokens.Space.lg)) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    BottomSheetDefaults.DragHandle()
                }
                tabs.chunked(COLUMNS).forEach { row ->
                    Row(Modifier.fillMaxWidth()) {
                        row.forEach { tab ->
                            MoreTile(tab, selected = tab == current, onClick = { onOpen(tab) }, modifier = Modifier.weight(1f))
                        }
                        repeat(COLUMNS - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
                Spacer(Modifier.height(FeederTokens.Space.md))
                Row(horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(onClick = onCustomize, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Outlined.Tune, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(FeederTokens.Space.sm))
                        Text(stringResource(R.string.customize))
                    }
                    OutlinedButton(onClick = onSettings, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Outlined.Settings, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(FeederTokens.Space.sm))
                        Text(stringResource(R.string.action_settings))
                    }
                }
            }
        }
    }
}

private const val COLUMNS = 4

@Composable
private fun MoreTile(
    tab: MainTab,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val (filled, outlined, label) = tab.look()
    val paper = LocalPaperMode.current
    val container =
        when {
            selected && paper -> MaterialTheme.colorScheme.onSurface
            selected -> MaterialTheme.colorScheme.secondaryContainer
            else -> MaterialTheme.colorScheme.surfaceContainerHighest
        }
    val content =
        when {
            selected && paper -> MaterialTheme.colorScheme.surface
            selected -> MaterialTheme.colorScheme.onSecondaryContainer
            else -> MaterialTheme.colorScheme.onSurfaceVariant
        }
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier =
            modifier
                .padding(FeederTokens.Space.xs)
                .clip(RoundedCornerShape(FeederTokens.Radius.md))
                .clickable(role = Role.Tab, onClick = onClick)
                .padding(vertical = FeederTokens.Space.sm)
                .semantics { this.selected = selected },
    ) {
        Box(
            Modifier
                .size(width = 64.dp, height = 48.dp)
                .background(container, RoundedCornerShape(FeederTokens.Radius.lg)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(if (selected) filled else outlined, contentDescription = null, tint = content)
        }
        Spacer(Modifier.height(FeederTokens.Space.xs))
        BarLabelCentered(stringResource(label))
    }
}

@Composable
private fun BarLabelCentered(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurface,
        maxLines = 1,
        textAlign = TextAlign.Center,
    )
}
