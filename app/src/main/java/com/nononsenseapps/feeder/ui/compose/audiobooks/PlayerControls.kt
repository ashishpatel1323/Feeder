package com.nononsenseapps.feeder.ui.compose.audiobooks

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.audiobooks.AudiobookRules
import com.nononsenseapps.feeder.ui.compose.feed.PlainTooltipBox
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode

// The audiobook player's controls, shared with the podcast Now playing sheet so both look and work alike.

internal val PLAYER_SPEEDS = listOf(0.8f, 0.9f, 1f, 1.1f, 1.2f, 1.3f, 1.5f, 1.75f, 2f, 2.5f, 3f)
internal val PLAYER_SLEEP_MINUTES = listOf(5, 10, 15, 30, 45, 60, 90)

internal fun speedText(s: Float) = "%.2f".format(s).trimEnd('0').trimEnd('.') + "×"

/** Seek bar, wavy while playing, with the time played and the time left ("−9:51") under it. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun PlayerSeekBar(
    positionMs: Long,
    lengthMs: Long,
    playing: Boolean,
    enabled: Boolean,
    resetKey: Any?,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val max = lengthMs.toFloat().coerceAtLeast(1f)
    val slider = remember(resetKey, max) { SliderState(0f, 0, 0f..max) }
    var dragging by remember { mutableStateOf(false) }
    LaunchedEffect(positionMs, dragging, slider) {
        if (!dragging) slider.value = positionMs.toFloat().coerceIn(0f, max)
    }
    val shown = if (dragging) slider.value.toLong() else positionMs
    Slider(
        state = slider,
        onValueChange = {
            dragging = true
            slider.value = it
        },
        onValueChangeFinished = {
            dragging = false
            onSeek(slider.value.toLong())
        },
        enabled = enabled && lengthMs > 0,
        thumb = {
            Box(
                Modifier
                    .size(width = 4.dp, height = 24.dp)
                    .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(2.dp)),
            )
        },
        track = { state ->
            if (playing && !dragging && !LocalPaperMode.current) {
                LinearWavyProgressIndicator(progress = { state.coercedValueAsFraction }, modifier = Modifier.fillMaxWidth(), trackColor = MaterialTheme.colorScheme.surfaceVariant)
            } else {
                LinearProgressIndicator(progress = { state.coercedValueAsFraction }, modifier = Modifier.fillMaxWidth().height(4.dp), trackColor = MaterialTheme.colorScheme.surfaceVariant)
            }
        },
        modifier = modifier.fillMaxWidth(),
    )
    Row(Modifier.fillMaxWidth()) {
        Text(AudiobookRules.clock(shown), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.weight(1f))
        Text(if (lengthMs > 0) "−" + AudiobookRules.clock(lengthMs - shown) else "", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Previous, back 10, play/pause, ahead 30, next. */
@Composable
internal fun PlayerTransport(
    playing: Boolean,
    playLabel: String,
    enabled: Boolean,
    prevLabel: String,
    prevEnabled: Boolean,
    nextLabel: String,
    nextEnabled: Boolean,
    onPrev: () -> Unit,
    onBack: () -> Unit,
    onToggle: () -> Unit,
    onAhead: () -> Unit,
    onNext: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm), modifier = modifier.padding(top = FeederTokens.Space.sm)) {
        Control(Icons.Default.SkipPrevious, prevLabel, prevEnabled) { onPrev() }
        Round(Icons.Default.Replay10, stringResource(R.string.audiobook_back_10), enabled) { onBack() }
        val corner by animateDpAsState(if (playing) 24.dp else 36.dp, label = "playCorner")
        PlainTooltipBox(tooltip = { Text(playLabel) }) {
            FilledIconButton(
                onClick = onToggle,
                shape = RoundedCornerShape(corner),
                modifier = Modifier.size(width = 88.dp, height = 72.dp),
            ) {
                Icon(if (playing) Icons.Default.Pause else Icons.Default.PlayArrow, contentDescription = playLabel, modifier = Modifier.size(36.dp))
            }
        }
        Round(Icons.Default.Forward30, stringResource(R.string.audiobook_ahead_30), enabled) { onAhead() }
        Control(Icons.Default.SkipNext, nextLabel, nextEnabled) { onNext() }
    }
}

@Composable
internal fun Control(
    icon: ImageVector,
    label: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    PlainTooltipBox(tooltip = { Text(label) }) {
        IconButton(onClick = onClick, enabled = enabled) { Icon(icon, contentDescription = label) }
    }
}

@Composable
internal fun Round(
    icon: ImageVector,
    label: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    PlainTooltipBox(tooltip = { Text(label) }) {
        FilledTonalIconButton(onClick = onClick, enabled = enabled, shape = CircleShape, modifier = Modifier.size(56.dp)) {
            Icon(icon, contentDescription = label, modifier = Modifier.size(28.dp))
        }
    }
}

@Composable
internal fun SpeedButton(
    speed: Float,
    enabled: Boolean,
    onPick: (Float) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        FilledTonalButton(onClick = { open = true }, enabled = enabled) {
            Icon(Icons.Default.Speed, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(FeederTokens.Space.sm))
            Text("${stringResource(R.string.audiobook_speed)} ${speedText(speed)}")
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            PLAYER_SPEEDS.forEach { v ->
                DropdownMenuItem(
                    text = { Text(speedText(v)) },
                    leadingIcon = { if (kotlin.math.abs(v - speed) < 0.01f) Icon(Icons.Default.Check, contentDescription = null) },
                    onClick = {
                        open = false
                        onPick(v)
                    },
                )
            }
        }
    }
}

/** The Sleep pill; [items] fills its menu and gets a close function. */
@Composable
internal fun SleepMenuButton(
    text: String,
    items: @Composable ColumnScope.(close: () -> Unit) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        FilledTonalButton(onClick = { open = true }) {
            Icon(Icons.Default.Bedtime, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(FeederTokens.Space.sm))
            Text(text)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            items { open = false }
        }
    }
}

/** The two-way switch under the listening card (Chapters | History, Transcript | Chapters). */
@Composable
internal fun PlayerSwitch(
    labels: List<String>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    SingleChoiceSegmentedButtonRow(modifier.fillMaxWidth().padding(top = FeederTokens.Space.xl, bottom = FeederTokens.Space.sm)) {
        labels.forEachIndexed { i, label ->
            SegmentedButton(
                selected = selected == i,
                onClick = { onSelect(i) },
                shape = SegmentedButtonDefaults.itemShape(i, labels.size),
            ) { Text(label) }
        }
    }
}
