package com.nononsenseapps.feeder.model.playlists

import android.database.sqlite.SQLiteException
import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.db.room.PlaylistCandidate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.retryWhen
import kotlinx.coroutines.flow.shareIn

/**
 * Every article, episode and video as playlist candidates, read once and shared by everything
 * that needs them (Home, Playlists, search, the car and the play queue).
 *
 * With a big library the list is tens of thousands of rows. Each screen running its own copy of
 * the query held that many objects again and read the whole table again on every change, which
 * on a small-memory device (an e-ink reader) ended in Android closing the app for low memory.
 */
class PlaylistCandidates(
    dao: FeedItemDao,
    scope: CoroutineScope,
) {
    val all: Flow<List<PlaylistCandidate>> =
        dao
            .loadPlaylistCandidates()
            .retryOnCursorErrors()
            // Stays up for a few seconds after the last screen leaves, so switching tabs reuses it
            .shareIn(scope, SharingStarted.WhileSubscribed(stopTimeoutMillis = 5_000), replay = 1)

    suspend fun current(): List<PlaylistCandidate> = all.first()
}

/**
 * Reading a large result can fail when memory is short (the cursor window can't be allocated or
 * filled). Try again a few times instead of closing the app; a later change re-reads anyway.
 */
fun <T> Flow<T>.retryOnCursorErrors(
    attempts: Int = 3,
    backoffMs: Long = 1_000,
): Flow<T> =
    retryWhen { cause, attempt ->
        val cursorError =
            cause is SQLiteException ||
                (cause is IllegalStateException && cause.message.orEmpty().contains("CursorWindow"))
        if (cursorError && attempt < attempts) {
            delay(backoffMs * (attempt + 1))
            true
        } else {
            false
        }
    }
