package com.nononsenseapps.feeder.model.youtube

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.zip.GZIPInputStream

/** Parses real answers from youtube.com/youtubei/v1 (saved Nov 2026, video dQw4w9WgXcQ). */
class InnerTubeTest {
    private fun load(name: String): JsonObject {
        val stream = checkNotNull(javaClass.classLoader?.getResourceAsStream("innertube/$name"))
        val text = (if (name.endsWith(".gz")) GZIPInputStream(stream) else stream).bufferedReader().readText()
        return Json.parseToJsonElement(text).jsonObject
    }

    @Test
    fun readsLengthViewsAndLikesFromThePlayerEndpoint() {
        val meta = checkNotNull(InnerTube.parsePlayer("dQw4w9WgXcQ", load("player.json")))
        assertEquals(213, meta.duration)
        assertTrue((meta.views ?: 0) > 1_000_000_000)
        assertTrue((meta.likes ?: 0) > 1_000_000)
        assertFalse(meta.isLive)
    }

    @Test
    fun readsChannelLikesCommentsTokenAndRelatedFromTheNextEndpoint() {
        val next = InnerTube.parseNext(load("next.json.gz"))
        assertEquals("Rick Astley", next.channelName)
        assertEquals("UCuAXFkgsw1L7xaCfnd5JJOw", next.channelId)
        assertEquals("4.56M subscribers", next.subscribersText)
        assertEquals("19M", next.likesText)
        assertNotNull(next.channelAvatar)
        assertNotNull(next.commentsToken)
        assertTrue(next.related.size >= 5)
        val first = next.related.first { it.videoId == "b2U2agYvFWU" }
        assertEquals("1:46:23", first.durationText)
        assertEquals("Christmas Melodies", first.channel)
        assertEquals("43K views", first.viewsText)
        assertEquals("3w ago", first.ageText)
        assertTrue(first.thumbnail!!.startsWith("https://i.ytimg.com/"))
        assertTrue(first.channelAvatar!!.startsWith("https://yt3.ggpht.com/"))
    }

    @Test
    fun readsCommentsInOrderWithTheNextPage() {
        val page = InnerTube.parseComments(load("comments.json.gz"))
        assertEquals("2,462,578 Comments", page.countText)
        assertTrue(page.comments.size >= 10)
        val top = page.comments.first()
        assertEquals("@bdr8823", top.author)
        assertEquals("My algebra teacher said that this was a link to the test answers", top.text)
        assertEquals("73K", top.likes)
        assertEquals("721", top.replies)
        assertEquals("7 years ago", top.published)
        assertNotNull(page.next)
    }
    // Saved Dec 2026: a search for "veritasium" and that channel's Videos tab

    @Test
    fun searchMixesVideosAndChannelsAndLeavesShelvesOut() {
        val page = InnerTube.parseSearch(load("search.json.gz"))
        val channel = page.items.filterIsInstance<SearchItem.Channel>().first().channel
        assertEquals("UCHnyfMqiRRG1u-2MsSQLbXA", channel.channelId)
        assertEquals("Veritasium", channel.title)
        assertEquals("@veritasium", channel.handle)
        assertEquals("21.5M subscribers", channel.subscribersText)
        assertTrue(channel.avatar!!.startsWith("https://yt3.ggpht.com/"))
        val videos = page.items.filterIsInstance<SearchItem.Video>().map { it.video }
        assertTrue(videos.size >= 15)
        val first = videos.first()
        assertEquals("37:28", first.durationText)
        assertEquals("Veritasium", first.channel)
        assertEquals("UCHnyfMqiRRG1u-2MsSQLbXA", first.channelId)
        assertEquals("2.3M views", first.viewsText)
        assertEquals("17 hours ago", first.ageText)
        assertNotNull(first.thumbnail)
        assertNotNull(page.next)
    }

    @Test
    fun channelSearchGivesOnlyChannels() {
        val page = InnerTube.parseSearch(load("search_channels.json.gz"))
        assertTrue(page.items.size >= 15)
        assertTrue(page.items.all { it is SearchItem.Channel })
        assertNotNull(page.next)
    }

    @Test
    fun nextPageOfResultsHasVideosAndAnotherToken() {
        val page = InnerTube.parseSearch(load("search_more.json.gz"))
        assertTrue(page.items.filterIsInstance<SearchItem.Video>().size >= 10)
        assertNotNull(page.next)
    }

    @Test
    fun readsTheChannelHeaderAndItsVideos() {
        val channel = checkNotNull(InnerTube.parseChannel("UCHnyfMqiRRG1u-2MsSQLbXA", load("channel.json.gz")))
        assertEquals("Veritasium", channel.title)
        assertEquals("@veritasium", channel.handle)
        assertEquals("21.5M subscribers", channel.subscribersText)
        assertEquals("558 videos", channel.videosText)
        assertTrue(channel.avatar!!.startsWith("https://yt3.googleusercontent.com/"))
        assertNotNull(channel.banner)
        assertTrue(channel.description!!.startsWith("An element of truth"))
        assertEquals(30, channel.videos.size)
        val first = channel.videos.first()
        assertEquals("A_5xGnBny0k", first.videoId)
        assertEquals("37:28", first.durationText)
        assertEquals("2.3M views", first.viewsText)
        assertEquals("17 hours ago", first.ageText)
        assertEquals("Veritasium", first.channel)
        assertNotNull(channel.next)
    }

    @Test
    fun nextPageOfAChannelsVideos() {
        val page = InnerTube.parseSearch(load("channel_more.json.gz"))
        assertEquals(30, page.items.size)
        assertTrue(page.items.all { it is SearchItem.Video })
        assertNotNull(page.next)
    }
}
