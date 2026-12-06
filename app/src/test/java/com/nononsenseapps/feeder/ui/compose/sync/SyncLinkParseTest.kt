package com.nononsenseapps.feeder.ui.compose.sync

import org.junit.Assert.assertEquals
import org.junit.Test

class SyncLinkParseTest {
    private val code = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"
    private val key = "w0ckWT6HNqdfiOrssWJDdA==:5LsDVJvkuTXB2CdTeIDg0GccizxVwiGFFT8gxR5v4iE="

    @Test
    fun readsTheWebAppQrCodeLink() {
        // The web/Mac app encodes the key with encodeURIComponent (sync2.ts addDeviceLink)
        val link =
            "https://feederapp.nononsenseapps.com/sync/join?sync_code=$code&key=" +
                "w0ckWT6HNqdfiOrssWJDdA%3D%3D%3A5LsDVJvkuTXB2CdTeIDg0GccizxVwiGFFT8gxR5v4iE%3D"
        assertEquals(code, link.syncCodeQueryParam)
        assertEquals(key, link.secretKeyQueryParam)
    }

    @Test
    fun readsAnUnencodedLink() {
        val link = "https://feederapp.nononsenseapps.com/sync/join?sync_code=$code&key=$key"
        assertEquals(code, link.syncCodeQueryParam)
        assertEquals(key, link.secretKeyQueryParam)
    }
}
