package com.nononsenseapps.feeder.ui.compose.highlights

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Draw
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.highlights.Highlight
import com.nononsenseapps.feeder.model.highlights.InkCodec
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

/**
 * An article's (or a book's) handwriting in the Highlights lists: one drawing on the page, not a
 * card for every group of strokes. A few of its parts side by side and how many there are.
 */
@Composable
fun DrawingCard(
    inks: List<Highlight>,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val dark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
    val parts = remember(inks) { inks.mapNotNull { InkCodec.parse(it.ink) } }
    Surface(
        shape = RoundedCornerShape(FeederTokens.Radius.md),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth().clickable(onClick = onOpen),
    ) {
        Column(Modifier.padding(FeederTokens.Space.md), verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Draw, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(FeederTokens.Space.sm))
                Text(stringResource(R.string.drawing_on_page), style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.width(FeederTokens.Space.sm))
                Text(
                    pluralStringResource(R.plurals.drawing_parts, inks.size, inks.size),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm), verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm)) {
                for (d in parts.take(4)) {
                    Canvas(Modifier.size(96.dp, 64.dp)) {
                        // The part fitted into the thumbnail, keeping its shape
                        val scale = minOf(size.width / (d.w * density), size.height / (d.h * density), 2f)
                        translate((size.width - d.w * density * scale) / 2, (size.height - d.h * density * scale) / 2) {
                            drawInkStrokes(d.strokes, dark, density * scale)
                        }
                    }
                }
                if (parts.size > 4) {
                    Text("+${parts.size - 4}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
