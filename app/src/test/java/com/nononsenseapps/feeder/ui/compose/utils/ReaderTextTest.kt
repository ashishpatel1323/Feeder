package com.nononsenseapps.feeder.ui.compose.utils

import org.junit.Assert.assertEquals
import org.junit.Test

class ReaderTextTest {
    @Test
    fun phonesAndTabletsGetTheirOwnDefault() {
        assertEquals(18f, ReaderText.sizeSp(0f, 411), 0f)
        assertEquals(20f, ReaderText.sizeSp(0f, 800), 0f)
    }

    @Test
    fun aPickedSizeIsKeptAndClamped() {
        assertEquals(22f, ReaderText.sizeSp(22f, 411), 0f)
        assertEquals(ReaderText.MAX_SP, ReaderText.sizeSp(99f, 411), 0f)
    }

    @Test
    fun pickingTheDefaultStoresNothing() {
        assertEquals(0f, ReaderText.toStored(18.2f, 411), 0f)
        assertEquals(19f, ReaderText.toStored(19f, 411), 0f)
        assertEquals(0f, ReaderText.toStored(20f, 900), 0f)
    }
}
