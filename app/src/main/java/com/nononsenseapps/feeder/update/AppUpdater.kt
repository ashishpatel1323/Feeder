package com.nononsenseapps.feeder.update

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import com.nononsenseapps.feeder.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit

/** One merge to master, as written into the APK at build time (see app/build.gradle.kts). */
@Serializable
data class ReleaseNote(
    val sha: String,
    val time: Long,
    val version: String,
    val title: String,
)

/** The changes that make up one version day, newest first. */
data class ReleaseDay(
    val day: String,
    val notes: List<ReleaseNote>,
)

/** A newer fork APK on GitHub Releases. */
data class AvailableUpdate(
    val version: String,
    val sha: String,
    val apkUrl: String,
    val apkSize: Long,
    val changes: List<String>,
)

sealed interface UpdateState {
    data object Idle : UpdateState

    data object Checking : UpdateState

    data object UpToDate : UpdateState

    data class Available(
        val update: AvailableUpdate,
    ) : UpdateState

    data class Downloading(
        val update: AvailableUpdate,
        val progress: Float,
    ) : UpdateState

    /** Downloaded; the system installer was (or is about to be) shown. */
    data class ReadyToInstall(
        val update: AvailableUpdate,
        val file: File,
    ) : UpdateState

    data class Failed(
        val message: String,
        val update: AvailableUpdate? = null,
    ) : UpdateState
}

/**
 * Fork APK version and in-app updates.
 *
 * The installed version is the India date of the master commit the APK came from (yy.mm.dd, then
 * .2, .3… for later merges that day). Updates come from the newest non-prerelease GitHub release of
 * the fork (scripts/give-me-apk.sh, tag apk-<sha>), compared with GitHub's compare API so only a
 * build that has commits this one lacks counts as newer. Release builds share one signing key, so
 * the system installer updates in place.
 */
object AppUpdater {
    private const val LOG_TAG = "FEEDER_UPDATER"
    private const val REPO = "ashishpatel1323/Feeder"
    private val zone: ZoneId = ZoneId.of("Asia/Kolkata")
    private val dayFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("yy.MM.dd")

    val version: String get() = BuildConfig.VERSION_NAME
    val sha: String get() = BuildConfig.GIT_SHA
    val shortSha: String get() = BuildConfig.GIT_SHA.take(8)
    val upstreamVersion: String get() = BuildConfig.UPSTREAM_VERSION

    /**
     * Debug builds use another signing key, so an update from GitHub would not install over them.
     * A build without git history (GIT_SHA "unknown") can't tell whether a release is newer.
     */
    val canSelfUpdate: Boolean get() = !BuildConfig.DEBUG && BuildConfig.GIT_SHA.matches(Regex("[0-9a-f]{40}"))

    private val json = Json { ignoreUnknownKeys = true }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client by lazy {
        OkHttpClient
            .Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    private var lastCheck = 0L
    private var job: Job? = null

    /** Checks GitHub at most every 30 minutes unless [force]d. */
    fun check(force: Boolean = false) {
        if (job?.isActive == true) return
        when (_state.value) {
            is UpdateState.Downloading, is UpdateState.ReadyToInstall -> return
            else -> Unit
        }
        if (!force && System.currentTimeMillis() - lastCheck < 30 * 60_000L && _state.value !is UpdateState.Failed) return
        lastCheck = System.currentTimeMillis()
        _state.value = UpdateState.Checking
        job =
            scope.launch {
                _state.value =
                    try {
                        findUpdate()?.let { UpdateState.Available(it) } ?: UpdateState.UpToDate
                    } catch (e: Exception) {
                        Log.w(LOG_TAG, "Update check failed", e)
                        UpdateState.Failed("Couldn't reach GitHub")
                    }
            }
    }

    private fun get(url: String): String? {
        val request =
            Request
                .Builder()
                .url(url)
                .header("Accept", "application/vnd.github+json")
                .build()
        client.newCall(request).execute().use { response ->
            if (response.code == 404) return null
            if (!response.isSuccessful) error("HTTP ${response.code} for $url")
            return response.body.string()
        }
    }

    @Serializable
    private data class GhAsset(
        val name: String,
        val size: Long = 0,
        @SerialName("browser_download_url") val url: String,
    )

    @Serializable
    private data class GhRelease(
        @SerialName("tag_name") val tag: String,
        val name: String? = null,
        @SerialName("target_commitish") val target: String? = null,
        @SerialName("published_at") val publishedAt: String? = null,
        val assets: List<GhAsset> = emptyList(),
    )

    @Serializable
    private data class GhCommitInfo(
        val message: String,
    )

    @Serializable
    private data class GhCommit(
        val sha: String,
        val commit: GhCommitInfo,
    )

    @Serializable
    private data class GhCompare(
        val status: String,
        @SerialName("ahead_by") val aheadBy: Int = 0,
        val commits: List<GhCommit> = emptyList(),
    )

    private fun firstLine(message: String): String = message.substringBefore('\n').trim()

    private val versionRegex = Regex("""\b\d{2}\.\d{2}\.\d{2}(?:\.\d+)?\b""")

    private fun findUpdate(): AvailableUpdate? {
        val body = get("https://api.github.com/repos/$REPO/releases/latest") ?: return null
        val release = json.decodeFromString<GhRelease>(body)
        val apk = release.assets.firstOrNull { it.name.endsWith(".apk") } ?: return null
        // Tags look like apk-<short sha>; target_commitish holds the full one when set
        val releaseSha =
            release.target?.takeIf { it.matches(Regex("[0-9a-f]{40}")) }
                ?: release.tag.removePrefix("apk-").takeIf { it.matches(Regex("[0-9a-f]{7,40}")) }
                ?: return null
        if (sha.startsWith(releaseSha) || releaseSha.startsWith(sha)) return null

        val compare =
            runCatching { get("https://api.github.com/repos/$REPO/compare/$sha...$releaseSha") }
                .getOrNull()
                ?.let { json.decodeFromString<GhCompare>(it) }
        val newer =
            if (compare != null) {
                // ahead: master moved on; diverged: this build came from a branch, master has more
                compare.status == "ahead" || (compare.status == "diverged" && compare.aheadBy > 0)
            } else {
                // This build's commit isn't on GitHub (a local build): go by date
                val published = release.publishedAt?.let { runCatching { Instant.parse(it).epochSecond }.getOrNull() } ?: 0L
                published > BuildConfig.GIT_TIME
            }
        if (!newer) return null

        val changes =
            compare
                ?.commits
                .orEmpty()
                .map { firstLine(it.commit.message) }
                .filter { it.isNotBlank() && !isNoise(it) }
                .reversed()
                .take(40)
        val version =
            versionRegex.find(release.name.orEmpty())?.value
                ?: versionRegex.find(apk.name)?.value
                ?: "build ${releaseSha.take(8)}"
        return AvailableUpdate(
            version = version,
            sha = releaseSha,
            apkUrl = apk.url,
            apkSize = apk.size,
            changes = changes,
        )
    }

    /** Downloads the update, then shows the system installer. */
    fun download(
        context: Context,
        update: AvailableUpdate,
    ) {
        if (job?.isActive == true) return
        val app = context.applicationContext
        _state.value = UpdateState.Downloading(update, 0f)
        job =
            scope.launch {
                val dir = File(app.cacheDir, "updates")
                val file = File(dir, "feeder-${update.sha.take(8)}.apk")
                try {
                    dir.mkdirs()
                    dir.listFiles()?.forEach { it.delete() }
                    val part = File(dir, "${file.name}.part")
                    client.newCall(Request.Builder().url(update.apkUrl).build()).execute().use { response ->
                        if (!response.isSuccessful) error("HTTP ${response.code}")
                        val total = response.body.contentLength().takeIf { it > 0 } ?: update.apkSize
                        response.body.byteStream().use { input ->
                            part.outputStream().use { out ->
                                val buf = ByteArray(64 * 1024)
                                var read = 0L
                                var lastShown = -1
                                while (true) {
                                    val n = input.read(buf)
                                    if (n < 0) break
                                    out.write(buf, 0, n)
                                    read += n
                                    if (total > 0) {
                                        val pct = (read * 100 / total).toInt()
                                        if (pct != lastShown) {
                                            lastShown = pct
                                            _state.value = UpdateState.Downloading(update, pct / 100f)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (!part.renameTo(file)) error("Couldn't save the APK")
                    _state.value = UpdateState.ReadyToInstall(update, file)
                } catch (e: Exception) {
                    Log.w(LOG_TAG, "Update download failed", e)
                    _state.value = UpdateState.Failed("Download failed", update)
                    return@launch
                }
                // Outside the download's try: an installer problem is not a failed download
                withContext(Dispatchers.Main) { install(app, file) }
            }
    }

    /**
     * Hands the APK to the system installer. Without "Install unknown apps" for Feeder, opens that
     * setting first; tapping Install again afterwards carries on.
     */
    fun install(
        context: Context,
        file: File,
    ) {
        val pm = context.packageManager
        if (!pm.canRequestPackageInstalls()) {
            val settings =
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(settings)
            } catch (e: ActivityNotFoundException) {
                Log.w(LOG_TAG, "No unknown-sources settings screen", e)
            }
            return
        }
        try {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.shareimages", file)
            val intent =
                Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (e: Exception) {
            // Keep the downloaded APK so tapping Install again retries without downloading
            Log.w(LOG_TAG, "Couldn't open the installer", e)
            _state.update { current ->
                if (current is UpdateState.ReadyToInstall) current else UpdateState.Failed("Couldn't open the installer")
            }
        }
    }

    private var notesCache: List<ReleaseNote>? = null

    /** Every merge this APK knows about, newest first (written at build time). */
    fun releaseNotes(context: Context): List<ReleaseNote> {
        notesCache?.let { return it }
        val notes =
            runCatching {
                context.assets.open("release_notes.json").bufferedReader().use {
                    json.decodeFromString<List<ReleaseNote>>(it.readText())
                }
            }.getOrElse {
                Log.w(LOG_TAG, "No release notes in this APK", it)
                emptyList()
            }
        notesCache = notes
        return notes
    }

    fun releaseDays(context: Context): List<ReleaseDay> =
        releaseNotes(context)
            .filter { !isNoise(it.title) || it.sha == sha }
            .groupBy { dayOf(it.time) }
            .map { (day, notes) -> ReleaseDay(day, notes) }

    private fun dayOf(time: Long): String =
        Instant
            .ofEpochSecond(time)
            .atZone(zone)
            .format(dayFormat)

    private val prSuffix = Regex("""\s*\(#\d+\)\s*$""")
    private val conventionalPrefix = Regex("""^(fix|feat|chore|refactor|perf|docs|build|ci|style|test)(\([^)]*\))?!?:\s*""", RegexOption.IGNORE_CASE)

    /** "fix(android): text cut off (#211)" → "Text cut off". Same rules as the web app. */
    fun cleanTitle(title: String): String =
        title
            .replace(prSuffix, "")
            .replace(conventionalPrefix, "")
            .trim()
            .replaceFirstChar { it.uppercaseChar() }

    /** Branch merges ("Merge pull request #205 from …") repeat the PR, so they aren't listed. */
    fun isNoise(title: String): Boolean = Regex("^Merge (pull request|branch|remote-tracking)").containsMatchIn(title)
}
