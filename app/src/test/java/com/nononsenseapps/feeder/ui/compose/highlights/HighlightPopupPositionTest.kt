package com.nononsenseapps.feeder.ui.compose.highlights

import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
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

    @Test
    fun opensCenteredUnderASelection() = assertEquals(IntOffset(250, 250), beside(IntRect(350, 200, 450, 220)))

    @Test
    fun opensOverTheCopyBarNearTheBottom() = assertEquals(IntOffset(250, 580), beside(IntRect(350, 700, 450, 740)))

    @Test
    fun opensMidWindowForAFullScreenSelection() = assertEquals(IntOffset(350, 375), beside(IntRect(0, 20, 1000, 790)))

    @Test
    fun opensMidWindowWhenTheCopyBarHasNoRoomAbove() =
        assertEquals(IntOffset(350, 375), besideSelection(IntRect(0, 180, 1000, 790), popup, window, below = 30, above = 70, pageTop = 150))

    @Test
    fun keepsAMarginAtTheSides() =
        assertEquals(IntOffset(8, 250), besideSelection(IntRect(0, 200, 60, 220), popup, window, below = 30, above = 70, margin = 8))

    private fun beside(selection: IntRect) = besideSelection(selection, popup, window, below = 30, above = 70)
}
