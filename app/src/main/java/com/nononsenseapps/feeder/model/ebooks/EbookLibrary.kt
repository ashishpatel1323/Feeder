package com.nononsenseapps.feeder.model.ebooks

import com.nononsenseapps.feeder.model.local.LocalEntry
import com.nononsenseapps.feeder.model.local.LocalFiles

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import androidx.core.content.edit
import com.nononsenseapps.feeder.dropbox.DropboxClient
import com.nononsenseapps.feeder.dropbox.DropboxFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import com.nononsenseapps.feeder.model.shelf.BookCovers
import com.nononsenseapps.feeder.model.shelf.ShelfMarks
import com.nononsenseapps.feeder.model.shelf.ShelfStatusRules
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File

/** An ebook in the Ebooks tab. Same fields and rules as the web app's Book (web/src/lib/db.ts). */
@Serializable
data class Book(
    /** Dropbox content hash of the file: the same on every device. */
    val id: String,
    val title: String,
    val author: String = "",
    val ext: String,
    val size: Long,
    /** Where the file is in Dropbox, or null when it is only on this phone. */
    val dropboxPath: String? = null,
    /** Whether the phone has the book: the app's own copy, or [uri] */
    val local: Boolean = false,
    /** The file on the phone (a document URI from the file picker), read where it is */
    val uri: String? = null,
    /** The picked folder [uri] was found in, when it came from one */
    val source: String? = null,
    /** Whether title, author and cover came from the book itself (else from its file name). */
    val described: Boolean = false,
    val addedAt: Long,
    val lastOpenedAt: Long = 0,
)

/** The bytes of a book to open, wherever they are on the phone. */
class BookSource(
    val ext: String,
    val open: () -> java.io.InputStream,
)

/** An upload or download in progress. */
data class BookJob(
    val key: String,
    val label: String,
    val done: Long,
    val total: Long,
)

/**
 * The Ebooks tab's library. Dropbox (/Ebooks in the app folder) is where books live for every
 * device; the phone keeps copies of the ones opened here (Android/data/<app>/files/ebooks) so they
 * open offline. Highlights of a book are article highlights under item "ebook:\n<book id>".
 */
class EbookLibrary private constructor(
    private val context: Context,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs = context.getSharedPreferences("ebooks", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(Book.serializer())
    private val dropbox = DropboxClient.get(context)
    private val mutex = Mutex()
    val dir: File = (context.getExternalFilesDir("ebooks") ?: File(context.filesDir, "ebooks")).apply { mkdirs() }
    private val coverDir = File(context.filesDir, "ebook-covers").apply { mkdirs() }

    private val _books = MutableStateFlow(load())
    val books: StateFlow<List<Book>> = _books.asStateFlow()
    private val _jobs = MutableStateFlow<List<BookJob>>(emptyList())
    val jobs: StateFlow<List<BookJob>> = _jobs.asStateFlow()
    private val _dropboxProblem = MutableStateFlow<com.nononsenseapps.feeder.model.shelf.DropboxProblem?>(null)

    /** Why the last read of Dropbox failed, or null when it worked (or isn't signed in) */
    val dropboxProblem: StateFlow<com.nononsenseapps.feeder.model.shelf.DropboxProblem?> = _dropboxProblem.asStateFlow()
    private val _listedAt = MutableStateFlow<Long?>(null)

    /** When Dropbox was last read in full, or null (so books missing from it then are gone) */
    val listedAt: StateFlow<Long?> = _listedAt.asStateFlow()
    private val _messages = MutableStateFlow<String?>(null)
    val messages: StateFlow<String?> = _messages.asStateFlow()

    /** Bumped when a cover changes, so screens reload it. */
    private val _coverVersion = MutableStateFlow(0)
    val coverVersion: StateFlow<Int> = _coverVersion.asStateFlow()

    fun consumeMessage() {
        _messages.value = null
    }

    private fun load(): List<Book> = runCatching { json.decodeFromString(serializer, prefs.getString(KEY, null) ?: "[]") }.getOrDefault(emptyList())

    private fun write(list: List<Book>) {
        _books.value = list
        prefs.edit { putString(KEY, json.encodeToString(serializer, list)) }
    }

    @Synchronized
    private fun change(f: (List<Book>) -> List<Book>) = write(f(_books.value))

    private fun patch(
        id: String,
        f: (Book) -> Book,
    ) = change { list -> list.map { if (it.id == id) f(it) else it } }

    fun get(id: String): Book? = _books.value.firstOrNull { it.id == id }

    fun file(b: Book) = File(dir, "${b.id}.${b.ext.ifBlank { "epub" }}")

    fun coverFile(id: String) = File(coverDir, "$id.jpg")

    // -----------------------------------------------------------------------------------------
    // Dropbox

    /** Reads Dropbox's /Ebooks folder again, and the folders picked on the phone. */
    fun refresh() {
        scope.launch {
            mutex.withLock {
                scanFolders()
                if (dropbox.link.value == null) return@withLock
                val started = System.currentTimeMillis()
                try {
                    val files = dropbox.listFolder(DropboxClient.EBOOKS_FOLDER)
                    change { merge(it, files).books }
                    _dropboxProblem.value = null
                    _listedAt.value = started
                } catch (e: Exception) {
                    Log.w(LOG_TAG, "Could not read Dropbox", e)
                    val why = com.nononsenseapps.feeder.model.shelf.DropboxProblem.of(e)
                    _dropboxProblem.value = why
                    _listedAt.value = null
                    if (why == null) _messages.value = e.message
                }
            }
        }
    }

    /** Uploads a book only on this phone to Dropbox, so the other devices have it too. */
    fun uploadToDropbox(id: String) {
        val b = get(id) ?: return
        val key = "up:$id"
        if (_jobs.value.any { it.key == key }) return
        _jobs.update { it + BookJob(key, "Uploading ${b.title}", 0, b.size) }
        scope.launch {
            try {
                dropbox.keepRunning { dropbox.queued { upload(b) } }
                _messages.value = "${b.title} is in Dropbox"
            } catch (e: Exception) {
                Log.w(LOG_TAG, "Could not upload ${b.title}", e)
                _messages.value = "Upload of ${b.title} stopped (${e.message ?: "no connection"}). Tap Upload to Dropbox again to go on where it stopped"
            } finally {
                _jobs.update { jobs -> jobs.filterNot { it.key == key } }
            }
        }
    }

    private suspend fun upload(b: Book) {
        var f = file(b)
        var tmp: File? = null
        if (!f.exists()) {
            // A book read in place: upload a copy of it
            val uri = b.uri ?: return
            tmp = File(context.cacheDir, "upload-${b.id}.${b.ext}")
            context.contentResolver.openInputStream(Uri.parse(uri))!!.use { input -> tmp.outputStream().use { input.copyTo(it) } }
            f = tmp
        }
        val key = "up:${b.id}"
        try {
            val up =
                // A copy made for the upload is new every try: name it by the book, so a retry goes on where it stopped
                dropbox.upload("${DropboxClient.EBOOKS_FOLDER}/${uploadName(b)}", f, id = if (tmp != null) b.id else f.lastModified().toString()) { done, total ->
                    _jobs.update { jobs -> jobs.map { if (it.key == key) it.copy(done = done, total = total) else it } }
                }
            patch(b.id) { it.copy(dropboxPath = up.path) }
        } finally {
            tmp?.delete()
        }
    }

    // -----------------------------------------------------------------------------------------
    // Adding, opening, removing

    /** Picked folders whose books are read in place, looked at again on every refresh. */
    private fun folders(): Set<String> = prefs.getStringSet(KEY_FOLDERS, emptySet()).orEmpty()

    /** Adds a book file the user picked. It is read where it is: nothing is copied or uploaded. */
    fun import(uri: Uri) {
        LocalFiles.keep(context, uri)
        val entry = LocalFiles.describe(context, uri)
        val displayName = entry?.name ?: "book.epub"
        if (extOf(displayName) !in EXTENSIONS) {
            _messages.value = "$displayName: Feeder reads EPUB, MOBI, AZW3, FB2, CBZ and PDF books"
            return
        }
        val key = "add:$displayName:${System.nanoTime()}"
        _jobs.update { it + BookJob(key, displayName, 0, 0) }
        scope.launch {
            try {
                val book = addInPlace(entry ?: LocalEntry(uri, displayName, displayName, 0, 0), null)
                _messages.value = "Added ${book.title}"
            } catch (e: Exception) {
                Log.w(LOG_TAG, "Import failed", e)
                _messages.value = e.message ?: "Could not add $displayName"
            } finally {
                _jobs.update { jobs -> jobs.filterNot { it.key == key } }
            }
        }
    }

    /** Adds every book in a folder on the phone (subfolders too), read in place; new books there show up on refresh. */
    fun addFolder(tree: Uri) {
        LocalFiles.keep(context, tree)
        prefs.edit { putStringSet(KEY_FOLDERS, folders() + tree.toString()) }
        scope.launch {
            mutex.withLock {
                val n = scanFolder(tree)
                _messages.value = if (n == 0) "No books in that folder" else "$n books from the folder"
            }
        }
    }

    private suspend fun scanFolders() {
        val seen = mutableSetOf<String>()
        for (f in folders()) {
            try {
                seen += scanFolderIds(Uri.parse(f))
            } catch (e: Exception) {
                Log.w(LOG_TAG, "Could not read $f", e)
                seen += _books.value.filter { it.source == f }.map { it.id }
            }
        }
        // Books from folders that no longer have them: forget them unless they are in Dropbox
        change { list ->
            list.mapNotNull { b ->
                when {
                    b.source == null || b.id in seen -> b
                    b.dropboxPath != null -> b.copy(uri = null, source = null, local = file(b).exists())
                    else -> null
                }
            }
        }
    }

    private suspend fun scanFolder(tree: Uri): Int = scanFolderIds(tree).size

    private suspend fun scanFolderIds(tree: Uri): Set<String> =
        withContext(Dispatchers.IO) {
            LocalFiles
                .walk(context, tree)
                .filter { extOf(it.name) in EXTENSIONS }
                .mapNotNull { e -> runCatching { addInPlace(e, tree.toString()).id }.onFailure { Log.w(LOG_TAG, "Could not add ${e.name}", it) }.getOrNull() }
                .toSet()
        }

    private fun addInPlace(
        e: LocalEntry,
        folder: String?,
    ): Book {
        val id = LocalFiles.hash(context, e)
        val existing = get(id)
        val book =
            existing?.copy(local = true, uri = e.uri.toString(), source = folder ?: existing.source)
                ?: Book(id = id, title = titleFromName(e.name), ext = extOf(e.name), size = e.size, local = true, uri = e.uri.toString(), source = folder, addedAt = System.currentTimeMillis())
        if (existing != book) change { list -> list.filterNot { it.id == id } + book }
        return book
    }

    /** The book's file, downloading it from Dropbox first when it isn't on the phone. */
    suspend fun ensureLocal(
        id: String,
        onProgress: (Long, Long) -> Unit,
    ): BookSource =
        withContext(Dispatchers.IO) {
            val b = get(id) ?: throw IllegalStateException("This book is no longer in the library")
            val f = file(b)
            val picked = b.uri?.let(Uri::parse)
            if (!f.exists() && picked != null && LocalFiles.canRead(context, picked)) {
                patch(id) { it.copy(local = true, lastOpenedAt = System.currentTimeMillis()) }
                return@withContext BookSource(b.ext) { context.contentResolver.openInputStream(picked) ?: error("Could not read ${b.title}") }
            }
            if (!f.exists()) {
                val path = b.dropboxPath ?: throw IllegalStateException("This book is not on this phone, and not in Dropbox")
                dropbox.download(path, f, onProgress)
            }
            patch(id) { it.copy(local = true, lastOpenedAt = System.currentTimeMillis()) }
            BookSource(b.ext.ifBlank { f.extension }) { f.inputStream() }
        }

    /** Downloads a book from Dropbox without opening it. */
    fun download(id: String) {
        val b = get(id) ?: return
        val key = "down:$id"
        if (_jobs.value.any { it.key == key }) return
        _jobs.update { it + BookJob(key, b.title, 0, b.size) }
        scope.launch {
            try {
                dropbox.queued { ensureLocal(id) { done, total -> _jobs.update { jobs -> jobs.map { if (it.key == key) it.copy(done = done, total = total) else it } } } }
                _messages.value = context.getString(com.nononsenseapps.feeder.R.string.ebook_downloaded_toast, b.title)
            } catch (e: Exception) {
                _messages.value = e.message ?: "Download failed"
            } finally {
                _jobs.update { jobs -> jobs.filterNot { it.key == key } }
            }
        }
    }

    /** Title, author and cover the reader found in the book. */
    fun describe(
        id: String,
        title: String,
        author: String,
        coverDataUrl: String?,
    ) {
        scope.launch {
            // A cover picked from the Internet stays
            val picked = ShelfMarks.get(context).covers.value.containsKey(ShelfStatusRules.key(ShelfStatusRules.EBOOK, id))
            if (!picked && coverDataUrl != null && coverDataUrl.startsWith("data:image/")) {
                runCatching {
                    coverFile(id).writeBytes(Base64.decode(coverDataUrl.substringAfter(','), Base64.DEFAULT))
                    _coverVersion.update { it + 1 }
                }
            }
            patch(id) { it.copy(title = title.ifBlank { it.title }, author = author, described = true) }
        }
    }

    /** Uses [bytes] (a picture from the Internet) as the book's cover. */
    fun setCover(
        id: String,
        bytes: ByteArray,
    ): Boolean {
        val small = BookCovers.small(bytes) ?: return false
        coverFile(id).writeBytes(small)
        _coverVersion.update { it + 1 }
        return true
    }

    /** Frees the space on the phone; the book stays in Dropbox. A book read in place leaves the library, its file stays. */
    fun removeFromDevice(id: String) {
        val b = get(id) ?: return
        file(b).delete()
        if (b.source == null) b.uri?.let { LocalFiles.release(context, Uri.parse(it)) }
        if (b.dropboxPath != null) patch(id) { it.copy(local = false, uri = null, source = null) } else change { list -> list.filterNot { it.id == id } }
    }

    /** Deletes the book from Dropbox for every device. A copy on this phone stays, as a phone-only book. */
    fun deleteFromDropbox(id: String) {
        val b = get(id) ?: return
        val path = b.dropboxPath ?: return
        scope.launch {
            try {
                dropbox.delete(path)
                if (b.local) {
                    patch(id) { it.copy(dropboxPath = null) }
                } else {
                    coverFile(id).delete()
                    change { list -> list.filterNot { it.id == id } }
                }
                _messages.value = "Deleted ${b.title} from Dropbox"
            } catch (e: Exception) {
                Log.w(LOG_TAG, "Could not delete ${b.title} from Dropbox", e)
                _messages.value = e.message ?: "Could not delete from Dropbox"
            }
            refresh()
        }
    }

    /** Deletes the book from Dropbox and the phone. Positions and highlights stay. */
    fun deleteEverywhere(id: String) {
        val b = get(id) ?: return
        scope.launch {
            try {
                b.dropboxPath?.let { dropbox.delete(it) }
                file(b).delete()
                coverFile(id).delete()
                change { list -> list.filterNot { it.id == id } }
                _messages.value = "Deleted ${b.title}"
            } catch (e: Exception) {
                _messages.value = e.message
            }
        }
    }

    companion object {
        private const val LOG_TAG = "FEEDER_EBOOKS"
        private const val KEY = "books_v1"
        private const val KEY_FOLDERS = "folders"
        const val ITEM_PREFIX = "ebook:\n"
        val EXTENSIONS = setOf("epub", "mobi", "azw3", "azw", "kf8", "fb2", "fbz", "cbz", "pdf")

        fun itemKey(id: String) = "$ITEM_PREFIX$id"

        fun bookIdOfItem(itemKey: String): String? = if (itemKey.startsWith(ITEM_PREFIX)) itemKey.removePrefix(ITEM_PREFIX) else null

        fun extOf(name: String): String {
            val n = name.lowercase()
            if (n.endsWith(".fb2.zip")) return "fbz"
            return n.substringAfterLast('.', "").takeIf { it.matches(Regex("[a-z0-9]+")) } ?: ""
        }

        fun titleFromName(name: String): String =
            name
                .replace(Regex("\\.fb2\\.zip$", RegexOption.IGNORE_CASE), "")
                .replace(Regex("\\.[a-zA-Z0-9]+$"), "")
                .replace('_', ' ')
                .trim()
                .ifEmpty { "Untitled" }

        fun uploadName(b: Book): String {
            val base = if (b.author.isNotBlank()) "${b.title} - ${b.author}" else b.title
            return base.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]+"), " ").replace(Regex("\\s+"), " ").trim().take(150) + ".${b.ext}"
        }

        /** What a Dropbox listing of /Ebooks adds to, changes in or removes from the library. */
        data class Merge(
            val books: List<Book>,
        )

        fun merge(
            books: List<Book>,
            files: List<DropboxFile>,
            now: Long = System.currentTimeMillis(),
        ): Merge {
            val byId = books.associateBy { it.id }.toMutableMap()
            val seen = mutableSetOf<String>()
            for (f in files) {
                val ext = extOf(f.name)
                if (ext !in EXTENSIONS || f.hash.isBlank() || !seen.add(f.hash)) continue
                val b = byId[f.hash]
                byId[f.hash] =
                    if (b == null) {
                        Book(id = f.hash, title = titleFromName(f.name), ext = ext, size = f.size, dropboxPath = f.path, addedAt = now)
                    } else {
                        b.copy(dropboxPath = f.path, title = if (b.described) b.title else titleFromName(f.name))
                    }
            }
            for (b in books) {
                if (b.dropboxPath == null || b.id in seen) continue
                // Gone from Dropbox: forget it, unless the phone has a copy (it stays as a local book)
                if (b.local) byId[b.id] = b.copy(dropboxPath = null) else byId.remove(b.id)
            }
            return Merge(byId.values.toList())
        }

        @Volatile
        private var instance: EbookLibrary? = null

        fun get(context: Context): EbookLibrary =
            instance ?: synchronized(this) {
                instance ?: EbookLibrary(context.applicationContext).also { instance = it }
            }
    }
}
