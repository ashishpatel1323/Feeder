package com.nononsenseapps.feeder.model.videosummary

import android.app.Application
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.blob.blobFile
import com.nononsenseapps.feeder.blob.blobFullFile
import com.nononsenseapps.feeder.blob.blobFullInputStream
import com.nononsenseapps.feeder.blob.blobInputStream
import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.db.room.FeedItemForFetching
import com.nononsenseapps.feeder.model.FullTextParser
import com.nononsenseapps.feeder.util.FilePathProvider
import org.jsoup.Jsoup
import com.nononsenseapps.feeder.crypto.AesCbcWithIntegrity
import com.nononsenseapps.feeder.model.transcript.TranscriptCue
import com.nononsenseapps.feeder.sync2.SYNC2_SERVER
import com.nononsenseapps.feeder.sync2.Sync2Keys
import com.nononsenseapps.feeder.sync2.ThisDevice
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.instance
import java.util.concurrent.TimeUnit

/**
 * Summarise on the phone (same rules as the web app's summariseVideo):
 *  - "local": the phone can't run Claude Code, so the summary is asked for over sync and the
 *    Feeder Mac app makes it with `claude -p` the next time it is open;
 *  - "cloud": Claude through the sync server (POST /api/v2/summarise), proved with the sync account.
 */
class VideoSummariser(
    override val di: DI,
) : DIAware {
    private val app: Application by instance()
    private val repository: Repository by instance()
    private val okHttpClient: OkHttpClient by instance()
    private val summaries: VideoSummaries by instance()
    private val itemDao: FeedItemDao by instance()
    private val fullTextParser: FullTextParser by instance()
    private val filePathProvider: FilePathProvider by instance()
    private val client by lazy { okHttpClient.newBuilder().readTimeout(5, TimeUnit.MINUTES).callTimeout(6, TimeUnit.MINUTES).build() }

    suspend fun summarise(
        videoId: String,
        title: String,
        cues: List<TranscriptCue>,
        claude: String,
        now: Long = System.currentTimeMillis(),
    ) {
        val by = ThisDevice.get(app).name.value
        val base = VideoSummary(s = VideoSummary.WORKING, asked = now, t = title, c = claude, by = by.ifBlank { null })
        if (claude != VideoSummary.CLOUD) {
            summaries.put(videoId, base.copy(s = VideoSummary.ASKED))
            return
        }
        val transcript = summaryTranscript(cues)
        if (transcript.isBlank()) {
            summaries.put(videoId, base.copy(s = VideoSummary.FAILED, err = "This video has no transcript to summarise", at = System.currentTimeMillis()))
            return
        }
        summaries.put(videoId, base.copy(at = now))
        val done =
            try {
                val text = askCloud(SUMMARY_PROMPT, summaryInput(title, transcript))
                base.copy(s = VideoSummary.DONE, via = "cloud", text = text.trim(), at = System.currentTimeMillis())
            } catch (e: Exception) {
                base.copy(s = VideoSummary.FAILED, err = e.message ?: e.toString(), at = System.currentTimeMillis())
            }
        summaries.put(videoId, done)
    }

    /**
     * An article: local asks the Mac (it reads the page itself); cloud sends the full text when it
     * can be had, else the feed's text.
     */
    suspend fun summariseArticle(
        itemId: Long,
        claude: String,
        now: Long = System.currentTimeMillis(),
    ) {
        val item = withContext(Dispatchers.IO) { itemDao.loadFeedItemWithFeed(itemId) } ?: return
        val key = articleSummaryKey(item.feedUrl.toString(), item.guid)
        val title = item.plainTitle
        val by = ThisDevice.get(app).name.value
        val base = VideoSummary(s = VideoSummary.WORKING, asked = now, t = title, c = claude, by = by.ifBlank { null }, u = item.link)
        if (claude != VideoSummary.CLOUD) {
            summaries.put(key, base.copy(s = VideoSummary.ASKED))
            return
        }
        summaries.put(key, base.copy(at = now))
        val done =
            try {
                val text = articleText(itemId, item.link)
                if (text.isBlank()) throw IllegalStateException("This article has no text to summarise")
                val answer = askCloud(ARTICLE_PROMPT, articleInput(title, text))
                base.copy(s = VideoSummary.DONE, via = "cloud", text = answer.trim(), at = System.currentTimeMillis())
            } catch (e: Exception) {
                base.copy(s = VideoSummary.FAILED, err = e.message ?: e.toString(), at = System.currentTimeMillis())
            }
        summaries.put(key, done)
    }

    /** An ebook page: its text goes with a local ask, so the Mac can summarise it. */
    suspend fun summarisePage(
        bookId: String,
        cfi: String,
        title: String,
        text: String,
        claude: String,
    ) = summariseShownText(pageSummaryKey(bookId, cfi), title, text, claude, PAGE_PROMPT, ::pageInput, MAX_PAGE_CHARS)

    /** The ZIM page that's open, summarised like an article; its text goes with a local ask. */
    suspend fun summariseZimPage(
        highlightKey: String,
        title: String,
        text: String,
        claude: String,
    ) = summariseShownText(zimSummaryKey(highlightKey), title, text, claude, ARTICLE_PROMPT, ::articleInput, MAX_ZIM_SRC_CHARS)

    private suspend fun summariseShownText(
        key: String,
        title: String,
        text: String,
        claude: String,
        prompt: String,
        input: (String, String) -> String,
        maxSrc: Int,
        now: Long = System.currentTimeMillis(),
    ) {
        val by = ThisDevice.get(app).name.value
        val base = VideoSummary(s = VideoSummary.WORKING, asked = now, t = title, c = claude, by = by.ifBlank { null })
        if (text.isBlank()) {
            summaries.put(key, base.copy(s = VideoSummary.FAILED, err = "This page has no text to summarise", at = System.currentTimeMillis()))
            return
        }
        if (claude != VideoSummary.CLOUD) {
            summaries.put(key, base.copy(s = VideoSummary.ASKED, src = text.take(maxSrc)))
            return
        }
        summaries.put(key, base.copy(at = now))
        val done =
            try {
                val answer = askCloud(prompt, input(title, text))
                base.copy(s = VideoSummary.DONE, via = "cloud", text = answer.trim(), at = System.currentTimeMillis())
            } catch (e: Exception) {
                base.copy(s = VideoSummary.FAILED, err = e.message ?: e.toString(), at = System.currentTimeMillis())
            }
        summaries.put(key, done)
    }

    private suspend fun articleText(
        itemId: Long,
        link: String?,
    ): String =
        withContext(Dispatchers.IO) {
            if (!blobFullFile(itemId, filePathProvider.fullArticleDir).isFile && link != null) {
                fullTextParser.parseFullArticleIfMissing(
                    object : FeedItemForFetching {
                        override val id = itemId
                        override val link = link
                    },
                )
            }
            val stream =
                when {
                    blobFullFile(itemId, filePathProvider.fullArticleDir).isFile -> blobFullInputStream(itemId, filePathProvider.fullArticleDir)
                    blobFile(itemId, filePathProvider.articleDir).isFile -> blobInputStream(itemId, filePathProvider.articleDir)
                    else -> null
                }
            stream?.use { Jsoup.parse(it, null, link ?: "").body().wholeText() } ?: ""
        }

    private suspend fun askCloud(
        system: String,
        input: String,
    ): String {
        val remote = repository.getSyncRemote()
        if (!remote.hasSyncChain() || remote.secretKey.isBlank()) throw IllegalStateException("Claude cloud needs Sync turned on (Settings › Sync)")
        val secret = AesCbcWithIntegrity.decodeKey(remote.secretKey)
        val keys = Sync2Keys(remote.syncChainId, secret.integrityKey.encoded)
        val body =
            JSONObject()
                .put("account", keys.account)
                .put("auth", keys.auth)
                .put("system", system)
                .put("input", input)
                .toString()
        return withContext(Dispatchers.IO) {
            val request =
                Request
                    .Builder()
                    .url("$SYNC2_SERVER/api/v2/summarise")
                    .post(body.toRequestBody("application/json".toMediaType()))
                    .build()
            client.newCall(request).execute().use { res ->
                // The server sends spaces while Claude works, then the JSON
                val text = res.body?.string()?.trim() ?: ""
                val j = runCatching { JSONObject(text) }.getOrNull()
                val answer = j?.optString("text")?.takeIf { j.has("text") }
                if (res.isSuccessful && answer != null) return@use answer
                throw IllegalStateException(j?.optString("error")?.takeIf { it.isNotBlank() } ?: "Claude cloud failed (HTTP ${res.code})")
            }
        }
    }
}
