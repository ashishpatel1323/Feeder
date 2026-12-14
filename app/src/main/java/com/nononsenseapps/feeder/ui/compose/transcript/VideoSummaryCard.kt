package com.nononsenseapps.feeder.ui.compose.transcript

import android.content.ClipData
import android.content.ClipboardManager
import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Laptop
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Summarize
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.model.videosummary.VideoSummaries
import com.nononsenseapps.feeder.model.videosummary.VideoSummariser
import com.nononsenseapps.feeder.model.videosummary.articleSummaryKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance
import com.nononsenseapps.feeder.model.videosummary.StoredVideoSummary
import com.nononsenseapps.feeder.model.videosummary.VideoSummary
import com.nononsenseapps.feeder.model.videosummary.parseSummaryStamp

/** "Summarise" at the top of a video's transcript (same as the web app's chip). */
@Composable
fun SummariseChip(onClick: () -> Unit) {
    AssistChip(
        onClick = onClick,
        label = { Text(stringResource(R.string.video_summarise)) },
        leadingIcon = { Icon(Icons.Outlined.Summarize, contentDescription = null, modifier = Modifier.size(AssistChipDefaults.IconSize)) },
        modifier = Modifier.padding(top = 4.dp, end = 4.dp),
    )
}

@Composable
private fun claudeName(c: String?): String = stringResource(if (c == VideoSummary.CLOUD || c == "cloud") R.string.video_summary_claude_cloud else R.string.video_summary_claude_code)

/**
 * A video's summary above its transcript (web VideoSummaryCard.tsx): waiting for the Mac,
 * working, failed or done. [m:ss] times in it jump the video there.
 */
@Composable
fun VideoSummaryCard(
    summary: StoredVideoSummary,
    claude: String,
    onSummarise: (String) -> Unit,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val v = summary.v
    val context = LocalContext.current
    var open by rememberSaveable(summary.v.asked) { mutableStateOf(true) }
    val other = if (v.c == VideoSummary.CLOUD) VideoSummary.LOCAL else VideoSummary.CLOUD
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        shape = RoundedCornerShape(12.dp),
        modifier = modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
            when (v.s) {
                VideoSummary.ASKED, VideoSummary.WORKING -> {
                    val waiting = v.s == VideoSummary.ASKED
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                        Text(
                            if (waiting) stringResource(R.string.video_summary_waiting) else stringResource(R.string.video_summary_working, claudeName(v.c)),
                            style = MaterialTheme.typography.titleSmall,
                        )
                    }
                    if (waiting) {
                        Text(
                            stringResource(R.string.video_summary_waiting_info),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                            TextButton(onClick = { onSummarise(VideoSummary.CLOUD) }) {
                                Icon(Icons.Outlined.Cloud, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.video_summary_use_cloud))
                            }
                        }
                    }
                }

                VideoSummary.FAILED -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Summarize, contentDescription = null, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.error)
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.video_summary_failed), style = MaterialTheme.typography.titleSmall)
                    }
                    Text(
                        v.err ?: "",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                        OutlinedButton(onClick = { onSummarise(v.c) }) { Text(stringResource(R.string.video_summary_try_again)) }
                        TextButton(onClick = { onSummarise(other) }) {
                            Icon(if (other == VideoSummary.CLOUD) Icons.Outlined.Cloud else Icons.Outlined.Laptop, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(stringResource(if (other == VideoSummary.CLOUD) R.string.video_summary_use_cloud else R.string.video_summary_use_local))
                        }
                    }
                }

                else -> {
                    val ago = v.at?.takeIf { System.currentTimeMillis() - it >= 60_000 }?.let { DateUtils.getRelativeTimeSpanString(it, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString() }
                    TextButton(
                        onClick = { open = !open },
                        modifier = Modifier.fillMaxWidth(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                    ) {
                        Icon(Icons.Outlined.Summarize, contentDescription = null, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurface)
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.video_summary), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
                        Spacer(Modifier.width(8.dp))
                        Text(
                            listOfNotNull(claudeName(v.via ?: v.c), ago).joinToString(" · "),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            modifier = Modifier.weight(1f),
                        )
                        Icon(if (open) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (open) {
                        Column(modifier = Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
                            SummaryMarkdown(v.text.orEmpty(), onSeek)
                        }
                        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                            IconButton(onClick = {
                                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText(v.t, "# ${v.t}\n\n${v.text.orEmpty()}"))
                            }) {
                                Icon(Icons.Outlined.ContentCopy, contentDescription = stringResource(R.string.video_summary_copy), modifier = Modifier.size(20.dp))
                            }
                            IconButton(onClick = { onSummarise(claude) }) {
                                Icon(Icons.Outlined.Refresh, contentDescription = stringResource(R.string.video_summary_again), modifier = Modifier.size(20.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

private val INLINE =
    Regex("""\[((?:\d+:)?\d{1,2}:\d{2})(?:\s*[–-]\s*(?:\d+:)?\d{1,2}:\d{2})?]|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|`([^`]+)`""")

/** **bold**, *italic*, `code` and [m:ss] times that seek. */
private fun AnnotatedString.Builder.inline(
    text: String,
    timeStyle: SpanStyle,
    onSeek: (Long) -> Unit,
) {
    var last = 0
    for (m in INLINE.findAll(text)) {
        append(text.substring(last, m.range.first))
        val g = m.groupValues
        when {
            g[1].isNotEmpty() -> {
                val ms = parseSummaryStamp(g[1])
                if (ms == null) {
                    append(m.value)
                } else {
                    withLink(LinkAnnotation.Clickable("t$ms", TextLinkStyles(timeStyle)) { onSeek(ms) }) {
                        append(m.value.removePrefix("[").removeSuffix("]"))
                    }
                }
            }
            g[2].isNotEmpty() -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { inline(g[2], timeStyle, onSeek) }
            g[3].isNotEmpty() || g[4].isNotEmpty() -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { inline(g[3].ifEmpty { g[4] }, timeStyle, onSeek) }
            else -> append(g[5])
        }
        last = m.range.last + 1
    }
    append(text.substring(last))
}

/** Enough Markdown for a summary: headings, bullets, numbered lists, paragraphs. */
@Composable
fun SummaryMarkdown(
    text: String,
    onSeek: (Long) -> Unit,
) {
    val timeStyle =
        SpanStyle(
            background = MaterialTheme.colorScheme.secondaryContainer,
            color = MaterialTheme.colorScheme.onSecondaryContainer,
            fontWeight = FontWeight.Medium,
        )
    val blocks = remember(text) { summaryBlocks(text) }
    val body = MaterialTheme.typography.bodyMedium
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (b in blocks) {
            val styled = buildAnnotatedString { inline(b.text, timeStyle, onSeek) }
            when (b.kind) {
                BlockKind.HEADING -> Text(styled, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 4.dp))
                BlockKind.BULLET, BlockKind.NUMBER ->
                    Row {
                        Text(if (b.kind == BlockKind.BULLET) "•" else "${b.n}.", style = body, modifier = Modifier.width(20.dp))
                        Text(styled, style = body)
                    }
                BlockKind.PARAGRAPH -> Text(styled, style = body)
            }
        }
    }
}

internal enum class BlockKind { HEADING, BULLET, NUMBER, PARAGRAPH }

internal data class SummaryBlock(
    val kind: BlockKind,
    val text: String,
    val n: Int = 0,
)

/** The summary's lines as blocks; a paragraph's lines are joined. */
internal fun summaryBlocks(text: String): List<SummaryBlock> {
    val out = mutableListOf<SummaryBlock>()
    val para = mutableListOf<String>()
    var number = 0

    fun flush() {
        if (para.isNotEmpty()) out += SummaryBlock(BlockKind.PARAGRAPH, para.joinToString(" "))
        para.clear()
    }
    for (raw in text.lines()) {
        val line = raw.trim()
        val heading = Regex("^#{1,6}\\s+(.*)$").find(line)
        val bullet = Regex("^[-*+•]\\s+(.*)$").find(line)
        val numbered = Regex("^(\\d+)[.)]\\s+(.*)$").find(line)
        when {
            line.isEmpty() -> flush()
            heading != null -> {
                flush()
                out += SummaryBlock(BlockKind.HEADING, heading.groupValues[1])
            }
            bullet != null -> {
                flush()
                out += SummaryBlock(BlockKind.BULLET, bullet.groupValues[1])
            }
            numbered != null -> {
                flush()
                number = numbered.groupValues[1].toIntOrNull() ?: (number + 1)
                out += SummaryBlock(BlockKind.NUMBER, numbered.groupValues[2], number)
            }
            raw.startsWith("  ") && out.lastOrNull()?.kind.let { it == BlockKind.BULLET || it == BlockKind.NUMBER } && para.isEmpty() -> {
                val prev = out.removeAt(out.lastIndex)
                out += prev.copy(text = "${prev.text} $line")
            }
            else -> para += line
        }
    }
    flush()
    return out
}

/** Summarise an article with the chosen Claude, from anywhere (keeps going if the screen closes). */
@Composable
fun rememberSummariseArticle(): (itemId: Long, claude: String?) -> Unit {
    val di = LocalDI.current
    val summariser: VideoSummariser by di.instance()
    val summaries: VideoSummaries by di.instance()
    val appScope: ApplicationCoroutineScope by di.instance()
    return remember(summariser) {
        { itemId, claude -> appScope.launch { summariser.summariseArticle(itemId, claude ?: summaries.claude.value) } }
    }
}

/** An article's Claude summary, above its text (nothing until one is asked for). */
@Composable
fun ArticleSummaryCard(
    itemId: Long,
    modifier: Modifier = Modifier,
) {
    val di = LocalDI.current
    val summaries: VideoSummaries by di.instance()
    val itemDao: FeedItemDao by di.instance()
    val key by produceState<String?>(null, itemId) {
        value = withContext(Dispatchers.IO) { itemDao.loadFeedItemWithFeed(itemId) }?.let { articleSummaryKey(it.feedUrl.toString(), it.guid) }
    }
    val all by summaries.all.collectAsState()
    val claude by summaries.claude.collectAsState()
    val summarise = rememberSummariseArticle()
    val summary = key?.let { all[it] } ?: return
    VideoSummaryCard(
        summary = summary,
        claude = claude,
        onSummarise = { summarise(itemId, it) },
        onSeek = {},
        modifier = modifier,
    )
}
