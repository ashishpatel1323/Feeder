package com.nononsenseapps.feeder.ui.compose.highlights

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Comment
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.highlights.Highlight
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import java.text.DateFormat
import java.util.Calendar
import java.util.Date

/**
 * The top bar's Comments button: a speech bubble with the number of comments on the page. On =
 * comments show under their paragraphs; off = a small bubble where each one is.
 */
@Composable
fun CommentsToggleButton(
    count: Int,
    shown: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = stringResource(if (shown) R.string.comments_hide else R.string.comments_show)
    IconButton(
        onClick = onToggle,
        colors =
            if (shown) {
                IconButtonDefaults.iconButtonColors(
                    containerColor = MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                )
            } else {
                IconButtonDefaults.iconButtonColors()
            },
        modifier = modifier.semantics { contentDescription = "$label ($count)" },
    ) {
        BadgedBox(badge = { Badge { Text(count.toString()) } }) {
            Icon(Icons.AutoMirrored.Outlined.Comment, contentDescription = null)
        }
    }
}

/**
 * The comments on one paragraph's highlights, under the paragraph. With comments hidden, each is a
 * small bubble at the paragraph's end; a tap opens just that one. A tap on a shown comment opens
 * its highlight (colour, edit, share, delete).
 */
@Composable
fun ParagraphComments(
    comments: List<Highlight>,
    shown: Boolean,
    onOpen: (Highlight) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (comments.isEmpty()) return
    var opened by remember(shown) { mutableStateOf(emptySet<String>()) }
    Column(modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (!shown) {
            Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (h in comments) {
                    CommentBubble(open = h.id in opened, onClick = { opened = if (h.id in opened) opened - h.id else opened + h.id })
                }
            }
        }
        for (h in comments) {
            if (shown || h.id in opened) CommentCard(h, onClick = { onOpen(h) })
        }
    }
}

@Composable
fun CommentCard(
    h: Highlight,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val paper = LocalPaperMode.current
    // Tinted in its highlight colour with a bar of that colour, so it stands out from the article text
    val bar = if (paper) Color.Black else Color(h.highlightColor.ink)
    val surface = MaterialTheme.colorScheme.surface
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(FeederTokens.Radius.md),
        color = if (paper) Color.White else bar.copy(alpha = 0.2f).compositeOver(surface),
        border = BorderStroke(if (paper) 2.dp else 1.dp, bar),
        shadowElevation = if (paper) 0.dp else 2.dp,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier
                // Inside the Surface, so the bar is drawn over its background and clipped to its corners
                .drawBehind { drawRect(bar, size = Size(5.dp.toPx(), size.height)) }
                .padding(horizontal = FeederTokens.Space.md, vertical = FeederTokens.Space.sm),
            horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
        ) {
            Icon(
                Icons.AutoMirrored.Outlined.Comment,
                contentDescription = null,
                tint = bar,
                modifier = Modifier.padding(top = 1.dp).size(18.dp),
            )
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    h.note,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = if (paper) Color.Black else MaterialTheme.colorScheme.onSurface,
                )
                val whenText = commentWhen(h.modifiedAt)
                if (whenText.isNotEmpty()) {
                    Text(
                        whenText,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (paper) Color.Black else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun CommentBubble(
    open: Boolean,
    onClick: () -> Unit,
) {
    val paper = LocalPaperMode.current
    val label = stringResource(R.string.comment_open)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(11.dp),
        color = if (open && !paper) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, if (paper) Color.Black else MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.semantics { contentDescription = label; role = Role.Button },
    ) {
        Icon(
            Icons.AutoMirrored.Outlined.Comment,
            contentDescription = null,
            tint = if (paper) Color.Black else MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp).size(16.dp),
        )
    }
}

/** "Today 9:14", "Yesterday", "3 Dec": when a comment was written or last changed (as on the web). */
fun commentWhen(
    at: Long,
    now: Long = System.currentTimeMillis(),
): String {
    if (at <= 0) return ""
    fun day(t: Long) =
        Calendar.getInstance().apply {
            timeInMillis = t
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    val days = Math.round((day(now) - day(at)) / 86_400_000.0).toInt()
    return when (days) {
        0 -> "Today " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at))
        1 -> "Yesterday"
        else -> DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(at))
    }
}
