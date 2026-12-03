package com.nononsenseapps.feeder.ui.compose.utils

import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalView
import java.util.WeakHashMap

/**
 * Keeps the screen on while this is in composition (and [enabled]), released when it leaves.
 *
 * Several screens can ask at once (an article and its read-aloud player share one window), so the
 * requests are counted: the screen may turn off again only when the last one is gone.
 */
@Composable
fun KeepScreenOn(enabled: Boolean = true) {
    if (!enabled) return
    val view = LocalView.current
    DisposableEffect(view) {
        ScreenOnRequests.acquire(view)
        onDispose { ScreenOnRequests.release(view) }
    }
}

internal object ScreenOnRequests {
    private val counts = WeakHashMap<View, Int>()

    fun acquire(view: View) {
        val n = (counts[view] ?: 0) + 1
        counts[view] = n
        view.keepScreenOn = true
    }

    fun release(view: View) {
        val n = (counts[view] ?: 1) - 1
        if (n <= 0) {
            counts.remove(view)
            view.keepScreenOn = false
        } else {
            counts[view] = n
        }
    }
}
