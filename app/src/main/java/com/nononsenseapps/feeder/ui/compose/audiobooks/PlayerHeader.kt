package com.nononsenseapps.feeder.ui.compose.audiobooks

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.imageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens

/**
 * The top of a player (prototype A): the cover beside the title, who made it, "Chapter 3 of 39"
 * and the chapter's name. The audiobook player and the podcast Now playing sheet both use it.
 */
@Composable
internal fun PlayerHeader(
    cover: ImageBitmap?,
    title: String,
    subtitle: String,
    chapterNo: String,
    chapterName: String?,
    modifier: Modifier = Modifier,
) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = modifier.fillMaxWidth()) {
        Cover(cover, title, Modifier.size(120.dp))
        Column(Modifier.weight(1f).padding(start = FeederTokens.Space.lg)) {
            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotBlank()) {
                Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (chapterNo.isNotEmpty()) {
                Text(chapterNo, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = FeederTokens.Space.sm))
            }
            if (!chapterName.isNullOrBlank()) Text(chapterName, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A picture from the web (an episode's or its feed's) as a bitmap, for [Cover] and the share picture; null until it loads or when there is none. */
@Composable
internal fun rememberWebCover(vararg urls: String?): ImageBitmap? {
    val context = LocalContext.current
    val list = urls.filterNotNull().filter { it.isNotBlank() }
    val bitmap by produceState<ImageBitmap?>(null, list) {
        value = list.firstNotNullOfOrNull { loadWebCover(context, it) }
    }
    return bitmap
}

private suspend fun loadWebCover(
    context: Context,
    url: String,
): ImageBitmap? =
    try {
        val request =
            ImageRequest
                .Builder(context)
                .data(url)
                .size(720)
                // Software, so the share picture can draw it on a canvas
                .allowHardware(false)
                .build()
        (context.imageLoader.execute(request) as? SuccessResult)?.image?.toBitmap()?.asImageBitmap()
    } catch (e: Exception) {
        null
    }
