package com.nononsenseapps.feeder.model.shelf

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * What every device has on its Books shelves, so each device lists the same library. Same rules as
 * the web app's lib/libraryCatalog.ts.
 *
 * Books added from a device stay on that device until uploaded to Dropbox, and each device reads
 * Dropbox itself, so lists used to differ. Every device now tells the others what is on its shelves,
 * as sync kind "shelf":
 *
 *   key "<kind>:<id>@<device id>"  { t, a?, n, d, l, dn }: title, author, bytes, d = 1 when it is in
 *                                   Dropbox, l = 1 when that device has the file, dn = device name;
 *                                   {"deleted": true} once it is off that device's shelf
 *
 * Ebook and audiobook ids are the Dropbox content hash, the same everywhere; a ZIM's id is
 * [zimId] of its file name and size.
 */
@Serializable
data class CatalogRow(
    val kind: String,
    val id: String,
    val dv: String,
    val dn: String,
    val t: String,
    val a: String = "",
    val n: Long = 0,
    val d: Boolean = false,
    val l: Boolean = false,
    val ts: Long,
    val del: Boolean = false,
)

/** One book as this device lists it. */
data class CatalogBook(
    val id: String,
    val title: String,
    val author: String = "",
    val size: Long,
    val inDropbox: Boolean,
    val onDevice: Boolean,
)

/** A book other devices have that isn't on this device's shelf. */
data class ElsewhereBook(
    val kind: String,
    val id: String,
    val title: String,
    val author: String,
    val size: Long,
    /** Some device saw it in Dropbox, and this one hasn't read Dropbox since */
    val inDropbox: Boolean,
    /** Names of the devices that have the file */
    val holders: List<String>,
    val ts: Long,
)

object CatalogRules {
    /** Lists older than this are from a device that is gone (each device says it again weekly) */
    const val STALE_AFTER = 60L * 86_400_000
    const val RESAY_AFTER = 7L * 86_400_000
    private val KEY = Regex("^(ebook|audiobook|zim):(.+)@([^@]+)$")

    fun key(
        kind: String,
        id: String,
        dv: String,
    ) = "$kind:$id@$dv"

    /** "ebook:x@dev" → (kind, id, device), or null */
    fun parse(key: String): Triple<String, String, String>? = KEY.find(key)?.destructured?.let { (k, i, d) -> Triple(k, i, d) }

    /** A ZIM's id across devices: its file name made safe and lower case, and its size. */
    fun zimId(
        fileName: String,
        size: Long,
    ): String {
        val safe =
            fileName
                .replace(Regex("\\.zim$", RegexOption.IGNORE_CASE), "")
                .replace(Regex("[^\\w.-]+"), "_")
                .trim('_')
                .lowercase()
        return "$safe:$size"
    }

    /**
     * Books of [kind] that other devices list and this one doesn't ([here] = ids this device lists).
     * [listedAt] = when this device last read Dropbox in full itself (null when it couldn't): what
     * another device said about Dropbox before that no longer counts, as the file would be on this
     * shelf if it were still there. Same as the web app.
     */
    fun elsewhere(
        rows: Collection<CatalogRow>,
        kind: String,
        here: Set<String>,
        me: String,
        now: Long = System.currentTimeMillis(),
        listedAt: Long? = null,
    ): List<ElsewhereBook> {
        val out = LinkedHashMap<String, ElsewhereBook>()
        for (r in rows) {
            if (r.kind != kind || r.del || r.dv == me || r.id in here || now - r.ts > STALE_AFTER) continue
            var b = out[r.id] ?: ElsewhereBook(kind, r.id, r.t, r.a, r.n, false, emptyList(), 0)
            if (r.d && (listedAt == null || r.ts > listedAt)) b = b.copy(inDropbox = true)
            if (r.l && r.dn !in b.holders) b = b.copy(holders = b.holders + r.dn)
            if (r.ts > b.ts) b = b.copy(ts = r.ts, title = r.t.ifEmpty { b.title }, author = r.a.ifEmpty { b.author }, size = if (r.n > 0) r.n else b.size)
            out[r.id] = b
        }
        return out.values.filter { it.inDropbox || it.holders.isNotEmpty() }.map { it.copy(holders = it.holders.sorted()) }
    }

    /**
     * Title and author of [kind] books as the other devices that have the file read them (from the
     * file itself), by id. A book this phone only knows from Dropbox has just its file name until
     * it's downloaded; the devices that have it know better. Same as the web app's readElsewhere.
     */
    fun readElsewhere(
        rows: Collection<CatalogRow>,
        kind: String,
        me: String,
        now: Long = System.currentTimeMillis(),
    ): Map<String, Pair<String, String>> =
        rows
            .filter { it.kind == kind && !it.del && it.dv != me && it.l && it.t.isNotEmpty() && now - it.ts <= STALE_AFTER }
            .groupBy { it.id }
            .mapValues { (_, rs) -> rs.maxBy { it.ts }.let { it.t to it.a } }

    /** The sync value of one of this device's rows. */
    fun value(r: CatalogRow): Map<String, Any?> =
        if (r.del) {
            linkedMapOf("deleted" to true)
        } else {
            linkedMapOf<String, Any?>("t" to r.t).apply {
                if (r.a.isNotEmpty()) put("a", r.a)
                put("n", r.n)
                put("d", if (r.d) 1 else 0)
                put("l", if (r.l) 1 else 0)
                put("dn", r.dn)
            }
        }
}

/** Every device's shelves, by [CatalogRules.key]; this device's rows are sent by sync. */
class LibraryCatalog private constructor(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("library_catalog", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val _rows =
        MutableStateFlow(
            prefs.all
                .mapNotNull { (k, v) -> (v as? String)?.let { runCatching { json.decodeFromString(CatalogRow.serializer(), it) }.getOrNull() }?.let { k to it } }
                .toMap(),
        )
    val rows: StateFlow<Map<String, CatalogRow>> = _rows.asStateFlow()

    /** Told after this device's shelf changed (not after a change from sync). */
    @Volatile
    var onChanged: (() -> Unit)? = null

    private val published = mutableMapOf<String, Int>()

    /**
     * Says what is on this device's [kind] shelf now. [complete] = false when Dropbox couldn't be
     * read, so books missing from [books] are kept rather than taken off.
     */
    @Synchronized
    fun publish(
        kind: String,
        books: List<CatalogBook>,
        complete: Boolean,
        me: String,
        name: String,
        now: Long = System.currentTimeMillis(),
    ) {
        val sig = listOf(complete, name, books).hashCode()
        if (published[kind] == sig) return
        published[kind] = sig
        val mine = _rows.value.filter { (_, r) -> r.kind == kind && r.dv == me }
        val seen = HashSet<String>()
        val put = LinkedHashMap<String, CatalogRow>()
        for (b in books) {
            val key = CatalogRules.key(kind, b.id, me)
            if (!seen.add(key)) continue
            val old = mine[key]
            val row = CatalogRow(kind, b.id, me, name, b.title, b.author, b.size, b.inDropbox, b.onDevice, maxOf(now, (old?.ts ?: 0) + 1))
            // Said again once a week, so other devices know this one is still around
            if (old != null && !old.del && old.copy(ts = row.ts) == row && now - old.ts < CatalogRules.RESAY_AFTER) continue
            put[key] = row
        }
        if (complete) {
            for ((key, r) in mine) if (key !in seen && !r.del) put[key] = r.copy(del = true, ts = maxOf(now, r.ts + 1))
        }
        if (put.isEmpty()) return
        store(put)
        onChanged?.invoke()
    }

    /** A "shelf" record from sync, kept when newer. */
    @Synchronized
    fun applyRemote(
        key: String,
        v: Any?,
        ts: Long,
    ): Boolean {
        val (kind, id, dv) = CatalogRules.parse(key) ?: return false
        val old = _rows.value[key]
        if (old != null && old.ts >= ts) return false
        val m = v as? Map<*, *>
        val t = m?.get("t") as? String
        if (m == null || m["deleted"] == true || t == null) {
            if (old == null) return false
            store(mapOf(key to old.copy(del = true, ts = ts)))
            return true
        }

        fun flag(x: Any?) = (x as? Number)?.toInt() == 1 || x == true
        store(
            mapOf(
                key to
                    CatalogRow(
                        kind = kind,
                        id = id,
                        dv = dv,
                        dn = (m["dn"] as? String)?.ifBlank { null } ?: "another device",
                        t = t,
                        a = m["a"] as? String ?: "",
                        n = (m["n"] as? Number)?.toLong() ?: 0,
                        d = flag(m["d"]),
                        l = flag(m["l"]),
                        ts = ts,
                    ),
            ),
        )
        return true
    }

    private fun store(put: Map<String, CatalogRow>) {
        _rows.value = _rows.value + put
        prefs.edit { put.forEach { (k, r) -> putString(k, json.encodeToString(CatalogRow.serializer(), r)) } }
    }

    companion object {
        @Volatile
        private var instance: LibraryCatalog? = null

        fun get(context: Context): LibraryCatalog =
            instance ?: synchronized(this) {
                instance ?: LibraryCatalog(context.applicationContext).also { instance = it }
            }
    }
}

/** Why Dropbox couldn't be read, for the banner over a shelf. */
enum class DropboxProblem {
    /** No connection, or a network that blocks Dropbox */
    UNREACHABLE,

    /** The sign-in no longer works */
    EXPIRED,
    ;

    companion object {
        /** null when the failure isn't about reaching Dropbox (a missing folder, say): shown as a message instead */
        fun of(e: Throwable): DropboxProblem? =
            when {
                e is com.nononsenseapps.feeder.dropbox.DropboxException ->
                    if (e.status == 401) {
                        EXPIRED
                    } else if (e.status == 0) {
                        UNREACHABLE
                    } else {
                        null
                    }
                e is java.io.IOException -> UNREACHABLE
                else -> null
            }
    }
}
