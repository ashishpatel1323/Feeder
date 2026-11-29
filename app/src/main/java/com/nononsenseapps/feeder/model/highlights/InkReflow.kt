package com.nononsenseapps.feeder.model.highlights

import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * Page ink that follows its words when the text reflows (another device, text size or font).
 * The same math as anchorStrokes / reflowStrokes in web/src/lib/pageink.ts, so a note written on
 * one device lands by the same letter on the other. Units are dp here, CSS px on the web.
 *
 * Each group of strokes written close together is tied to one letter of the note's words:
 * [SketchStroke.a] = [k, ax, ay, fs] (k counts letters, not spaces, from the start of the
 * words; ax, ay = that letter's top left corner in the note's coordinates; fs = its font size),
 * plus a fifth value 1 / -1 for a group written in the right / left margin, where ax is that
 * edge of the paragraph instead.
 */
object InkReflow {
    /** A letter of a note's words: its box from the paragraph's top left corner, and its font size. */
    data class LetterBox(
        val x: Float,
        val y: Float,
        val w: Float,
        val h: Float,
        val fs: Float,
    )

    data class Span(
        val left: Float,
        val right: Float,
    )

    private class Box(
        val x0: Float,
        val y0: Float,
        val x1: Float,
        val y1: Float,
    )

    private fun bbox(
        p: FloatArray,
        dx: Float = 0f,
        dy: Float = 0f,
    ): Box {
        var x0 = Float.MAX_VALUE
        var y0 = Float.MAX_VALUE
        var x1 = -Float.MAX_VALUE
        var y1 = -Float.MAX_VALUE
        var i = 0
        while (i < p.size - 1) {
            x0 = minOf(x0, p[i] + dx)
            x1 = maxOf(x1, p[i] + dx)
            y0 = minOf(y0, p[i + 1] + dy)
            y1 = maxOf(y1, p[i + 1] + dy)
            i += 2
        }
        return Box(x0, y0, x1, y1)
    }

    /** Letters a note's strokes can be tied to besides its words: this many before and after them. */
    const val LETTER_WINDOW = 80

    /** The positions of a text's letters (not spaces) from [start] to [end], in order. */
    fun letterIndexes(
        text: CharSequence,
        start: Int,
        end: Int,
    ): List<Int> = (start.coerceAtLeast(0) until end.coerceAtMost(text.length)).filter { !text[it].isWhitespace() }

    fun anchorStrokes(
        ox: Float,
        oy: Float,
        strokes: List<SketchStroke>,
        letters: List<LetterBox>,
        edges: Span? = null,
        before: Int = 0,
        words: Int = letters.size - before,
    ): List<SketchStroke> {
        if (letters.isEmpty()) return strokes
        val fsMid = letters[letters.size / 2].fs.takeIf { it > 0f } ?: 16f
        val pad = fsMid * 0.6f
        val boxes = strokes.map { bbox(it.p, ox, oy) }
        val parent = IntArray(strokes.size) { it }

        fun find(i: Int): Int {
            var r = i
            while (parent[r] != r) r = parent[r]
            parent[i] = r
            return r
        }
        for (i in boxes.indices) {
            for (j in i + 1 until boxes.size) {
                val a = boxes[i]
                val b = boxes[j]
                if (a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.y0 - pad <= b.y1 && b.y0 - pad <= a.y1) parent[find(i)] = find(j)
            }
        }
        // Everything written in the same margin is one note there (lines of handwriting stay together)
        if (edges != null && edges.right - edges.left > 40f) {
            fun sideOf(b: Box) =
                if (b.x0 >= edges.right - 2f) {
                    1
                } else if (b.x1 <= edges.left + 2f) {
                    -1
                } else {
                    0
                }
            for (i in boxes.indices) {
                for (j in i + 1 until boxes.size) {
                    val si = sideOf(boxes[i])
                    if (si != 0 && si == sideOf(boxes[j])) parent[find(i)] = find(j)
                }
            }
        }
        val groups = boxes.indices.groupBy { find(it) }
        val out = strokes.toMutableList()
        for (members in groups.values) {
            val x0 = members.minOf { boxes[it].x0 }
            val x1 = members.maxOf { boxes[it].x1 }
            val y0 = members.minOf { boxes[it].y0 }
            val y1 = members.maxOf { boxes[it].y1 }
            val cx = (x0 + x1) / 2
            val cy = (y0 + y1) / 2
            var best = 0
            var bestD = Float.MAX_VALUE
            letters.forEachIndexed { k, l ->
                val dx =
                    if (cx < l.x) {
                        l.x - cx
                    } else if (cx > l.x + l.w) {
                        cx - l.x - l.w
                    } else {
                        0f
                    }
                // From the middle of the line; below it counts less, so an underline belongs to the line above it
                val mid = l.y + l.h / 2
                val dy = if (cy >= mid) (cy - mid) * 0.7f else mid - cy
                // Rows count more than columns: a note beside a line belongs to that line; the note's own words win ties
                val outside = if (k < before || k >= before + words) fsMid * 0.5f else 0f
                val d = hypot(dx, dy * 2) + outside + hypot(cx - l.x - l.w / 2, cy - l.y - l.h / 2) * 0.001f
                if (d < bestD) {
                    bestD = d
                    best = k
                }
            }
            val l = letters[best]
            val fs = l.fs.takeIf { it > 0f } ?: fsMid
            val side =
                if (edges != null && edges.right - edges.left > 40f) {
                    if (x0 >= edges.right - 2f) {
                        1
                    } else if (x1 <= edges.left + 2f) {
                        -1
                    } else {
                        0
                    }
                } else {
                    0
                }
            val ax =
                if (side == 1) {
                    edges!!.right
                } else if (side == -1) {
                    edges!!.left
                } else {
                    l.x
                }
            val k = (best - before).toFloat()
            val a = if (side != 0) floatArrayOf(k, ax - ox, l.y - oy, fs, side.toFloat()) else floatArrayOf(k, ax - ox, l.y - oy, fs)
            val b =
                if (side != 0) {
                    null
                } else {
                    coverOf(letters, x0, y0, x1, y1)?.let { c -> floatArrayOf((c.k1 - before).toFloat(), (c.k2 - before).toFloat(), c.x0 - ox, c.y0 - oy, c.x1 - ox, c.y1 - oy) }
                }
            for (i in members) out[i] = out[i].copy(a = a, b = b)
        }
        return out
    }

    data class Cover(
        val k1: Int,
        val k2: Int,
        val x0: Float,
        val y0: Float,
        val x1: Float,
        val y1: Float,
    )

    /**
     * The letters a big drawing covers: those whose middles are inside its box, when they run over
     * two lines or more (a tick or an underline keeps its one letter). Same as coverOf in pageink.ts.
     */
    fun coverOf(
        letters: List<LetterBox>,
        x0: Float,
        y0: Float,
        x1: Float,
        y1: Float,
    ): Cover? {
        var k1 = -1
        var k2 = -1
        val lines = HashSet<Int>()
        letters.forEachIndexed { k, l ->
            val cx = l.x + l.w / 2
            val cy = l.y + l.h / 2
            if (cx < x0 || cx > x1 || cy < y0 || cy > y1) return@forEachIndexed
            if (k1 < 0) k1 = k
            k2 = k
            lines += (cy / maxOf(1f, l.h * 0.8f)).roundToInt()
        }
        if (k1 < 0 || k2 - k1 < 5 || lines.size < 2) return null
        val e = extent(letters, k1, k2)
        return Cover(k1, k2, e.x0, e.y0, e.x1, e.y1)
    }

    private fun extent(
        letters: List<LetterBox>,
        k1: Int,
        k2: Int,
    ): Box {
        var x0 = Float.MAX_VALUE
        var y0 = Float.MAX_VALUE
        var x1 = -Float.MAX_VALUE
        var y1 = -Float.MAX_VALUE
        for (k in maxOf(0, k1)..minOf(letters.size - 1, k2)) {
            val l = letters[k]
            x0 = minOf(x0, l.x)
            y0 = minOf(y0, l.y)
            x1 = maxOf(x1, l.x + l.w)
            y1 = maxOf(y1, l.y + l.h)
        }
        return Box(x0, y0, x1, y1)
    }

    /** From the box a drawing covered when written to the box its letters have now; past the edges by the text's scale. */
    private fun stretch(
        v: Float,
        a0: Float,
        a1: Float,
        b0: Float,
        b1: Float,
        scale: Float,
    ): Float =
        when {
            v < a0 -> b0 - (a0 - v) * scale
            v > a1 -> b1 + (v - a1) * scale
            else -> b0 + (v - a0) / maxOf(1e-6f, a1 - a0) * (b1 - b0)
        }

    /**
     * Where the strokes go in the text as laid out now, in the paragraph's coordinates: each group
     * by its letter, scaled with the text, kept within [bounds] (margin notes shrink to fit a narrow
     * margin first, down to about a third). Null when a stroke has no anchor or there are no letters.
     */
    fun reflowStrokes(
        strokes: List<SketchStroke>,
        letters: List<LetterBox>,
        bounds: Span? = null,
        edges: Span? = null,
        before: Int = 0,
    ): List<SketchStroke>? {
        if (letters.isEmpty() || strokes.isEmpty() || strokes.any { it.a == null }) return null

        data class Placed(
            var st: SketchStroke,
            val key: String,
            val side: Int,
            val stretched: Boolean = false,
        )
        val placed =
            strokes.map { st ->
                val a = st.a!!
                val l = letters[(before + a[0].roundToInt()).coerceIn(0, letters.size - 1)]
                val fs = a[3]
                val scale = ((if (l.fs > 0f) l.fs else fs) / fs).coerceIn(0.33f, 3f)
                val side = if (a.size > 4) a[4].roundToInt() else 0
                val x =
                    when {
                        side == 1 && edges != null -> edges.right
                        side == -1 && edges != null -> edges.left
                        else -> l.x
                    }
                val b = st.b
                val i1 = if (b != null) before + b[0].roundToInt() else -1
                val i2 = if (b != null) before + b[1].roundToInt() else -1
                if (b != null && side == 0 && i1 >= 0 && i2 < letters.size && i2 >= i1) {
                    // A big drawing over the text: stretched to cover the same letters as when written
                    val e = extent(letters, i1, i2)
                    val p = FloatArray(st.p.size) { i -> if (i % 2 == 1) stretch(st.p[i], b[3], b[5], e.y0, e.y1, scale) else stretch(st.p[i], b[2], b[4], e.x0, e.x1, scale) }
                    Placed(st.copy(w = st.w * scale, p = p), a.joinToString(",") + ":" + b.joinToString(","), side, stretched = true)
                } else {
                    val p = FloatArray(st.p.size) { i -> if (i % 2 == 1) l.y + (st.p[i] - a[2]) * scale else x + (st.p[i] - a[1]) * scale }
                    Placed(st.copy(w = st.w * scale, p = p), a.joinToString(","), side)
                }
            }
        if (bounds != null && bounds.right > bounds.left) {
            for (g in placed.filter { !it.stretched }.groupBy { it.key }.values) {
                val side = g.first().side

                fun x0() = g.minOf { bbox(it.st.p).x0 - it.st.w }

                fun x1() = g.maxOf { bbox(it.st.p).x1 + it.st.w }
                val room =
                    when {
                        side == 1 && edges != null -> bounds.right - edges.right
                        side == -1 && edges != null -> edges.left - bounds.left
                        else -> 0f
                    }
                if (side != 0 && room > 0f && x1() - x0() > room) {
                    val f = maxOf(0.35f, room / (x1() - x0()))
                    val ox = if (side == 1) x0() else x1()
                    val oy = g.minOf { bbox(it.st.p).y0 }
                    for (pl in g) {
                        val p = pl.st.p
                        pl.st = pl.st.copy(w = pl.st.w * f, p = FloatArray(p.size) { i -> if (i % 2 == 0) ox + (p[i] - ox) * f else oy + (p[i] - oy) * f })
                    }
                }
                val lo = x0()
                val hi = x1()
                val shift =
                    when {
                        hi - lo > bounds.right - bounds.left || lo < bounds.left -> bounds.left - lo
                        hi > bounds.right -> bounds.right - hi
                        else -> 0f
                    }
                if (shift != 0f) {
                    for (pl in g) {
                        val p = pl.st.p
                        pl.st = pl.st.copy(p = FloatArray(p.size) { i -> if (i % 2 == 0) p[i] + shift else p[i] })
                    }
                }
            }
        }
        return placed.map { it.st }
    }
}
