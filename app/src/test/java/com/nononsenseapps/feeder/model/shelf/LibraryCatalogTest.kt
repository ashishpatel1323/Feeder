package com.nononsenseapps.feeder.model.shelf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.IOException

class LibraryCatalogTest {
    private val now = 1_800_000_000_000L

    private fun row(
        kind: String,
        id: String,
        dv: String,
        dn: String,
        d: Boolean,
        l: Boolean,
        ts: Long = now,
        del: Boolean = false,
    ) = CatalogRow(kind, id, dv, dn, "Title $id", "", 10, d, l, ts, del)

    @Test
    fun listsWhatOnlyOtherDevicesHave() {
        val rows =
            listOf(
                row("audiobook", "p1", "phone", "Pixel 8", d = false, l = true),
                row("audiobook", "p1", "mac", "Mac app", d = false, l = true),
                row("audiobook", "d1", "phone", "Pixel 8", d = true, l = false),
                row("audiobook", "mine", "phone", "Pixel 8", d = false, l = true),
                row("audiobook", "gone", "phone", "Pixel 8", d = false, l = true, del = true),
                row("audiobook", "own", "me", "This phone", d = false, l = true),
                row("ebook", "e1", "phone", "Pixel 8", d = false, l = true),
            )
        val away = CatalogRules.elsewhere(rows, "audiobook", setOf("mine"), me = "me", now = now).sortedBy { it.id }
        assertEquals(listOf("d1", "p1"), away.map { it.id })
        assertEquals(true, away[0].inDropbox)
        assertEquals(listOf("Mac app", "Pixel 8"), away[1].holders)
        // A device not heard from in two months is left out
        assertEquals(emptyList<ElsewhereBook>(), CatalogRules.elsewhere(rows, "audiobook", emptySet(), "me", now + 61L * 86_400_000))
    }

    @Test
    fun oldWordAboutDropboxDoesNotCountOnceItWasReadHere() {
        val rows =
            listOf(
                row("zim", "deleted", "phone", "Pixel 8", d = true, l = false, ts = now - 10),
                row("zim", "still-on-phone", "phone", "Pixel 8", d = true, l = true, ts = now - 10),
                row("zim", "just-uploaded", "phone", "Pixel 8", d = true, l = true, ts = now + 10),
            )

        fun list(listedAt: Long?) = CatalogRules.elsewhere(rows, "zim", emptySet(), "me", now + 20, listedAt).map { it.id to it.inDropbox }
        // Dropbox can't be read here: the other devices' word is all there is
        assertEquals(listOf("deleted" to true, "still-on-phone" to true, "just-uploaded" to true), list(null))
        assertEquals(listOf("still-on-phone" to false, "just-uploaded" to true), list(now))
    }

    @Test
    fun keysAndValuesMatchTheWebApp() {
        assertEquals(Triple("zim", "hub_architecture:21", "dev-1"), CatalogRules.parse("zim:hub_architecture:21@dev-1"))
        assertNull(CatalogRules.parse("video:x@y"))
        assertEquals(CatalogRules.zimId("Hub Architecture (docs).zim", 10), CatalogRules.zimId("Hub_Architecture_docs.zim", 10))
        assertEquals("wikipedia_en_2024-01:5", CatalogRules.zimId("wikipedia_en_2024-01.zim", 5))
        assertEquals(mapOf("t" to "Title a", "n" to 10L, "d" to 1, "l" to 0, "dn" to "Pixel"), CatalogRules.value(row("ebook", "a", "x", "Pixel", d = true, l = false)))
        assertEquals(mapOf("deleted" to true), CatalogRules.value(row("ebook", "a", "x", "Pixel", d = true, l = false, del = true)))
    }

    @Test
    fun dropboxFailuresAreNamed() {
        assertEquals(DropboxProblem.UNREACHABLE, DropboxProblem.of(java.net.SocketTimeoutException("connect timed out")))
        assertEquals(
            DropboxProblem.EXPIRED,
            DropboxProblem.of(
                com.nononsenseapps.feeder.dropbox
                    .DropboxException(401, "expired"),
            ),
        )
        assertNull(
            DropboxProblem.of(
                com.nononsenseapps.feeder.dropbox
                    .DropboxException(409, "path/not_found"),
            ),
        )
        assertEquals(DropboxProblem.UNREACHABLE, DropboxProblem.of(IOException("no route")))
        assertNull(DropboxProblem.of(IllegalStateException("x")))
    }

    @Test
    fun readsTitlesFromOtherDevicesThatHaveTheFile() {
        val rows =
            listOf(
                CatalogRow("ebook", "h", "me", "Here", "mine", "", 1, true, true, now),
                CatalogRow("ebook", "h", "mac", "Mac app", "Dune", "Frank Herbert", 1, true, true, now - 10),
                CatalogRow("ebook", "h", "phone", "Pixel 8", "dune", "", 1, true, false, now - 1),
                CatalogRow("ebook", "h", "old", "Old", "Old", "", 1, true, true, now - 20),
            )
        assertEquals("Dune" to "Frank Herbert", CatalogRules.readElsewhere(rows, "ebook", "me", now)["h"])
        assertEquals(0, CatalogRules.readElsewhere(rows, "zim", "me", now).size)
    }
}
