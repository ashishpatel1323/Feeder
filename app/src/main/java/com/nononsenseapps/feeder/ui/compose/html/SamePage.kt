package com.nononsenseapps.feeder.ui.compose.html

import android.content.res.AssetManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Same page on every device: the article text laid out the same way on the phone, tablet, Mac and
 * web (web/src/styles.css .article.same-page), so lines break at the same words and handwriting
 * lands exactly where it was written. Literata at its 12 pt optical size, 30 em a line (about 60
 * letters), line height 1.6, paragraphs 1 em apart, no letter spacing, hyphenation or justifying;
 * the text size is whatever makes 30 em fill the column.
 */
object SamePage {
    /** A line, in text sizes. */
    const val MEASURE = 30f
    const val LINE_HEIGHT = 1.6f
    const val MIN_SIZE_DP = 10f
    const val MAX_SIZE_DP = 24f

    /** The text size (dp) for a column this wide (dp). */
    fun fontSizeDp(widthDp: Float): Float = (widthDp / MEASURE).coerceIn(MIN_SIZE_DP, MAX_SIZE_DP)

    @OptIn(ExperimentalTextApi::class)
    private fun literata(
        assets: AssetManager,
        file: String,
        weight: FontWeight,
        style: FontStyle,
    ) = Font(file, assets, weight, style, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight), FontVariation.Setting("opsz", 12f)))

    @Volatile
    private var family: FontFamily? = null

    /** Literata from the app's assets (assets/fonts: the ebook and ZIM pages use the same files). */
    fun literata(assets: AssetManager): FontFamily =
        family ?: FontFamily(
            literata(assets, "fonts/Literata.ttf", FontWeight.Normal, FontStyle.Normal),
            literata(assets, "fonts/Literata.ttf", FontWeight.Bold, FontStyle.Normal),
            literata(assets, "fonts/Literata-Italic.ttf", FontWeight.Normal, FontStyle.Italic),
            literata(assets, "fonts/Literata-Italic.ttf", FontWeight.Bold, FontStyle.Italic),
        ).also { family = it }

    /**
     * The paragraph style at text size [sizeDp]. [density] undoes the system's text scale, the
     * non-linear one of Android 14+ too (dividing by fontScale is only right below about 1.1x).
     */
    fun textStyle(
        sizeDp: Float,
        density: Density,
        assets: AssetManager,
    ): TextStyle =
        TextStyle(
            fontFamily = literata(assets),
            fontSize = with(density) { sizeDp.dp.toSp() },
            lineHeight = with(density) { (sizeDp * LINE_HEIGHT).dp.toSp() },
            letterSpacing = 0.sp,
            lineBreak = LineBreak.Simple,
            hyphens = Hyphens.None,
            textAlign = TextAlign.Start,
            // Like CSS: the extra line height split above and below every line, nothing trimmed
            lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
            platformStyle = PlatformTextStyle(includeFontPadding = false),
        )

    /** The layout signature of a same-page paragraph: the same as samePageSig in pageink.ts. */
    fun sig(
        widthDp: Float,
        sizeDp: Float,
        lineHeightDp: Float,
        lettersPerLine: List<Int>,
    ): String {
        val fs = if (sizeDp > 0f) sizeDp else 16f
        val lh = if (lineHeightDp > 0f) lineHeightDp / fs else LINE_HEIGHT
        // The letters on each line: two text engines can still break a nearly full line differently,
        // and then the note follows its words instead of being drawn at the same place
        return String.format(Locale.US, "same1|%.1f|%.2f|literata|", (widthDp / fs * 2).roundToInt() / 2f, lh) + lettersPerLine.joinToString(".")
    }

    /** How many letters (not spaces) each line of a laid out paragraph has. */
    fun lettersPerLine(layout: TextLayoutResult): List<Int> {
        val text = layout.layoutInput.text
        return List(layout.lineCount) { line ->
            var n = 0
            for (i in layout.getLineStart(line) until layout.getLineEnd(line).coerceAtMost(text.length)) if (!text[i].isWhitespace()) n++
            n
        }.filter { it > 0 }
    }

    /**
     * Advance widths of Literata (12 pt optical size) in 1/1000 of the text size, the same table as
     * web/src/lib/samepage.ts: "first code point (hex):w,w,…;…".
     */
    private const val WIDTHS = "20:200,321,386,674,560,851,810,235,332,332,449,582,328,354,333,428,578,407,507,542,551,508,537,507,551,523,333,328,582,582,582,538,849,735,660,699,765,637,615,751,839,409,557,754,637,1003,835,760,602,760,725,598,738,810,739,1092,707,716,657,333,428,333,582,470,500,539,607,499,612,519,387,558,662,333,309,609,335,970,662,586,617,600,473,452,404,634,592,860,567,576,486,372,424,372,582;a0:200,321,491,550,539,700,424,618,500,795,420,496,582,0,487,500,329,582,397,423,500,615,578,333,500,323,427,494,913,953,955,538,735,735,735,735,735,735,997,699,637,637,637,637,409,409,409,409,765,835,760,760,760,760,760,582,760,810,810,810,810,716,602,677,539,539,539,539,539,539,804,499,519,519,519,519,333,333,333,333,577,662,586,586,586,586,586,582,586,634,634,634,634,576,600,576,735,539,735,539,735,539,699,499,699,499,699,499,699,499,765,691,765,592,637,519,637,519,637,519,637,519,637,519,751,522,751,558,751,558,751,558,839,662,787,662,409,333,409,333,409,333,357,333,409,333,966,642,557,302,754,609,607,637,335,637,335,637,406,637,376,637,335,835,662,835,662,835,662,787,835,641,760,586,760,586,760,586,1081,907,725,473,725,473,725,473,598,452,598,452,598,452,598,452,738,404,738,404,738,404,810,634,810,634,810,634,810,634,810,634,810,615,1092,860,716,576,716,657,486,657,486,657,486,333;2010:354,354,500,500,1000,1000,430,333,328,328,328,222,526,526,414,333,521,521,372,354,323,667,881,323;2030:1217,1378,213,376,674,333,523,674,333,308,306;20ac:685;2122:1006"

    /** A line holds at most this much (1/1000 text size): 30 text sizes less room for bold and kerning. */
    const val BUDGET = 29400
    private const val UNKNOWN = 520

    private val table: Map<Int, Int> by lazy {
        val m = HashMap<Int, Int>()
        for (run in WIDTHS.split(';')) {
            val (start, ws) = run.split(':')
            var c = start.toInt(16)
            for (w in ws.split(',')) m[c++] = w.toInt()
        }
        m
    }

    /** The same spaces as samepage.ts: JavaScript's \s without the no-break space. */
    fun isSpace(c: Char): Boolean =
        when (c.code) {
            0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff -> true
            in 0x2000..0x200a -> true
            else -> false
        }

    private fun widthOf(c: Char): Int = table[c.code] ?: UNKNOWN

    /**
     * Where a paragraph's lines break: the index of the first space before each new line. Worked
     * out the same way, with the same whole numbers, as samePageBreaks in samepage.ts, so every
     * device breaks every line at the same word.
     */
    fun breaks(text: CharSequence): List<Int> {
        val space = widthOf(' ')
        val out = ArrayList<Int>()
        var line = 0
        var i = 0
        val n = text.length
        while (i < n && isSpace(text[i])) i++
        var first = true
        var sep = -1
        while (i < n) {
            var w = 0
            val start = i
            while (i < n && !isSpace(text[i])) w += widthOf(text[i++])
            if (i > start) {
                if (first) {
                    line = w
                    first = false
                } else if (line + space + w > BUDGET) {
                    out += sep
                    line = w
                } else {
                    line += space + w
                }
            }
            sep = i
            while (i < n && isSpace(text[i])) i++
        }
        return out
    }

    /** The paragraph with its line breaks: break spaces become newlines (same length, same styles and links). */
    fun withLines(text: AnnotatedString): AnnotatedString {
        val breaks = breaks(text.text)
        if (breaks.isEmpty()) return text
        return buildAnnotatedString {
            var from = 0
            for (b in breaks) {
                append(text.subSequence(from, b))
                append("\n")
                from = b + 1
            }
            append(text.subSequence(from, text.length))
        }
    }
}
