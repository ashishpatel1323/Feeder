package com.nononsenseapps.feeder.util

import android.content.Context
import androidx.annotation.StringRes
import androidx.core.app.NotificationManagerCompat
import androidx.core.text.BidiFormatter
import java.util.Locale

interface ToastMaker {
    suspend fun makeToast(text: String)

    suspend fun makeToast(
        @StringRes resId: Int,
    )
}

val Context.notificationManager: NotificationManagerCompat
    get() = NotificationManagerCompat.from(this)

fun Context.unicodeWrap(text: String): String = BidiFormatter.getInstance(getLocale()).unicodeWrap(text)

fun Context.getLocale(): Locale = resources.configuration.locales[0]

const val DEEP_LINK_HOST = "feederapp.nononsenseapps.com"
const val DEEP_LINK_BASE_URI = "https://$DEEP_LINK_HOST"
