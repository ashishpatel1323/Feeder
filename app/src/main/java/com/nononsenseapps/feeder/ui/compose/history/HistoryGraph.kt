package com.nononsenseapps.feeder.ui.compose.history

import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.audiobooks.Chapter
import com.nononsenseapps.feeder.model.history.CentralHistory
import com.nononsenseapps.feeder.model.history.Crossing
import com.nononsenseapps.feeder.model.history.HistoryEvent
import com.nononsenseapps.feeder.model.history.HistoryGraph
import com.nononsenseapps.feeder.model.history.HistoryStats
import com.nononsenseapps.feeder.model.history.ItemHistory
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The card at the top of an item's History: minutes a day over the last 14 days (or, with the
 * Today | 14d switch, minutes an hour today, which the burndown follows too) with this week's
 * total, the streak and the chapters finished over the bars, then how much is left to finish
 * over time (a ZIM site has no end, so it shows
 * pages visited a day instead). Everything comes from the history already recorded. The same as
 * the web app's components/HistoryGraph.tsx.
 */
@Composable
fun HistoryGraphCard(
    c: String,
    i: String,
    modifier: Modifier = Modifier,
    /** An audiobook's chapters and length (a podcast episode's length), for the time left and chapter bar */
    chapters: List<Chapter> = emptyList(),
    bookLengthMs: Long = 0,
    /** An ebook's contents labels in reading order, for the chapters finished on the graphs */
    toc: List<String> = emptyList(),
) {
    val context = LocalContext.current
    val history = remember { ItemHistory.get(context) }
    val all by history.events.collectAsState()
    val events = remember(all, c, i) { all.filter { it.c == c && it.i == i } }
    val prefs = remember { context.getSharedPreferences(RANGE_PREFS, Context.MODE_PRIVATE) }
    var today by remember { mutableStateOf(prefs.getBoolean(RANGE_TODAY, false)) }
    if (events.isEmpty()) return
    val now = remember(events, today) { System.currentTimeMillis() }
    val g = remember(events) { HistoryStats.graphOf(events) }
    val crossings = remember(g, events, chapters, bookLengthMs, toc) { chapterCrossings(c, g, events, chapters, bookLengthMs, toc) }
    // Chapters finished, as labels over the bars they were finished in
    val tags =
        remember(crossings, today, now) {
            val starts = if (today) HistoryStats.hoursOfToday(now) else g.days
            val per = HistoryStats.crossingsPerSlot(crossings, { it.at }, starts, HistoryStats.dayStart(now, -1))
            HistoryStats.barTags(per.map { s -> s.map { it.ch } }, if (today) 3 else 1)
        }
    Column(
        modifier
            .fillMaxWidth()
            .padding(top = FeederTokens.Space.sm)
            .clip(RoundedCornerShape(FeederTokens.Radius.xl))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.md),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(minutesText(g.week), style = MaterialTheme.typography.titleLarge)
            Text(
                stringResource(if (c == ItemHistory.AUDIOBOOK || c == ItemHistory.PODCAST) R.string.history_graph_listening_week else R.string.history_graph_reading_week),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = FeederTokens.Space.xs).weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (g.streak > 1) {
                Text(
                    stringResource(R.string.history_graph_streak, g.streak),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier =
                        Modifier
                            .clip(RoundedCornerShape(50))
                            .background(MaterialTheme.colorScheme.secondaryContainer)
                            .padding(horizontal = FeederTokens.Space.md, vertical = FeederTokens.Space.xs),
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth().padding(top = FeederTokens.Space.sm, bottom = FeederTokens.Space.xs),
        ) {
            Text(
                stringResource(if (today) R.string.history_graph_minutes_hour_label else R.string.history_graph_minutes_label),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            RangeSwitch(today) {
                today = it
                prefs.edit().putBoolean(RANGE_TODAY, it).apply()
            }
        }
        if (today) {
            val minutes = remember(events, now) { HistoryStats.minutesByHour(HistoryStats.sessions(events, now), now) }
            Bars(hourSlots(now), minutes, height = 76, suffix = "m", tags = tags) { minutesText(it) }
        } else {
            Bars(daySlots(g), g.minutes, height = 76, suffix = "m", tags = tags) { minutesText(it) }
        }
        if (c == ItemHistory.ZIM) {
            ZimPages(g, i, today, now)
        } else {
            LeftToFinish(c, g, events, chapters, bookLengthMs, crossings, today, now)
        }
    }
}

private const val RANGE_PREFS = "history_graph"
private const val RANGE_TODAY = "today"

/** One bar's place on the strip: its axis label (often none), name for TalkBack, and whether it is now or still to come */
private data class Slot(
    val label: String,
    val title: String,
    val current: Boolean,
    val future: Boolean = false,
)

@Composable
private fun daySlots(g: HistoryGraph): List<Slot> {
    val weekday = remember { SimpleDateFormat("EEEEE", Locale.getDefault()) }
    val dayName = remember { SimpleDateFormat("EEE d MMM", Locale.getDefault()) }
    return g.days.mapIndexed { k, d -> Slot(weekday.format(Date(d)), dayName.format(Date(d)), k == g.days.size - 1) }
}

/** Today's hours: 00, 06, 12, 18 and Now under the bars, later hours greyed out */
@Composable
private fun hourSlots(now: Long): List<Slot> {
    val nowText = stringResource(R.string.history_graph_now)
    val hourName = remember { SimpleDateFormat("HH:00", Locale.getDefault()) }
    val at = HistoryStats.hourIndex(now)
    return HistoryStats.hoursOfToday(now).mapIndexed { k, h ->
        val hour =
            Calendar
                .getInstance()
                .apply { timeInMillis = h }
                .get(Calendar.HOUR_OF_DAY)
        val label =
            when {
                k == at -> nowText
                hour % 6 == 0 && abs(k - at) > 1 -> "%02d".format(hour)
                else -> ""
            }
        Slot(label, hourName.format(Date(h)), current = k == at, future = k > at)
    }
}

/**
 * The small Today | 14d switch in the label row (so it adds no height). Selected is
 * secondaryContainer like a SegmentedButton; Paper inverts it instead.
 */
@Composable
private fun RangeSwitch(
    today: Boolean,
    onChange: (Boolean) -> Unit,
) {
    val paper = LocalPaperMode.current
    val outline = if (paper) Color.Black else MaterialTheme.colorScheme.outline
    val description = stringResource(R.string.history_graph_range)
    Row(
        Modifier
            .padding(start = FeederTokens.Space.sm)
            .clip(RoundedCornerShape(50))
            .border(1.dp, outline, RoundedCornerShape(50))
            .semantics { contentDescription = description }
            .selectableGroup(),
    ) {
        listOf(true to stringResource(R.string.history_graph_today), false to stringResource(R.string.history_graph_range_14d)).forEach { (value, text) ->
            val on = value == today
            val bg =
                when {
                    !on -> Color.Transparent
                    paper -> Color.Black
                    else -> MaterialTheme.colorScheme.secondaryContainer
                }
            val fg =
                when {
                    on && paper -> Color.White
                    on -> MaterialTheme.colorScheme.onSecondaryContainer
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                }
            Text(
                text,
                style = MaterialTheme.typography.labelMedium,
                color = fg,
                fontWeight = if (on) FontWeight.SemiBold else null,
                maxLines = 1,
                modifier =
                    Modifier
                        .selectable(selected = on, role = Role.RadioButton) { onChange(value) }
                        .background(bg)
                        .padding(horizontal = 10.dp, vertical = 3.dp),
            )
        }
    }
}

@Composable
private fun minutesText(m: Int): String =
    when {
        m < 60 -> stringResource(R.string.history_graph_minutes, m)
        m % 60 == 0 -> stringResource(R.string.history_graph_hours, m / 60)
        else -> stringResource(R.string.history_graph_hours_minutes, m / 60, m % 60)
    }

@Composable
private fun Label(
    text: String,
    end: String? = null,
) {
    Row(Modifier.fillMaxWidth().padding(top = FeederTokens.Space.md, bottom = FeederTokens.Space.xs)) {
        Text(
            text,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (end != null) {
            Text(end, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.padding(start = FeederTokens.Space.sm))
        }
    }
}

@Composable
private fun Foot(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = FeederTokens.Space.sm))
}

@Composable
private fun Bars(
    slots: List<Slot>,
    values: List<Int>,
    height: Int,
    suffix: String = "",
    /** Chapters finished in each bar ("Ch 12 ✓", "+2"), shown over it in place of the minutes label */
    tags: List<String?> = emptyList(),
    what: @Composable (Int) -> String,
) {
    val max = max(1, values.maxOrNull() ?: 0)
    val hours = slots.size > 14
    // The minutes label gives way to a chapter label on its bar or close enough to touch it
    val near = if (hours) 3 else 0
    val top = if (tags.withIndex().any { (k, t) -> t != null && abs(k - values.indexOf(max)) <= near }) -1 else values.indexOf(max)
    val texts = values.map { what(it) }
    val summary =
        slots.indices.filter { !slots[it].future }.joinToString {
            "${slots[it].title}: ${texts.getOrElse(it) { "" }}" + (tags.getOrNull(it)?.let { t -> ", $t" } ?: "")
        }
    val bar = MaterialTheme.colorScheme.primary
    val empty = MaterialTheme.colorScheme.surfaceContainerHighest
    Row(
        horizontalArrangement = Arrangement.spacedBy(if (hours) 2.dp else 4.dp),
        modifier = Modifier.fillMaxWidth().height(height.dp).semantics { contentDescription = summary },
    ) {
        slots.forEachIndexed { k, slot ->
            val v = values.getOrElse(k) { 0 }
            val current = slot.current
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.weight(1f).fillMaxHeight()) {
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
                    val tag = tags.getOrNull(k)
                    if (tag != null) {
                        Text(
                            tag,
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            softWrap = false,
                            modifier =
                                Modifier
                                    .align(Alignment.TopCenter)
                                    .wrapContentWidth(
                                        align =
                                            when {
                                                k >= slots.size - 2 -> Alignment.End
                                                k <= 1 -> Alignment.Start
                                                else -> Alignment.CenterHorizontally
                                            },
                                        unbounded = true,
                                    ),
                        )
                    } else if (v > 0 && k == top) {
                        // May be wider than a thin hour bar, so it isn't held to the bar's width
                        Text(
                            "$v$suffix",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            softWrap = false,
                            modifier =
                                Modifier
                                    .align(Alignment.TopCenter)
                                    .wrapContentWidth(align = if (k == slots.size - 1) Alignment.End else Alignment.CenterHorizontally, unbounded = true),
                        )
                    }
                    Canvas(
                        Modifier
                            .widthIn(max = 22.dp)
                            .fillMaxWidth()
                            .fillMaxHeight()
                            .padding(top = 14.dp),
                    ) {
                        val h = if (v > 0) max(6.dp.toPx(), size.height * v / max) else 3.dp.toPx()
                        val r = minOf(FeederTokens.Radius.sm.toPx(), size.width / 2, h / 2)
                        drawRoundRect(
                            color =
                                when {
                                    v > 0 -> bar.copy(alpha = if (current) 1f else 0.55f)
                                    slot.future -> empty.copy(alpha = 0.4f)
                                    else -> empty
                                },
                            topLeft = Offset(0f, size.height - h),
                            size = Size(size.width, h),
                            cornerRadius = CornerRadius(r, r),
                        )
                    }
                }
                Text(
                    slot.label,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = if (current) FontWeight.Bold else null,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.wrapContentWidth(align = if (k == slots.size - 1) Alignment.End else Alignment.CenterHorizontally, unbounded = true),
                )
            }
        }
    }
}

/** Chapters finished over the last 14 days (today's are the ones from midnight on). */
private fun chapterCrossings(
    c: String,
    g: HistoryGraph,
    events: List<HistoryEvent>,
    chapters: List<Chapter>,
    bookLengthMs: Long,
    toc: List<String>,
): List<Crossing> =
    when {
        c == ItemHistory.AUDIOBOOK && chapters.size > 1 && bookLengthMs > 0 ->
            HistoryStats.crossingsByEnds(g.progress, HistoryStats.chapterEnds(chapters.map { it.bookMs to it.lengthMs }, bookLengthMs))
        c == ItemHistory.EBOOK -> HistoryStats.crossingsByToc(events, g.days.first(), toc)
        else -> emptyList()
    }

/** What the amount left is counted in: book time, pages, or percent when neither is known */
private enum class LeftUnit { MS, PAGES, PCT }

@Composable
private fun leftText(
    u: LeftUnit,
    v: Double,
): String =
    when (u) {
        LeftUnit.MS -> HistoryStats.hmText(v)
        LeftUnit.PAGES -> pluralStringResource(R.plurals.history_graph_pages, v.roundToInt(), v.roundToInt())
        LeftUnit.PCT -> "${v.roundToInt()}%"
    }

/** The short form for the gridline labels and the "−46 today" line */
private fun leftShort(
    u: LeftUnit,
    v: Double,
): String =
    when {
        v <= 0 -> "0"
        u == LeftUnit.MS -> HistoryStats.hmText(v)
        u == LeftUnit.PAGES -> v.roundToInt().toString()
        else -> "${v.roundToInt()}%"
    }

/**
 * Places a child of a Box at ([x], [y]) as fractions of the Box, its own point ([ax], [ay])
 * (fractions of its size) on that spot, nudged by [dx], [dy]. With [y] null it sits at the top
 * and the Box is as tall as it.
 */
private fun Modifier.placeAt(
    x: Float,
    y: Float?,
    ax: Float = 0.5f,
    ay: Float = 0.5f,
    dx: Dp = 0.dp,
    dy: Dp = 0.dp,
) = layout { m, c ->
    val p = m.measure(c.copy(minWidth = 0, minHeight = 0))
    val h = if (y == null) p.height else c.maxHeight
    layout(c.maxWidth, h) {
        val px = (x * c.maxWidth - ax * p.width + dx.toPx()).roundToInt()
        val py = if (y == null) 0 else (y * c.maxHeight - ay * p.height + dy.toPx()).roundToInt()
        p.place(px, py)
    }
}

/**
 * "Left to finish": how much of the book is still to go over today (hour by hour) or the last 14
 * days, the chapters finished on the way as dots, and on 14d a dashed line on to the finish at
 * the average pace. The same as the web app's LeftToFinish.
 */
@Composable
private fun LeftToFinish(
    c: String,
    g: HistoryGraph,
    events: List<HistoryEvent>,
    chapters: List<Chapter>,
    bookLengthMs: Long,
    crossings: List<Crossing>,
    today: Boolean,
    now: Long,
) {
    Column(Modifier.fillMaxWidth()) {
        val f = g.f
        val from = if (today) HistoryStats.dayStart(now) else g.days.first()
        val points = remember(events, today, now) { if (today) HistoryStats.progressFrom(events, from) else g.progress }
        if (f == null || points.isEmpty()) {
            Label(stringResource(R.string.history_graph_progress_later))
            return@Column
        }
        val page = if (c == ItemHistory.EBOOK) g.page else null
        val unit =
            when {
                (c == ItemHistory.AUDIOBOOK || c == ItemHistory.PODCAST) && bookLengthMs > 0 -> LeftUnit.MS
                page != null -> LeftUnit.PAGES
                else -> LeftUnit.PCT
            }
        val b =
            remember(points, f, now, from, unit, crossings, page, bookLengthMs) {
                val toLeft = { x: Double ->
                    val rest = max(0.0, 1 - x)
                    when (unit) {
                        LeftUnit.MS -> rest * bookLengthMs
                        LeftUnit.PAGES -> (rest * page!!.second).roundToInt().toDouble()
                        LeftUnit.PCT -> rest * 100
                    }
                }
                HistoryStats.burndown(points, f, now, from, toLeft, crossings, if (today) null else HistoryStats.DAYS, page?.let { max(0, it.second - it.first).toDouble() })
            }
        val finished = f >= 0.999

        // Today runs midnight to midnight (later hours empty); 14 days runs to today, or on to the finish
        val ext = if (today) 0 else HistoryStats.projectionDays(b.finish, now)
        val xEnd =
            when {
                today -> HistoryStats.dayStart(now, -1)
                ext > 0 -> now + ext * HistoryStats.DAY_MS
                else -> b.to
            }
        val span = (xEnd - from).coerceAtLeast(1).toFloat()

        fun xf(t: Long) = ((t - from) / span).coerceIn(0f, 1f)
        val (lo, hi) = HistoryStats.leftRange(b, today)
        val range = (hi - lo).takeIf { it > 0 } ?: 1.0

        fun yf(v: Double) = ((37 - (v - lo) / range * 34) / 40).toFloat()
        val proj =
            if (!today && b.finish != null && !finished) {
                val t = min(b.finish, xEnd)
                Triple(xf(t), yf(b.left * (1 - (t - now).toDouble() / (b.finish - now))), b.finish)
            } else {
                null
            }

        // Chapter labels: each one today (a later one wins where two would overlap), only the latest on 14d
        val labelled = mutableSetOf<Int>()
        if (today) {
            var lastX = Float.MAX_VALUE
            for (k in b.crossings.indices.reversed()) {
                val x = xf(b.crossings[k].at)
                if (x < lastX - 0.16f) {
                    labelled += k
                    lastX = x
                }
            }
        } else if (b.crossings.isNotEmpty()) {
            labelled += b.crossings.size - 1
        }

        // Gridline labels on the right: where it started and where it is (and 0 on 14d), never on top of each other
        val close = 8f / 40
        val grid = mutableListOf(b.left to true)
        if (abs(yf(b.start) - yf(b.left)) >= close) grid += b.start to false
        if (!today && yf(0.0) - yf(b.left) >= close && yf(0.0) - yf(b.start) >= close) grid += 0.0 to false

        val extra =
            when {
                c == ItemHistory.AUDIOBOOK && today && chapters.size > 1 && bookLengthMs > 0 && !finished ->
                    HistoryStats
                        .chapterAt(chapters.map { it.bookMs to it.lengthMs }, bookLengthMs, f)
                        ?.let { stringResource(R.string.history_graph_ch_to_go, chapters.size - it.first) }
                c == ItemHistory.EBOOK && b.crossings.isNotEmpty() -> stringResource(R.string.history_graph_ch_done, b.crossings.size)
                else -> null
            }
        val doneShort = leftShort(unit, b.done)
        val delta =
            if (b.done > 0 && doneShort != "0") {
                stringResource(if (today) R.string.history_graph_down_today else R.string.history_graph_down_14d, doneShort)
            } else {
                null
            }
        val headline = if (finished) stringResource(R.string.history_graph_finished) else stringResource(R.string.history_graph_left, leftText(unit, b.left))
        val short = remember { SimpleDateFormat("d MMM", Locale.getDefault()) }
        val clock = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }
        val startText = leftText(unit, b.start)
        val summary =
            listOfNotNull(
                headline,
                if (b.done > 0) stringResource(R.string.history_graph_left_summary_from, startText) else null,
                *b.crossings
                    .map {
                        stringResource(
                            R.string.history_graph_chapter_finished,
                            HistoryStats.chapterDoneText(it.ch).removeSuffix(" ✓"),
                            if (today) clock.format(Date(it.at)) else short.format(Date(it.at)),
                        )
                    }.toTypedArray(),
                proj?.let { stringResource(R.string.history_graph_done_around, short.format(Date(it.third))) },
            ).joinToString()

        Label(stringResource(if (today) R.string.history_graph_left_today else R.string.history_graph_left_14d))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(headline, style = MaterialTheme.typography.titleLarge)
            val sub = listOfNotNull(delta, extra).joinToString(" · ")
            if (sub.isNotEmpty()) {
                Text(
                    sub,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = FeederTokens.Space.sm, bottom = 3.dp),
                )
            }
        }

        val paper = LocalPaperMode.current
        val line = MaterialTheme.colorScheme.primary
        val gridColor = MaterialTheme.colorScheme.outlineVariant
        val axis = MaterialTheme.colorScheme.surfaceContainerHighest
        val ring = MaterialTheme.colorScheme.surfaceContainer
        val gutter = 56.dp
        BoxWithConstraints(
            Modifier
                .fillMaxWidth()
                .padding(top = FeederTokens.Space.sm)
                .height(60.dp)
                .semantics { contentDescription = summary },
        ) {
            val plotWidth = maxWidth - gutter
            Canvas(Modifier.width(plotWidth).fillMaxHeight()) {
                val w = size.width
                val h = size.height

                fun x(t: Long) = xf(t) * w

                fun y(v: Double) = yf(v) * h
                val dash = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx()))
                grid.filter { it.first != 0.0 }.forEach { (v, _) ->
                    drawLine(gridColor, Offset(0f, y(v)), Offset(w, y(v)), strokeWidth = 1.dp.toPx(), pathEffect = dash)
                }
                val base = if (today) h - 0.5f else y(0.0)
                drawLine(axis, Offset(0f, base), Offset(w, base), strokeWidth = 1.dp.toPx())
                val path = Path()
                b.points.forEachIndexed { k, p -> if (k == 0) path.moveTo(x(p.at), y(p.left)) else path.lineTo(x(p.at), y(p.left)) }
                if (!paper) {
                    val area =
                        Path().apply {
                            addPath(path)
                            lineTo(x(b.to), base)
                            lineTo(x(b.points.first().at), base)
                            close()
                        }
                    drawPath(area, line.copy(alpha = 0.12f))
                }
                drawPath(path, line, style = Stroke(width = 2.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                if (proj != null) {
                    drawLine(
                        line.copy(alpha = if (paper) 1f else 0.8f),
                        Offset(x(b.to), y(b.left)),
                        Offset(proj.first * w, proj.second * h),
                        strokeWidth = 2.dp.toPx(),
                        cap = StrokeCap.Round,
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())),
                    )
                }
                b.crossings.forEach {
                    val o = Offset(x(it.at), y(it.left))
                    drawCircle(ring, radius = 4.dp.toPx(), center = o)
                    drawCircle(line, radius = 4.dp.toPx(), center = o, style = Stroke(width = 2.dp.toPx()))
                }
                val dot = Offset(x(b.to), y(b.left))
                drawCircle(ring, radius = 6.dp.toPx(), center = dot)
                drawCircle(line, radius = 4.dp.toPx(), center = dot)
            }
            Box(Modifier.width(plotWidth).fillMaxHeight()) {
                b.crossings.forEachIndexed { k, cr ->
                    if (k in labelled) {
                        val x = xf(cr.at)
                        val end = x > 0.75f
                        Text(
                            HistoryStats.chapterDoneText(cr.ch),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            softWrap = false,
                            // Above and to the right of the dot (the line is lower there); near the right edge, under the line to the left
                            modifier = Modifier.placeAt(x, yf(cr.left), ax = if (end) 1f else 0f, ay = if (end) -0.2f else 1.2f, dx = if (end) (-4).dp else 4.dp),
                        )
                    }
                }
            }
            grid.forEach { (v, current) ->
                Text(
                    leftShort(unit, v),
                    style = if (current) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelSmall,
                    fontWeight = if (current) FontWeight.SemiBold else null,
                    color = if (current) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.placeAt(0f, yf(v), ax = 0f, dx = plotWidth + FeederTokens.Space.sm),
                )
            }
        }

        // Under the line: 00 06 12 18 and Now (today), or the first day, Today and the finish (14 days)
        val nowX = xf(min(now, xEnd))
        val nowText = stringResource(if (today) R.string.history_graph_now else R.string.history_graph_today)
        val doneText = proj?.let { stringResource(R.string.history_graph_done_on, short.format(Date(it.third))) }
        Box(Modifier.fillMaxWidth().padding(end = gutter, top = 2.dp)) {
            val small = MaterialTheme.typography.labelSmall
            val muted = MaterialTheme.colorScheme.onSurfaceVariant

            @Composable
            fun Tick(
                x: Float,
                text: String,
                accent: Boolean = false,
            ) = Text(
                text,
                style = small,
                color = if (accent) MaterialTheme.colorScheme.primary else muted,
                fontWeight = if (accent) FontWeight.Bold else null,
                maxLines = 1,
                softWrap = false,
                modifier =
                    Modifier.placeAt(
                        x,
                        null,
                        ax =
                            when {
                                x < 0.06f -> 0f
                                x > 0.94f -> 1f
                                else -> 0.5f
                            },
                    ),
            )
            if (today) {
                HistoryStats.hoursOfToday(now).forEach { h ->
                    val hour =
                        Calendar
                            .getInstance()
                            .apply { timeInMillis = h }
                            .get(Calendar.HOUR_OF_DAY)
                    if (hour % 6 == 0 && abs(xf(h) - nowX) > 0.09f) Tick(xf(h), "%02d".format(hour))
                }
                Tick(nowX, nowText, accent = true)
            } else {
                if (nowX > 0.22f) Tick(0f, short.format(Date(from)))
                if (proj == null || proj.first - nowX >= 0.3f) Tick(nowX, nowText, accent = true)
                if (proj != null && doneText != null) {
                    Text(
                        doneText,
                        style = small,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        softWrap = false,
                        modifier = Modifier.placeAt(proj.first, null, ax = 1f),
                    )
                }
            }
        }

        val pace =
            if (c == ItemHistory.EBOOK && g.page != null && g.fPerDay != null) {
                stringResource(R.string.history_graph_pages_a_day, max(1, (g.fPerDay * g.page.second).roundToInt()))
            } else {
                stringResource(R.string.history_graph_min_a_day, g.minutesPerDay)
            }
        if (!finished && g.daysLeft != null) {
            Foot(stringResource(R.string.history_graph_days_left, pluralStringResource(R.plurals.history_graph_days, g.daysLeft, g.daysLeft), pace))
        }
    }
}

/** ZIM: pages visited a day, from central History (one entry per page, at its last visit). */
@Composable
private fun ZimPages(
    g: HistoryGraph,
    bookId: String,
    today: Boolean,
    now: Long,
) {
    Column(Modifier.fillMaxWidth()) {
        val context = LocalContext.current
        val central = remember { CentralHistory.get(context) }
        val entries by central.entries.collectAsState()
        val pages = remember(entries, bookId) { entries.filter { it.t == CentralHistory.ZIM && it.a == CentralHistory.OPEN && it.i.startsWith("$bookId\n") } }
        val counts =
            remember(pages, today, now) {
                if (today) HistoryStats.countByHour(pages.map { it.at }, now) else HistoryStats.countByDay(pages.map { it.at }, now)
            }
        val total = counts.sum()
        Label(
            stringResource(if (today) R.string.history_graph_pages_today else R.string.history_graph_pages_label),
            pluralStringResource(R.plurals.history_graph_pages, total, total),
        )
        Bars(if (today) hourSlots(now) else daySlots(g), counts, height = 60) { pluralStringResource(R.plurals.history_graph_pages, it, it) }
        pages.maxByOrNull { it.at }?.let { Foot(stringResource(R.string.history_graph_last_page, it.n)) }
        Text(
            stringResource(R.string.history_graph_zim_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = FeederTokens.Space.sm),
        )
    }
}
