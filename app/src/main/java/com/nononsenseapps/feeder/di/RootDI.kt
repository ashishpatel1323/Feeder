package com.nononsenseapps.feeder.di

import android.app.Application
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.bindings.NoArgBindingDI
import org.kodein.di.instance

/**
 * The application's own DI, for singletons that keep a DI and look things up with it later.
 *
 * The `di` inside a `singleton { }` remembers which lookup created it (the binding chain). An
 * object that stores it and later looks up something already in that chain fails with
 * "Dependency recursion", even though the object exists by then. Whether it happens depends on
 * who asked first: from a screen it is fine, but when a widget, image load or background start
 * created Repository first, opening the app crashed in Repository.ensurePeriodicSyncConfigured.
 */
val NoArgBindingDI<Any>.rootDI: DI
    get() = (instance<Application>() as? DIAware)?.di ?: di
