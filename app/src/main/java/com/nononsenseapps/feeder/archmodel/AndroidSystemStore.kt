package com.nononsenseapps.feeder.archmodel

import android.app.Application
import com.nononsenseapps.feeder.util.disableHomeShortcuts
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.instance

/**
 * A store to serve as a wrapper between the repository and system services.
 *
 * Useful because otherwise repository needs to run instrumented tests.
 */
class AndroidSystemStore(
    override val di: DI,
) : DIAware {
    private val application: Application by instance()

    /** Deleted feeds: off the long-press menu, and their home screen icons grey out */
    fun removeDynamicShortcuts(feedIds: List<Long>) {
        application.disableHomeShortcuts(feedIds.map { it.toString() })
    }
}
