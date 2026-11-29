package com.nononsenseapps.feeder.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SmallerImageUrlTest {
    private fun s(url: String) = SmallerImageUrl.smaller(url, 800)

    @Test
    fun wired() {
        assertEquals(
            "https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/w_800,c_limit/Black-Friday-Deals.jpg",
            s("https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/pass/Black-Friday-Deals.jpg"),
        )
        assertNull(s("https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/w_320,c_limit/a.jpg"))
    }

    @Test
    fun verge() {
        assertEquals(
            "https://platform.theverge.com/wp-content/uploads/sites/2/2026/11/govee.webp?quality=90&strip=all&crop=0,0,100,100&w=800",
            s("https://platform.theverge.com/wp-content/uploads/sites/2/2026/11/govee.webp?quality=90&#038;strip=all&#038;crop=0,0,100,100"),
        )
    }

    @Test
    fun cloudflare() {
        assertEquals(
            "https://inc42.com/cdn-cgi/image/width=800,quality=90/https://asset.inc42.com/2026/11/a.jpg",
            s("https://inc42.com/cdn-cgi/image/quality=90/https://asset.inc42.com/2026/11/a.jpg"),
        )
    }

    @Test
    fun register() {
        assertEquals("https://image.theregister.com/?imageId=5312040&width=800", s("https://image.theregister.com/?imageId=5312040&width=1600"))
        assertNull(s("https://image.theregister.com/?imageId=5312040&width=640"))
    }

    @Test
    fun imgix() {
        assertEquals("https://images.yourstory.com/cs/2/f4/tesco.jpg?w=800", s("https://images.yourstory.com/cs/2/f4/tesco.jpg"))
    }

    @Test
    fun google() {
        assertEquals("https://blogger.googleusercontent.com/img/b/R29v/AVvX/w800/pcloud.jpg", s("https://blogger.googleusercontent.com/img/b/R29v/AVvX/s1600/pcloud.jpg"))
        assertEquals("https://lh3.googleusercontent.com/abc=w800", s("https://lh3.googleusercontent.com/abc=s900-c-k-c0x00ffffff-no-rj"))
        assertNull(s("https://lh3.googleusercontent.com/abc=w528-h297-n-nu-rw-lo"))
    }

    @Test
    fun substack() {
        assertEquals(
            "https://substackcdn.com/image/fetch/\$s_!nbv5!,w_800,c_limit,f_auto,q_auto:good/https%3A%2F%2Fx.png",
            s("https://substackcdn.com/image/fetch/\$s_!nbv5!,f_auto,q_auto:good/https%3A%2F%2Fx.png"),
        )
        assertEquals(
            "https://substackcdn.com/image/fetch/\$s_!AlJu!,w_800,c_limit,f_auto/https%3A%2F%2Fx.png",
            s("https://substackcdn.com/image/fetch/\$s_!AlJu!,w_1456,c_limit,f_auto/https%3A%2F%2Fx.png"),
        )
    }

    @Test
    fun brightspotAndYoutube() {
        assertEquals(
            "https://npr.brightspotcdn.com/dims3/default/strip/false/crop/3000x3000+0+0/resize/800/quality/100/format/jpeg/?url=x",
            s("https://npr.brightspotcdn.com/dims3/default/strip/false/crop/3000x3000+0+0/resize/3000/quality/100/format/jpeg/?url=x"),
        )
        assertEquals("https://i.ytimg.com/vi/abc/hqdefault.jpg", SmallerImageUrl.smaller("https://i.ytimg.com/vi/abc/maxresdefault.jpg", 400))
        assertNull(s("https://i2.ytimg.com/vi/abc/hqdefault.jpg"))
    }

    @Test
    fun unknownHostsStayAsTheyAre() {
        assertNull(s("https://cdn.prod.website-files.com/x/y.jpg"))
        assertNull(s("data:image/png;base64,xx"))
    }
}
