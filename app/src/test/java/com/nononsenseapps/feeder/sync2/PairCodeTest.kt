package com.nononsenseapps.feeder.sync2

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PairCodeTest {
    @Test
    fun derivesTheSameIdAsTheWebAppAndThePlugin() {
        // Same value as web/src/lib/pairCode.ts and kindle/feeder.koplugin/feeder_sync.lua
        assertEquals("H6eQ9bn0_GObx466rC8ZcDoeh9gSIe_CMhu5fwSY-rY", PairCode.id("k7q4-mx29 pb"))
    }

    @Test
    fun codesUseTheAlphabetAndFormat() {
        val code = PairCode.random()
        assertEquals(PairCode.LENGTH, code.length)
        assertTrue(code.all { it in PairCode.ALPHABET })
        assertEquals("K7Q4-MX29-PB", PairCode.format("K7Q4MX29PB"))
        assertEquals("K7Q4MX29PB", PairCode.normalize(" k7q4-mx29 pb "))
    }

}
