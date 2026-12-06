package com.nononsenseapps.feeder.model

import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.util.fetchOgImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import okhttp3.OkHttpClient
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.instance
import java.util.concurrent.ConcurrentHashMap

/**
 * Picture layouts (Magazine, Card, Expanded, Column): an article with no picture asks for its
 * page's og:image when its row is shown, whatever the feed's "Fetch og:image" switch says. Feeds
 * like TechCrunch put no pictures in their RSS at all. A few pages at a time, each article once per
 * run of the app; a found picture is stored, so it is never asked for again.
 */
class ListOgImages(
    override val di: DI,
) : DIAware {
    private val okHttpClient: OkHttpClient by instance()
    private val dao: FeedItemDao by instance()
    private val scope: ApplicationCoroutineScope by instance()
    private val asked = ConcurrentHashMap.newKeySet<Long>()
    private val atOnce = Semaphore(4)

    fun request(
        itemId: Long,
        link: String?,
    ) {
        val url = link?.trim()?.takeIf { it.startsWith("http://") || it.startsWith("https://") } ?: return
        if (!asked.add(itemId)) return
        scope.launch {
            atOnce.withPermit {
                try {
                    val image = okHttpClient.fetchOgImage(url) ?: return@withPermit
                    dao.setThumbnailIfMissing(itemId, image)
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                }
            }
        }
    }
}
