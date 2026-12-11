package com.nononsenseapps.feeder.ui.compose.utils

import kotlin.math.roundToInt

/**
 * Reading text size for articles, ebooks and ZIM pages, per device (Settings › Text, or Text size
 * in a reader's menu). Phones read at 18 sp (about 60 letters a line on a 400 dp screen), tablets
 * at 20 sp (held further away; lines are capped by the reader width anyway). Sizes follow the
 * system font size, like any sp. The web app uses the same numbers (web/src/lib/settings.ts).
 */
object ReaderText {
    /** The Material body text size that article paragraphs start from (bodyLarge). */
    const val BODY_SP = 16f
    const val MIN_SP = 12f
    const val MAX_SP = 32f

    fun defaultSp(smallestScreenWidthDp: Int): Float = if (smallestScreenWidthDp >= 600) 20f else 18f

    /** The size in use: the stored one ([stored] > 0) or the device's default. */
    fun sizeSp(
        stored: Float,
        smallestScreenWidthDp: Int,
    ): Float = if (stored > 0f) stored.coerceIn(MIN_SP, MAX_SP) else defaultSp(smallestScreenWidthDp)

    /** What to store for a size picked by the reader: 0 when it is the device's default. */
    fun toStored(
        sp: Float,
        smallestScreenWidthDp: Int,
    ): Float {
        val v = sp.roundToInt().toFloat().coerceIn(MIN_SP, MAX_SP)
        return if (v == defaultSp(smallestScreenWidthDp)) 0f else v
    }
}
