package com.nononsenseapps.feeder.model.playlists

import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.db.room.PlaylistCandidate
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

@OptIn(ExperimentalCoroutinesApi::class)
class PlaylistCandidatesTest {
    private fun candidate(id: Long) =
        PlaylistCandidate(
            id = id,
            title = "Item $id",
            link = null,
            enclosureLink = null,
            enclosureType = null,
            enclosureDuration = null,
            read = false,
            bookmarked = false,
            offline = false,
            sortTime = id,
            wordCount = 0,
            wordCountFull = 0,
            image = null,
            feedId = 1,
            feedUrl = "https://example.com/feed",
            feedTag = "",
            feedTitle = "Feed",
            feedImage = null,
            fullTextByDefault = false,
        )

    @Test
    fun everyScreenSharesOneReadOfTheTable() =
        runTest {
            val dao = mockk<FeedItemDao>()
            every { dao.loadPlaylistCandidates() } returns flowOf(listOf(candidate(1), candidate(2)))
            val shared = PlaylistCandidates(dao, backgroundScope)

            // Home, Playlists, search and the car all read it at once
            val reads = List(4) { backgroundScope.launch { shared.all.first() } }
            advanceUntilIdle()
            reads.forEach { it.join() }

            assertEquals(listOf(1L, 2L), shared.current().map { it.id })
            verify(exactly = 1) { dao.loadPlaylistCandidates() }
        }

    @Test
    fun aCursorWindowErrorIsReadAgainInsteadOfClosingTheApp() =
        runTest {
            var tries = 0
            val source =
                flow {
                    tries++
                    if (tries == 1) {
                        throw IllegalStateException("Couldn't read row 891, col 0 from CursorWindow.")
                    }
                    emit(listOf(1L, 2L))
                }
            assertEquals(listOf(listOf(1L, 2L)), source.retryOnCursorErrors().toList())
            assertEquals(2, tries)
        }

    @Test
    fun otherErrorsAreNotHidden() =
        runTest {
            val source = flow<Int> { throw IllegalStateException("something else") }
            assertFailsWith<IllegalStateException> { source.retryOnCursorErrors().toList() }
        }

    @Test
    fun aCursorErrorThatKeepsHappeningStillSurfaces() =
        runTest {
            var tries = 0
            val source =
                flow<Int> {
                    tries++
                    throw IllegalStateException("Couldn't read row 0, col 0 from CursorWindow.")
                }
            assertFailsWith<IllegalStateException> { source.retryOnCursorErrors(attempts = 3).toList() }
            assertEquals(4, tries)
        }
}
