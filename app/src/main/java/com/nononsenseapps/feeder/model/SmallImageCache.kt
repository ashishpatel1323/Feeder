package com.nononsenseapps.feeder.model

import android.graphics.Bitmap
import android.util.Log
import coil3.BitmapImage
import coil3.decode.DataSource
import coil3.intercept.Interceptor
import coil3.memory.MemoryCache
import coil3.request.ImageResult
import coil3.request.SuccessResult
import coil3.size.Dimension
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.roundToInt

/**
 * Keeps a small copy of each picture shown as a tile, icon or thumbnail, the size it is shown at.
 *
 * Feeds link full-size pictures: podcast art is often 3000 × 3000 px (1–2 MB), article pictures
 * 2000 px. Coil keeps the original file and shrinks it on every load, which reads and decodes
 * the whole file each time: 100–300 ms per picture on a phone, so a Home screen of tiles filled
 * in one by one after every start. The small copy (about 20–60 KB) decodes in a few ms.
 *
 * The first time a picture is shown it loads as before, and its small copy is written in the
 * background. Pictures bigger than [MAX_SIDE] (the article reader) are left alone.
 */
class SmallImageCache(
    private val dir: File,
) : Interceptor {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Files in [dir]: null until read once at start, so no request has to touch the disk to ask. */
    @Volatile
    private var names: MutableSet<String>? = null

    init {
        scope.launch {
            dir.mkdirs()
            prune()
            names = ConcurrentHashMap.newKeySet<String>().apply { addAll(dir.list().orEmpty().filter { it.endsWith(EXT) }) }
        }
    }

    override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
        val url = chain.request.data as? String ?: return chain.proceed()
        if (!url.startsWith("http")) return chain.proceed()
        val w = (chain.size.width as? Dimension.Pixels)?.px ?: return chain.proceed()
        val h = (chain.size.height as? Dimension.Pixels)?.px ?: return chain.proceed()
        val side = bucket(maxOf(w, h)) ?: return chain.proceed()
        val known = names ?: return chain.proceed()

        val name = fileName(url, side)
        if (name in known) {
            val small = File(dir, name)
            val result =
                chain
                    .withRequest(
                        chain.request
                            .newBuilder()
                            .data(small)
                            // Its own key: no file check on the main thread to make one
                            .memoryCacheKey(MemoryCache.Key("small:$name"))
                            .build(),
                    ).proceed()
            if (result is SuccessResult) return result
            // Gone (the system cleared caches): forget it and load the picture itself
            known.remove(name)
        }

        val result = chain.proceed()
        if (result is SuccessResult && result.dataSource != DataSource.MEMORY_CACHE) {
            val bitmap = (result.image as? BitmapImage)?.bitmap
            if (bitmap != null) scope.launch { save(bitmap, name, side, known) }
        }
        return result
    }

    private fun save(
        bitmap: Bitmap,
        name: String,
        side: Int,
        known: MutableSet<String>,
    ) {
        try {
            val soft = if (bitmap.config == Bitmap.Config.HARDWARE) bitmap.copy(Bitmap.Config.ARGB_8888, false) ?: return else bitmap
            // Big enough to fill a [side] square when cropped
            val scale = side.toFloat() / minOf(soft.width, soft.height)
            val small =
                if (scale < 1f) {
                    Bitmap.createScaledBitmap(soft, (soft.width * scale).roundToInt().coerceAtLeast(1), (soft.height * scale).roundToInt().coerceAtLeast(1), true)
                } else {
                    soft
                }
            val tmp = File(dir, "$name.tmp")
            tmp.outputStream().use { small.compress(Bitmap.CompressFormat.WEBP_LOSSY, QUALITY, it) }
            if (tmp.renameTo(File(dir, name))) known += name else tmp.delete()
            if (small !== soft) small.recycle()
            if (soft !== bitmap) soft.recycle()
        } catch (e: Exception) {
            Log.w(LOG_TAG, "Could not keep a small copy: ${e.message}")
        }
    }

    /** Drops the oldest copies when the folder grows past [MAX_BYTES]. */
    private fun prune() {
        val files = dir.listFiles().orEmpty()
        files.filter { it.name.endsWith(".tmp") }.forEach { it.delete() }
        var total = files.sumOf { it.length() }
        if (total <= MAX_BYTES) return
        for (f in files.filter { it.name.endsWith(EXT) }.sortedBy { it.lastModified() }) {
            if (total <= MAX_BYTES * 3 / 4) break
            total -= f.length()
            f.delete()
        }
    }

    companion object {
        private const val LOG_TAG = "FEEDER_IMAGE"
        private const val EXT = ".webp"
        private const val QUALITY = 82
        const val MAX_SIDE = 1024
        private const val MAX_BYTES = 80L * 1024 * 1024
        private val BUCKETS = intArrayOf(128, 256, 384, 512, 768, MAX_SIDE)

        /** The copy size for a picture shown [px] wide: one of a few steps, so near sizes share a copy. */
        internal fun bucket(px: Int): Int? = if (px <= 0) null else BUCKETS.firstOrNull { it >= px }

        internal fun fileName(
            url: String,
            side: Int,
        ): String {
            val hash =
                MessageDigest
                    .getInstance("SHA-1")
                    .digest(url.toByteArray())
                    .joinToString("") { "%02x".format(it) }
            return "${hash}_$side$EXT"
        }
    }
}
