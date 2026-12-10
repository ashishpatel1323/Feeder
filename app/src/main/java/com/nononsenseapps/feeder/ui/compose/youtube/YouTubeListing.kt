package com.nononsenseapps.feeder.ui.compose.youtube

import androidx.compose.runtime.Immutable

/** Videos and Shorts, regular videos only, or Shorts only (the Type filter). */
enum class VideoKind { ALL, VIDEOS, SHORTS }

/** The Status filter. Watched = marked watched or played to the end; in progress = started, not finished. */
enum class WatchStatus { ALL, UNWATCHED, IN_PROGRESS, WATCHED }

fun VideoRow.watchStatus(): WatchStatus =
    when {
        item.readTime != null || progress >= 1f -> WatchStatus.WATCHED
        progress > 0f -> WatchStatus.IN_PROGRESS
        else -> WatchStatus.UNWATCHED
    }

/**
 * The list for the filter choices, as on the web (lib/youtubeTab.ts `listing`), with the count each
 * choice would show while the other two filters stay as they are.
 */
@Immutable
data class VideoListing(
    val videos: List<VideoRow> = emptyList(),
    val shorts: List<VideoRow> = emptyList(),
    val kindCounts: Map<VideoKind, Int> = emptyMap(),
    val statusCounts: Map<WatchStatus, Int> = emptyMap(),
    /** Per folder, and "" for All folders. */
    val folderCounts: Map<String, Int> = emptyMap(),
)

fun videoListing(
    all: List<VideoRow>,
    folders: Collection<String>,
    status: WatchStatus,
    kind: VideoKind,
): VideoListing {
    val inFolders = folders.toSet().takeIf { it.isNotEmpty() }
    val kinds = mutableMapOf<VideoKind, Int>()
    val statuses = mutableMapOf<WatchStatus, Int>()
    val folderCounts = mutableMapOf<String, Int>()
    val videos = mutableListOf<VideoRow>()
    val shorts = mutableListOf<VideoRow>()
    for (r in all) {
        val st = r.watchStatus()
        val fo = inFolders == null || r.folder in inFolders
        val so = status == WatchStatus.ALL || st == status
        val ko = kind == VideoKind.ALL || (kind == VideoKind.SHORTS) == r.isShort
        if (fo && so) {
            kinds.merge(VideoKind.ALL, 1, Int::plus)
            kinds.merge(if (r.isShort) VideoKind.SHORTS else VideoKind.VIDEOS, 1, Int::plus)
        }
        if (fo && ko) {
            statuses.merge(WatchStatus.ALL, 1, Int::plus)
            statuses.merge(st, 1, Int::plus)
        }
        if (so && ko) {
            folderCounts.merge("", 1, Int::plus)
            if (r.folder.isNotBlank()) folderCounts.merge(r.folder, 1, Int::plus)
        }
        if (fo && so && ko) (if (r.isShort) shorts else videos).add(r)
    }
    return VideoListing(videos, shorts, kinds, statuses, folderCounts)
}
