package com.nononsenseapps.feeder.ui.compose.settings

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.outlined.BugReport
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.crashlog.CrashEntry
import com.nononsenseapps.feeder.crashlog.CrashLog
import com.nononsenseapps.feeder.ui.compose.components.ConfirmDeleteDialog
import com.nononsenseapps.feeder.ui.compose.components.DeleteScope
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

/**
 * The crashes (and caught errors) on this phone, newest first. Tap one to read it; Share sends it
 * as text (to a chat with Claude, email…), Copy puts it on the clipboard.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CrashLogScreen(
    onNavigateUp: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val entries by CrashLog.entries.collectAsState()
    var open by rememberSaveable { mutableStateOf<String?>(entries.firstOrNull()?.id) }
    var menu by remember { mutableStateOf(false) }
    var confirmClear by remember { mutableStateOf(false) }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.crash_log)) },
                navigationIcon = {
                    IconButton(onClick = onNavigateUp) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.go_back))
                    }
                },
                actions = {
                    if (entries.isNotEmpty()) {
                        IconButton(onClick = { shareAll(context, entries.joinToString("\n\n----------\n\n") { CrashLog.shareText(it) }) }) {
                            Icon(Icons.Filled.Share, contentDescription = stringResource(R.string.crash_log_share_all))
                        }
                        IconButton(onClick = { menu = true }) {
                            Icon(Icons.Filled.MoreVert, contentDescription = stringResource(R.string.open_menu))
                        }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.crash_log_clear), color = MaterialTheme.colorScheme.error) },
                                onClick = {
                                    menu = false
                                    confirmClear = true
                                },
                            )
                        }
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(Modifier.padding(padding).fillMaxSize()) {
            item {
                Text(
                    stringResource(if (entries.isEmpty()) R.string.crash_log_empty else R.string.crash_log_help),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
                )
            }
            items(entries, key = { it.id }) { e ->
                CrashRow(
                    entry = e,
                    expanded = open == e.id,
                    onToggle = { open = if (open == e.id) null else e.id },
                    onShare = { share(context, CrashLog.shareText(e)) },
                    onCopy = { copy(context, CrashLog.shareText(e)) },
                )
                HorizontalDivider()
            }
        }
    }

    if (confirmClear) {
        ConfirmDeleteDialog(
            title = stringResource(R.string.crash_log_clear_title),
            itemName = stringResource(R.string.crash_log_clear_item, entries.size),
            scope = DeleteScope.THIS_DEVICE,
            onConfirm = {
                confirmClear = false
                CrashLog.clear()
            },
            onDismiss = { confirmClear = false },
        )
    }
}

@Composable
private fun CrashRow(
    entry: CrashEntry,
    expanded: Boolean,
    onToggle: () -> Unit,
    onShare: () -> Unit,
    onCopy: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().animateContentSize()) {
        ListItem(
            modifier = Modifier.clickable(onClick = onToggle),
            leadingContent = {
                Icon(
                    when (entry.kind) {
                        CrashLog.KIND_ANR -> Icons.Outlined.Timer
                        CrashLog.KIND_MEMORY -> Icons.Outlined.Memory
                        CrashLog.KIND_CAUGHT -> Icons.Outlined.Info
                        CrashLog.KIND_NATIVE -> Icons.Outlined.BugReport
                        else -> Icons.Outlined.ErrorOutline
                    },
                    contentDescription = null,
                    tint = if (entry.kind == CrashLog.KIND_CAUGHT) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
            },
            headlineContent = { Text(CrashLog.kindLabel(entry.kind)) },
            supportingContent = {
                Text(
                    "${CrashLog.clock(entry.at)}\n${entry.title}",
                    maxLines = if (expanded) 6 else 3,
                    overflow = TextOverflow.Ellipsis,
                )
            },
        )
        if (expanded) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                modifier = Modifier.padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, bottom = FeederTokens.Space.sm),
            ) {
                OutlinedButton(onClick = onShare) {
                    Icon(Icons.Filled.Share, contentDescription = null)
                    Text(stringResource(R.string.share), modifier = Modifier.padding(start = FeederTokens.Space.sm))
                }
                OutlinedButton(onClick = onCopy) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = null)
                    Text(stringResource(R.string.crash_log_copy), modifier = Modifier.padding(start = FeederTokens.Space.sm))
                }
            }
            Surface(
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                shape = RoundedCornerShape(FeederTokens.Radius.md),
                modifier = Modifier.padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, bottom = FeederTokens.Space.lg).heightIn(max = 480.dp),
            ) {
                SelectionContainer {
                    Text(
                        entry.text,
                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                        modifier =
                            Modifier
                                .verticalScroll(rememberScrollState())
                                .horizontalScroll(rememberScrollState())
                                .padding(FeederTokens.Space.md),
                    )
                }
            }
        }
    }
}

private fun share(
    context: Context,
    text: String,
) {
    val send =
        Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Feeder crash log")
            putExtra(Intent.EXTRA_TEXT, text.take(400_000))
        }
    context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** Every entry as one text file: too long for the text of a share. */
private fun shareAll(
    context: Context,
    text: String,
) {
    val dir = java.io.File(context.cacheDir, "crash_log").apply { mkdirs() }
    val file = java.io.File(dir, "feeder-crash-log.txt").apply { writeText(text) }
    val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.shareimages", file)
    val send =
        Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Feeder crash log")
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
}

private fun copy(
    context: Context,
    text: String,
) {
    context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Feeder crash log", text))
    Toast.makeText(context, R.string.crash_log_copied, Toast.LENGTH_SHORT).show()
}
