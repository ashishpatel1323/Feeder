package com.nononsenseapps.feeder.model.youtube

import android.util.Log
import androidx.compose.runtime.Immutable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** What YouTube's player endpoint says about a video, for subscription rows. */
@Immutable
data class VideoMeta(
    val videoId: String,
    /** Seconds; 0 for live and upcoming streams. */
    val duration: Int,
    val views: Long?,
    val likes: Long?,
    val isLive: Boolean,
)

/** A video in the "related" list under the player. */
@Immutable
data class RelatedVideo(
    val videoId: String,
    val title: String,
    val thumbnail: String?,
    /** "12:34", or "" (live, or not given). */
    val durationText: String,
    val channel: String,
    val channelAvatar: String?,
    /** "43K views", as YouTube words it. */
    val viewsText: String,
    /** "3 weeks ago". */
    val ageText: String,
    /** The channel's id (UC…), when the answer gives it. */
    val channelId: String? = null,
)

/** A channel in search results. */
@Immutable
data class SearchChannel(
    val channelId: String,
    val title: String,
    val avatar: String?,
    /** "@veritasium". */
    val handle: String?,
    /** "21.5M subscribers". */
    val subscribersText: String?,
)

/** One search result: a video or a channel, in the order YouTube ranks them. */
sealed interface SearchItem {
    val key: String

    @Immutable
    data class Video(
        val video: RelatedVideo,
    ) : SearchItem {
        override val key: String get() = "v:${video.videoId}"
    }

    @Immutable
    data class Channel(
        val channel: SearchChannel,
    ) : SearchItem {
        override val key: String get() = "c:${channel.channelId}"
    }
}

/** One page of search results (or of a channel's videos); [next] continues it (null at the end). */
@Immutable
data class SearchPage(
    val items: List<SearchItem>,
    val next: String?,
)

/** What to search for: YouTube's own filter parameters. */
enum class SearchFilter(
    val params: String?,
) {
    ALL(null),
    VIDEOS("EgIQAQ=="),
    CHANNELS("EgIQAg=="),
}

/** A channel's page: its header and newest videos. */
@Immutable
data class ChannelPage(
    val channelId: String,
    val title: String,
    val avatar: String?,
    val banner: String?,
    val handle: String?,
    val subscribersText: String?,
    /** "558 videos". */
    val videosText: String?,
    val description: String?,
    val videos: List<RelatedVideo>,
    val next: String?,
)

@Immutable
data class Comment(
    val id: String,
    val author: String,
    val avatar: String?,
    val text: String,
    val published: String,
    val likes: String,
    val replies: String,
)

/** One page of comments; [next] continues the list (null at the end). */
@Immutable
data class CommentPage(
    val comments: List<Comment>,
    val countText: String?,
    val next: String?,
)

/** The watch page's extras that yt-dlp leaves out or Flow shows: channel, likes, comments, related videos. */
@Immutable
data class WatchNext(
    val likesText: String?,
    val channelName: String?,
    val channelId: String?,
    val channelAvatar: String?,
    val subscribersText: String?,
    val commentsToken: String?,
    val related: List<RelatedVideo>,
)

/**
 * A few calls to YouTube's own web API (InnerTube, the API youtube.com uses), as Flow does,
 * without signing in: the player endpoint for lengths and views, and the next endpoint for the
 * watch page's comments and related videos. Every call may fail: callers hide what is missing.
 */
class InnerTube(
    okHttpClient: OkHttpClient,
) {
    private val client =
        okHttpClient
            .newBuilder()
            .callTimeout(15, TimeUnit.SECONDS)
            .build()
    private val noRedirects =
        client
            .newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    private val nextCache = ConcurrentHashMap<String, WatchNext>()

    suspend fun player(videoId: String): VideoMeta? = post("player", buildJsonObject { put("videoId", videoId) })?.let { parsePlayer(videoId, it) }

    suspend fun next(videoId: String): WatchNext? {
        nextCache[videoId]?.let { return it }
        return post("next", buildJsonObject { put("videoId", videoId) })
            ?.let(::parseNext)
            ?.also { nextCache[videoId] = it }
    }

    suspend fun comments(token: String): CommentPage? = post("next", buildJsonObject { put("continuation", token) })?.let(::parseComments)

    /** Searches all of YouTube, like youtube.com/results (Shorts and other shelves left out). */
    suspend fun search(
        query: String,
        filter: SearchFilter,
    ): SearchPage? =
        post(
            "search",
            buildJsonObject {
                put("query", query)
                filter.params?.let { put("params", it) }
            },
        )?.let(::parseSearch)

    /** The next page of results, or of a channel's videos ([SearchPage.next]). */
    suspend fun more(
        token: String,
        channel: Boolean,
    ): SearchPage? = post(if (channel) "browse" else "search", buildJsonObject { put("continuation", token) })?.let(::parseSearch)

    /** A channel's header and its Videos tab, newest first. */
    suspend fun channel(channelId: String): ChannelPage? =
        post(
            "browse",
            buildJsonObject {
                put("browseId", channelId)
                put("params", CHANNEL_VIDEOS_TAB)
            },
        )?.let { parseChannel(channelId, it) }

    /** A Short: youtube.com/shorts/<id> answers itself instead of redirecting to the watch page. */
    suspend fun isShort(videoId: String): Boolean =
        withContext(Dispatchers.IO) {
            try {
                val request =
                    Request
                        .Builder()
                        .url("https://www.youtube.com/shorts/$videoId")
                        .head()
                        .header("User-Agent", USER_AGENT)
                        .build()
                noRedirects.newCall(request).execute().use { it.code == 200 }
            } catch (e: Exception) {
                false
            }
        }

    private suspend fun post(
        endpoint: String,
        body: JsonObject,
    ): JsonObject? =
        withContext(Dispatchers.IO) {
            try {
                val payload =
                    buildJsonObject {
                        putJsonObject("context") {
                            putJsonObject("client") {
                                put("clientName", "WEB")
                                put("clientVersion", CLIENT_VERSION)
                                put("hl", "en")
                                put("gl", "US")
                            }
                        }
                        body.forEach { (k, v) -> put(k, v) }
                    }
                val request =
                    Request
                        .Builder()
                        .url("https://www.youtube.com/youtubei/v1/$endpoint?prettyPrint=false")
                        .header("User-Agent", USER_AGENT)
                        .header("X-YouTube-Client-Name", "1")
                        .header("X-YouTube-Client-Version", CLIENT_VERSION)
                        .post(payload.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                client.newCall(request).execute().use { res ->
                    if (!res.isSuccessful) {
                        Log.w(LOG_TAG, "InnerTube $endpoint: HTTP ${res.code}")
                        return@use null
                    }
                    json.parseToJsonElement(res.body?.string() ?: return@use null) as? JsonObject
                }
            } catch (e: Exception) {
                Log.w(LOG_TAG, "InnerTube $endpoint failed: ${e.message}")
                null
            }
        }

    companion object {
        private const val LOG_TAG = "FEEDER_INNERTUBE"
        private const val CLIENT_VERSION = "2.20251120.01.00"
        private const val USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private val json = Json { ignoreUnknownKeys = true }

        /** The Videos tab of a channel page. */
        private const val CHANNEL_VIDEOS_TAB = "EgZ2aWRlb3PyBgQKAjoA"

        /** Shelves (Shorts, "People also watched") are left out of results. */
        private val SKIPPED_SHELVES =
            setOf("shelfRenderer", "gridShelfViewModel", "reelShelfRenderer", "horizontalCardListRenderer", "richShelfRenderer", "richSectionRenderer")

        /** Search results, a channel's videos, or a next page of either. */
        fun parseSearch(o: JsonObject): SearchPage {
            val items = mutableListOf<SearchItem>()
            val tokens = mutableListOf<String>()
            listOfNotNull(o["contents"], o["onResponseReceivedCommands"], o["onResponseReceivedActions"]).forEach { collect(it, items, tokens) }
            return SearchPage(items.distinctBy { it.key }, tokens.lastOrNull())
        }

        private fun collect(
            e: JsonElement,
            items: MutableList<SearchItem>,
            tokens: MutableList<String>,
        ) {
            when (e) {
                is JsonArray -> e.forEach { collect(it, items, tokens) }
                is JsonObject -> {
                    e.obj("videoRenderer")?.let { v ->
                        parseVideoRenderer(v)?.let { items += SearchItem.Video(it) }
                        return
                    }
                    e.obj("channelRenderer")?.let { c ->
                        parseChannelRenderer(c)?.let { items += SearchItem.Channel(it) }
                        return
                    }
                    if (e.obj("lockupViewModel") != null) {
                        parseLockup(e)?.let { items += SearchItem.Video(it) }
                        return
                    }
                    e.obj("continuationItemRenderer")?.let { c ->
                        findContinuation(c)?.let { tokens += it }
                        return
                    }
                    e.forEach { (k, v) -> if (k !in SKIPPED_SHELVES) collect(v, items, tokens) }
                }
                else -> Unit
            }
        }

        private fun parseVideoRenderer(v: JsonObject): RelatedVideo? {
            val owner = v.obj("ownerText") ?: v.obj("longBylineText")
            val live = v.arr("badges").orEmpty().any { (it as? JsonObject)?.obj("metadataBadgeRenderer")?.str("style") == "BADGE_STYLE_TYPE_LIVE_NOW" }
            return RelatedVideo(
                videoId = v.str("videoId") ?: return null,
                title = v.obj("title")?.let(::text) ?: return null,
                thumbnail = v.obj("thumbnail")?.let(::bestThumbnail),
                durationText = v.obj("lengthText")?.let(::text) ?: if (live) "LIVE" else "",
                channel = owner?.let(::text) ?: "",
                channelAvatar =
                    v
                        .obj("channelThumbnailSupportedRenderers")
                        ?.obj("channelThumbnailWithLinkRenderer")
                        ?.obj("thumbnail")
                        ?.let(::bestThumbnail),
                viewsText = v.obj("shortViewCountText")?.let(::text) ?: v.obj("viewCountText")?.let(::text) ?: "",
                ageText = v.obj("publishedTimeText")?.let(::text) ?: "",
                channelId = owner?.let(::browseId),
            )
        }

        private fun parseChannelRenderer(c: JsonObject): SearchChannel? {
            // YouTube moved the handle into subscriberCountText and the subscribers into videoCountText
            val texts = listOfNotNull(c.obj("subscriberCountText")?.let(::text), c.obj("videoCountText")?.let(::text))
            return SearchChannel(
                channelId = c.str("channelId") ?: return null,
                title = c.obj("title")?.let(::text) ?: return null,
                avatar = c.obj("thumbnail")?.let(::bestThumbnail),
                handle = texts.firstOrNull { it.startsWith("@") },
                subscribersText = texts.firstOrNull { it.contains("subscriber") },
            )
        }

        fun parseChannel(
            channelId: String,
            o: JsonObject,
        ): ChannelPage? {
            val header = o.obj("header")?.obj("pageHeaderRenderer")
            val view = header?.obj("content")?.obj("pageHeaderViewModel")
            val meta = o.obj("metadata")?.obj("channelMetadataRenderer")
            val parts =
                view
                    ?.obj("metadata")
                    ?.obj("contentMetadataViewModel")
                    ?.arr("metadataRows")
                    .orEmpty()
                    .flatMap { row -> (row as? JsonObject)?.arr("metadataParts").orEmpty() }
                    .mapNotNull { (it as? JsonObject)?.obj("text")?.str("content") }
            val title =
                view?.obj("title")?.let { findString(it, "content") }
                    ?: header?.str("pageTitle")
                    ?: meta?.str("title")
                    ?: return null
            val videos = parseSearch(o)
            return ChannelPage(
                channelId = channelId,
                title = title,
                avatar = view?.obj("image")?.let(::findSources)?.let(::bestSourceOf) ?: meta?.obj("avatar")?.let(::bestThumbnail),
                banner = view?.obj("banner")?.let(::findSources)?.let(::bestSourceOf),
                handle = parts.firstOrNull { it.startsWith("@") },
                subscribersText = parts.firstOrNull { it.contains("subscriber") },
                videosText = parts.firstOrNull { it.endsWith("videos") || it.endsWith("video") },
                description =
                    view
                        ?.obj("description")
                        ?.obj("descriptionPreviewViewModel")
                        ?.obj("description")
                        ?.str("content")
                        ?: meta?.str("description"),
                videos = videos.items.filterIsInstance<SearchItem.Video>().map { it.video.copy(channel = it.video.channel.ifBlank { title }, channelId = channelId) },
                next = videos.next,
            )
        }

        private fun browseId(o: JsonObject): String? =
            o
                .arr("runs")
                ?.firstNotNullOfOrNull { (it as? JsonObject)?.obj("navigationEndpoint")?.obj("browseEndpoint")?.str("browseId") }

        fun parsePlayer(
            videoId: String,
            o: JsonObject,
        ): VideoMeta? {
            val details = o.obj("videoDetails") ?: return null
            val micro = o.obj("microformat")?.obj("playerMicroformatRenderer")
            return VideoMeta(
                videoId = videoId,
                duration = details.str("lengthSeconds")?.toIntOrNull() ?: 0,
                views = details.str("viewCount")?.toLongOrNull(),
                likes = micro?.str("likeCount")?.toLongOrNull(),
                isLive = details.bool("isLive") || o.obj("playabilityStatus")?.str("status") == "LIVE_STREAM_OFFLINE",
            )
        }

        fun parseNext(o: JsonObject): WatchNext {
            val watch = o.obj("contents")?.obj("twoColumnWatchNextResults")
            val results =
                watch
                    ?.obj("results")
                    ?.obj("results")
                    ?.arr("contents")
                    .orEmpty()
                    .mapNotNull { it as? JsonObject }
            val owner =
                results
                    .firstNotNullOfOrNull { it.obj("videoSecondaryInfoRenderer") }
                    ?.obj("owner")
                    ?.obj("videoOwnerRenderer")
            val likes = findString(o, "likeCountIfIndifferent")
            val commentsToken =
                results
                    .mapNotNull { it.obj("itemSectionRenderer") }
                    .firstOrNull { it.str("sectionIdentifier") == "comment-item-section" || it.str("targetId") == "comments-section" }
                    ?.let { findContinuation(it) }
            val related =
                watch
                    ?.obj("secondaryResults")
                    ?.obj("secondaryResults")
                    ?.arr("results")
                    .orEmpty()
                    .mapNotNull { it as? JsonObject }
                    .flatMap { item ->
                        // Sometimes wrapped in an item section
                        item.obj("itemSectionRenderer")?.arr("contents")?.mapNotNull { it as? JsonObject } ?: listOf(item)
                    }.mapNotNull { parseLockup(it) ?: parseCompactVideo(it) }
            return WatchNext(
                likesText = likes,
                channelName = owner?.obj("title")?.let(::text),
                channelId = owner?.obj("navigationEndpoint")?.obj("browseEndpoint")?.str("browseId"),
                channelAvatar = owner?.obj("thumbnail")?.let(::bestThumbnail),
                subscribersText = owner?.obj("subscriberCountText")?.let(::text),
                commentsToken = commentsToken,
                related = related,
            )
        }

        fun parseComments(o: JsonObject): CommentPage {
            val items =
                o
                    .arr("onResponseReceivedEndpoints")
                    .orEmpty()
                    .mapNotNull { it as? JsonObject }
                    .flatMap { e ->
                        (
                            e.obj("reloadContinuationItemsCommand")?.arr("continuationItems")
                                ?: e.obj("appendContinuationItemsAction")?.arr("continuationItems")
                        ).orEmpty()
                    }.mapNotNull { it as? JsonObject }
            val countText =
                items
                    .firstNotNullOfOrNull { it.obj("commentsHeaderRenderer") }
                    ?.obj("countText")
                    ?.let(::text)
            val keys =
                items.mapNotNull {
                    it
                        .obj("commentThreadRenderer")
                        ?.obj("commentViewModel")
                        ?.obj("commentViewModel")
                        ?.str("commentKey")
                }
            val payloads =
                o
                    .obj("frameworkUpdates")
                    ?.obj("entityBatchUpdate")
                    ?.arr("mutations")
                    .orEmpty()
                    .mapNotNull { (it as? JsonObject)?.obj("payload")?.obj("commentEntityPayload") }
                    .associateBy { it.str("key") ?: "" }
            val comments =
                keys.mapNotNull { key ->
                    val p = payloads[key] ?: return@mapNotNull null
                    val props = p.obj("properties") ?: return@mapNotNull null
                    val author = p.obj("author")
                    val toolbar = p.obj("toolbar")
                    Comment(
                        id = props.str("commentId") ?: key,
                        author = author?.str("displayName") ?: "",
                        avatar = author?.str("avatarThumbnailUrl"),
                        text = props.obj("content")?.str("content") ?: "",
                        published = props.str("publishedTime") ?: "",
                        likes = toolbar?.str("likeCountNotliked")?.trim() ?: "",
                        replies = toolbar?.str("replyCount")?.trim() ?: "",
                    )
                }
            val next = items.lastOrNull()?.obj("continuationItemRenderer")?.let { findContinuation(it) }
            return CommentPage(comments, countText, next)
        }

        private fun parseLockup(o: JsonObject): RelatedVideo? {
            val lockup = o.obj("lockupViewModel") ?: return null
            if (lockup.str("contentType") != "LOCKUP_CONTENT_TYPE_VIDEO") return null
            val id = lockup.str("contentId") ?: return null
            val thumb = lockup.obj("contentImage")?.obj("thumbnailViewModel")
            val meta = lockup.obj("metadata")?.obj("lockupMetadataViewModel")
            val rows =
                meta
                    ?.obj("metadata")
                    ?.obj("contentMetadataViewModel")
                    ?.arr("metadataRows")
                    .orEmpty()
                    .mapNotNull { row ->
                        (row as? JsonObject)?.arr("metadataParts")?.mapNotNull { (it as? JsonObject)?.obj("text")?.str("content") }
                    }
            // A channel's own videos have one row (views, age); elsewhere the channel comes first
            val second = if (rows.size == 1) rows[0] else rows.getOrNull(1).orEmpty()
            return RelatedVideo(
                videoId = id,
                title = meta?.obj("title")?.str("content") ?: return null,
                thumbnail = thumb?.obj("image")?.let(::bestSource),
                durationText = findString(thumb ?: JsonObject(emptyMap()), "text") ?: "",
                channel = if (rows.size == 1) "" else rows.firstOrNull()?.firstOrNull() ?: "",
                channelAvatar = meta.obj("image")?.let { findSources(it) }?.let(::bestSourceOf),
                viewsText = second.getOrNull(0)?.let { if (it.endsWith("views") || it.endsWith("watching")) it else "$it views" } ?: "",
                ageText = second.getOrNull(1) ?: "",
            )
        }

        private fun parseCompactVideo(o: JsonObject): RelatedVideo? {
            val v = o.obj("compactVideoRenderer") ?: return null
            return RelatedVideo(
                videoId = v.str("videoId") ?: return null,
                title = v.obj("title")?.let(::text) ?: return null,
                thumbnail = v.obj("thumbnail")?.let(::bestThumbnail),
                durationText = v.obj("lengthText")?.let(::text) ?: "",
                channel = v.obj("longBylineText")?.let(::text) ?: "",
                channelAvatar = v.obj("channelThumbnail")?.let(::bestThumbnail),
                viewsText = v.obj("shortViewCountText")?.let(::text) ?: v.obj("viewCountText")?.let(::text) ?: "",
                ageText = v.obj("publishedTimeText")?.let(::text) ?: "",
            )
        }

        private fun findContinuation(e: JsonElement): String? =
            when (e) {
                is JsonObject -> e.obj("continuationCommand")?.str("token") ?: e.values.firstNotNullOfOrNull { findContinuation(it) }
                is JsonArray -> e.firstNotNullOfOrNull { findContinuation(it) }
                else -> null
            }

        /** The first string value named [key] anywhere under [e], depth first. */
        private fun findString(
            e: JsonElement,
            key: String,
        ): String? =
            when (e) {
                is JsonObject -> {
                    (e[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
                        ?: (e[key] as? JsonObject)?.str("content")
                        ?: e.values.firstNotNullOfOrNull { findString(it, key) }
                }
                is JsonArray -> e.firstNotNullOfOrNull { findString(it, key) }
                else -> null
            }

        private fun findSources(e: JsonElement): JsonArray? =
            when (e) {
                is JsonObject -> (e["sources"] as? JsonArray) ?: e.values.firstNotNullOfOrNull { findSources(it) }
                is JsonArray -> e.firstNotNullOfOrNull { findSources(it) }
                else -> null
            }

        private fun bestSource(image: JsonObject): String? = (image["sources"] as? JsonArray)?.let(::bestSourceOf)

        private fun bestSourceOf(sources: JsonArray): String? =
            sources
                .mapNotNull { it as? JsonObject }
                .maxByOrNull { (it["width"] as? JsonPrimitive)?.longOrNull ?: 0 }
                ?.str("url")
                ?.let(::absolute)

        private fun bestThumbnail(o: JsonObject): String? = (o["thumbnails"] as? JsonArray)?.let(::bestSourceOf)

        private fun absolute(url: String): String = if (url.startsWith("//")) "https:$url" else url

        private fun text(o: JsonObject): String? =
            o.str("simpleText")
                ?: o.str("content")
                ?: o.arr("runs")?.joinToString("") { (it as? JsonObject)?.str("text") ?: "" }?.ifBlank { null }

        private fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

        private fun JsonObject.arr(key: String): JsonArray? = this[key] as? JsonArray

        private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

        private fun JsonObject.bool(key: String): Boolean = (this[key] as? JsonPrimitive)?.content == "true"
    }
}
