package com.nononsenseapps.feeder.ui.compose.shelf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShelfTextTest {
    @Test
    fun tidiesTitlesMadeFromFileNames() {
        assertEquals(
            "Starting Strength Basic Barbell Training",
            ShelfText.tidyTitle("Starting Strength Basic Barbell Training -- Mark Rippetoe & Lon Kilgore [Rippetoe, Mark & Kilgore, Lon] -- 2005 -- Aasgaard Co -- 174ec02639a80e568200"),
        )
        assertEquals("Non Violent Communication (2015, PuddleDancer Press)", ShelfText.tidyTitle("Non Violent Communication{Rosenberg, Marshall B.}(2015, PuddleDancer Press){112048214} libgen.li"))
        assertEquals(
            "Integrating Artificial and Human Intelligence through Agent Oriented Systems Design (Systems Innovation Book Series)",
            ShelfText.tidyTitle("Integrating Artificial and Human Intelligence through Agent Oriented Systems Design (Systems Innovation Book Series) (1) 1"),
        )
        assertEquals("Catch 22", ShelfText.tidyTitle("Catch 22"))
        assertEquals("Dune -- Frank Herbert", ShelfText.tidyTitle("Dune -- Frank Herbert"))
    }

    @Test
    fun dropsEmptyZimDescriptions() {
        assertNull(ShelfText.description("-"))
        assertNull(ShelfText.description(" "))
        assertEquals("Docs", ShelfText.description("Docs"))
    }
}
