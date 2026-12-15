package com.nononsenseapps.feeder.ui.compose.highlights

import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import org.junit.Test
import kotlin.test.assertEquals

class HighlightPopupPositionTest {
    private val window = IntSize(1000, 800)
    private val popup = IntSize(300, 50)

    @Test
    fun opensBelowAndRightOfThePointer() = assertEquals(IntOffset(110, 210), popupPosition(IntOffset(100, 200), popup, window, 10))

    @Test
    fun flipsAtTheRightAndBottomEdges() = assertEquals(IntOffset(640, 730), popupPosition(IntOffset(950, 790), popup, window, 10))

    @Test
    fun staysInsideANarrowWindow() = assertEquals(IntOffset(0, 110), popupPosition(IntOffset(200, 100), popup, IntSize(320, 800), 10))

    @Test
    fun staysAboveTheKeyboard() = assertEquals(IntOffset(110, 440), popupPosition(IntOffset(100, 500), popup, window, 10, keyboard = 300))
}
