package com.nononsenseapps.feeder.model.zim

import org.junit.Test
import kotlin.test.assertEquals

/** Same cases as web/src/lib/__tests__/zim-address.test.ts. */
class ZimRelativeUrlTest {
    private val main = "docs.site.com/"

    @Test
    fun `leaves off the site's own host in zimit books`() {
        assertEquals("/guide/img/hub.png", ZimWebContent.relativeUrl("docs.site.com/guide/img/hub.png", main))
        assertEquals("/", ZimWebContent.relativeUrl("docs.site.com/", main))
    }

    @Test
    fun `keeps the host of a picture from another site`() {
        assertEquals("cdn.other.com/a.png", ZimWebContent.relativeUrl("cdn.other.com/a.png", main))
        assertEquals("docs.site.com.evil.org/a", ZimWebContent.relativeUrl("docs.site.com.evil.org/a", main))
    }

    @Test
    fun `shows the path of books without hosts`() {
        assertEquals("/A/Ray_Charles", ZimWebContent.relativeUrl("A/Ray_Charles", "A/Main_Page"))
        assertEquals("/Node.js", ZimWebContent.relativeUrl("Node.js", "index"))
        assertEquals("/", ZimWebContent.relativeUrl("", null))
    }
}
