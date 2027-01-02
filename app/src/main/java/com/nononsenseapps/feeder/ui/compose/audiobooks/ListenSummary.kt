package com.nononsenseapps.feeder.ui.compose.audiobooks

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Environment
import android.provider.MediaStore
import android.widget.Toast
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.core.graphics.drawable.toBitmap
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.audiobooks.ListenShare
import com.nononsenseapps.feeder.model.audiobooks.ListenStats
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(t.label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                }
            }
        }
        ListenBars(stats, Modifier.padding(top = FeederTokens.Space.lg))
    }
}

/**
 * Minutes a day over 14 days: each day's number above its bar, a dashed average line (days before
 * the book was started don't count), weekday letters under, and one very long day drawn cut.
 */
@Composable
private fun ListenBars(
    stats: ListenStats,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val paper = LocalPaperMode.current
    val n = stats.minutes.size
    val (cap, cut) = remember(stats.minutes) { ListenShare.barScale(stats.minutes) }
    val since = ListenShare.sinceText(context, stats)
    val avgText = stringResource(R.string.listen_avg_a_day, stats.avg)
    val avgRest = stringResource(R.string.listen_avg_a_day_rest)
    val barsLabel = "$avgText $avgRest, $since. " + stringResource(R.string.listen_minutes_a_day) + ": " + stats.minutes.drop(stats.first).joinToString(", ")
    val measurer = rememberTextMeasurer()
    val numberStyle = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold)
    val barColor = if (paper) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.primary
    val emptyColor = MaterialTheme.colorScheme.surfaceContainerHighest
    val outline = MaterialTheme.colorScheme.outlineVariant
    val avgColor = if (paper) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error
    Column(modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.fillMaxWidth()) {
            Text(avgText, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text(
                " $avgRest",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(since, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Canvas(
            Modifier
                .fillMaxWidth()
                .padding(top = FeederTokens.Space.md)
                .height(112.dp)
                .semantics { contentDescription = barsLabel },
        ) {
            val gap = 6.dp.toPx()
            val labelRoom = 16.dp.toPx()
            val plotH = size.height - labelRoom
            val bw = (size.width - gap * (n - 1)) / n
            val stub = 4.dp.toPx()
            val r = 4.dp.toPx()
            fun yOf(m: Float) = size.height - minOf(1f, m / cap) * plotH
            if (stats.avg > 0 && stats.first < n) {
                val y = yOf(stats.avg.toFloat())
                drawLine(avgColor, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx())))
            }
            stats.minutes.forEachIndexed { k, m ->
                val x = k * (bw + gap)
                val pre = k < stats.first
                var top = size.height - stub
                when {
                    pre ->
                        drawRoundRect(
                            outline,
                            Offset(x, size.height - stub),
                            Size(bw, stub),
                            CornerRadius(r / 2),
                            style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3f, 3f))),
                        )
                    m > 0 -> {
                        top = minOf(yOf(m.toFloat()), size.height - plotH * 0.08f)
                        val bar =
                            Path().apply {
                                addRoundRect(
                                    RoundRect(
                                        Rect(x, top, x + bw, size.height),
                                        topLeft = CornerRadius(r),
                                        topRight = CornerRadius(r),
                                        bottomLeft = CornerRadius(r / 2),
                                        bottomRight = CornerRadius(r / 2),
                                    ),
                                )
                            }
                        if (k == cut) {
                            // A slanted gap near the top says "taller than shown"
                            val gapPath =
                                Path().apply {
                                    moveTo(x - 2, top + 14.dp.toPx())
                                    lineTo(x + bw + 2, top + 9.dp.toPx())
                                    lineTo(x + bw + 2, top + 6.dp.toPx())
                                    lineTo(x - 2, top + 11.dp.toPx())
                                    close()
                                }
                            clipPath(gapPath, ClipOp.Difference) { drawPath(bar, barColor) }
                        } else {
                            drawPath(bar, barColor)
                        }
                    }
                    else -> drawRoundRect(emptyColor, Offset(x, size.height - stub), Size(bw, stub), CornerRadius(r / 2))
                }
                if (!pre) {
                    val label = measurer.measure(m.toString(), numberStyle)
                    drawText(label, topLeft = Offset(x + (bw - label.size.width) / 2, top - label.size.height - 2.dp.toPx()))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth().padding(top = FeederTokens.Space.xs)) {
            stats.days.forEachIndexed { k, d ->
                val today = k == n - 1
                Text(
                    ListenShare.weekdayLetter(d),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = if (today) FontWeight.Bold else FontWeight.Normal,
                    color = if (today) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

/** A share target shown as a round button under the picture, like the CheckvistM share sheet. */
private data class ShareApp(
    val pkg: String,
    val label: String,
    val icon: Bitmap,
)

/** WhatsApp and Telegram, when installed, with their own app icons. */
private fun installedShareApps(context: Context): List<ShareApp> {
    val pm = context.packageManager
    fun find(
        label: String,
        vararg pkgs: String,
    ): ShareApp? =
        pkgs.firstNotNullOfOrNull { pkg ->
            try {
                ShareApp(pkg, label, pm.getApplicationIcon(pkg).toBitmap(144, 144))
            } catch (e: Exception) {
                null
            }
        }
    return listOfNotNull(
        find(context.getString(R.string.listen_share_whatsapp), "com.whatsapp", "com.whatsapp.w4b"),
        find(context.getString(R.string.listen_share_telegram), "org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram"),
    )
}

/**
 * Share first shows the 9:16 picture, then the ways to send it: WhatsApp, Telegram, Save image, More.
 * Tapping the picture opens the system share sheet too.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ListenShareSheet(
    title: String,
    author: String,
    stats: ListenStats,
    cover: Bitmap?,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val paper = LocalPaperMode.current
    val scope = rememberCoroutineScope()
    // The picture keeps the numbers from when Share was tapped
    val shot = remember { stats }
    var picture by remember { mutableStateOf<Bitmap?>(null) }
    var failed by remember { mutableStateOf(false) }
    val apps = remember { installedShareApps(context) }
    LaunchedEffect(Unit) {
        try {
            picture = withContext(Dispatchers.Default) { ListenShare.render(context, title, author, shot, cover) }
        } catch (e: Exception) {
            failed = true
        }
    }
    LaunchedEffect(failed) {
        if (failed) {
            Toast.makeText(context, R.string.listen_share_failed, Toast.LENGTH_SHORT).show()
            onDismiss()
        }
    }
    val caption = ListenShare.caption(context, title, author, shot)
    fun send(pkg: String?) {
        val bmp = picture ?: return
        scope.launch { sendListenPicture(context, title, caption, bmp, pkg) }
    }
    val greyscale = if (paper) ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) }) else null
    val maxPicture = (LocalConfiguration.current.screenHeightDp * 0.55f).dp

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxWidth().padding(horizontal = FeederTokens.Space.lg).padding(bottom = FeederTokens.Space.xl),
        ) {
            val pictureLabel = stringResource(R.string.listen_share_picture, title, ListenShare.percentText(shot.f))
            Box(
                contentAlignment = Alignment.Center,
                modifier =
                    Modifier
                        .heightIn(max = maxPicture)
                        .aspectRatio(9f / 16f)
                        .clip(RoundedCornerShape(FeederTokens.Radius.lg))
                        .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                        .clickable(enabled = picture != null, onClickLabel = stringResource(R.string.listen_share_more)) { send(null) }
                        .semantics { contentDescription = pictureLabel },
            ) {
                val bmp = picture
                if (bmp == null) {
                    CircularProgressIndicator()
                } else {
                    Image(bmp.asImageBitmap(), contentDescription = null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                }
            }
            Text(
                stringResource(R.string.listen_share_hint),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = FeederTokens.Space.md),
            )
            Row(horizontalArrangement = Arrangement.SpaceEvenly, modifier = Modifier.fillMaxWidth()) {
                val ready = picture != null
                for (app in apps) {
                    ShareTarget(app.label, enabled = ready, onClick = { send(app.pkg) }) {
                        Image(app.icon.asImageBitmap(), contentDescription = null, colorFilter = greyscale, modifier = Modifier.fillMaxSize())
                    }
                }
                ShareTarget(stringResource(R.string.listen_share_save), enabled = ready, onClick = {
                    val bmp = picture ?: return@ShareTarget
                    scope.launch {
                        val ok = saveListenPicture(context, title, bmp)
                        Toast.makeText(context, if (ok) R.string.listen_share_saved else R.string.listen_share_save_failed, Toast.LENGTH_SHORT).show()
                    }
                }) { Icon(Icons.Default.Download, contentDescription = null) }
                ShareTarget(stringResource(R.string.listen_share_more), enabled = ready, onClick = { send(null) }) {
                    Icon(Icons.Default.Share, contentDescription = null)
                }
            }
        }
    }
}

/** A round target with its name under it. The whole target is one button, named by its label for TalkBack. */
@Composable
private fun ShareTarget(
    label: String,
    enabled: Boolean,
    onClick: () -> Unit,
    icon: @Composable () -> Unit,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier =
            Modifier
                .width(80.dp)
                .clip(RoundedCornerShape(FeederTokens.Radius.lg))
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(vertical = FeederTokens.Space.xs)
                .semantics(mergeDescendants = true) { contentDescription = label },
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier =
                Modifier
                    .size(56.dp)
                    .clip(CircleShape)
                    .background(
                        if (enabled) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerHighest,
                    ),
        ) {
            CompositionLocalProvider(
                LocalContentColor provides
                    if (enabled) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
            ) { icon() }
        }
        Text(
            label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = FeederTokens.Space.sm),
        )
    }
}

/** Writes the picture to its own cache folder and sends it to one app, or to the system share sheet. */
private suspend fun sendListenPicture(
    context: Context,
    title: String,
    caption: String,
    bitmap: Bitmap,
    pkg: String?,
) {
    try {
        val file =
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
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.shareimages", file)
        val send =
            Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_TEXT, caption)
                clipData = ClipData.newRawUri(null, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        val open =
            if (pkg != null) {
                Intent(send).setPackage(pkg)
            } else {
                Intent.createChooser(send, null)
            }
        try {
            context.startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            // The app went away since the sheet opened: fall back to the system share sheet
            context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    } catch (e: Exception) {
        Toast.makeText(context, R.string.listen_share_failed, Toast.LENGTH_SHORT).show()
    }
}

/** Saves the picture to Pictures/Feeder. */
private suspend fun saveListenPicture(
    context: Context,
    title: String,
    bitmap: Bitmap,
): Boolean =
    withContext(Dispatchers.IO) {
        try {
            val values =
                ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, ListenShare.fileName(title))
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Feeder")
                }
            val uri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return@withContext false
            context.contentResolver.openOutputStream(uri)?.use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) } != null
        } catch (e: Exception) {
            false
        }
    }

private const val SHARE_KEEP_MS = 60 * 60 * 1000L
