package com.nononsenseapps.feeder.model.shelf

import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.Calendar
import java.util.concurrent.TimeUnit

/**
 * Book details set by hand: title, author, genre, series and its number, narrator, a ZIM's source.
 * What you set wins over what the file says; an empty field falls back to the file. Synced with the
 * web app (web/src/lib/bookMeta.ts) as kind "bookmeta" ({ t, a, g, se, sn, nr, src }, the whole
 * record, newest wins), keyed "ebook:<id>", "audiobook:<id>", "zim:<id>" or "media:<id>".
 */
@Serializable
data class PickedDetails(
    val t: String? = null,
    val a: String? = null,
    val g: String? = null,
    val se: String? = null,
    val sn: String? = null,
    val nr: String? = null,
    val src: String? = null,
    val ts: Long = 0,
) {
    /** Blank fields dropped, as stored and synced */
    fun cleaned(): PickedDetails =
        PickedDetails(
            t?.trim()?.ifBlank { null },
            a?.trim()?.ifBlank { null },
            g?.trim()?.ifBlank { null },
            se?.trim()?.ifBlank { null },
            sn?.trim()?.ifBlank { null },
            nr?.trim()?.ifBlank { null },
            src?.trim()?.ifBlank { null },
            ts,
        )

    fun isEmpty() = listOf(t, a, g, se, sn, nr, src).all { it.isNullOrBlank() }

    fun value(): Map<String, Any?> = linkedMapOf<String, Any?>("t" to t, "a" to a, "g" to g, "se" to se, "sn" to sn, "nr" to nr, "src" to src).filterValues { !(it as String?).isNullOrBlank() }

    companion object {
        fun fromValue(
            v: Map<*, *>,
            ts: Long,
        ) = PickedDetails(v["t"] as? String, v["a"] as? String, v["g"] as? String, v["se"] as? String, v["sn"] as? String, v["nr"] as? String, v["src"] as? String, ts).cleaned()
    }
}

/** A tab's group-by picked at [ts]; synced as kind "booksgroup" keyed by the tab ({ g }). */
@Serializable
data class PickedGroup(
    val g: String,
    val ts: Long,
)

/** How a Books tab groups its shelf. [code] is what is stored and synced, same as the web app. */
enum class GroupBy(
    val code: String,
) {
    STATUS("status"),
    GENRE("genre"),
    AUTHOR("author"),
    SERIES("series"),
    NARRATOR("narrator"),
    ADDED("added"),
    SOURCE("source"),
    KIND("kind"),
    FOLDER("folder"),
    NONE("none"),
    ;

    companion object {
        fun of(code: String?): GroupBy? = entries.firstOrNull { it.code == code }
    }
}

/** What one thing on the internet says about a book, for Edit details' "Look up online". */
data class FoundDetails(
    val title: String?,
    val author: String?,
    val genre: String?,
    val subjects: List<String>,
    val year: String?,
    val from: String,
)

object BookMeta {
    const val MEDIA = "media"

    /** What each Books tab can group by; the first is the default. */
    val GROUPS_FOR: Map<String, List<GroupBy>> =
        mapOf(
            "allbooks" to listOf(GroupBy.STATUS, GroupBy.KIND, GroupBy.GENRE, GroupBy.AUTHOR, GroupBy.ADDED, GroupBy.NONE),
            "ebooks" to listOf(GroupBy.STATUS, GroupBy.GENRE, GroupBy.AUTHOR, GroupBy.SERIES, GroupBy.ADDED, GroupBy.NONE),
            "audiobooks" to listOf(GroupBy.STATUS, GroupBy.GENRE, GroupBy.AUTHOR, GroupBy.SERIES, GroupBy.NARRATOR, GroupBy.ADDED, GroupBy.NONE),
            "zim" to listOf(GroupBy.STATUS, GroupBy.GENRE, GroupBy.SOURCE, GroupBy.ADDED, GroupBy.NONE),
            "player" to listOf(GroupBy.FOLDER, GroupBy.KIND, GroupBy.GENRE, GroupBy.AUTHOR, GroupBy.ADDED, GroupBy.NONE),
        )

    fun groupFor(
        tab: String,
        picked: PickedGroup?,
    ): GroupBy {
        val allowed = GROUPS_FOR[tab] ?: listOf(GroupBy.STATUS)
        return GroupBy.of(picked?.g)?.takeIf { it in allowed } ?: allowed.first()
    }

    /** The broad shelves online subjects are folded into, in the order groups are shown. */
    val GENRES =
        listOf(
            "Fiction",
            "Self-help",
            "Psychology",
            "Health & fitness",
            "Business & money",
            "Technology",
            "Science",
            "History",
            "Biography & memoir",
            "Philosophy & religion",
            "Arts & design",
            "Children",
            "Other",
        )

    /** Words in a subject that point to a shelf. Same list as the web app's GENRE_WORDS. */
    private val GENRE_WORDS: Map<String, List<String>> =
        mapOf(
            "Fiction" to listOf("fiction", "novel", "fantasy", "mystery", "thriller", "romance", "short stories", "poetry", "literature", "drama"),
            "Self-help" to listOf("self-help", "self help", "personal development", "success", "motivation", "habit", "conduct of life", "productivity", "mindset", "self-actualization", "self-improvement"),
            "Psychology" to listOf("psychology", "communication", "interpersonal", "emotion", "relationships", "neuroscience", "behavior", "behaviour"),
            "Health & fitness" to listOf("health", "fitness", "exercise", "weight training", "strength training", "nutrition", "diet", "sports", "medicine", "bodybuilding", "running", "longevity"),
            "Business & money" to listOf("business", "management", "leadership", "economics", "finance", "investing", "marketing", "entrepreneur", "entrepreneurship", "money", "career", "organizational"),
            "Technology" to listOf("computer", "software", "programming", "artificial intelligence", "technology", "engineering", "internet", "data", "machine learning", "information systems"),
            "Science" to listOf("science", "physics", "biology", "chemistry", "mathematics", "astronomy", "evolution", "nature"),
            "History" to listOf("history", "war", "ancient", "civilization", "historical"),
            "Biography & memoir" to listOf("biography", "biographies", "autobiography", "memoir"),
            "Philosophy & religion" to listOf("philosophy", "religion", "spiritual", "buddhism", "christianity", "meditation", "ethics", "stoic", "stoicism", "theology"),
            "Arts & design" to listOf("art", "design", "music", "photography", "architecture", "film", "crafts"),
            "Children" to listOf("juvenile", "children"),
        )
    private val GENRE_RES = GENRE_WORDS.mapValues { (_, words) -> words.map { Regex("(^|[^a-z])${Regex.escape(it)}(e?s)?([^a-z]|$)") } }

    /** The shelf most of [subjects] point to, Other when none fit, null when there are none. */
    fun foldGenre(subjects: List<String>): String? {
        val subs = subjects.map { it.lowercase() }.filter { it.isNotBlank() }
        if (subs.isEmpty()) return null
        var best: String? = null
        var bestHits = 0
        for (g in GENRES) {
            val res = GENRE_RES[g] ?: continue
            val hits = subs.count { s -> res.any { it.containsMatchIn(s) } }
            if (hits > bestHits) {
                best = g
                bestHits = hits
            }
        }
        return best ?: "Other"
    }

    /** Where a genre sits among the groups: the shelves in order, your own words before Other. */
    fun genreRank(g: String): Double = GENRES.indexOf(g).let { if (it < 0) GENRES.size - 1.5 else it.toDouble() }

    private val ZIM_PROJECTS =
        listOf(
            Regex("^wikipedia", RegexOption.IGNORE_CASE) to "Wikipedia",
            Regex("^wiktionary", RegexOption.IGNORE_CASE) to "Wiktionary",
            Regex("^wikibooks", RegexOption.IGNORE_CASE) to "Wikibooks",
            Regex("^wikivoyage", RegexOption.IGNORE_CASE) to "Wikivoyage",
            Regex("^wikiquote", RegexOption.IGNORE_CASE) to "Wikiquote",
            Regex("^wikisource", RegexOption.IGNORE_CASE) to "Wikisource",
            Regex("^wikihow", RegexOption.IGNORE_CASE) to "wikiHow",
            Regex("^gutenberg", RegexOption.IGNORE_CASE) to "Project Gutenberg",
            Regex("stackexchange|^stackoverflow|^superuser|^askubuntu|^serverfault|^mathoverflow", RegexOption.IGNORE_CASE) to "Stack Exchange",
            Regex("^ted_", RegexOption.IGNORE_CASE) to "TED",
            Regex("^devdocs", RegexOption.IGNORE_CASE) to "DevDocs",
            Regex("^khan", RegexOption.IGNORE_CASE) to "Khan Academy",
        )

    /** Where a ZIM file came from, by its name, when it's a project Kiwix publishes. */
    fun zimSource(file: String): String? {
        val name = file.substringAfterLast('/')
        return ZIM_PROJECTS.firstOrNull { it.first.containsMatchIn(name) }?.second
    }

    /** "Today", "This week", "This month", "Earlier this year", then the year; [order] sorts them. */
    fun addedBucket(
        at: Long,
        now: Long = System.currentTimeMillis(),
    ): Pair<String, Int> {
        if (at <= 0) return "Earlier" to 9999
        val day = 86_400_000L
        val cal = Calendar.getInstance().apply { timeInMillis = now }
        val year = cal.get(Calendar.YEAR)
        cal.set(Calendar.HOUR_OF_DAY, 0)
        cal.set(Calendar.MINUTE, 0)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        val startToday = cal.timeInMillis
        if (at >= startToday) return "Today" to 0
        if (at >= startToday - 6 * day) return "This week" to 1
        if (at >= startToday - 30 * day) return "This month" to 2
        val y = Calendar.getInstance().apply { timeInMillis = at }.get(Calendar.YEAR)
        if (y == year) return "Earlier this year" to 3
        return y.toString() to 4 + (year - y)
    }

    private val client by lazy {
        OkHttpClient
            .Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }
    private val json = Json { ignoreUnknownKeys = true }

    private fun get(url: String): JsonElement =
        client.newCall(Request.Builder().url(url).header("User-Agent", "Feeder").build()).execute().use { res ->
            check(res.isSuccessful) { "HTTP ${res.code}" }
            json.parseToJsonElement(res.body.string())
        }

    private fun JsonElement?.str(): String? = (this as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull?.ifBlank { null }

    private fun JsonElement?.strs(): List<String> = (this as? JsonArray)?.mapNotNull { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() } ?: emptyList()

    fun parseOpenLibrary(root: JsonElement): List<FoundDetails> =
        ((root as? JsonObject)?.get("docs") as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.map { d ->
            val subjects = d["subject"].strs().take(25)
            FoundDetails(d["title"].str(), d["author_name"].strs().firstOrNull(), foldGenre(subjects), subjects.take(6), d["first_publish_year"].str(), "Open Library")
        }

    fun parseGoogleBooks(root: JsonElement): List<FoundDetails> =
        ((root as? JsonObject)?.get("items") as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.get("volumeInfo") as? JsonObject }.map { info ->
            val subjects = info["categories"].strs()
            FoundDetails(info["title"].str(), info["authors"].strs().firstOrNull(), foldGenre(subjects), subjects, info["publishedDate"].str()?.take(4), "Google Books")
        }

    fun parseApple(root: JsonElement): List<FoundDetails> =
        ((root as? JsonObject)?.get("results") as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.map { r ->
            // "Books" and "eBooks" say nothing about the book
            val subjects = (r["genres"].strs() + listOfNotNull(r["primaryGenreName"].str())).filterNot { BOOKS_WORD.matches(it) }
            val who = r["artistName"].str()
            FoundDetails(r["trackName"].str() ?: r["collectionName"].str(), who?.let(::tidyAuthor), foldGenre(subjects), subjects.take(6), r["releaseDate"].str()?.take(4), "Apple Books")
        }

    private val BOOKS_WORD = Regex("^(e?books|audiobooks)$", RegexOption.IGNORE_CASE)

    /** Apple sometimes writes authors "SONIA, GANDHI": that becomes "Sonia Gandhi". */
    fun tidyAuthor(who: String): String =
        if (Regex("^[A-Z\\s,.'-]+$").matches(who)) {
            who.lowercase().replace(Regex(",\\s*"), " ").split(' ').joinToString(" ") { w -> w.replaceFirstChar { it.uppercase() } }
        } else {
            who
        }

    private fun words(s: String?): List<String> =
        java.text.Normalizer
            .normalize(s.orEmpty().lowercase(), java.text.Normalizer.Form.NFKD)
            .replace(Regex("\\p{M}+"), "")
            .replace(Regex("[^a-z0-9]+"), " ")
            .split(' ')
            .filter { it.length > 1 }

    /** How much of [want] is in [got], 0–1: the share of its words found there. */
    fun overlap(
        want: String?,
        got: String?,
    ): Double {
        val w = words(want)
        if (w.isEmpty()) return 0.0
        val g = words(got).toSet()
        return w.count { it in g }.toDouble() / w.size
    }

    /** How well [f] matches the book: title counts most, then author, then having a genre. */
    fun matchScore(
        f: FoundDetails,
        title: String,
        author: String,
    ): Double = overlap(title, f.title) * 2 + (if (author.isNotBlank()) overlap(author, f.author) else 0.0) + (if (f.genre != null && f.genre != "Other") 0.25 else 0.0)

    private suspend fun fromSources(sources: List<Pair<String, (JsonElement) -> List<FoundDetails>>>): List<FoundDetails> =
        coroutineScope {
            // A source that is down or out of quota (Google Books often is) just adds nothing
            sources.map { (url, parse) -> async { runCatching { parse(get(url)) }.getOrDefault(emptyList()) } }.awaitAll().flatten()
        }

    /**
     * Details for a book from Apple Books, Open Library and Google Books, best match first. Asks for
     * title and author together first; when nothing fits, asks for the title alone and keeps what
     * has the author, then for the author alone and keeps what has the title. Same as the web app.
     */
    suspend fun lookUp(
        title: String,
        author: String = "",
    ): List<FoundDetails> =
        withContext(Dispatchers.IO) {
            val t = title.trim()
            val a = author.trim()
            if (t.isEmpty() && a.isEmpty()) return@withContext emptyList()
            val e = { s: String -> Uri.encode(s) }

            fun ask(
                term: String,
                olQuery: String,
                gQuery: String,
            ): List<Pair<String, (JsonElement) -> List<FoundDetails>>> =
                listOf(
                    "https://itunes.apple.com/search?term=${e(term)}&media=ebook&limit=8" to ::parseApple,
                    "https://itunes.apple.com/search?term=${e(term)}&media=audiobook&limit=5" to ::parseApple,
                    "https://openlibrary.org/search.json?$olQuery&fields=title,author_name,subject,first_publish_year&limit=8" to ::parseOpenLibrary,
                    "https://www.googleapis.com/books/v1/volumes?q=${e(gQuery)}&maxResults=8&printType=books" to ::parseGoogleBooks,
                )
            val both = listOf(t, a).filter { it.isNotEmpty() }.joinToString(" ")
            val tries =
                buildList<Pair<List<Pair<String, (JsonElement) -> List<FoundDetails>>>, (FoundDetails) -> Boolean>> {
                    add(
                        ask(both, "q=${e(both)}", listOf(if (t.isNotEmpty()) "intitle:$t" else "", if (a.isNotEmpty()) "inauthor:$a" else "").filter { it.isNotEmpty() }.joinToString(" ")) to
                            { f -> t.isEmpty() || overlap(t, f.title) >= 0.5 },
                    )
                    if (t.isNotEmpty() && a.isNotEmpty()) {
                        add(ask(t, "title=${e(t)}", "intitle:$t") to { f -> overlap(t, f.title) >= 0.5 && overlap(a, f.author) > 0 })
                        add(ask(a, "author=${e(a)}", "inauthor:$a") to { f -> overlap(t, f.title) >= 0.5 })
                    }
                }
            for ((sources, keep) in tries) {
                val hits = fromSources(sources).filter(keep)
                if (hits.isEmpty()) continue
                return@withContext hits
                    .sortedByDescending { matchScore(it, t, a) }
                    .distinctBy { "${words(it.title).joinToString(" ")}|${words(it.author).joinToString(" ")}|${it.genre}" }
                    .take(8)
            }
            emptyList()
        }

    /** The genre of the best match, for the "Find genres online" button. */
    suspend fun findGenre(
        title: String,
        author: String = "",
    ): String? =
        runCatching {
            val found = lookUp(title, author)
            found.firstOrNull { it.genre != null && it.genre != "Other" }?.genre ?: found.firstOrNull()?.genre
        }.getOrNull()
}
