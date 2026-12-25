package com.nononsenseapps.feeder.ui.compose.highlights

import android.annotation.SuppressLint
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Comment
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Draw
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.roundToIntRect
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.highlights.Highlight
import com.nononsenseapps.feeder.model.highlights.HighlightColor
import com.nononsenseapps.feeder.ui.compose.feed.PlainTooltipBox
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

/** What can be done with the selected text or the saved highlight. */
class HighlightActions(
    val onSave: (HighlightColor, String) -> Unit,
    val onCopy: () -> Unit,
    val onShare: () -> Unit,
    val onDelete: () -> Unit,
    val onClose: () -> Unit,
    /** Draw a margin sketch for the selected text instead (new selections only). */
    val onSketch: (() -> Unit)?,
)

/** Remembers where the last press on a reader page was, and whether a mouse or trackpad made it. */
class PagePointer : View.OnTouchListener {
    var at: Offset = Offset.Zero
        private set
    var isMouse: Boolean = false
        private set

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouch(
        v: View,
        event: MotionEvent,
    ): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            at = Offset(event.x, event.y)
            isMouse =
                when (event.getToolType(0)) {
                    MotionEvent.TOOL_TYPE_MOUSE -> true
                    MotionEvent.TOOL_TYPE_FINGER -> event.isFromSource(InputDevice.SOURCE_MOUSE)
                    else -> false
                }
        }
        // Only watching: the page handles it
        return false
    }
}

/**
 * Top left of a popup opened at [pointer] in a window: below and right of the pointer, on its other
 * side where there is no room, and always fully inside the window (above the keyboard).
 */
internal fun popupPosition(
    pointer: IntOffset,
    popup: IntSize,
    window: IntSize,
    gap: Int,
    keyboard: Int = 0,
): IntOffset {
    val bottom = window.height - keyboard
    val x = if (pointer.x + gap + popup.width <= window.width) pointer.x + gap else pointer.x - gap - popup.width
    val y = if (pointer.y + gap + popup.height <= bottom) pointer.y + gap else pointer.y - gap - popup.height
    return IntOffset(
        x.coerceIn(0, maxOf(0, window.width - popup.width)),
        y.coerceIn(0, maxOf(0, bottom - popup.height)),
    )
}

/**
 * Top left of a popup for text selected by touch: centered under [selection] and its handles, or
 * over it and the system's Copy bar where there is no room below. Always fully inside the window
 * (above the keyboard). The Copy bar stays inside the page, so over it there must be room below [pageTop].
 */
internal fun besideSelection(
    selection: IntRect,
    popup: IntSize,
    window: IntSize,
    below: Int,
    above: Int,
    margin: Int = 0,
    keyboard: Int = 0,
    pageTop: Int = 0,
): IntOffset {
    val bottom = window.height - keyboard
    val under = selection.bottom + below
    val y = if (under + popup.height <= bottom) under else selection.top - above - popup.height
    return IntOffset(
        (selection.center.x - popup.width / 2).coerceAtMost(window.width - popup.width - margin).coerceAtLeast(minOf(margin, maxOf(0, window.width - popup.width))),
        // No room on either side (a long selection): over the text, in the middle of the window
        if (y >= pageTop) y.coerceAtMost(maxOf(0, bottom - popup.height)) else maxOf(0, (bottom - popup.height) / 2),
    )
}

/** Where the highlight toolbar opens, in the box around the page. */
sealed interface HighlightPlace {
    /** Right-clicked or tapped here. */
    data class Pointer(
        val at: Offset,
    ) : HighlightPlace

    /** Beside text selected by touch; the selection can still be changed with its handles. */
    data class Beside(
        val selection: Rect,
    ) : HighlightPlace
}

/** The `box` the reader page sends with a selection (CSS pixels, see selectionBox.ts) as a place. */
fun besideBox(
    box: List<Float>?,
    density: Float,
): HighlightPlace.Beside? =
    box?.takeIf { it.size == 4 }?.let { (left, top, right, bottom) ->
        HighlightPlace.Beside(Rect(left * density, top * density, right * density, bottom * density))
    }

/** Under the selection handles, and over the system's Copy bar. */
private val BelowHandles = 32.dp
private val AboveCopyBar = 72.dp

/**
 * The highlight toolbar, for selected text or a saved highlight: a color highlights at once, then
 * note, sketch, copy and share as icons. Place it in the same box as the page.
 * [onNote] says the note is being written: the selected text must stay as it is from then on.
 */
@Composable
fun HighlightPopup(
    place: HighlightPlace,
    existing: Highlight?,
    actions: HighlightActions,
    onNote: () -> Unit = {},
) {
    val gap = with(LocalDensity.current) { FeederTokens.Space.sm.roundToPx() }
    val below = with(LocalDensity.current) { BelowHandles.roundToPx() }
    val above = with(LocalDensity.current) { AboveCopyBar.roundToPx() }
    val keyboard = WindowInsets.ime.getBottom(LocalDensity.current)
    val position =
        remember(place, gap, keyboard) {
            object : PopupPositionProvider {
                override fun calculatePosition(
                    anchorBounds: IntRect,
                    windowSize: IntSize,
                    layoutDirection: LayoutDirection,
                    popupContentSize: IntSize,
                ) = when (place) {
                    is HighlightPlace.Pointer ->
                        popupPosition(IntOffset(anchorBounds.left + place.at.x.toInt(), anchorBounds.top + place.at.y.toInt()), popupContentSize, windowSize, gap, keyboard)

                    is HighlightPlace.Beside ->
                        besideSelection(place.selection.roundToIntRect().translate(anchorBounds.topLeft), popupContentSize, windowSize, below, above, gap, keyboard, anchorBounds.top)
                }
            }
        }
    var noteOpen by remember { mutableStateOf(!existing?.note.isNullOrBlank()) }
    var note by remember { mutableStateOf(existing?.note ?: "") }

    fun act(action: () -> Unit) {
        action()
        actions.onClose()
    }

    // Beside a touch selection the page keeps the focus and its touches, so the handles work; writing
    // a note takes them
    val modal = noteOpen || place is HighlightPlace.Pointer
    // A tap outside or Back never throws a typed comment away: it's saved (clear the text to drop it)
    val unsaved = noteOpen && if (existing != null) note.trim() != existing.note.orEmpty() else note.isNotBlank()
    Popup(
        popupPositionProvider = position,
        onDismissRequest = {
            if (unsaved) act { actions.onSave(existing?.highlightColor ?: HighlightColor.YELLOW, note) } else actions.onClose()
        },
        properties = PopupProperties(focusable = modal, dismissOnClickOutside = modal),
    ) {
        Surface(
            shape = RoundedCornerShape(FeederTokens.Radius.xl),
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            shadowElevation = 6.dp,
        ) {
            AsWideAsFirst {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(horizontal = FeederTokens.Space.sm, vertical = FeederTokens.Space.xs),
                ) {
                    HighlightColor.entries.forEach { c ->
                        Swatch(c, on = c == existing?.highlightColor) { act { actions.onSave(c, note) } }
                    }
                    VerticalDivider(Modifier.height(24.dp).padding(horizontal = FeederTokens.Space.xs))
                    Action(Icons.AutoMirrored.Outlined.Comment, R.string.ebook_note_hint) {
                        if (!noteOpen) onNote()
                        noteOpen = !noteOpen
                    }
                    actions.onSketch?.let { Action(Icons.Outlined.Draw, R.string.sketch_action) { act(it) } }
                    Action(Icons.Outlined.ContentCopy, R.string.ebook_copy) { act(actions.onCopy) }
                    Action(Icons.Outlined.Share, R.string.ebook_share) { act(actions.onShare) }
                    if (existing != null) Action(Icons.Outlined.Delete, R.string.ebook_delete, MaterialTheme.colorScheme.error) { act(actions.onDelete) }
                }
                if (noteOpen) {
                    val focus = remember { FocusRequester() }
                    Column(
                        verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                        horizontalAlignment = Alignment.End,
                        modifier = Modifier.padding(start = FeederTokens.Space.md, end = FeederTokens.Space.md, bottom = FeederTokens.Space.md),
                    ) {
                        OutlinedTextField(
                            value = note,
                            onValueChange = { note = it },
                            placeholder = { Text(stringResource(R.string.ebook_note_hint)) },
                            maxLines = 4,
                            modifier = Modifier.fillMaxWidth().focusRequester(focus),
                        )
                        Button(
                            onClick = { act { actions.onSave(existing?.highlightColor ?: HighlightColor.YELLOW, note) } },
                            enabled = note.trim() != existing?.note.orEmpty(),
                        ) { Text(stringResource(R.string.ebook_save_note)) }
                    }
                    LaunchedEffect(Unit) { focus.requestFocus() }
                }
            }
        }
    }
}

/** Stacks its children, all as wide as the first one (the note field under the toolbar). */
@Composable
private fun AsWideAsFirst(content: @Composable () -> Unit) {
    Layout(content) { measurables, constraints ->
        val first = measurables.first().measure(constraints.copy(minWidth = 0, minHeight = 0))
        val rest = measurables.drop(1).map { it.measure(Constraints(minWidth = first.width, maxWidth = first.width)) }
        layout(first.width, first.height + rest.sumOf { it.height }) {
            var y = 0
            (listOf(first) + rest).forEach {
                it.place(0, y)
                y += it.height
            }
        }
    }
}

@Composable
private fun Swatch(
    color: HighlightColor,
    on: Boolean,
    onClick: () -> Unit,
) {
    val label = stringResource(color.label)
    PlainTooltipBox(tooltip = { Text(label) }) {
        Box(
            contentAlignment = Alignment.Center,
            modifier =
                Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onClick)
                    .semantics {
                        contentDescription = label
                        selected = on
                    },
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier =
                    Modifier
                        .size(28.dp)
                        .background(Color(color.swatch), CircleShape)
                        .border(if (on) 2.dp else 1.dp, if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline, CircleShape),
            ) {
                if (on) Icon(Icons.Default.Check, contentDescription = null, tint = HighlightTextColor, modifier = Modifier.size(16.dp))
            }
        }
    }
}

@Composable
private fun Action(
    icon: ImageVector,
    label: Int,
    tint: Color = LocalContentColor.current,
    onClick: () -> Unit,
) {
    val text = stringResource(label)
    PlainTooltipBox(tooltip = { Text(text) }) {
        IconButton(onClick = onClick, modifier = Modifier.width(40.dp)) {
            Icon(icon, contentDescription = text, tint = tint, modifier = Modifier.size(20.dp))
        }
    }
}
