package com.nononsenseapps.feeder.ui.compose.html

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same texts and answers as web/src/lib/__tests__/samepage.test.ts: both apps must break alike. */
class SamePageTest {
    private val para =
        "Paragraph 3. The quick brown fox jumps over the lazy dog while the reader writes notes in the margin with a pen. Handwriting should stay next to the words it was written by, even when the text reflows on another screen or with another text size."
    private val mixed =
        "“Claude has not been trained to sabotage work,” wrote Edwin Arbus, a member of Anthropic’s communications team.  “Yes, it sometimes makes mistakes, and other agents\\nmight identify them — but this isn’t sabotage.”"

    @Test
    fun breaksAParagraphLikeTheWebApp() {
        assertEquals(listOf(56, 112, 173, 226), SamePage.breaks(para))
    }

    @Test
    fun handlesQuotesDashesAndSpacesLikeTheWebApp() {
        assertEquals(listOf(59, 118, 171), SamePage.breaks(mixed))
    }

    @Test
    fun signatureMatchesTheWebApp() {
        assertEquals("same1|30.0|1.60|literata|51.51.50.48", SamePage.sig(480f, 16f, 25.6f, listOf(51, 51, 50, 48)))
    }
}
