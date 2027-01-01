package com.nononsenseapps.feeder.ui.compose.audiobooks

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.audiobooks.ListenShare
import com.nononsenseapps.feeder.model.audiobooks.ListenStats
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID
import kotlin.math.max

/** The current time, moving on once a minute, so today's bar and the streak keep up while it plays. */
@Composable
internal fun rememberMinute(): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    return now / 60_000 * 60_000
}

/** How far through it is, as a ring with the percentage inside. */
@Composable
internal fun ProgressRing(
    f: Double,
    modifier: Modifier = Modifier,
) {
    val text = ListenShare.percentText(f)
    val label = stringResource(R.string.listen_percent_listened, text)
    Box(modifier.size(64.dp).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
        CircularProgressIndicator(
            progress = { f.toFloat() },
            modifier = Modifier.size(64.dp),
            strokeWidth = 6.dp,
            trackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
        )
        Text(text, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
    }
}

/** One card under the controls (prototype A): ring with position and time left, three tiles, minutes a day over 14 days. */
@Composable
internal fun ListenSummary(
    stats: ListenStats,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val paper = LocalPaperMode.current
    Column(
        modifier
            .fillMaxWidth()
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(FeederTokens.Radius.xl))
            .background(MaterialTheme.colorScheme.surfaceContainerLow, RoundedCornerShape(FeederTokens.Radius.xl))
            .padding(FeederTokens.Space.lg),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ProgressRing(stats.f)
            Column(Modifier.padding(start = FeederTokens.Space.lg)) {
                Text(ListenShare.positionText(context, stats), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                val left = ListenShare.leftText(context, stats)
                if (left.isNotEmpty()) Text(left, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm), modifier = Modifier.fillMaxWidth().padding(top = FeederTokens.Space.lg)) {
            for (t in ListenShare.pageTiles(context, stats)) {
                Column(
                    Modifier
                        .weight(1f)
                        .background(
                            if (paper) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.surfaceContainerHigh,
                            RoundedCornerShape(FeederTokens.Radius.md),
                        ).padding(horizontal = FeederTokens.Space.md, vertical = FeederTokens.Space.sm),
                ) {
                    Text(
                        if (t.fire) "🔥 ${t.value}" else t.value,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(t.label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                }
            }
        }
        val most = max(1, stats.minutes.maxOrNull() ?: 0)
        val barsLabel = stringResource(R.string.listen_minutes_a_day) + ": " + stats.minutes.joinToString(", ")
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.Bottom,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(top = FeederTokens.Space.lg)
                    .height(80.dp)
                    .semantics { contentDescription = barsLabel },
        ) {
            stats.minutes.forEach { m ->
                Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.BottomCenter) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .then(if (m > 0) Modifier.fillMaxHeight(max(0.1f, m.toFloat() / most)) else Modifier.height(4.dp))
                            .background(
                                when {
                                    m <= 0 -> MaterialTheme.colorScheme.surfaceContainerHighest
                                    paper -> MaterialTheme.colorScheme.onSurface
                                    else -> MaterialTheme.colorScheme.primary
                                },
                                RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp, bottomStart = 2.dp, bottomEnd = 2.dp),
                            ),
                    )
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = FeederTokens.Space.sm)) {
            Text(stringResource(R.string.listen_minutes_a_day), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.weight(1f))
            Text(stringResource(R.string.listen_today), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Makes the 9:16 picture and opens the share sheet (WhatsApp status, Instagram story…). */
internal suspend fun shareListening(
    context: Context,
    title: String,
    author: String,
    stats: ListenStats,
    cover: Bitmap?,
) {
    try {
        val file =
            withContext(Dispatchers.Default) {
                val bitmap = ListenShare.render(context, title, author, stats, cover)
                withContext(Dispatchers.IO) {
                    // Own folder, so highlight share pictures are never touched
                    val dir = File(File(context.cacheDir, "shared_images"), "listening").apply { mkdirs() }
                    // Drop only shares older than an hour: a receiving app may still be reading newer ones
                    val cutoff = System.currentTimeMillis() - SHARE_KEEP_MS
                    dir.listFiles()?.filter { it.lastModified() < cutoff }?.forEach { it.deleteRecursively() }
                    // A unique folder per share, so two shares never write the same file
                    val shareDir = File(dir, UUID.randomUUID().toString()).apply { mkdirs() }
                    File(shareDir, ListenShare.fileName(title)).also { f ->
                        f.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
                    }
                }
            }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.shareimages", file)
        val send =
            Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_TEXT, ListenShare.caption(context, title, author, stats))
                clipData = ClipData.newRawUri(null, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
        Toast.makeText(context, R.string.listen_share_failed, Toast.LENGTH_SHORT).show()
    }
}

private const val SHARE_KEEP_MS = 60 * 60 * 1000L
