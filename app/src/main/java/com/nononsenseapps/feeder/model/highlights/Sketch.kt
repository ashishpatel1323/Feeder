package com.nononsenseapps.feeder.model.highlights

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.math.roundToInt

/**
 * A margin sketch: hand-drawn strokes tied to a passage, shown as a strip after the paragraph.
 * Stored in [Highlight.sketch] as the same JSON as the web app's (web/src/lib/sketch.ts):
 * { h, s: [{ c, w, p: [x, y, x, y, …] }] }, coordinates in 1/1000 of the drawing's width.
 */
data class Sketch(
    val h: Float,
    val strokes: List<SketchStroke>,
)

data class SketchStroke(
    val color: HighlightColor,
    /** Width in 1/1000 of the drawing's width. */
    val w: Float,
    /** x, y, x, y, … */
    val p: FloatArray,
)

const val SKETCH_W = 1000f

/** Ink colors on the paper strip: light theme, dark theme. The highlight swatches are too pale for strokes. */
fun HighlightColor.sketchInk(dark: Boolean): Long =
    when (this) {
        HighlightColor.YELLOW -> if (dark) 0xFFFFC857 else 0xFFB26A00
        HighlightColor.GREEN -> if (dark) 0xFF7ED492 else 0xFF2E7D32
        HighlightColor.BLUE -> if (dark) 0xFF8AB4FF else 0xFF1A56C4
        HighlightColor.PINK -> if (dark) 0xFFF48FB1 else 0xFFC2185B
    }

object SketchCodec {
    private val json = Json { ignoreUnknownKeys = true }

    fun parse(raw: String?): Sketch? {
        if (raw.isNullOrBlank()) return null
        return runCatching {
            val o = json.parseToJsonElement(raw).jsonObject
            val strokes =
                (o["s"] as? JsonArray).orEmpty().mapNotNull { el ->
                    val st = el as? JsonObject ?: return@mapNotNull null
                    val pts = (st["p"] as? JsonArray)?.map { it.jsonPrimitive.doubleOrNull?.toFloat() ?: 0f }?.toFloatArray() ?: return@mapNotNull null
                    if (pts.size < 2) return@mapNotNull null
                    SketchStroke(
                        color = HighlightColor.of(st["c"]?.jsonPrimitive?.content).let { if (st["c"] == null) HighlightColor.BLUE else it },
                        w =
                            st["w"]
                                ?.jsonPrimitive
                                ?.doubleOrNull
                                ?.toFloat()
                                ?.takeIf { it > 0 } ?: 3f,
                        p = pts,
                    )
                }
            if (strokes.isEmpty()) return null
            val h =
                o["h"]
                    ?.jsonPrimitive
                    ?.doubleOrNull
                    ?.toFloat()
                    ?.takeIf { it > 0 } ?: heightOf(strokes)
            Sketch(h, strokes)
        }.getOrNull()
    }

    private fun heightOf(strokes: List<SketchStroke>): Float {
        var max = 0f
        for (st in strokes) for (i in 1 until st.p.size step 2) max = maxOf(max, st.p[i] + st.w)
        return max
    }

    /** The JSON for [Highlight.sketch]: cropped to the strokes (with a little room) and rounded, like the web app. */
    fun encode(strokes: List<SketchStroke>): String {
        val pad = 24f
        var minY = Float.MAX_VALUE
        for (st in strokes) for (i in 1 until st.p.size step 2) minY = minOf(minY, st.p[i] - st.w)
        val shift = if (minY == Float.MAX_VALUE) 0f else maxOf(0f, minY - pad)
        val moved =
            strokes.map { st ->
                st.copy(
                    w = (st.w * 10).roundToInt() / 10f,
                    p = FloatArray(st.p.size) { i -> (if (i % 2 == 1) st.p[i] - shift else st.p[i]).roundToInt().toFloat() },
                )
            }
        val h = maxOf(80, (heightOf(moved) + pad).roundToInt())
        return buildJsonObject {
            put("h", h)
            put(
                "s",
                buildJsonArray {
                    for (st in moved) {
                        add(
                            buildJsonObject {
                                put("c", st.color.id)
                                put("w", st.w)
                                put("p", buildJsonArray { st.p.forEach { add(kotlinx.serialization.json.JsonPrimitive(it.roundToInt())) } })
                            },
                        )
                    }
                },
            )
        }.toString()
    }
}

/**
 * Old handwriting on the page ([Highlight.ink], no longer drawn over the text) shown as a margin
 * sketch, so nothing written is lost. Same as the web app's inkAsSketch (web/src/lib/sketch.ts):
 * the ink JSON is { s: [{ c, w, p }] } in CSS px / dp from the note's corner; small marks stay
 * small, scaled as if they sat in a 360 wide margin at least.
 */
object InkCodec {
    private val json = Json { ignoreUnknownKeys = true }

    fun asSketch(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        return runCatching {
            val o = json.parseToJsonElement(raw).jsonObject
            val strokes =
                (o["s"] as? JsonArray).orEmpty().mapNotNull { el ->
                    val st = el as? JsonObject ?: return@mapNotNull null
                    val pts = (st["p"] as? JsonArray)?.map { it.jsonPrimitive.doubleOrNull?.toFloat()?.takeIf { f -> f.isFinite() } ?: 0f }?.toFloatArray() ?: return@mapNotNull null
                    if (pts.size < 2) return@mapNotNull null
                    SketchStroke(HighlightColor.of(st["c"]?.jsonPrimitive?.content), st["w"]?.jsonPrimitive?.doubleOrNull?.toFloat()?.takeIf { it > 0f } ?: 2f, pts)
                }
            if (strokes.isEmpty()) return null
            var x0 = Float.MAX_VALUE
            var y0 = Float.MAX_VALUE
            var x1 = -Float.MAX_VALUE
            var y1 = -Float.MAX_VALUE
            for (st in strokes) {
                for (i in 0 until st.p.size - 1 step 2) {
                    x0 = minOf(x0, st.p[i])
                    x1 = maxOf(x1, st.p[i])
                    y0 = minOf(y0, st.p[i + 1])
                    y1 = maxOf(y1, st.p[i + 1])
                }
            }
            val pad = 12f
            // Tall marks (a line down a whole paragraph) are shrunk so the strip stays short
            val k = minOf(SKETCH_W / maxOf(360f, x1 - x0 + 2 * pad), 350f / (y1 - y0 + 2 * pad))
            SketchCodec.encode(
                strokes.map { st ->
                    st.copy(
                        w = maxOf(2f, st.w * k),
                        p = FloatArray(st.p.size) { i -> (st.p[i] - (if (i % 2 == 1) y0 else x0) + pad) * k },
                    )
                },
            )
        }.getOrNull()
    }
}

/** Highlights with old page ink shown as margin sketches (see [InkCodec.asSketch]). */
fun List<Highlight>.withInkSketches(): List<Highlight> = map { if (!it.ink.isNullOrBlank() && it.sketch.isNullOrBlank()) it.copy(sketch = InkCodec.asSketch(it.ink)) else it }
