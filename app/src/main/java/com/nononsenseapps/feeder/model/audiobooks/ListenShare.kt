package com.nononsenseapps.feeder.model.audiobooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.TextPaint
import android.text.format.DateUtils
import androidx.core.graphics.scale
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.history.HistoryEvent
import com.nononsenseapps.feeder.model.history.HistoryStats
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max

/**
 * An audiobook's listening at a glance, for the top of its player page and for the 9:16 share
 * picture (WhatsApp status, Instagram story): how far through it is, minutes this week, the
 * streak, the chapter and the last 14 days, all from the plays and pauses already in history.
 * The web app does the same in lib/listenShare.ts.
 */
data class ListenStats(
    /** 0–1 through the book */
    val f: Double,
    /** Position and length in the book, ms (length 0 when not known) */
    val atMs: Long,
    val lengthMs: Long,
    /** Start of each of the last 14 days, oldest first, and minutes on each */
    val days: List<Long>,
    val minutes: List<Int>,
    val week: Int,
    val streak: Int,
    /** Index of the first of the 14 days on or after the day the book was started (days before don't count) */
    val first: Int = 0,
    /** Average minutes a day from that day (today left out while it is still 0) */
    val avg: Int = 0,
    /** 1-based chapter now playing and how many there are (0 when there are none) */
    val chapter: Int,
    val chapters: Int,
    /** The playing chapter's own name ("The Invitation"), "" when not known */
    val chapterTitle: String,
    val speed: Float,
)

data class StatTile(
    val label: String,
    val value: String,
    /** Shows 🔥 before the value (the streak) */
    val fire: Boolean = false,
)

object ListenShare {
    const val WIDTH = 1080
    const val HEIGHT = 1920

    fun stats(
        events: List<HistoryEvent>,
        f: Double,
        atMs: Long,
        lengthMs: Long,
        chapters: List<Chapter>,
        chapter: Int?,
        speed: Float,
        now: Long = System.currentTimeMillis(),
    ): ListenStats {
        val g = HistoryStats.graphOf(events, now)
        val through = (if (lengthMs > 0) atMs.toDouble() / lengthMs else f).coerceIn(0.0, 1.0)
        val k = chapter ?: HistoryStats.chapterAt(chapters.map { it.bookMs to it.lengthMs }, lengthMs, through)?.first ?: 0
        val first = firstDay(events.map { it.at }, g.days)
        return ListenStats(
            f = through,
            atMs = atMs,
            lengthMs = lengthMs,
            days = g.days,
            minutes = g.minutes,
            week = g.week,
            streak = g.streak,
            first = first,
            avg = averageFrom(g.minutes, first),
            chapter = if (chapters.isEmpty()) 0 else k + 1,
            chapters = chapters.size,
            chapterTitle = chapterName(chapters.getOrNull(k)?.title.orEmpty()),
            speed = speed,
        )
    }

    /** Index of the first shown day on or after the book's first play (0 if before the window, days.size if never). */
    fun firstDay(
        times: List<Long>,
        days: List<Long>,
    ): Int {
        val t = times.minOrNull() ?: return days.size
        if (days.isEmpty() || t < days[0]) return 0
        var k = 0
        while (k + 1 < days.size && days[k + 1] <= t) k++
        return k
    }

    /** Average minutes a day from day [first]; today only counts once something was played. */
    fun averageFrom(
        minutes: List<Int>,
        first: Int,
    ): Int {
        var counted = minutes.drop(first)
        if (counted.size > 1 && counted.last() == 0) counted = counted.dropLast(1)
        return if (counted.isEmpty()) 0 else Math.round(counted.sum().toDouble() / counted.size).toInt()
    }

    /**
     * Height scale for the bars. When one day is more than twice the next biggest, the scale stops at
     * 1.6× that next day and the big bar is drawn cut ([cut] is its index, else -1), so one long day
     * doesn't flatten all the others.
     */
    fun barScale(minutes: List<Int>): Pair<Float, Int> {
        val top = minutes.maxOrNull() ?: 0
        val at = minutes.indexOf(top)
        val second = minutes.filterIndexed { k, _ -> k != at }.maxOrNull() ?: 0
        return if (second > 0 && top > 2 * second) second * 1.6f to at else max(1, top).toFloat() to -1
    }

    /** "since 21 Dec", or "last 14 days" when the book was started before them */
    fun sinceText(
        context: Context,
        s: ListenStats,
    ): String =
        if (s.first > 0 && s.first < s.days.size) {
            context.getString(R.string.listen_since, DateUtils.formatDateTime(context, s.days[s.first], DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH or DateUtils.FORMAT_NO_YEAR))
        } else {
            context.getString(R.string.listen_last_14_days)
        }

    /** One-letter weekday ("M") for a day's start */
    fun weekdayLetter(day: Long): String = SimpleDateFormat("EEEEE", Locale.getDefault()).format(Date(day))

    /** The chapter a saved place (file [i], [ms] into it) falls in, without needing the book's length. */
    fun chapterAtTrack(
        chapters: List<Chapter>,
        i: Int,
        ms: Long,
    ): Int? {
        if (chapters.isEmpty()) return null
        var k = 0
        chapters.forEachIndexed { j, c -> if (c.i < i || (c.i == i && c.startMs <= ms)) k = j }
        return k
    }

    fun percentText(f: Double): String = "${(f * 100).toInt()}%"

    /** Short enough for a stat tile: "27 min", "2h", "1h 36m" */
    fun tileMinutesText(
        context: Context,
        m: Int,
    ): String =
        when {
            m < 60 -> context.getString(R.string.history_graph_minutes, m)
            m % 60 == 0 -> context.getString(R.string.listen_hours_short, m / 60)
            else -> context.getString(R.string.listen_hours_minutes_short, m / 60, m % 60)
        }

    private val CHAPTER_PREFIX = Regex("""^\s*(chapter|ch\.?)\s*\d+\s*[:.\-–—]?\s*""", RegexOption.IGNORE_CASE)

    /** A chapter's own name: "Chapter 3: The Invitation" → "The Invitation", "Chapter 3" → "" */
    fun chapterName(title: String): String = title.replace(CHAPTER_PREFIX, "").trim()

    fun speedText(speed: Float): String = "%.2f".format(Locale.US, speed).trimEnd('0').trimEnd('.') + "×"

    /** The page's three tiles (prototype A): this week, day streak, chapters. */
    fun pageTiles(
        context: Context,
        s: ListenStats,
    ): List<StatTile> =
        listOf(
            StatTile(context.getString(R.string.listen_this_week), tileMinutesText(context, s.week)),
            StatTile(context.getString(R.string.listen_day_streak), s.streak.toString(), fire = s.streak > 0),
            if (s.chapters > 1) {
                StatTile(context.getString(R.string.listen_chapters), context.getString(R.string.listen_chapters_value, s.chapter, s.chapters))
            } else {
                StatTile(context.getString(R.string.listen_listened), percentText(s.f))
            },
        )

    /** The picture's three tiles (prototype B): this week, streak, speed. */
    fun shareTiles(
        context: Context,
        s: ListenStats,
    ): List<StatTile> =
        listOf(
            StatTile(context.getString(R.string.listen_this_week), tileMinutesText(context, s.week)),
            StatTile(context.getString(R.string.listen_streak), context.resources.getQuantityString(R.plurals.listen_days, s.streak, s.streak), fire = s.streak > 0),
            StatTile(context.getString(R.string.listen_speed), speedText(s.speed)),
        )

    /** "56:17 of 20:13:50" */
    fun positionText(
        context: Context,
        s: ListenStats,
    ): String =
        if (s.lengthMs <= 0) {
            context.getString(R.string.listen_percent_listened, percentText(s.f))
        } else {
            context.getString(R.string.listen_position, AudiobookRules.clock(s.atMs), AudiobookRules.clock(s.lengthMs))
        }

    /** Time still to go at the current speed, ms (0 when the length isn't known) */
    fun leftMs(s: ListenStats): Long = if (s.lengthMs <= 0) 0 else (max(0L, s.lengthMs - s.atMs) / s.speed.coerceAtLeast(0.1f)).toLong()

    /** "15 h 26 min left at 1.25×" ("" when the length isn't known) */
    fun leftText(
        context: Context,
        s: ListenStats,
    ): String =
        when {
            s.lengthMs <= 0 -> ""
            s.speed != 1f -> context.getString(R.string.listen_left_at, AudiobookRules.lengthText(leftMs(s)), speedText(s.speed))
            else -> context.getString(R.string.listen_left, AudiobookRules.lengthText(leftMs(s)))
        }

    /** "Chapter 3 of 39" ("" for a book without chapters) */
    fun chapterText(
        context: Context,
        s: ListenStats,
    ): String = if (s.chapters > 1) context.getString(R.string.listen_chapter_of, s.chapter, s.chapters) else ""

    fun caption(
        context: Context,
        title: String,
        author: String,
        s: ListenStats,
    ): String =
        if (author.isBlank()) {
            context.getString(R.string.listen_share_caption, title, percentText(s.f))
        } else {
            context.getString(R.string.listen_share_caption_by, title, author, percentText(s.f))
        }

    private fun hueOf(title: String): Float {
        var h = 0L
        for (c in title) h = (h * 31 + c.code) and 0xFFFFFFFFL
        return (h % 360).toFloat()
    }

    private fun hsl(
        h: Float,
        s: Float,
        l: Float,
    ): Int {
        // HSL to RGB, as CSS does
        val c = (1 - kotlin.math.abs(2 * l - 1)) * s
        val x = c * (1 - kotlin.math.abs((h / 60f) % 2 - 1))
        val m = l - c / 2
        val (r, g, b) =
            when {
                h < 60 -> Triple(c, x, 0f)
                h < 120 -> Triple(x, c, 0f)
                h < 180 -> Triple(0f, c, x)
                h < 240 -> Triple(0f, x, c)
                h < 300 -> Triple(x, 0f, c)
                else -> Triple(c, 0f, x)
            }
        return Color.rgb(((r + m) * 255).toInt(), ((g + m) * 255).toInt(), ((b + m) * 255).toInt())
    }

    private fun wrap(
        paint: Paint,
        text: String,
        width: Float,
        max: Int,
    ): List<String> {
        val lines = mutableListOf<String>()
        var line = ""
        for (word in text.split(Regex("\\s+")).filter { it.isNotEmpty() }) {
            val next = if (line.isEmpty()) word else "$line $word"
            if (paint.measureText(next) <= width || line.isEmpty()) {
                line = next
            } else {
                lines += line
                line = word
            }
        }
        if (line.isNotEmpty()) lines += line
        val cut = lines.take(max).toMutableList()
        if (lines.size > max) cut[max - 1] = cut[max - 1] + "…"
        // A word longer than the width (a long title with no spaces) is cut with … too
        return cut.map { fit(paint, it, width) }
    }

    private fun fit(
        paint: Paint,
        text: String,
        width: Float,
    ): String {
        if (paint.measureText(text) <= width) return text
        var t = text.removeSuffix("…")
        while (t.isNotEmpty() && paint.measureText("$t…") > width) t = t.dropLast(1)
        return "${t.trimEnd()}…"
    }

    /** Draws [src] cropped to fill [dst], like CSS object-fit: cover. */
    private fun drawCover(
        canvas: Canvas,
        src: Bitmap,
        dst: RectF,
        paint: Paint,
    ) {
        val scale = max(dst.width() / src.width, dst.height() / src.height)
        val sw = dst.width() / scale
        val sh = dst.height() / scale
        val l = ((src.width - sw) / 2).toInt()
        val t = ((src.height - sh) / 2).toInt()
        canvas.drawBitmap(src, android.graphics.Rect(l, t, (l + sw).toInt(), (t + sh).toInt()), dst, paint)
    }

    /**
     * The share picture (design B): the cover big on a blurred copy of itself, title, a progress
     * bar, three stat tiles, the 14-day bars and "Feeder · 1 Jan 2027" at the foot.
     */
    fun render(
        context: Context,
        title: String,
        author: String,
        s: ListenStats,
        cover: Bitmap?,
        now: Long = System.currentTimeMillis(),
    ): Bitmap {
        val w = WIDTH.toFloat()
        val h = HEIGHT.toFloat()
        val out = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val src = cover?.let { if (it.config == Bitmap.Config.HARDWARE) it.copy(Bitmap.Config.ARGB_8888, false) else it }
        val hue = hueOf(title)

        // Background: the cover shrunk a lot and stretched back twice (a soft blur), darkened
        if (src != null) {
            val tiny = drawToSize(src, 18, 32)
            val mid = tiny.scale(108, 192, true)
            drawCover(canvas, mid, RectF(-60f, -60f, w + 60f, h + 60f), paint)
        } else {
            paint.shader = LinearGradient(0f, 0f, w, h, hsl(hue, 0.45f, 0.32f), hsl((hue + 40) % 360, 0.5f, 0.14f), Shader.TileMode.CLAMP)
            canvas.drawRect(0f, 0f, w, h, paint)
            paint.shader = null
        }
        paint.shader =
            LinearGradient(
                0f,
                0f,
                0f,
                h,
                intArrayOf(Color.argb(115, 8, 12, 10), Color.argb(158, 8, 12, 10), Color.argb(224, 8, 12, 10)),
                floatArrayOf(0f, 0.45f, 1f),
                Shader.TileMode.CLAMP,
            )
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null

        val pad = 88f
        val inner = w - pad * 2
        val sans = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
        val medium = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        val bold = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        val text = TextPaint(Paint.ANTI_ALIAS_FLAG)

        fun white(a: Float) = Color.argb((a * 255).toInt(), 255, 255, 255)

        // "Now listening"
        text.textAlign = Paint.Align.CENTER
        text.typeface = medium
        text.textSize = 32f
        text.letterSpacing = 0.3f
        text.color = white(0.82f)
        canvas.drawText(context.getString(R.string.listen_now_listening), w / 2, 138f, text)
        text.letterSpacing = 0f

        // Big cover with a soft shadow
        val size = 480f
        val box = RectF((w - size) / 2, 196f, (w + size) / 2, 196f + size)
        paint.color = Color.rgb(0x1D, 0x23, 0x1F)
        paint.setShadowLayer(60f, 0f, 24f, Color.argb(128, 0, 0, 0))
        canvas.drawRoundRect(box, 40f, 40f, paint)
        paint.clearShadowLayer()
        if (src != null) {
            val crop = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
            drawCover(Canvas(crop), src, RectF(0f, 0f, size, size), Paint(Paint.FILTER_BITMAP_FLAG))
            val p = Paint(Paint.ANTI_ALIAS_FLAG)
            p.shader = BitmapShader(crop, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(android.graphics.Matrix().apply { setTranslate(box.left, box.top) }) }
            canvas.drawRoundRect(box, 40f, 40f, p)
        } else {
            paint.color = hsl(hue, 0.4f, 0.4f)
            canvas.drawRoundRect(box, 40f, 40f, paint)
            text.typeface = bold
            text.textSize = 64f
            text.color = white(0.92f)
            val lines = wrap(text, title, size - 96, 4)
            lines.forEachIndexed { i, l -> canvas.drawText(l, w / 2, box.centerY() - (lines.size - 1) * 38f + i * 76f + 22f, text) }
        }

        // Title, author and the chapter pill
        var y = box.bottom + 104f
        text.color = Color.WHITE
        text.typeface = bold
        text.textSize = 56f
        for (line in wrap(text, title, inner, 2)) {
            canvas.drawText(line, w / 2, y, text)
            y += 68f
        }
        if (author.isNotBlank()) {
            text.typeface = sans
            text.textSize = 36f
            text.color = white(0.78f)
            canvas.drawText(wrap(text, author, inner, 1).first(), w / 2, y, text)
            y += 20f
        } else {
            y -= 40f
        }
        val chapter = listOf(chapterText(context, s), s.chapterTitle).filter { it.isNotBlank() }.joinToString(" · ")
        if (chapter.isNotEmpty()) {
            text.typeface = sans
            text.textSize = 34f
            val line = wrap(text, chapter, inner - 64, 1).first()
            val pw = text.measureText(line) + 56f
            paint.color = white(0.16f)
            canvas.drawRoundRect(RectF((w - pw) / 2, y + 28f, (w + pw) / 2, y + 90f), 31f, 31f, paint)
            text.color = Color.WHITE
            canvas.drawText(line, w / 2, y + 71f, text)
            y += 90f
        }

        // Progress bar, then time in and time to go
        y += 60f
        paint.color = white(0.22f)
        canvas.drawRoundRect(RectF(pad, y, pad + inner, y + 16f), 8f, 8f, paint)
        if (s.f > 0) {
            val end = pad + max(16f, (inner * s.f).toFloat())
            paint.shader = LinearGradient(pad, 0f, pad + max(inner * 0.05f, (inner * s.f).toFloat()), 0f, CYAN, YELLOW, Shader.TileMode.CLAMP)
            canvas.drawRoundRect(RectF(pad, y, end, y + 16f), 8f, 8f, paint)
            paint.shader = null
        }
        y += 62f
        text.typeface = sans
        text.textSize = 32f
        text.color = white(0.85f)
        text.textAlign = Paint.Align.LEFT
        val inText = if (s.lengthMs > 0) context.getString(R.string.listen_in, AudiobookRules.lengthText(s.atMs), percentText(s.f)) else percentText(s.f)
        canvas.drawText(inText, pad, y, text)
        if (s.lengthMs > 0) {
            text.textAlign = Paint.Align.RIGHT
            canvas.drawText(context.getString(R.string.listen_to_go, AudiobookRules.lengthText(leftMs(s))), w - pad, y, text)
        }

        // Three stat tiles
        y += 56f
        val gap = 24f
        val tw = (inner - gap * 2) / 3
        val th = 148f
        val border =
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 2f
                color = white(0.2f)
            }
        shareTiles(context, s).forEachIndexed { k, t ->
            val x = pad + k * (tw + gap)
            val r = RectF(x, y, x + tw, y + th)
            paint.color = white(0.12f)
            canvas.drawRoundRect(r, 28f, 28f, paint)
            canvas.drawRoundRect(r, 28f, 28f, border)
            text.textAlign = Paint.Align.CENTER
            text.color = Color.WHITE
            text.typeface = bold
            text.textSize = 52f
            val value = if (t.fire) "🔥 ${t.value}" else t.value
            while (text.measureText(value) > tw - 24 && text.textSize > 28f) text.textSize -= 2f
            canvas.drawText(value, x + tw / 2, y + 78f, text)
            text.color = white(0.78f)
            text.typeface = sans
            text.textSize = 30f
            canvas.drawText(t.label, x + tw / 2, y + 122f, text)
        }

        // 14-day bars with each day's minutes, the average line and weekday letters, down to the caption
        val captionY = h - 217f
        val barsBottom = captionY - 84f
        val barsTop = y + th + 96f
        val barsH = max(120f, barsBottom - barsTop)
        val n = s.minutes.size
        val bgap = 16f
        val bw = (inner - bgap * (n - 1)) / n
        val (cap, cut) = barScale(s.minutes)
        val dashed =
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                pathEffect = DashPathEffect(floatArrayOf(6f, 6f), 0f)
                strokeWidth = 2f
                color = white(0.3f)
            }
        if (s.avg > 0 && s.first < n) {
            val avgY = barsBottom - minOf(1f, s.avg / cap) * barsH
            val line =
                Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.STROKE
                    pathEffect = DashPathEffect(floatArrayOf(12f, 10f), 0f)
                    strokeWidth = 2f
                    color = white(0.45f)
                }
            canvas.drawLine(pad, avgY, w - pad, avgY, line)
        }
        s.minutes.forEachIndexed { k, m ->
            val x = pad + k * (bw + bgap)
            val pre = k < s.first
            var top = barsBottom - 12f
            when {
                pre -> canvas.drawRoundRect(RectF(x + 1, barsBottom - 12f, x + bw - 1, barsBottom - 1), 5f, 5f, dashed)
                m > 0 -> {
                    val bh = max(16f, minOf(1f, m / cap) * barsH)
                    top = barsBottom - bh
                    canvas.save()
                    if (k == cut) {
                        // A slanted gap near the top says "taller than shown"
                        val gapPath =
                            Path().apply {
                                moveTo(x - 4, top + 46f)
                                lineTo(x + bw + 4, top + 32f)
                                lineTo(x + bw + 4, top + 22f)
                                lineTo(x - 4, top + 36f)
                                close()
                            }
                        canvas.clipOutPath(gapPath)
                    }
                    paint.shader = LinearGradient(0f, top, 0f, barsBottom, YELLOW, CYAN, Shader.TileMode.CLAMP)
                    canvas.drawRoundRect(RectF(x, top, x + bw, barsBottom), 6f, 6f, paint)
                    paint.shader = null
                    canvas.restore()
                }
                else -> {
                    paint.color = white(0.22f)
                    canvas.drawRoundRect(RectF(x, barsBottom - 12f, x + bw, barsBottom), 6f, 6f, paint)
                }
            }
            text.textAlign = Paint.Align.CENTER
            if (!pre) {
                text.typeface = medium
                text.textSize = 26f
                text.color = white(0.9f)
                canvas.drawText(m.toString(), x + bw / 2, top - 12f, text)
            }
            text.typeface = if (k == n - 1) bold else sans
            text.textSize = 24f
            text.color = white(if (k == n - 1) 0.95f else 0.6f)
            canvas.drawText(weekdayLetter(s.days[k]), x + bw / 2, barsBottom + 38f, text)
        }
        text.typeface = sans
        text.textSize = 30f
        text.color = white(0.72f)
        text.textAlign = Paint.Align.LEFT
        canvas.drawText(context.getString(R.string.listen_avg_caption, s.avg, sinceText(context, s)), pad, captionY, text)
        text.textAlign = Paint.Align.RIGHT
        canvas.drawText(context.getString(R.string.listen_minutes_a_day_short), w - pad, captionY, text)

        // Footer: Feeder mark and today's date
        text.textSize = 34f
        text.color = Color.WHITE
        text.textAlign = Paint.Align.LEFT
        val foot = context.getString(R.string.listen_footer, DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(now)))
        val left = (w - text.measureText(foot) - 44f - 18f) / 2
        paint.color = FEEDER_GREEN
        canvas.drawRoundRect(RectF(left, h - 156f, left + 44f, h - 112f), 10f, 10f, paint)
        canvas.drawText(foot, left + 62f, h - 122f, text)
        return out
    }

    private fun drawToSize(
        src: Bitmap,
        w: Int,
        h: Int,
    ): Bitmap {
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        drawCover(Canvas(out), src, RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG))
        return out
    }

    private val CYAN = Color.rgb(0x6E, 0xE7, 0xF0)
    private val YELLOW = Color.rgb(0xF5, 0xD5, 0x47)
    private val FEEDER_GREEN = Color.rgb(0x1F, 0x7A, 0x4D)

    /** "Harry-Potter-and-the-Goblet-of-Fire-listening.png" */
    fun fileName(title: String): String {
        val name =
            title
                .replace(Regex("[^\\p{L}\\p{N}]+"), "-")
                .trim('-')
                .take(60)
                .ifEmpty { "audiobook" }
        return "$name-listening.png"
    }
}
