package com.nononsenseapps.feeder.model

import coil3.intercept.Interceptor
import coil3.request.ErrorResult
import coil3.request.ImageResult
import coil3.size.Dimension

/**
 * Downloads tiles, icons and thumbnails at about the size they're shown (see [SmallerImageUrl])
 * instead of the full picture. If the smaller one fails, the picture itself is loaded.
 */
object SmallerImageUrlInterceptor : Interceptor {
    override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
        val url = chain.request.data as? String ?: return chain.proceed()
        val w = (chain.size.width as? Dimension.Pixels)?.px ?: return chain.proceed()
        val h = (chain.size.height as? Dimension.Pixels)?.px ?: return chain.proceed()
        val side = SmallImageCache.bucket(maxOf(w, h)) ?: return chain.proceed()
        // Twice the tile: a wide picture cropped to a square still has enough pixels
        val smaller = SmallerImageUrl.smaller(url, side * 2) ?: return chain.proceed()
        val result =
            chain
                .withRequest(
                    chain.request
                        .newBuilder()
                        .data(smaller)
                        .build(),
                ).proceed()
        return if (result is ErrorResult) chain.proceed() else result
    }
}
