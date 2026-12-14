package com.nononsenseapps.feeder.model

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import java.net.URLDecoder
import java.net.URLEncoder

/**
 * Feeds made from web pages that have no RSS ("page feeds").
 *
 * A page feed is an ordinary feed whose address is the page plus a fragment that names the page's
 * list of links: `https://example.com/news#feeder-page=<css selector>`. Because the selector lives in
 * the address, the feed syncs to every device like any other feed. The web app reads the same
 * address (web/src/lib/pageFeed.ts): same selector rules, same article ids. Keep the two in step.
 *
 * Every sync downloads the page and turns each link the selector finds into an article. Pages have
 * no dates, so an article is dated when it is first seen, and its id is its link (without #fragment).
 */
object PageFeed {
    const val MARK = "#feeder-page="

    fun isPageFeedUrl(url: String): Boolean = url.contains(MARK)

    /** The page to download and the selector of its list, or null for an ordinary feed. */
    fun parts(url: String): Pair<String, String>? {
        val at = url.indexOf(MARK)
        if (at < 0) return null
        val raw = url.substring(at + MARK.length)
        val selector = runCatching { URLDecoder.decode(raw.replace("+", "%2B"), "UTF-8") }.getOrDefault(raw)
        return url.substring(0, at) to selector.trim()
    }

    fun makeUrl(
        page: String,
        selector: String,
    ): String {
        // encodeURIComponent, as the web app writes it
        val encoded =
            URLEncoder
                .encode(selector.trim(), "UTF-8")
                .replace("+", "%20")
                .replace("%21", "!")
                .replace("%27", "'")
                .replace("%28", "(")
                .replace("%29", ")")
                .replace("%7E", "~")
        return "${page.substringBefore('#')}$MARK$encoded"
    }

    /** A list of links found on a page: one possible page feed. */
    data class PageList(
        val selector: String,
        val count: Int,
        val samples: List<String>,
    )

    /** A link's title: its heading when it wraps a whole card (heading + summary), else all its text. */
    private fun linkTitle(a: Element): String = clean(a.selectFirst("h1, h2, h3, h4, h5, h6")?.text()).ifEmpty { clean(a.text()) }

    private const val MIN_TITLE = 12
    private const val MAX_TITLE = 250
    private const val SKIP_AREAS = "nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo]"

    /** Classes that read like words; generated ones (css-1x2y3z, sc-abc123) change between deploys. */
    private val stableClass = Regex("^[A-Za-z][A-Za-z_-]{0,29}$")
    private val spaces = Regex("\\s+")

    private fun clean(s: String?) = (s ?: "").replace(spaces, " ").trim()

    private fun part(el: Element): String {
        val classes =
            clean(el.attr("class"))
                .split(' ')
                .filter { stableClass.matches(it) }
                .take(2)
        return (listOf(el.tagName().lowercase()) + classes).joinToString(".")
    }

    private fun pathOf(el: Element): List<String> {
        val parts = ArrayDeque<String>()
        var e: Element? = el
        while (e != null && e.tagName().lowercase() != "body" && e.tagName().lowercase() != "html" && e.tagName() != "#root") {
            parts.addFirst(part(e))
            e = e.parent()
        }
        return listOf("body") + parts
    }

    private fun baseOf(
        doc: Document,
        pageUrl: String,
    ): String {
        val href = doc.selectFirst("base[href]")?.attr("href") ?: return pageUrl
        return pageUrl.toHttpUrlOrNull()?.resolve(href)?.toString() ?: pageUrl
    }

    /** The absolute http(s) link without #fragment, or null. Resolved as browsers do (OkHttp's HttpUrl). */
    fun absoluteLink(
        href: String?,
        base: String,
    ): String? {
        val h = href?.trim() ?: return null
        if (h.isEmpty() || h.startsWith("#") || Regex("^(javascript|mailto|tel):", RegexOption.IGNORE_CASE).containsMatchIn(h)) return null
        val resolved: HttpUrl = base.toHttpUrlOrNull()?.resolve(h) ?: return null
        return resolved
            .newBuilder()
            .fragment(null)
            .build()
            .toString()
    }

    /**
     * The lists of links on a page that look like articles, best first: links with title-length
     * text, outside menus, headers and footers, grouped by where they sit in the page. Each comes
     * with the shortest selector that finds exactly its links.
     */
    fun findPageLists(
        html: String,
        pageUrl: String,
        max: Int = 5,
    ): List<PageList> {
        val doc = Jsoup.parse(html, pageUrl)
        val base = baseOf(doc, pageUrl)
        val page = absoluteLink(pageUrl, pageUrl)

        class Group(
            val parts: List<String>,
        ) {
            val links = LinkedHashSet<String>()
            val titles = mutableListOf<String>()
            var textLen = 0
        }
        val groups = LinkedHashMap<String, Group>()
        for (a in doc.body().select("a[href]")) {
            if (a.closest(SKIP_AREAS) != null) continue
            val text = linkTitle(a)
            if (text.length !in MIN_TITLE..MAX_TITLE) continue
            val link = absoluteLink(a.attr("href"), base) ?: continue
            if (link == page) continue
            val parts = pathOf(a)
            val g = groups.getOrPut(parts.joinToString(" > ")) { Group(parts) }
            if (g.links.add(link)) {
                g.titles.add(text)
                // Title-length text counts, but more links count more: a list of long summaries
                // shouldn't beat the list of headlines next to it
                g.textLen += minOf(text.length, 40)
            }
        }
        val ranked = groups.values.filter { it.links.size >= 3 }.sortedByDescending { it.textLen }
        // Pages often repeat a list (a wide and a narrow layout): offer each set of links once
        val kept = mutableListOf<Group>()
        for (g in ranked) {
            if (kept.any { k -> k.links.containsAll(g.links) }) continue
            kept.add(g)
            if (kept.size >= max) break
        }
        return kept
            .map { PageList(selector = shortestSelector(doc, it.parts), count = it.links.size, samples = it.titles.take(3)) }
    }

    private fun shortestSelector(
        doc: Document,
        parts: List<String>,
    ): String {
        val full = parts.joinToString(" > ")
        val want = doc.select(full).size
        for (k in 1 until parts.size) {
            val sel = parts.takeLast(k).joinToString(" > ")
            val found = runCatching { doc.select(sel).size }.getOrNull()
            if (found == want) return sel
        }
        return full
    }

    /** The articles a page feed's selector finds on the page, in page order. */
    fun parse(
        html: String,
        feedUrl: String,
        finalUrl: String? = null,
    ): ParsedFeed {
        val (page, selector) = parts(feedUrl) ?: throw IllegalArgumentException("Not a page feed")
        val doc = Jsoup.parse(html, finalUrl ?: page)
        val base = baseOf(doc, finalUrl ?: page)
        val found =
            try {
                doc.select(selector)
            } catch (e: Exception) {
                throw IllegalArgumentException("This page feed's selector is not valid", e)
            }
        if (found.isEmpty()) {
            throw IllegalStateException("The page no longer has this list: its layout may have changed. Make the feed again.")
        }
        val seen = HashSet<String>()
        val articles = mutableListOf<ParsedArticle>()
        for (el in found) {
            val a = if (el.`is`("a[href]")) el else el.selectFirst("a[href]") ?: continue
            val link = absoluteLink(a.attr("href"), base) ?: continue
            if (link in seen) continue
            val title = linkTitle(a).ifEmpty { clean(el.text()) }
            if (title.isEmpty()) continue
            seen.add(link)
            val row = a.closest("li, article") ?: a
            val img = a.selectFirst("img[src]") ?: row.selectFirst("img[src]")
            val imageUrl = img?.let { absoluteLink(it.attr("src"), base) }
            articles.add(
                ParsedArticle(
                    id = link,
                    url = link,
                    title = title,
                    content_html = "",
                    image = imageUrl?.let { MediaImage(url = it) },
                    hasFeedImage = imageUrl != null,
                ),
            )
        }
        val title =
            clean(doc.selectFirst("meta[property=og:site_name]")?.attr("content")).ifEmpty { clean(doc.title()) }.ifEmpty {
                page.toHttpUrlOrNull()?.host ?: page
            }
        return ParsedFeed(
            title = title,
            home_page_url = page,
            feed_url = feedUrl,
            items = articles,
        )
    }
}
