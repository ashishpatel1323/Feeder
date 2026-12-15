package com.nononsenseapps.feeder.ui.compose.feed

import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.html.LinearImage
import com.nononsenseapps.feeder.model.html.LinearImageSource
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

class CatchUpStateTest {
    private val cards = listOf(1L to 100L, 2L to 300L, 3L to 200L).map { (id, t) -> CatchUpCard(id, Instant.ofEpochSecond(t)) }
    private val start = CatchUpState.start(cards)

    @Test
    fun farEnoughDecides() {
        assertEquals(CatchUpDecision.SAVE, catchUpDecisionOf(111f, 0f))
        assertEquals(CatchUpDecision.READ, catchUpDecisionOf(-111f, 0f))
        assertNull(catchUpDecisionOf(110f, 0f))
        assertNull(catchUpDecisionOf(-60f, -0.3f))
    }

    @Test
    fun flickDecidesOnlyTheWayItGoes() {
        assertEquals(CatchUpDecision.SAVE, catchUpDecisionOf(40f, 0.6f))
        assertEquals(CatchUpDecision.READ, catchUpDecisionOf(-40f, -0.6f))
        // Pulled back, and too short
        assertNull(catchUpDecisionOf(40f, -0.6f))
        assertNull(catchUpDecisionOf(20f, 2f))
    }

    @Test
    fun newestComesFirstUntilTurnedAround() {
        assertEquals(listOf(2L, 3L, 1L), start.pending)
        val oldest = start.sorted(cards, oldestFirst = true)
        assertEquals(listOf(1L, 3L, 2L), oldest.pending)
        assertEquals(start.order, oldest.sorted(cards, oldestFirst = false).order)
    }

    @Test
    fun sameTimesKeepTheListsOrder() {
        val same = listOf(5L, 6L, 7L).map { CatchUpCard(it, Instant.EPOCH) }
        assertEquals(listOf(5L, 6L, 7L), CatchUpState.start(same).pending)
        assertEquals(listOf(7L, 6L, 5L), CatchUpState.start(same).sorted(same, oldestFirst = true).pending)
    }

    @Test
    fun decidedCardsLeaveAndAreCounted() {
        val s = start.decide(listOf(2L), CatchUpDecision.SAVE).decide(listOf(3L), CatchUpDecision.READ)
        assertEquals(listOf(1L), s.pending)
        assertEquals(1 to 1, s.saved to s.read)
        assertSame(s, s.decide(emptyList(), CatchUpDecision.READ))
    }

    @Test
    fun undoBringsTheLastCardBackToTheFront() {
        val s = start.decide(listOf(2L), CatchUpDecision.SAVE).decide(listOf(3L), CatchUpDecision.READ)
        assertEquals(listOf(3L, 1L), s.undo().pending)
        assertEquals(listOf(2L, 3L, 1L), s.undo().undo().pending)
        assertSame(start, start.undo())
    }

    @Test
    fun undoAfterTurningTheOrderAroundStillBringsThatCardBack() {
        val s = start.decide(listOf(2L), CatchUpDecision.READ).sorted(cards, oldestFirst = true)
        assertEquals(listOf(2L, 1L, 3L), s.undo().pending)
    }

    @Test
    fun markingTheRestIsOneStep() {
        val one = start.decide(listOf(2L), CatchUpDecision.SAVE)
        val all = one.decide(one.pending, CatchUpDecision.READ)
        assertEquals(emptyList(), all.pending)
        assertEquals(1 to 2, all.saved to all.read)
        assertEquals(listOf(3L, 1L), all.undo().pending)
        assertEquals(1, all.undo().saved)
    }

    @Test
    fun timeIsShortForTodayAndYesterday() {
        val today = LocalDate.of(2026, 3, 10)

        fun at(text: String) = catchUpTime(Instant.parse(text), "Yesterday", { "17:20" }, today, ZoneOffset.UTC)
        assertEquals("17:20", at("2026-03-10T17:20:00Z"))
        assertEquals("Yesterday", at("2026-03-09T23:59:00Z"))
        assertEquals(false, at("2026-03-08T12:00:00Z") in listOf("17:20", "Yesterday"))
    }

    @Test
    fun heroIsNotShownTwice() {
        fun image(url: String) = LinearImage(emptySet(), listOf(LinearImageSource(url, null, null, null, null)), null, null)
        val article = LinearArticle(listOf(image("a"), image("b"), image("a")))
        assertEquals(listOf(image("b"), image("a")), article.withoutHero("a").elements)
        assertSame(article, article.withoutHero("c"))
        assertSame(article, article.withoutHero(null))
    }
}
