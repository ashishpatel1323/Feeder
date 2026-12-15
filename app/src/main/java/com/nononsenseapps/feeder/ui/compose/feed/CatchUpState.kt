package com.nononsenseapps.feeder.ui.compose.feed

import androidx.compose.runtime.Immutable
import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.html.LinearImage
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlin.math.abs
import kotlin.math.sign

// Catch up: a stack of unread articles, one card each. Swiping (or the buttons) decides every card:
// right saves it, left marks it read. This file has the parts without any UI: what a drag means and
// which cards are left. The web app has the same rules in web/src/lib/catchup.ts.

enum class CatchUpDecision { SAVE, READ }

/** Past this distance, letting go decides the card. */
internal const val SWIPE_THRESHOLD_DP = 110f
private const val FLICK_VELOCITY = 0.55f
private const val FLICK_MIN_DISTANCE = 30f

/**
 * What letting go means: far enough, or a quick flick the same way. [dx] is in dp and [velocity]
 * in dp per millisecond; right is positive.
 */
internal fun catchUpDecisionOf(
    dx: Float,
    velocity: Float,
): CatchUpDecision? {
    val flick = abs(velocity) > FLICK_VELOCITY && abs(dx) > FLICK_MIN_DISTANCE && sign(velocity) == sign(dx)
    if (abs(dx) <= SWIPE_THRESHOLD_DP && !flick) return null
    return if (dx > 0) CatchUpDecision.SAVE else CatchUpDecision.READ
}

/** A card's article, with what its place in the stack depends on. */
@Immutable
data class CatchUpCard(
    val id: Long,
    val sortTime: Instant,
)

@Immutable
data class CatchUpState(
    /** Every card, in the order they come up. */
    val order: List<Long>,
    val decided: Map<Long, CatchUpDecision> = emptyMap(),
    /** One entry per step Undo takes back: one card, or all the rest at once. */
    val steps: List<List<Long>> = emptyList(),
    val oldestFirst: Boolean = false,
) {
    val pending: List<Long> by lazy { order.filter { it !in decided } }
    val saved: Int by lazy { decided.values.count { it == CatchUpDecision.SAVE } }
    val read: Int get() = decided.size - saved

    /** Decides [ids] as one step. */
    fun decide(
        ids: List<Long>,
        decision: CatchUpDecision,
    ): CatchUpState = if (ids.isEmpty()) this else copy(decided = decided + ids.associateWith { decision }, steps = steps + listOf(ids))

    /** Takes the last step back: its cards return to the front of the stack. */
    fun undo(): CatchUpState {
        val ids = steps.lastOrNull() ?: return this
        val back = ids.toSet()
        return copy(
            decided = decided - back,
            steps = steps.dropLast(1),
            order = ids + order.filter { it !in back },
        )
    }

    fun sorted(
        cards: List<CatchUpCard>,
        oldestFirst: Boolean,
    ): CatchUpState {
        val known = order.toSet()
        return copy(oldestFirst = oldestFirst, order = byTime(cards.filter { it.id in known }, oldestFirst))
    }

    companion object {
        fun start(cards: List<CatchUpCard>) = CatchUpState(order = byTime(cards, oldestFirst = false))

        // Same times keep the list's order, and its reverse when oldest first
        private fun byTime(
            cards: List<CatchUpCard>,
            oldestFirst: Boolean,
        ): List<Long> = cards.sortedByDescending { it.sortTime }.map { it.id }.let { if (oldestFirst) it.asReversed().toList() else it }
    }
}

/** When a card's article is from: the time today, "Yesterday" ([yesterday]), then the date. */
internal fun catchUpTime(
    time: Instant,
    yesterday: String,
    timeToday: (Instant) -> String,
    today: LocalDate = LocalDate.now(),
    zone: ZoneId = ZoneId.systemDefault(),
): String {
    val day = time.atZone(zone).toLocalDate()
    return when {
        !day.isBefore(today) -> timeToday(time)
        day == today.minusDays(1) -> yesterday
        else -> day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM))
    }
}

/** The article without its first copy of the picture the card shows on top. */
internal fun LinearArticle.withoutHero(hero: String?): LinearArticle {
    if (hero == null) return this
    val at = elements.indexOfFirst { it is LinearImage && it.sources.any { s -> s.imgUri == hero } }
    return if (at < 0) this else LinearArticle(elements.filterIndexed { i, _ -> i != at })
}
