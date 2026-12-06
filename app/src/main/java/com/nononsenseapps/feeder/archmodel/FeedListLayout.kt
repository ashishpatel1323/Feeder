package com.nononsenseapps.feeder.archmodel

import androidx.annotation.StringRes
import com.nononsenseapps.feeder.R
import java.time.Duration
import java.time.Instant

/**
 * How the article list is laid out, picked in the View sheet. The same choices and stored names as
 * the web app's `layout` setting.
 *
 * - [LIST]: dense rows: unread dot, meta line, two-line title, quick Save and ⋮.
 * - [EXPANDED]: cards with the image, opening text and a Listen/Play button.
 * - [COLUMN]: the thumbnail list (today's look); list and reader side by side on wide screens.
 * - [CARD]: a grid of image cards.
 * - [MAGAZINE]: title and opening text with the image on the right.
 */
enum class FeedListLayout(
    @StringRes val stringId: Int,
) {
    LIST(R.string.layout_list),
    EXPANDED(R.string.layout_expanded),
    COLUMN(R.string.layout_column),
    CARD(R.string.layout_card),
    MAGAZINE(R.string.layout_magazine),
}

/** Column is the default, as on the web, so nothing changes until a layout is picked. */
val DEFAULT_FEED_LIST_LAYOUT = FeedListLayout.COLUMN

fun feedListLayoutFromString(value: String?): FeedListLayout = FeedListLayout.entries.firstOrNull { it.name.equals(value, ignoreCase = true) } ?: DEFAULT_FEED_LIST_LAYOUT

/** Width (dp) from which Column shows the list and the reader side by side. */
const val LIST_DETAIL_MIN_WIDTH_DP = 840

/** Column shows list and reader side by side only on wide screens; phones get the thumbnail list. */
fun showsListDetail(
    layout: FeedListLayout,
    widthDp: Int,
): Boolean = layout == FeedListLayout.COLUMN && widthDp >= LIST_DETAIL_MIN_WIDTH_DP

/** Card grid columns: two on phones, more as the screen gets wider (about 220 dp a card). */
fun cardColumns(widthDp: Int): Int = (widthDp / 220).coerceIn(2, 5)

/** "Mark as read older than…" choices, in days, as on the web. */
val OLDER_THAN_DAYS = listOf(1, 2, 3, 7, 14)

/** Articles published before this moment are older than [days] days. */
fun olderThanCutoff(
    days: Int,
    now: Instant = Instant.now(),
): Instant = now.minus(Duration.ofDays(days.toLong()))
