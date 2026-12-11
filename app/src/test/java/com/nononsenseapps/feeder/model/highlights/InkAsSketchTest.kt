package com.nononsenseapps.feeder.model.highlights

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class InkAsSketchTest {
    private val ink = """{"v":1,"sig":"x","ox":0,"oy":0,"w":100,"h":20,"s":[{"c":"blue","w":2,"p":[50,100,150,120]}]}"""

    @Test
    fun oldPageInkBecomesAMarginSketch() {
        val sk = SketchCodec.parse(InkCodec.asSketch(ink))
        assertNotNull(sk)
        assertEquals(1, sk!!.strokes.size)
        assertEquals(HighlightColor.BLUE, sk.strokes[0].color)
        // Same numbers as the web app's inkAsSketch: 12 px padding in a 360 px margin
        assertEquals(33f, sk.strokes[0].p[0], 1f)
    }

    @Test
    fun ownSketchWins() {
        val h = Highlight(id = "a", itemKey = "k", text = "t", createdAt = 1, sketch = "own", ink = ink)
        assertEquals("own", listOf(h).withInkSketches()[0].sketch)
        assertNotNull(listOf(h.copy(sketch = null)).withInkSketches()[0].sketch)
    }

    @Test
    fun brokenInkIsIgnored() = assertNull(InkCodec.asSketch("{oops"))
}
