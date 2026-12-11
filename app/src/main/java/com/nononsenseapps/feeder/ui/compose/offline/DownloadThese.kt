package com.nononsenseapps.feeder.ui.compose.offline

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.model.offline.OfflineDownloader
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance

/** Lists bigger than this ask before downloading (and offer to skip images). */
const val DOWNLOAD_ASK_ABOVE = 100

/** The "Download these" dialog lives outside the ⋮ menu, which closes when it opens. */
@Stable
class DownloadTheseState {
    var ask by mutableStateOf<List<Long>?>(null)
}

@Composable
fun rememberDownloadTheseState(): DownloadTheseState = remember { DownloadTheseState() }

/**
 * Feeds list ⋮ "Download these for offline (N)": every article the list shows (feed or folder,
 * Show filter, Today), with the same full text, images and retention as Settings > Offline reading.
 * Small lists start at once; above [DOWNLOAD_ASK_ABOVE] the dialog asks first.
 */
@Composable
fun DownloadTheseMenuItem(
    state: DownloadTheseState,
    scope: String,
    onDismissMenu: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val di = LocalDI.current
    val repository: Repository by di.instance()
    val downloader: OfflineDownloader by di.instance()
    val offlineMode by repository.offlineMode.collectAsState()
    val job by downloader.state.collectAsState()
    val todo by produceState<List<Long>?>(null, offlineMode, job.running) {
        value = if (offlineMode) emptyList() else downloader.notDownloaded(repository.currentFeedListIds())
    }
    val count = todo?.size
    DropdownMenuItem(
        enabled = !offlineMode && !job.running && (count ?: 0) > 0,
        onClick = {
            onDismissMenu()
            val ids = todo ?: return@DropdownMenuItem
            if (ids.size > DOWNLOAD_ASK_ABOVE) {
                state.ask = ids
            } else {
                downloader.startList(ids, images = true, scope = scope)
            }
        },
        leadingIcon = { Icon(Icons.Outlined.DownloadForOffline, contentDescription = null) },
        modifier = modifier,
        text = {
            Column {
                Text(
                    if (count != null && !offlineMode) {
                        stringResource(R.string.download_these_for_offline_count, count)
                    } else {
                        stringResource(R.string.download_these_for_offline)
                    },
                )
                if (offlineMode) {
                    Text(
                        stringResource(R.string.download_these_go_online_first),
                        style = MaterialTheme.typography.bodySmall,
                    )
                } else if (count == 0) {
                    Text(
                        stringResource(R.string.download_these_nothing),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        },
    )
}

@Composable
fun DownloadTheseDialog(
    state: DownloadTheseState,
    scope: String,
) {
    val ids = state.ask ?: return
    val di = LocalDI.current
    val downloader: OfflineDownloader by di.instance()
    var images by remember { mutableStateOf(true) }
    AlertDialog(
        onDismissRequest = { state.ask = null },
        title = { Text(stringResource(R.string.download_these_title, ids.size)) },
        text = {
            Column {
                Text(stringResource(R.string.download_these_text, scope))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = images, onCheckedChange = { images = it })
                    Text(stringResource(R.string.offline_include_images))
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                state.ask = null
                downloader.startList(ids, images = images, scope = scope)
            }) { Text(stringResource(R.string.download_these_download)) }
        },
        dismissButton = {
            TextButton(onClick = { state.ask = null }) { Text(stringResource(android.R.string.cancel)) }
        },
    )
}

/** Progress of "Download these for offline" under the Feeds list's chips, then its result. */
@Composable
fun DownloadTheseStrip(
    onShowDownloads: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val di = LocalDI.current
    val downloader: OfflineDownloader by di.instance()
    val job by downloader.state.collectAsState()
    val scope = job.scope ?: return
    if (!job.running && job.message.isEmpty()) return
    val paper = LocalPaperMode.current
    val shape = RoundedCornerShape(12.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            modifier
                .padding(horizontal = 12.dp, vertical = 4.dp)
                .fillMaxWidth()
                .then(
                    if (paper) {
                        Modifier.border(1.dp, MaterialTheme.colorScheme.onSurface, shape)
                    } else {
                        Modifier.background(MaterialTheme.colorScheme.secondaryContainer, shape)
                    },
                ).padding(start = 12.dp, top = 8.dp, bottom = 8.dp, end = 4.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Icon(Icons.Outlined.DownloadForOffline, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            if (job.running) {
                Text(stringResource(R.string.download_these_running), style = MaterialTheme.typography.titleSmall)
                Text(
                    stringResource(R.string.download_these_progress, job.done, job.total, scope),
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(
                    progress = { if (job.total > 0) job.done.toFloat() / job.total else 0f },
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                Text(
                    if (job.failed > 0) {
                        stringResource(R.string.download_these_done_failed, job.done, job.failed)
                    } else if (job.total > 0 && job.done < job.total) {
                        job.message
                    } else {
                        stringResource(R.string.download_these_done, job.done)
                    },
                    style = MaterialTheme.typography.titleSmall,
                )
                Text(scope, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (job.running) {
            TextButton(onClick = downloader::stop) { Text(stringResource(R.string.offline_stop)) }
        } else {
            if (job.done > 0) {
                TextButton(onClick = {
                    downloader.dismiss()
                    onShowDownloads()
                }) { Text(stringResource(R.string.download_these_show)) }
            }
            IconButton(onClick = downloader::dismiss) {
                Icon(Icons.Default.Close, contentDescription = stringResource(R.string.close_menu))
            }
        }
    }
}

/** "2 days 5 h", "5 h 12 min", "12 min", "just now". */
@Composable
fun offlineDurationText(ms: Long): String {
    val min = (ms / 60_000).coerceAtLeast(0).toInt()
    val h = min / 60
    val d = h / 24
    return when {
        min < 1 -> stringResource(R.string.offline_duration_now)
        min < 60 -> stringResource(R.string.offline_duration_min, min)
        h < 24 && min % 60 == 0 -> stringResource(R.string.offline_duration_hours, h)
        h < 24 -> stringResource(R.string.offline_duration_hours_min, h, min % 60)
        h % 24 == 0 -> pluralStringResource(R.plurals.offline_duration_days, d, d)
        else -> pluralStringResource(R.plurals.offline_duration_days_hours, d, d, h % 24)
    }
}

/**
 * Offline mode, on every screen: a slim dark bar under the status bar, "Offline since Tue 9:40 ·
 * 2 days 5 h", with Go online. It stays until Offline mode is switched off.
 */
@Composable
fun OfflineBanner(modifier: Modifier = Modifier) {
    val di = LocalDI.current
    val repository: Repository by di.instance()
    val offlineMode by repository.offlineMode.collectAsState()
    val since by repository.offlineSince.collectAsState()
    if (!offlineMode) return
    val context = LocalContext.current
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            delay(30_000)
        }
    }
    val coroutineScope = rememberCoroutineScope()
    val paper = LocalPaperMode.current
    val bg = if (paper) Color.Black else Color(0xFF2F3631)
    val fg = Color(0xFFEEF3EF)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier =
            modifier
                .fillMaxWidth()
                // Below the status bar, so its (dark) icons stay readable
                .windowInsetsPadding(WindowInsets.statusBars)
                .background(bg)
                .padding(start = 16.dp, end = 8.dp, top = 2.dp, bottom = 2.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Icon(Icons.Default.CloudOff, contentDescription = null, tint = fg, modifier = Modifier.size(18.dp))
        val text =
            if (since > 0) {
                val sinceLabel =
                    DateUtils.formatDateTime(
                        context,
                        since,
                        when {
                            DateUtils.isToday(since) -> DateUtils.FORMAT_SHOW_TIME
                            now - since < 6 * DateUtils.DAY_IN_MILLIS ->
                                DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_ABBREV_WEEKDAY
                            else -> DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH
                        },
                    )
                stringResource(R.string.offline_banner_since, sinceLabel, offlineDurationText(now - since))
            } else {
                stringResource(R.string.offline_banner_on)
            }
        Text(
            text,
            color = fg,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Button(
            onClick = { coroutineScope.launch { repository.setOfflineMode(false) } },
            colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = if (paper) Color.Black else Color(0xFF1F7A4D)),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
        ) { Text(stringResource(R.string.go_online)) }
    }
}
