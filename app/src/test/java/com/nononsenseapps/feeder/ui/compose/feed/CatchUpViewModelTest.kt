package com.nononsenseapps.feeder.ui.compose.feed

import android.app.Application
import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.TTSStateHolder
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withContext
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.kodein.di.DI
import org.kodein.di.bind
import org.kodein.di.singleton
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.fail

@OptIn(ExperimentalCoroutinesApi::class)
class CatchUpViewModelTest {
    private lateinit var viewModel: CatchUpViewModel

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        viewModel =
            CatchUpViewModel(
                DI {
                    bind<Application>() with singleton { mockk(relaxed = true) }
                    bind<Repository>() with singleton { mockk(relaxed = true) }
                    bind<TTSStateHolder>() with singleton { mockk(relaxed = true) }
                    bind<PodcastPlayerStateHolder>() with singleton { mockk(relaxed = true) }
                    bind<ApplicationCoroutineScope>() with singleton { ApplicationCoroutineScope() }
                },
            )
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun unread(id: Long): FeedListItem =
        mockk {
            every { this@mockk.id } returns id
            every { unread } returns true
            every { primarySortTime } returns Instant.ofEpochSecond(id)
        }

    private fun shown() = viewModel.session.value?.state?.pending

    @Test
    fun listThatLoadsAfterLeavingIsNotOpened() {
        val slow = CompletableDeferred<List<FeedListItem>>()
        // As a query that can't be interrupted
        viewModel.start("first", { withContext(NonCancellable) { slow.await() } }) { fail("not empty") }
        viewModel.close()
        slow.complete(listOf(unread(1)))
        assertNull(viewModel.session.value)

        viewModel.start("second", { listOf(unread(2)) }) { fail("not empty") }
        assertEquals(listOf(2L), shown())
    }

    @Test
    fun slowListDoesNotReplaceTheOneOpenedAfterIt() {
        val slow = CompletableDeferred<List<FeedListItem>>()
        viewModel.start("first", { withContext(NonCancellable) { slow.await() } }) { fail("not empty") }
        viewModel.close()
        viewModel.start("second", { listOf(unread(2)) }) { fail("not empty") }
        slow.complete(listOf(unread(1)))
        assertEquals(listOf(2L), shown())
    }

    @Test
    fun newOpeningLoadsItsOwnListEvenIfTheLastWasNotClosed() {
        viewModel.start("first", { listOf(unread(1)) }) { fail("not empty") }
        viewModel.start("second", { listOf(unread(2)) }) { fail("not empty") }
        assertEquals(listOf(2L), shown())
    }

    @Test
    fun stackIsKeptWhenTheScreenIsRotated() {
        viewModel.start("first", { listOf(unread(1)) }) { fail("not empty") }
        val before = assertNotNull(viewModel.session.value)
        viewModel.start("first", { fail("must not load again") }) { fail("not empty") }
        assertSame(before, viewModel.session.value)
    }

    @Test
    fun nothingUnreadIsReportedOnce() {
        var empty = 0
        viewModel.start("first", { emptyList() }) { empty++ }
        assertEquals(1, empty)
        assertNull(viewModel.session.value)
    }
}
