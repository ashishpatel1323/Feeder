package com.nononsenseapps.feeder.ui.compose.item

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.AnchoredDraggableState
import androidx.compose.foundation.gestures.DraggableAnchors
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.anchoredDraggable
import androidx.compose.foundation.gestures.animateTo
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.SwipeAsRead
import com.nononsenseapps.feeder.model.playlists.ItemKind
import kotlin.math.roundToInt

enum class ItemSwipeState {
    CENTER,
    START,
    END,
}

/**
 * The list swipe, the same on every list of items (the article list, playlists): toward the end
 * (right in left-to-right languages) saves or unsaves, toward the start marks read or unread.
 * Only the thumbnail and text take the swipe ([row] reports where they are through its
 * onContentLayout), so the Play button keeps its taps and the nav drawer can still be dragged.
 *
 * [staysAfterRead] false = the row leaves the list once read (an Unread view), so it is not slid
 * back first. [resetKey] slides it back when the list's filter changes.
 */
@Composable
fun SwipeToReadOrSave(
    read: Boolean,
    saved: Boolean,
    kind: ItemKind,
    swipeAsRead: SwipeAsRead,
    onToggleRead: () -> Unit,
    onToggleSave: () -> Unit,
    modifier: Modifier = Modifier,
    resetKey: Any? = null,
    staysAfterRead: Boolean = true,
    enabled: Boolean = true,
    overlay: @Composable BoxScope.() -> Unit = {},
    row: @Composable (rowModifier: Modifier, onContentLayout: (left: Int, top: Int, width: Int, height: Int) -> Unit) -> Unit,
) {
    var contentLeft by remember { mutableIntStateOf(0) }
    var contentTop by remember { mutableIntStateOf(0) }
    var contentWidth by remember { mutableIntStateOf(0) }
    var contentHeight by remember { mutableIntStateOf(0) }
    val isRtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val state = remember { AnchoredDraggableState(ItemSwipeState.CENTER) }
    val onReadCallback by rememberUpdatedState(onToggleRead)
    val onSaveCallback by rememberUpdatedState(onToggleSave)
    val stays by rememberUpdatedState(staysAfterRead)

    val swipingToSave by remember { derivedStateOf { state.offset > 0 } }
    val color by animateColorAsState(
        targetValue = if (swipingToSave) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.secondaryContainer,
        label = "swipeBackground",
    )

    LaunchedEffect(resetKey, read) {
        if (state.currentValue != ItemSwipeState.CENTER) state.animateTo(ItemSwipeState.CENTER)
    }

    var skipHapticFeedback by remember { mutableStateOf(false) }
    LaunchedEffect(state.settledValue) {
        if (state.settledValue == ItemSwipeState.END) {
            onSaveCallback()
            skipHapticFeedback = true
            state.animateTo(ItemSwipeState.CENTER)
        } else if (state.settledValue != ItemSwipeState.CENTER) {
            if (stays) {
                skipHapticFeedback = true
                state.animateTo(ItemSwipeState.CENTER)
            }
            onReadCallback()
        }
    }

    val swipeIconAlignment by remember {
        derivedStateOf { if (state.offset > 0) Alignment.CenterStart else Alignment.CenterEnd }
    }

    BoxWithConstraints(modifier = modifier.clipToBounds()) {
        val maxWidthPx = with(LocalDensity.current) { maxWidth.toPx() }

        val hapticFeedback = LocalHapticFeedback.current
        LaunchedEffect(state.currentValue) {
            try {
                if (state.requireOffset() == 0f) return@LaunchedEffect
            } catch (_: IllegalStateException) {
                return@LaunchedEffect
            }
            if (skipHapticFeedback) {
                skipHapticFeedback = false
                return@LaunchedEffect
            }
            hapticFeedback.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate)
        }

        val alpha by animateFloatAsState(
            targetValue = if (state.currentValue != ItemSwipeState.CENTER) 1.0f else 0.2f,
            animationSpec = tween(),
            label = "alphaAnimation",
        )

        Box(
            contentAlignment = swipeIconAlignment,
            modifier =
                Modifier
                    .matchParentSize()
                    .graphicsLayer { this.alpha = alpha }
                    .drawBehind { drawRect(color = color) }
                    .padding(horizontal = 24.dp),
        ) {
            val tint = if (swipingToSave) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSecondaryContainer
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(if (swipingToSave) saveIcon(saved) else markReadIcon(read), contentDescription = null, tint = tint)
                Spacer(Modifier.width(8.dp))
                Text(
                    if (swipingToSave) {
                        stringResource(if (saved) R.string.swipe_to_unsave else R.string.swipe_to_save)
                    } else {
                        markReadLabel(kind, read)
                    },
                    style = MaterialTheme.typography.labelLarge,
                    color = tint,
                )
            }
        }

        val rowOffset =
            Modifier.offset {
                try {
                    IntOffset(state.requireOffset().roundToInt(), 0)
                } catch (_: IllegalStateException) {
                    IntOffset(0, 0)
                }
            }
        row(rowOffset.background(MaterialTheme.colorScheme.background)) { left, top, width, height ->
            contentLeft = left
            contentTop = top
            contentWidth = width
            contentHeight = height
        }

        overlay()

        if (swipeAsRead != SwipeAsRead.DISABLED && contentHeight > 0) {
            val density = LocalDensity.current
            Box(
                modifier =
                    Modifier
                        .padding(
                            start = with(density) { contentLeft.toDp() },
                            top = with(density) { contentTop.toDp() },
                        ).width(with(density) { contentWidth.toDp() })
                        .height(with(density) { contentHeight.toDp() }),
            ) {
                Box(
                    modifier =
                        when (swipeAsRead) {
                            // The end half of the title area, so a short swipe right (Save) also fits
                            SwipeAsRead.ONLY_FROM_END ->
                                Modifier
                                    .fillMaxHeight()
                                    .fillMaxWidth(0.5f)
                                    .align(Alignment.CenterEnd)
                            else ->
                                Modifier
                                    .padding(start = 48.dp)
                                    .matchParentSize()
                        }.anchoredDraggable(
                            state = state,
                            orientation = Orientation.Horizontal,
                            reverseDirection = isRtl,
                            enabled = enabled,
                        ),
                )

                // Half the width: a quarter of the screen reaches the threshold instead of half
                LaunchedEffect(swipeAsRead, maxWidthPx) {
                    state.updateAnchors(
                        DraggableAnchors {
                            ItemSwipeState.START at -(maxWidthPx / 2)
                            ItemSwipeState.CENTER at 0f
                            ItemSwipeState.END at if (swipeAsRead == SwipeAsRead.ONLY_FROM_END) maxWidthPx / 3 else maxWidthPx / 2
                        },
                    )
                }
            }
        }
    }
}
