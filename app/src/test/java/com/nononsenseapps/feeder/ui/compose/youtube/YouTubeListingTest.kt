package com.nononsenseapps.feeder.ui.compose.youtube

import com.nononsenseapps.feeder.db.room.YouTubeFeedItem
import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.URL
import java.time.Instant

/** The YouTube tab's filters: type, status and folders, with the counts beside each choice (same as web). */
class YouTubeListingTest {
    private fun row(
        id: Long,
        folder: String,
        short: Boolean = false,
        progress: Float = 0f,
        read: Boolean = false,
    ) = VideoRow(
        item =
            YouTubeFeedItem(
                id = id,
                guid = "g$id",
                title = "Video $id",
                link = "https://www.youtube.com/watch?v=abcdefghij$id",
                thumbnail = null,
                pubDate = null,
                sortTime = Instant.EPOCH,
                bookmarked = false,
                readTime = if (read) Instant.EPOCH else null,
                feedId = 1,
                feedUrl = URL("https://www.youtube.com/feeds/videos.xml?channel_id=x"),
                feedTitle = "Channel",
                feedCustomTitle = "",
                feedImageUrl = null,
            ),
        videoId = "abcdefghij$id",
        channel = "Channel",
        channelAvatar = null,
        duration = 60,
        views = null,
        isShort = short,
        isLive = false,
        progress = progress,
        folder = folder,
    )

    private val all =
        listOf(
            row(1, "Science", progress = 0.25f),
            row(2, "Science", read = true),
            row(3, "Health"),
            row(4, "Health", short = true),
            row(5, "", progress = 1f),
        )

    @Test
    fun statusFollowsReadAndProgress() {
        assertEquals(
            listOf(WatchStatus.IN_PROGRESS, WatchStatus.WATCHED, WatchStatus.UNWATCHED, WatchStatus.UNWATCHED, WatchStatus.WATCHED),
            all.map { it.watchStatus() },
        )
    }

    @Test
    fun everythingCountsEachChoice() {
        val l = videoListing(all, emptyList(), WatchStatus.ALL, VideoKind.ALL)
        assertEquals(4, l.videos.size)
        assertEquals(listOf(4L), l.shorts.map { it.item.id })
        assertEquals(mapOf(WatchStatus.ALL to 5, WatchStatus.UNWATCHED to 2, WatchStatus.IN_PROGRESS to 1, WatchStatus.WATCHED to 2), l.statusCounts)
        assertEquals(mapOf(VideoKind.ALL to 5, VideoKind.VIDEOS to 4, VideoKind.SHORTS to 1), l.kindCounts)
        assertEquals(5, l.folderCounts[""])
        assertEquals(2, l.folderCounts["Science"])
    }

    @Test
    fun inProgressOnly() {
        val l = videoListing(all, emptyList(), WatchStatus.IN_PROGRESS, VideoKind.ALL)
        assertEquals(listOf(1L), l.videos.map { it.item.id })
        assertEquals(null, l.folderCounts["Health"])
        assertEquals(2, l.statusCounts[WatchStatus.UNWATCHED])
    }

    @Test
    fun shortsInOneFolder() {
        val l = videoListing(all, listOf("Health"), WatchStatus.UNWATCHED, VideoKind.SHORTS)
        assertEquals(emptyList<VideoRow>(), l.videos)
        assertEquals(listOf(4L), l.shorts.map { it.item.id })
        assertEquals(mapOf(VideoKind.ALL to 2, VideoKind.VIDEOS to 1, VideoKind.SHORTS to 1), l.kindCounts)
    }

    @Test
    fun pickedFoldersLeaveOutChannelsInNone() {
        assertEquals(3, videoListing(all, listOf("Science", "Health"), WatchStatus.ALL, VideoKind.VIDEOS).videos.size)
    }
}
