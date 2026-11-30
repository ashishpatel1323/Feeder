package com.nononsenseapps.feeder

import com.nononsenseapps.feeder.crashlog.CrashLog
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class ApplicationCoroutineScope : CoroutineScope {
    // An error in background work goes in the crash log (Settings > Crash log) instead of closing
    // the app, which would also stop whatever is playing
    override val coroutineContext =
        Dispatchers.Default + SupervisorJob() +
            CoroutineExceptionHandler { _, e -> CrashLog.recordCaught(e, "app scope") }
}
