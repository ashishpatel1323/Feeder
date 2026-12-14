package com.nononsenseapps.feeder.model.videosummary

import com.nononsenseapps.feeder.model.transcript.TranscriptCue
import com.nononsenseapps.feeder.ui.compose.transcript.BlockKind
import com.nononsenseapps.feeder.ui.compose.transcript.summaryBlocks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoSummaryTest {
    private val cues =
        listOf(
            TranscriptCue(0, 2000, "I've never done this before"),
            TranscriptCue(2000, 4000, "I've never done this before"),
            TranscriptCue(75_000, 77_000, "to talk about\n the iPhone Duo"),
            TranscriptCue(3_723_000, 3_725_000, "the end"),
        )

    @Test
    fun stampsMatchTheWebApp() {
        assertEquals("0:00", summaryStamp(0))
        assertEquals("1:15", summaryStamp(75_000))
        assertEquals("1:02:03", summaryStamp(3_723_000))
        assertEquals(75_000L, parseSummaryStamp("1:15"))
        assertEquals(3_723_000L, parseSummaryStamp("1:02:03"))
        assertNull(parseSummaryStamp("nope"))
    }

    @Test
    fun transcriptLinesHaveTimesAndNoRepeats() {
        assertEquals(
            "[0:00] I've never done this before\n[1:15] to talk about the iPhone Duo\n[1:02:03] the end",
            summaryTranscript(cues),
        )
        val cut = summaryTranscript(cues, 60)
        assertTrue(cut.contains("cut"))
    }

    @Test
    fun recordRoundTripsAndRejectsUnknownStates() {
        val v = VideoSummary(s = VideoSummary.DONE, asked = 5, t = "T", c = VideoSummary.CLOUD, via = "cloud", text = "x", at = 9)
        assertEquals(v, VideoSummary.fromValue(v.toValue()))
        assertNull(VideoSummary.fromValue(mapOf("s" to "nope")))
        assertEquals(VideoSummary.LOCAL, VideoSummary.fromValue(mapOf("s" to "asked", "c" to "weird"))?.c)
    }

    @Test
    fun waitsForTheMacOnlyForFreshLocalAsks() {
        val now = 10 * 86_400_000L
        assertTrue(VideoSummary(s = VideoSummary.ASKED, asked = now - 1000, t = "").waitingForMac(now))
        assertTrue(!VideoSummary(s = VideoSummary.ASKED, asked = now - 3 * 86_400_000L, t = "").waitingForMac(now))
        assertTrue(!VideoSummary(s = VideoSummary.ASKED, asked = now - 1000, t = "", c = VideoSummary.CLOUD).waitingForMac(now))
    }

    @Test
    fun markdownBlocks() {
        val blocks = summaryBlocks("Big picture\nline two.\n\n## Part\n- **[0:12] One** thing\n  more\n1. first\n\n**Key takeaways**")
        assertEquals(listOf(BlockKind.PARAGRAPH, BlockKind.HEADING, BlockKind.BULLET, BlockKind.NUMBER, BlockKind.PARAGRAPH), blocks.map { it.kind })
        assertEquals("Big picture line two.", blocks[0].text)
        assertEquals("**[0:12] One** thing more", blocks[2].text)
    }

    @Test
    fun promptIsTheWebAppsPrompt() {
        assertTrue(SUMMARY_PROMPT.startsWith("You are a patient tutor."))
        assertTrue(SUMMARY_PROMPT.contains("Key takeaways"))
    }

    @Test
    fun articleKeyAndInputMatchTheWebApp() {
        assertEquals("a:https://x/feed.xml\nguid-1", articleSummaryKey("https://x/feed.xml", "guid-1"))
        assertEquals("<title>Tigers</title>\n\n<article>\nOne.\n\nTwo.\n</article>", articleInput(" Tigers ", "One.\n\n\n\nTwo."))
        val v = VideoSummary(s = VideoSummary.ASKED, asked = 1, t = "T", u = "https://x/a")
        assertEquals("https://x/a", VideoSummary.fromValue(v.toValue())?.u)
    }
}
