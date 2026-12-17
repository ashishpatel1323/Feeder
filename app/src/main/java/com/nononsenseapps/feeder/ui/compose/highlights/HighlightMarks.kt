package com.nononsenseapps.feeder.ui.compose.highlights

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.nononsenseapps.feeder.model.highlights.Highlight
import com.nononsenseapps.feeder.model.highlights.HighlightAnchor
import com.nononsenseapps.feeder.model.highlights.HighlightColor
import com.nononsenseapps.feeder.model.highlights.HighlightLocator
import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.html.LinearText
import com.nononsenseapps.feeder.ui.compose.readaloud.speakableTexts
import java.util.IdentityHashMap

/**
 * The open article's highlights, given to the reader so it can mark them. The reader tells back
 * the [locator] for the text it shows, so a new selection can be saved with its place.
 */
class UserHighlights(
    val list: List<Highlight>,
    /** Starts a new margin sketch for a whole paragraph (a tap in the empty margin beside it). */
    val onSketchParagraph: ((text: String, anchor: HighlightAnchor?) -> Unit)? = null,
    /** Comments show under their paragraphs; false = a small bubble per comment (top bar's Comments button). */
    val showComments: Boolean = true,
    val onTap: (Highlight) -> Unit,
) {
    /** Margin sketches (shown as strips after their paragraph); the rest are marked in the text. */
    val sketches: List<Highlight> = list.filter { !it.sketch.isNullOrBlank() }

    val marked: List<Highlight> = list.filter { it.sketch.isNullOrBlank() && it.ink.isNullOrBlank() }

    /** Highlights with a comment, shown under the paragraph their text starts in. */
    val commented: List<Highlight> = marked.filter { it.note.isNotBlank() }

    @Volatile
    var locator: HighlightLocator? = null
}

@Suppress("ktlint:compose:compositionlocal-allowlist")
val LocalUserHighlights = staticCompositionLocalOf<UserHighlights?> { null }

/** One highlight's characters in one text element. */
data class HighlightMark(
    val range: IntRange,
    val color: HighlightColor,
    val id: String,
)

@Suppress("ktlint:compose:compositionlocal-allowlist")
internal val LocalHighlightMarks = compositionLocalOf<Map<LinearText, List<HighlightMark>>> { emptyMap() }

/** The paragraphs highlights are found in: the same text elements read aloud uses. */
internal fun LinearArticle.highlightTexts(): List<LinearText> = speakableTexts()

internal fun highlightLocator(article: LinearArticle): HighlightLocator = HighlightLocator(article.highlightTexts().map { it.text })

/** Each text element's highlight marks (by identity: equal paragraphs are different places). */
internal fun highlightMarks(
    article: LinearArticle,
    locator: HighlightLocator,
    highlights: List<Highlight>,
): Map<LinearText, List<HighlightMark>> {
    if (highlights.isEmpty()) return emptyMap()
    val texts = article.highlightTexts()
    val out = IdentityHashMap<LinearText, MutableList<HighlightMark>>()
    for (h in highlights) {
        for ((p, range) in locator.ranges(h.text, h.prefix, h.start)) {
            val element = texts.getOrNull(p) ?: continue
            out.getOrPut(element) { mutableListOf() } += HighlightMark(range, h.highlightColor, h.id)
        }
    }
    return out
}

/**
 * The comments' numbers on the page: 1, 2, 3… in reading order (by where each highlight starts),
 * the same as on the web (lib/comments.ts). The card and the dot after the words show it.
 */
internal fun commentNumbers(
    locator: HighlightLocator,
    commented: List<Highlight>,
): Map<String, Int> =
    commented
        .mapNotNull { h ->
            val ranges = locator.ranges(h.text, h.prefix, h.start)
            val first = ranges.keys.minOrNull() ?: return@mapNotNull null
            Triple(h.id, first, ranges.getValue(first).first)
        }.sortedWith(compareBy({ it.second }, { it.third }))
        .mapIndexed { i, t -> t.first to i + 1 }
        .toMap()

/** Where a numbered comment's dot goes: after the last character of its highlight's last paragraph. */
data class CommentDot(
    val end: Int,
    val number: Int,
    val color: HighlightColor,
)

/** Each text element's comment dots (by identity, as [highlightMarks]). */
internal fun commentDots(
    article: LinearArticle,
    locator: HighlightLocator,
    commented: List<Highlight>,
    numbers: Map<String, Int>,
): Map<LinearText, List<CommentDot>> {
    if (numbers.isEmpty()) return emptyMap()
    val texts = article.highlightTexts()
    val out = IdentityHashMap<LinearText, MutableList<CommentDot>>()
    for (h in commented) {
        val n = numbers[h.id] ?: continue
        val ranges = locator.ranges(h.text, h.prefix, h.start)
        val last = ranges.keys.maxOrNull() ?: continue
        val element = texts.getOrNull(last) ?: continue
        out.getOrPut(element) { mutableListOf() } += CommentDot(ranges.getValue(last).last, n, h.highlightColor)
    }
    return out
}

@Suppress("ktlint:compose:compositionlocal-allowlist")
internal val LocalCommentDots = compositionLocalOf<Map<LinearText, List<CommentDot>>> { emptyMap() }

/** Highlights with a comment, by id: their marks are underlined in their colour. */
@Suppress("ktlint:compose:compositionlocal-allowlist")
internal val LocalCommentNumbers = compositionLocalOf<Map<String, Int>> { emptyMap() }

@Suppress("ktlint:compose:compositionlocal-allowlist")
internal val LocalSketchStrips = compositionLocalOf<Map<Int, List<Highlight>>> { emptyMap() }

/**
 * Which top-level element each margin sketch goes after: the one holding the last paragraph of
 * its text. Sketches whose text isn't in the article go after the last element, so they're never lost.
 */
internal fun sketchStrips(
    article: LinearArticle,
    locator: HighlightLocator,
    sketches: List<Highlight>,
    // Comments go with the paragraph their text starts in; sketches with the one it ends in
    byStart: Boolean = false,
): Map<Int, List<Highlight>> {
    if (sketches.isEmpty() || article.elements.isEmpty()) return emptyMap()
    val texts = article.highlightTexts()
    // Each paragraph's top-level element
    val topOf = IdentityHashMap<LinearText, Int>()
    article.elements.forEachIndexed { index, element -> element.visitTexts { topOf[it] = index } }
    val out = sortedMapOf<Int, MutableList<Highlight>>()
    for (h in sketches) {
        val keys = locator.ranges(h.text, h.prefix, h.start).keys
        val last = if (byStart) keys.minOrNull() else keys.maxOrNull()
        val top = last?.let { texts.getOrNull(it) }?.let { topOf[it] } ?: article.elements.lastIndex
        out.getOrPut(top) { mutableListOf() } += h
    }
    return out
}

internal fun com.nononsenseapps.feeder.model.html.LinearElement.visitTexts(f: (LinearText) -> Unit) {
    when (this) {
        is LinearText -> f(this)
        is com.nononsenseapps.feeder.model.html.LinearBlockQuote -> content.forEach { it.visitTexts(f) }
        is com.nononsenseapps.feeder.model.html.LinearListItem -> content.forEach { it.visitTexts(f) }
        else -> Unit
    }
}

/** Behind highlighted text. The text on it is always dark, so it reads in both themes. */
fun HighlightColor.background(): Color = Color(swatch)

val HighlightTextColor = Color(0xFF1B1B1F)
