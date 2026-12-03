package com.nononsenseapps.feeder.ui.compose.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.update.AppUpdater
import com.nononsenseapps.feeder.update.AvailableUpdate
import com.nononsenseapps.feeder.update.UpdateState

/**
 * Settings rows: Version (opens What's new) and, when GitHub has a newer fork APK, Update.
 * Checks GitHub when Settings opens (at most every 30 minutes).
 */
@Composable
fun VersionSettings(
    onWhatsNew: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val state by AppUpdater.state.collectAsState()
    LaunchedEffect(Unit) {
        if (AppUpdater.canSelfUpdate) AppUpdater.check()
    }

    ExternalSetting(
        currentValue = stringResource(R.string.app_version_summary, AppUpdater.version, AppUpdater.shortSha),
        title = stringResource(R.string.app_version),
        onClick = onWhatsNew,
        modifier = modifier,
        icon = { Icon(Icons.Outlined.Info, contentDescription = null) },
    )

    if (!AppUpdater.canSelfUpdate) return
    val s = state
    val update =
        when (s) {
            is UpdateState.Available -> s.update
            is UpdateState.Downloading -> s.update
            is UpdateState.ReadyToInstall -> s.update
            is UpdateState.Failed -> s.update
            else -> null
        } ?: return
    ExternalSetting(
        currentValue = updateStatus(s, update),
        title = stringResource(R.string.update_to, update.version),
        onClick = { onUpdateTap(context, s, update) },
        icon = {
            Icon(
                Icons.Outlined.SystemUpdate,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
            )
        },
    )
}

@Composable
private fun updateStatus(
    s: UpdateState,
    update: AvailableUpdate,
): String =
    when (s) {
        is UpdateState.Downloading -> stringResource(R.string.update_downloading, (s.progress * 100).toInt())
        is UpdateState.ReadyToInstall -> stringResource(R.string.update_ready)
        is UpdateState.Failed -> stringResource(R.string.update_failed, s.message)
        else -> stringResource(R.string.update_tap_to_install, sizeLabel(update.apkSize))
    }

private fun onUpdateTap(
    context: android.content.Context,
    s: UpdateState,
    update: AvailableUpdate,
) {
    when (s) {
        is UpdateState.Downloading -> Unit
        is UpdateState.ReadyToInstall -> AppUpdater.install(context, s.file)
        else -> AppUpdater.download(context, update)
    }
}

private fun sizeLabel(bytes: Long): String = if (bytes <= 0) "APK" else "${(bytes + 500_000) / 1_000_000} MB"

/** Settings > Version: the update (if any), then every version's changes, newest first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WhatsNewScreen(
    onNavigateUp: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val state by AppUpdater.state.collectAsState()
    val days = remember { AppUpdater.releaseDays(context) }
    LaunchedEffect(Unit) {
        if (AppUpdater.canSelfUpdate) AppUpdater.check()
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.whats_new)) },
                navigationIcon = {
                    IconButton(onClick = onNavigateUp) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.go_back))
                    }
                },
                actions = {
                    if (AppUpdater.canSelfUpdate) {
                        IconButton(
                            onClick = { AppUpdater.check(force = true) },
                            enabled = state !is UpdateState.Checking && state !is UpdateState.Downloading,
                        ) {
                            Icon(Icons.Outlined.Refresh, contentDescription = stringResource(R.string.update_check))
                        }
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(Modifier.padding(padding).fillMaxSize()) {
            item {
                Column(Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm)) {
                    Text(
                        stringResource(R.string.app_version_summary, AppUpdater.version, AppUpdater.shortSha),
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        listOfNotNull(
                            stringResource(R.string.update_based_on, AppUpdater.upstreamVersion),
                            when (state) {
                                UpdateState.Checking -> stringResource(R.string.update_checking)
                                UpdateState.UpToDate -> stringResource(R.string.update_up_to_date)
                                // Failures with no update to retry (GitHub unreachable): refresh retries
                                is UpdateState.Failed -> (state as UpdateState.Failed).takeIf { it.update == null }?.message
                                else -> null
                            },
                        ).joinToString(" · "),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            val s = state
            val update =
                when (s) {
                    is UpdateState.Available -> s.update
                    is UpdateState.Downloading -> s.update
                    is UpdateState.ReadyToInstall -> s.update
                    is UpdateState.Failed -> s.update
                    else -> null
                }
            if (AppUpdater.canSelfUpdate && update != null) {
                item { UpdateCard(s, update) }
            }
            if (days.isEmpty()) {
                item {
                    Text(
                        stringResource(R.string.whats_new_empty),
                        modifier = Modifier.padding(FeederTokens.Space.lg),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            days.forEachIndexed { i, day ->
                item(key = "day-${day.day}") {
                    if (i > 0 || update != null) HorizontalDivider()
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.lg, top = FeederTokens.Space.lg, bottom = FeederTokens.Space.xs),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                    ) {
                        Text(
                            day.day,
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.semantics { heading() },
                        )
                        if (day.notes.any { it.sha == AppUpdater.sha }) {
                            Text(
                                stringResource(R.string.update_installed),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
                items(day.notes, key = { it.sha }) { note ->
                    ChangeLine(
                        text = AppUpdater.cleanTitle(note.title),
                        version = note.version.takeIf { day.notes.size > 1 },
                        installed = note.sha == AppUpdater.sha,
                    )
                }
            }
            item { Spacer(Modifier.height(FeederTokens.Space.xxl)) }
        }
    }
}

@Composable
private fun UpdateCard(
    s: UpdateState,
    update: AvailableUpdate,
) {
    val context = LocalContext.current
    Card(
        modifier = Modifier.fillMaxWidth().padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
    ) {
        Column(Modifier.padding(FeederTokens.Space.lg), verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm)) {
            Text(stringResource(R.string.update_available), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            Text(stringResource(R.string.update_to, update.version), style = MaterialTheme.typography.titleMedium)
            if (update.changes.isNotEmpty()) {
                Text(stringResource(R.string.update_in_this_update), style = MaterialTheme.typography.labelMedium)
                update.changes.forEach { Text("• ${AppUpdater.cleanTitle(it)}", style = MaterialTheme.typography.bodyMedium) }
            }
            when (s) {
                is UpdateState.Downloading -> {
                    LinearProgressIndicator(progress = { s.progress }, modifier = Modifier.fillMaxWidth())
                    Text(stringResource(R.string.update_downloading, (s.progress * 100).toInt()), style = MaterialTheme.typography.bodySmall)
                }
                is UpdateState.ReadyToInstall ->
                    Button(onClick = { AppUpdater.install(context, s.file) }) { Text(stringResource(R.string.update_install)) }
                else -> {
                    if (s is UpdateState.Failed) {
                        Text(s.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    }
                    Button(onClick = { AppUpdater.download(context, update) }) {
                        Text(stringResource(R.string.update_to, update.version) + " · " + sizeLabel(update.apkSize))
                    }
                }
            }
        }
    }
}

@Composable
private fun ChangeLine(
    text: String,
    version: String?,
    installed: Boolean,
) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.xs),
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
    ) {
        Text("•", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Column(Modifier.weight(1f)) {
            Text(text, style = MaterialTheme.typography.bodyMedium)
            if (version != null) {
                Text(
                    if (installed) "$version · ${stringResource(R.string.update_installed)}" else version,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
