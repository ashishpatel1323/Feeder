package com.nononsenseapps.feeder.model.highlights

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InkReflowTest {
    private fun line(
        x0: Float,
        y: Float,
        n: Int,
        fs: Float = 16f,
    ) = List(n) { i -> InkReflow.LetterBox(x0 + i * fs * 0.6f, y, fs * 0.6f, fs, fs) }

    private fun stroke(vararg p: Float) = SketchStroke(HighlightColor.PINK, 2f, p)

    @Test
    fun groupsStrokesAndTiesThemToTheNearestLetter() {
        val out = InkReflow.anchorStrokes(0f, 20f, listOf(stroke(20f, 0f, 50f, 0f), stroke(22f, 2f, 48f, 2f), stroke(200f, -20f, 204f, -16f)), line(0f, 0f, 10))
        assertArrayEquals(out[0].a, out[1].a, 0f)
        assertTrue(out[0].a!![0] in 3f..4f)
        assertEquals(9f, out[2].a!![0])
    }

    @Test
    fun landsByTheSameLetterAfterReflowScaledWithTheText() {
        val before = line(0f, 0f, 10)
        val st = InkReflow.anchorStrokes(0f, 20f, listOf(stroke(28.8f, 0f, 38.4f, 0f)), before)[0]
        val k = st.a!![0].toInt()
        val after = line(100f, 300f, 10, 32f)
        val placed = InkReflow.reflowStrokes(listOf(st), after)!![0]
        assertEquals((0f + st.p[0] - before[k].x) * 2, placed.p[0] - after[k].x, 0.01f)
        assertEquals((20f + st.p[1] - before[k].y) * 2, placed.p[1] - after[k].y, 0.01f)
        assertEquals(4f, placed.w, 0.01f)
    }

    @Test
    fun keepsAMarginNoteInTheMargin() {
        val st = InkReflow.anchorStrokes(400f, 0f, listOf(stroke(0f, 0f, 40f, 10f)), line(0f, 0f, 10), InkReflow.Span(0f, 300f))[0]
        assertEquals(1f, st.a!![4])
        // Narrow column with a 30 dp margin: shrinks to fit there, right of the text
        val placed = InkReflow.reflowStrokes(listOf(st), line(0f, 0f, 10), InkReflow.Span(-30f, 230f), InkReflow.Span(0f, 200f))!![0]
        val xs = placed.p.filterIndexed { i, _ -> i % 2 == 0 }
        assertTrue(xs.max() <= 230f)
        assertTrue(xs.min() >= 199f)
    }

    @Test
    fun needsAnchorsAndSurvivesTheCodec() {
        assertNull(InkReflow.reflowStrokes(listOf(stroke(0f, 0f)), line(0f, 0f, 3)))
        val st = InkReflow.anchorStrokes(400f, 0f, listOf(stroke(0f, 0f, 40f, 10f)), line(0f, 0f, 10), InkReflow.Span(0f, 300f))
        val d = InkData("s", 400f, 0f, 40f, 10f, st)
        val back = InkCodec.parse(InkCodec.encode(d))!!
        assertArrayEquals(st[0].a, back.strokes[0].a, 0.06f)
        // The web app's JSON
        val web = InkCodec.parse("""{"v":1,"sig":"s","ox":0,"oy":0,"w":1,"h":1,"s":[{"c":"blue","w":2,"p":[0,0],"a":[3,1.5,-2,18]}]}""")!!
        assertArrayEquals(floatArrayOf(3f, 1.5f, -2f, 18f), web.strokes[0].a, 0f)
    }

    /** A paragraph of [lines] lines of [n] letters, [fs] font size, starting at (0, 0). */
    private fun para(
        lines: Int,
        n: Int,
        fs: Float = 16f,
    ) = (0 until lines).flatMap { r -> line(0f, r * fs * 1.5f, n, fs) }

    @Test
    fun aCircleRoundAParagraphStillGoesRoundItAfterReflow() {
        // Written round 3 lines of 40 letters (24 dp line height); reflowed to 6 lines of 20
        val circle =
            FloatArray(52) { i ->
                val t = (i / 2) / 25.0 * 2 * Math.PI
                if (i % 2 == 0) (192 + 210 * Math.cos(t)).toFloat() else (28 + 46 * Math.sin(t)).toFloat()
            }
        val st = InkReflow.anchorStrokes(0f, 0f, listOf(SketchStroke(HighlightColor.PINK, 2f, circle)), para(3, 40))[0]
        val b = st.b!!
        assertEquals(0f, b[0])
        assertEquals(119f, b[1])
        val after = para(6, 20)
        val placed = InkReflow.reflowStrokes(listOf(st), after)!![0]
        val xs = placed.p.filterIndexed { i, _ -> i % 2 == 0 }
        val ys = placed.p.filterIndexed { i, _ -> i % 2 == 1 }
        // Encloses all the reflowed letters
        assertTrue(xs.min() < 0f && xs.max() > 20 * 9.6f)
        assertTrue(ys.min() < 0f && ys.max() > 5 * 24f + 16f)
    }

    @Test
    fun aTickOrUnderlineHasNoCoverAndTheCodecKeepsIt() {
        val under = InkReflow.anchorStrokes(0f, 0f, listOf(stroke(0f, 18f, 100f, 18f)), para(3, 40))[0]
        assertNull(under.b)
        val circle = InkReflow.anchorStrokes(0f, 0f, listOf(stroke(-5f, -5f, 400f, -5f, 400f, 60f, -5f, 60f, -5f, -5f)), para(3, 40))
        val back = InkCodec.parse(InkCodec.encode(InkData("s", 0f, 0f, 1f, 1f, circle)))!!
        assertArrayEquals(circle[0].b, back.strokes[0].b, 0.06f)
    }
}
