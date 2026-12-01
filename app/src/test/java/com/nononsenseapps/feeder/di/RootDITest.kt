package com.nononsenseapps.feeder.di

import android.app.Application
import io.mockk.mockk
import org.junit.Test
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.bind
import org.kodein.di.instance
import org.kodein.di.singleton
import kotlin.test.assertFailsWith
import kotlin.test.assertSame

class RootDITest {
    /** Like Repository: keeps its DI and later looks itself up through it (schedulePeriodicRssSync). */
    private class KeepsDI(
        override val di: DI,
    ) : DIAware {
        fun lookUpSelf(): KeepsDI {
            val self: KeepsDI by di.instance()
            return self
        }
    }


    @Test
    fun bindingDiFailsWhenCreatedFromAContextFreeLookup() {
        // What crashed the app: Repository first created by a widget / image load, not a screen
        val di = DI { bind<KeepsDI>() with singleton { KeepsDI(di) } }
        val kept: KeepsDI by di.instance()
        assertFailsWith<DI.DependencyLoopException> { kept.lookUpSelf() }
    }

    @Test
    fun rootDiLooksItselfUpFine() {
        lateinit var root: DI
        val app = mockk<Application>(moreInterfaces = arrayOf(DIAware::class))
        io.mockk.every { (app as DIAware).di } answers { root }
        root =
            DI {
                bind<Application>() with singleton { app }
                bind<KeepsDI>() with singleton { KeepsDI(rootDI) }
            }
        val kept: KeepsDI by root.instance()
        assertSame(kept, kept.lookUpSelf())
    }
}
