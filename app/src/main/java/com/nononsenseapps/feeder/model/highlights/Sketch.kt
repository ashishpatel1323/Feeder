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
    /**
     * Page ink only: where the stroke sits in the text, [k, ax, ay, fs] or [k, ax, ay, fs, side]
     * (see InkStroke.a in web/src/lib/pageink.ts and [InkReflow]).
     */
    val a: FloatArray? = null,
    /**
     * Page ink only, a big drawing over the text: [k1, k2, x0, y0, x1, y1], the first and last
     * letter it covers and their box when written (see InkStroke.b in web/src/lib/pageink.ts).
     */
    val b: FloatArray? = null,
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
 * Handwriting on the page (Kobo style), the same JSON as the web app's InkData (web/src/lib/pageink.ts):
 * { v, sig, ox, oy, w, h, s: [{ c, w, p }], prefs? }. Coordinates are CSS px (dp in the article
 * reader) from the note's corner; [sig] is the layout of the paragraph it was written on.
 */
data class InkData(
    val sig: String,
    val ox: Float,
    val oy: Float,
    val w: Float,
    val h: Float,
    val strokes: List<SketchStroke>,
    val prefs: Map<String, kotlinx.serialization.json.JsonElement> = emptyMap(),
    /** The text size (dp) on a same-page layout (InkData.em in pageink.ts): drawn back scaled by the size now. */
    val em: Float? = null,
)

object InkCodec {
    private val json = Json { ignoreUnknownKeys = true }

    fun parse(raw: String?): InkData? {
        if (raw.isNullOrBlank()) return null
        return runCatching {
            val o = json.parseToJsonElement(raw).jsonObject
            val sig = o["sig"]?.jsonPrimitive?.content ?: return null

            fun num(k: String) = o[k]?.jsonPrimitive?.doubleOrNull?.toFloat() ?: 0f
            val strokes =
                (o["s"] as? JsonArray).orEmpty().mapNotNull { el ->
                    val st = el as? JsonObject ?: return@mapNotNull null
                    val pts = (st["p"] as? JsonArray)?.map { it.jsonPrimitive.doubleOrNull?.toFloat() ?: 0f }?.toFloatArray() ?: return@mapNotNull null
                    if (pts.size < 2) return@mapNotNull null
                    val a =
                        (st["a"] as? JsonArray)
                            ?.mapNotNull {
                                it.jsonPrimitive.doubleOrNull
                                    ?.toFloat()
                                    ?.takeIf { f -> f.isFinite() }
                            }?.takeIf { (it.size == 4 || it.size == 5) && it[3] > 0f }
                            ?.toFloatArray()
                    val b =
                        (st["b"] as? JsonArray)
                            ?.mapNotNull {
                                it.jsonPrimitive.doubleOrNull
                                    ?.toFloat()
                                    ?.takeIf { f -> f.isFinite() }
                            }?.takeIf { it.size == 6 && it[1] >= it[0] && it[4] > it[2] && it[5] > it[3] }
                            ?.toFloatArray()
                    SketchStroke(HighlightColor.of(st["c"]?.jsonPrimitive?.content), st["w"]?.jsonPrimitive?.doubleOrNull?.toFloat() ?: 2f, pts, a, if (a != null) b else null)
                }
            if (strokes.isEmpty()) return null
            InkData(sig, num("ox"), num("oy"), maxOf(1f, num("w")), maxOf(1f, num("h")), strokes, (o["prefs"] as? JsonObject)?.toMap().orEmpty(), num("em").takeIf { it > 0f })
        }.getOrNull()
    }

    fun encode(d: InkData): String {
        fun r(f: Float) = (f * 10).roundToInt() / 10f
        return buildJsonObject {
            put("v", 1)
            put("sig", d.sig)
            put("ox", r(d.ox))
            put("oy", r(d.oy))
            put("w", r(d.w))
            put("h", r(d.h))
            d.em?.let { put("em", r(it)) }
            put(
                "s",
                buildJsonArray {
                    for (st in d.strokes) {
                        add(
                            buildJsonObject {
                                put("c", st.color.id)
                                put("w", r(st.w))
                                put("p", buildJsonArray { st.p.forEach { add(kotlinx.serialization.json.JsonPrimitive(r(it))) } })
                                st.a?.let { a ->
                                    put(
                                        "a",
                                        buildJsonArray {
                                            add(kotlinx.serialization.json.JsonPrimitive(a[0].roundToInt()))
                                            add(kotlinx.serialization.json.JsonPrimitive(r(a[1])))
                                            add(kotlinx.serialization.json.JsonPrimitive(r(a[2])))
                                            add(kotlinx.serialization.json.JsonPrimitive(r(a[3])))
                                            if (a.size > 4 && a[4] != 0f) add(kotlinx.serialization.json.JsonPrimitive(if (a[4] > 0f) 1 else -1))
                                        },
                                    )
                                    st.b?.let { b ->
                                        put(
                                            "b",
                                            buildJsonArray {
                                                add(kotlinx.serialization.json.JsonPrimitive(b[0].roundToInt()))
                                                add(kotlinx.serialization.json.JsonPrimitive(b[1].roundToInt()))
                                                for (i in 2..5) add(kotlinx.serialization.json.JsonPrimitive(r(b[i])))
                                            },
                                        )
                                    }
                                }
                            },
                        )
                    }
                },
            )
            if (d.prefs.isNotEmpty()) put("prefs", JsonObject(d.prefs))
        }.toString()
    }
}
