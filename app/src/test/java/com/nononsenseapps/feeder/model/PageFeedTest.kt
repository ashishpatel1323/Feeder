package com.nononsenseapps.feeder.model

import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Same page and expectations as the web app's pageFeed.test.ts: the two must find the same articles. */
class PageFeedTest {
    private val html: String
        get() =
            javaClass
                .getResourceAsStream("page-feed.html")!!
                .use { it.readBytes().toString(Charsets.UTF_8) }

    private val page = "https://news.example.com/latest"

    @Test
    fun roundTripsTheSelectorThroughTheAddress() {
        val url = PageFeed.makeUrl("$page#old", "h2.post-title > a")
        assertEquals("https://news.example.com/latest#feeder-page=h2.post-title%20%3E%20a", url)
        assertTrue(PageFeed.isPageFeedUrl(url))
        assertEquals(page to "h2.post-title > a", PageFeed.parts(url))
        assertNull(PageFeed.parts(page))
    }

    @Test
    fun findsTheArticleListFirst() {
        val lists = PageFeed.findPageLists(html, page)
        assertEquals(
            PageFeed.PageList(
                selector = "h2.post-title > a",
                count = 3,
                samples = listOf("The first story of the week", "A second, longer story about things", "Third story from another site"),
            ),
            lists.first(),
        )
        assertEquals(listOf("h2.post-title > a", "a.pop"), lists.map { it.selector })
    }

    @Test
    fun turnsEachLinkIntoAnArticle() {
        val feed = PageFeed.parse(html, PageFeed.makeUrl(page, "h2.post-title > a"))
        assertEquals("Example News", feed.title)
        assertEquals(page, feed.home_page_url)
        assertEquals(
            listOf(
                Triple("https://news.example.com/2026/12/first-story", "The first story of the week", "https://news.example.com/img/one.jpg"),
                Triple("https://news.example.com/2026/12/second-story", "A second, longer story about things", null),
                Triple("https://other.example.org/third", "Third story from another site", null),
            ),
            feed.items!!.map { Triple(it.id, it.title, it.image?.url) },
        )
        assertTrue(feed.items!!.all { it.date_published == null })
    }

    @Test
    fun saysSoWhenTheListIsGone() {
        assertFailsWith<IllegalStateException> {
            PageFeed.parse(html, PageFeed.makeUrl(page, "ul.gone > li > a"))
        }
    }
}
