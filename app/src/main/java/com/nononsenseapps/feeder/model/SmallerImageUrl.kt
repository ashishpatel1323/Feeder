package com.nononsenseapps.feeder.model

/**
 * The address of a smaller version of a picture, for image hosts that resize on request.
 *
 * Feeds link pictures at full size: Wired 3334 px (1.4 MB), YourStory 2.9 MB, AWS blogs 5600 px.
 * A tile on Home needs a few hundred pixels. These hosts serve the same picture at the asked
 * width (30–50 KB), which is most of the wait on a phone. Same rules as web/src/lib/smallerImage.ts.
 */
object SmallerImageUrl {
    /** A version of [url] at most about [width] px wide, or null when there is no smaller one. */
    fun smaller(
        url: String,
        width: Int,
    ): String? {
        if (width <= 0 || !url.startsWith("http")) return null
        // Feeds sometimes leave HTML escapes in links ("&#038;" for "&")
        val u = url.replace("&#038;", "&").replace("&amp;", "&")
        val host = hostOf(u) ?: return null
        val out =
            when {
                // Condé Nast (Wired, New Yorker…): /photos/<id>/master/pass/name.jpg
                CONDE.containsMatchIn(u) -> conde(u, width)
                // Cloudflare image resizing: /cdn-cgi/image/<options>/<source>
                "/cdn-cgi/image/" in u -> cloudflare(u, width)
                // Google (Blogger, YouTube avatars, Google Photos)
                host.endsWith("googleusercontent.com") || host.endsWith("ggpht.com") -> google(u, width)
                host == "substackcdn.com" && "/image/fetch/" in u -> substack(u, width)
                host.endsWith("brightspotcdn.com") -> brightspot(u, width)
                YTIMG.matches(host) -> youtube(u, width)
                // Hosts that take a width parameter
                host == "image.theregister.com" -> param(u, "width", width)
                host in WP_HOSTS || host.endsWith(".files.wordpress.com") || WP_CDN.matches(host) -> wordpress(u, width)
                host.endsWith(".imgix.net") || host == "images.yourstory.com" || "ixlib=" in u -> param(u, "w", width)
                else -> null
            }
        return out?.takeIf { it != url }
    }

    private val CONDE = Regex("""/photos/[0-9a-f]+/master/(pass|w_\d+[^/]*)/""")
    private val YTIMG = Regex("""i\d?\.ytimg\.com""")
    private val WP_CDN = Regex("""i\d\.wp\.com""")
    private val WP_HOSTS = setOf("platform.theverge.com", "techcrunch.com")

    private val HOST = Regex("""^https?://([^/?#:]+)""")

    private fun hostOf(u: String): String? =
        HOST
            .find(u)
            ?.groupValues
            ?.get(1)
            ?.lowercase()

    private fun conde(
        u: String,
        width: Int,
    ): String? {
        val m = CONDE.find(u) ?: return null
        val now =
            Regex("""w_(\d+)""")
                .find(m.groupValues[1])
                ?.groupValues
                ?.get(1)
                ?.toIntOrNull()
        if (now != null && now <= width) return null
        return u.replaceRange(m.groups[1]!!.range, "w_$width,c_limit")
    }

    private fun cloudflare(
        u: String,
        width: Int,
    ): String? {
        val m = Regex("""/cdn-cgi/image/([^/]*)/""").find(u) ?: return null
        val opts = m.groupValues[1].split(',').filter { it.isNotBlank() }
        val now = opts.firstOrNull { it.startsWith("width=") || it.startsWith("w=") }?.substringAfter('=')?.toIntOrNull()
        if (now != null && now <= width) return null
        val kept = opts.filterNot { it.startsWith("width=") || it.startsWith("w=") }
        return u.replaceRange(m.groups[1]!!.range, (listOf("width=$width") + kept).joinToString(","))
    }

    private fun google(
        u: String,
        width: Int,
    ): String? {
        // "…/s1600/name.jpg" or "…/w640-h360/name.jpg"
        Regex("""/(s\d+|w\d+-h\d+)(-[^/]*)?/(?=[^/]+$)""").find(u)?.let { m ->
            val now = Regex("""\d+""").find(m.groupValues[1])!!.value.toIntOrNull() ?: return null
            return if (now <= width) null else u.replaceRange(m.range, "/w$width/")
        }
        // "…=w528-h297-n-nu" or "…=s900-c-k-no"
        Regex("""=([swh]\d+[^/=]*)$""").find(u)?.let { m ->
            val now = Regex("""\d+""").find(m.groupValues[1])!!.value.toIntOrNull() ?: return null
            return if (now <= width) null else u.replaceRange(m.range, "=w$width")
        }
        return null
    }

    private fun substack(
        u: String,
        width: Int,
    ): String? {
        val start = u.indexOf("/image/fetch/") + "/image/fetch/".length
        val end = u.indexOf("/http", start)
        if (end < 0) return null
        val opts = u.substring(start, end).split(',')
        val now = opts.firstOrNull { it.startsWith("w_") }?.removePrefix("w_")?.toIntOrNull()
        if (now != null && now <= width) return null
        val kept = opts.filterNot { it.startsWith("w_") || it.startsWith("c_") }
        // "$s_!abc!" (a signature) stays first
        val sig = kept.filter { it.startsWith("\$s_") }
        val rest = kept.filterNot { it.startsWith("\$s_") }
        return u.substring(0, start) + (sig + listOf("w_$width", "c_limit") + rest).joinToString(",") + u.substring(end)
    }

    private fun brightspot(
        u: String,
        width: Int,
    ): String? {
        val m = Regex("""/resize/(\d+)/""").find(u) ?: return null
        if ((m.groupValues[1].toIntOrNull() ?: return null) <= width) return null
        return u.replaceRange(m.groups[1]!!.range, width.toString())
    }

    private fun youtube(
        u: String,
        width: Int,
    ): String? {
        val m = Regex("""/(maxresdefault|sddefault|hq720)(\.jpg|\.webp)""").find(u) ?: return null
        val name =
            when {
                width <= 480 -> "hqdefault"
                width <= 640 && m.groupValues[1] != "sddefault" -> "sddefault"
                else -> return null
            }
        return u.replaceRange(m.groups[1]!!.range, name)
    }

    private fun wordpress(
        u: String,
        width: Int,
    ): String? {
        // Already cropped or resized by the site: leave it
        if (Regex("""[?&](resize|fit)=""").containsMatchIn(u)) return null
        return param(u, "w", width)
    }

    /** Sets query parameter [name] to [width], unless it already asks for that or less. */
    private fun param(
        u: String,
        name: String,
        width: Int,
    ): String? {
        val hash = u.indexOf('#').let { if (it < 0) u.length else it }
        val base = u.substring(0, hash)
        val m = Regex("""([?&])$name=(\d+)""").find(base)
        if (m != null) {
            if ((m.groupValues[2].toIntOrNull() ?: return null) <= width) return null
            return base.replaceRange(m.groups[2]!!.range, width.toString()) + u.substring(hash)
        }
        val sep = if ('?' in base) (if (base.endsWith("?") || base.endsWith("&")) "" else "&") else "?"
        return "$base$sep$name=$width" + u.substring(hash)
    }
}
