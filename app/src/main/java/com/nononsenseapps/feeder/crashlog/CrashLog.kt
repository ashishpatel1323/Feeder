package com.nononsenseapps.feeder.crashlog

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File
import java.io.InputStream
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/** One crash, or an error the app caught and lived through. */
data class CrashEntry(
    /** File name, which also orders the entries */
    val id: String,
    /** When it happened (ms since epoch) */
    val at: Long,
    val kind: String,
    /** One line: the exception, or why Android closed the app */
    val title: String,
    /** Everything: what was going on, the stack trace, app and phone details */
    val text: String,
)

/**
 * The crash log behind Settings > Crash log, kept on this phone only (files/crash-log, newest 30).
 *
 * - Crashes in Kotlin/Java code: a default uncaught exception handler writes the stack trace, then
 *   lets Android close the app as before.
 * - Errors in background work ([recordCaught], from [com.nononsenseapps.feeder.ApplicationCoroutineScope]):
 *   logged, and the app keeps running instead of closing.
 * - Everything the app itself can't catch (crashes in native code such as Whisper, "not
 *   responding", killed for memory): read from Android's own record of why the app last closed
 *   (ApplicationExitInfo) the next time it starts, with the native backtrace or ANR trace when
 *   Android has one.
 *
 * What was playing or being transcribed ([breadcrumb]) is written next to it, so a crash that
 * closes the app at once still says what it was doing.
 */
object CrashLog {
    const val KIND_CRASH = "crash"
    const val KIND_NATIVE = "native"
    const val KIND_ANR = "anr"
    const val KIND_MEMORY = "memory"
    const val KIND_CAUGHT = "caught"
    const val KIND_OTHER = "other"

    private const val LOG_TAG = "FEEDER_CRASH_LOG"
    private const val KEEP = 30
    private const val MAX_TEXT = 60_000
    private const val PREFS = "crash_log"
    private const val LAST_EXIT = "last_exit_ts"

    @Volatile
    private var dir: File? = null

    @Volatile
    private var appInfo: String = ""
    private val writer = Executors.newSingleThreadExecutor { r -> Thread(r, "feeder-crash-log").apply { isDaemon = true } }

    private val crumbs = linkedMapOf<String, String>()
    private val rawCrumbs = HashMap<String, String>()
    private var crumbFile: File? = null

    /** Freed when the app crashes, so the crash entry can still be written when memory ran out. */
    @Volatile
    private var reserve: ByteArray? = ByteArray(256 * 1024)

    /** What was going on when the app last closed (read at start, before this run's crumbs). */
    private var previousCrumbs: String = ""
    private var previousCrumbsAt: Long = 0L

    private val _entries = MutableStateFlow<List<CrashEntry>>(emptyList())

    /** Newest first. */
    val entries: StateFlow<List<CrashEntry>> = _entries.asStateFlow()

    /** Call first thing in Application.onCreate. */
    fun install(context: Context) {
        val app = context.applicationContext
        val d = File(app.filesDir, "crash-log").apply { mkdirs() }
        dir = d
        appInfo = appInfo(app)
        crumbFile =
            File(d, "breadcrumbs.txt").also { f ->
                if (f.isFile) {
                    previousCrumbs = runCatching { f.readText() }.getOrDefault("")
                    previousCrumbsAt = f.lastModified()
                    f.delete()
                }
            }
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, e ->
            // Out of memory, writing the entry needs memory too: give back the reserve first
            reserve = null
            val at = System.currentTimeMillis()
            try {
                // Written here and now: the process is about to end
                write(KIND_CRASH, at, e.oneLine(), body("Crashed on thread \"${thread.name}\"", e.stackText(), crumbsNow()))
            } catch (_: Throwable) {
                // The full entry didn't fit (usually out of memory): at least say what it was
                try {
                    write(KIND_CRASH, at, e.javaClass.name, "Crashed on thread \"${thread.name}\": ${e.javaClass.name}: ${e.message?.take(200)}")
                } catch (_: Throwable) {
                }
            }
            previous?.uncaughtException(thread, e)
        }
        writer.execute {
            importExitReasons(app)
            reload()
        }
    }

    /** An error in background work that the app lived through. */
    fun recordCaught(
        e: Throwable,
        where: String = "",
    ) {
        Log.e(LOG_TAG, "Caught in background work $where", e)
        val d = dir ?: return
        val at = System.currentTimeMillis()
        val crumbsNow = crumbsNow()
        writer.execute {
            runCatching {
                // The same error again within a minute (a loop that keeps failing) is written once
                val title = e.oneLine()
                val recent = _entries.value.firstOrNull { it.kind == KIND_CAUGHT && it.title == title && at - it.at < 60_000 }
                if (recent == null) {
                    write(KIND_CAUGHT, at, title, body("Error in background work${if (where.isNotBlank()) " ($where)" else ""}. Feeder kept running.", e.stackText(), crumbsNow))
                    reload()
                }
            }.onFailure { Log.w(LOG_TAG, "Could not write the crash log in $d", it) }
        }
    }

    /**
     * Notes what the app is doing now (e.g. "Audiobook" -> "Playing Dune, ch. 3, 1:02:10"), or
     * clears it with null. Kept on disk, so it is there after a crash that closes the app at once.
     */
    fun breadcrumb(
        key: String,
        value: String?,
        /** Wait until it is on disk: before native code that may take the app down with it */
        flush: Boolean = false,
    ) {
        val written =
            synchronized(crumbs) {
                if (rawCrumbs[key] == value) return
                if (value == null) {
                    rawCrumbs.remove(key)
                    crumbs.remove(key)
                } else {
                    rawCrumbs[key] = value
                    crumbs[key] = "$value  (since ${clock(System.currentTimeMillis())})"
                }
                val text = crumbs.entries.joinToString("\n") { "${it.key}: ${it.value}" }
                val f = crumbFile ?: return
                // Queued inside the lock, so the writes keep the order of the changes
                writer.submit { runCatching { f.writeText(text) } }
            }
        // Best-effort on purpose: the breadcrumb is diagnostic only, so a slow or failed write
        // never holds up transcription past this 1 s wait. The crash itself is still logged.
        if (flush) runCatching { written.get(1, java.util.concurrent.TimeUnit.SECONDS) }
    }

    /** Deletes every entry (this phone only). */
    fun clear() {
        writer.execute {
            dir?.listFiles { f -> f.name.endsWith(".txt") && f.name != "breadcrumbs.txt" }?.forEach { it.delete() }
            reload()
        }
    }

    /** The newest entry's one-line summary, for the Settings row. */
    fun summary(e: CrashEntry): String = "${kindLabel(e.kind)} · ${clock(e.at)}"

    fun kindLabel(kind: String): String =
        when (kind) {
            KIND_CRASH -> "Crashed"
            KIND_NATIVE -> "Crashed in native code"
            KIND_ANR -> "Stopped responding"
            KIND_MEMORY -> "Closed by Android: low memory"
            KIND_CAUGHT -> "Error (Feeder kept running)"
            else -> "Closed by Android"
        }

    fun clock(at: Long): String = SimpleDateFormat("d MMM yyyy, HH:mm:ss", Locale.getDefault()).format(Date(at))

    /** Everything about one entry, as text to share or copy. */
    fun shareText(e: CrashEntry): String = "Feeder crash log: ${kindLabel(e.kind)}, ${clock(e.at)}\n${e.title}\n\n${e.text}"

    // ---- Writing and reading ----

    private fun crumbsNow(): String = synchronized(crumbs) { crumbs.entries.joinToString("\n") { "${it.key}: ${it.value}" } }

    private fun body(
        headline: String,
        details: String,
        crumbs: String,
    ): String =
        buildString {
            appendLine(headline)
            if (crumbs.isNotBlank()) {
                appendLine()
                appendLine("What Feeder was doing:")
                appendLine(crumbs)
            }
            appendLine()
            appendLine(appInfo)
            if (details.isNotBlank()) {
                appendLine()
                append(details)
            }
        }.take(MAX_TEXT)

    private fun write(
        kind: String,
        at: Long,
        title: String,
        text: String,
    ) {
        val d = dir ?: return
        // A short random part, so two entries in the same millisecond don't overwrite each other
        val name = "$at-$kind-${java.util.UUID.randomUUID().toString().take(6)}"
        // Written whole to a .tmp first: a half-written entry never counts as written
        val tmp = File(d, "$name.tmp")
        tmp.writeText(title.replace('\n', ' ') + "\n" + text)
        if (!tmp.renameTo(File(d, "$name.txt"))) {
            tmp.delete()
            error("Could not save the crash log entry")
        }
        d
            .listFiles { f -> f.name.endsWith(".txt") && f.name != "breadcrumbs.txt" }
            .orEmpty()
            .sortedByDescending { it.name }
            .drop(KEEP)
            .forEach { it.delete() }
    }

    private fun reload() {
        val d = dir ?: return
        _entries.value =
            d
                .listFiles { f -> f.name.endsWith(".txt") && f.name != "breadcrumbs.txt" }
                .orEmpty()
                .mapNotNull { f ->
                    val name = f.name.removeSuffix(".txt")
                    val at = name.substringBefore('-').toLongOrNull() ?: return@mapNotNull null
                    val kind = name.substringAfter('-', KIND_OTHER).substringBefore('-')
                    val all = runCatching { f.readText() }.getOrNull() ?: return@mapNotNull null
                    CrashEntry(f.name, at, kind, all.substringBefore('\n'), all.substringAfter('\n', ""))
                }.sortedByDescending { it.at }
    }

    /** Android's record of why the app closed before (Android 11+), for what nothing here could catch. */
    private fun importExitReasons(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        runCatching {
            val am = context.getSystemService(ActivityManager::class.java) ?: return
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val last = prefs.getLong(LAST_EXIT, 0L)
            val exits = am.getHistoricalProcessExitReasons(context.packageName, 0, 16).filter { it.timestamp > last }
            if (exits.isEmpty()) return
            val newest = exits.maxByOrNull { it.timestamp }
            val written =
                dir
                    ?.listFiles { f -> f.name.endsWith(".txt") }
                    .orEmpty()
                    .mapNotNull { it.name.substringBefore('-').toLongOrNull() }
            for (x in exits) {
                val kind = kindOf(x) ?: continue
                // Written on an earlier start whose import didn't finish
                if (x.timestamp in written) continue
                // A Kotlin crash was written by the handler already, with its stack trace
                if (kind == KIND_CRASH && written.any { kotlin.math.abs(it - x.timestamp) < 10_000 }) continue
                val crumbs = if (x == newest && previousCrumbsAt in 1..x.timestamp) previousCrumbs else ""
                val details =
                    buildString {
                        appendLine("Android's reason: ${reasonName(x.reason)} (${x.reason}), status ${x.status}")
                        x.description?.takeIf { it.isNotBlank() }?.let { appendLine("Description: $it") }
                        appendLine("Process: ${x.processName}, importance ${x.importance}")
                        appendLine("Memory at the end: PSS ${x.pss / 1024} MB, RSS ${x.rss / 1024} MB")
                        val trace = trace(x, kind)
                        if (trace.isNotBlank()) {
                            appendLine()
                            appendLine(if (kind == KIND_NATIVE) "Native crash report (readable parts):" else "Trace:")
                            append(trace)
                        }
                    }
                val title =
                    x.description
                        ?.takeIf { it.isNotBlank() }
                        ?.lineSequence()
                        ?.first()
                        ?.take(160)
                        ?: kindLabel(kind)
                write(kind, x.timestamp, title, body("${kindLabel(kind)} (found in Android's record when Feeder next started)", details, crumbs))
            }
            // Only once all are written: one that failed is tried again next start
            prefs.edit().putLong(LAST_EXIT, exits.maxOf { it.timestamp }).apply()
        }.onFailure { Log.w(LOG_TAG, "Could not read why Feeder closed", it) }
    }

    private fun kindOf(x: ApplicationExitInfo): String? =
        when (x.reason) {
            ApplicationExitInfo.REASON_CRASH -> KIND_CRASH
            ApplicationExitInfo.REASON_CRASH_NATIVE -> KIND_NATIVE
            ApplicationExitInfo.REASON_ANR -> KIND_ANR
            ApplicationExitInfo.REASON_LOW_MEMORY -> KIND_MEMORY
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE,
            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE,
            ApplicationExitInfo.REASON_DEPENDENCY_DIED,
            -> KIND_OTHER
            // Killed by a signal while in front of the user, or playing (a foreground service)
            ApplicationExitInfo.REASON_SIGNALED,
            ApplicationExitInfo.REASON_OTHER,
            ->
                if (x.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE) {
                    if (x.description?.contains("memory", ignoreCase = true) == true || x.description?.contains("lmk", ignoreCase = true) == true) {
                        KIND_MEMORY
                    } else {
                        KIND_OTHER
                    }
                } else {
                    null
                }
            // Swiped away, force stopped, updated, exited on its own: not crashes
            else -> null
        }

    private fun reasonName(r: Int): String =
        when (r) {
            ApplicationExitInfo.REASON_CRASH -> "crash"
            ApplicationExitInfo.REASON_CRASH_NATIVE -> "native crash"
            ApplicationExitInfo.REASON_ANR -> "not responding"
            ApplicationExitInfo.REASON_LOW_MEMORY -> "low memory"
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "too much CPU or memory"
            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "failed to start"
            ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "something it depends on died"
            ApplicationExitInfo.REASON_SIGNALED -> "killed by a signal"
            ApplicationExitInfo.REASON_OTHER -> "other"
            else -> "reason $r"
        }

    private fun trace(
        x: ApplicationExitInfo,
        kind: String,
    ): String {
        val stream: InputStream = runCatching { x.traceInputStream }.getOrNull() ?: return ""
        return runCatching {
            stream.use { s ->
                val bytes = s.readBytes()
                if (kind == KIND_NATIVE) readableParts(bytes) else String(bytes).take(MAX_TEXT / 2)
            }
        }.getOrDefault("")
    }

    /**
     * A native crash report is a binary tombstone: keep its readable runs (signal, abort message,
     * library and function names of the backtrace), which is what says where it crashed.
     */
    private fun readableParts(bytes: ByteArray): String {
        val out = StringBuilder()
        val run = StringBuilder()
        val seen = HashSet<String>()

        fun flush() {
            val t = run.toString().trim()
            run.setLength(0)
            if (t.length >= 6 && seen.add(t)) out.appendLine(t)
        }
        for (b in bytes) {
            val c = b.toInt() and 0xff
            if (c in 0x20..0x7e) run.append(c.toChar()) else flush()
            if (out.length > MAX_TEXT / 2) break
        }
        flush()
        return out.toString()
    }

    private fun appInfo(context: Context): String {
        val version =
            runCatching {
                val p = context.packageManager.getPackageInfo(context.packageName, 0)
                "${p.versionName} (${if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) p.longVersionCode else 0})"
            }.getOrDefault("?")
        return "Feeder $version, ${context.packageName}\n" +
            "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), process ${Process.myPid()}"
    }

    private fun Throwable.oneLine(): String {
        var root: Throwable = this
        while (root.cause != null && root.cause !== root) root = root.cause!!
        val head = "${javaClass.simpleName}: ${message.orEmpty()}".take(200)
        return if (root === this) head else "$head (cause: ${root.javaClass.simpleName}: ${root.message.orEmpty().take(120)})"
    }

    private fun Throwable.stackText(): String = StringWriter().also { printStackTrace(PrintWriter(it)) }.toString()
}
