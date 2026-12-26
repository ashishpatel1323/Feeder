package com.nononsenseapps.feeder.util

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Shader
import android.graphics.Typeface
import android.util.Log
import android.widget.Toast
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddToHomeScreen
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.net.toUri
import coil3.imageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Repository
import org.kodein.di.DIAware
import org.kodein.di.instance
import com.nononsenseapps.feeder.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.max

/**
 * A home screen shortcut to one thing in Feeder: a feed, folder, YouTube channel, ebook,
 * audiobook, ZIM archive, Player file or playlist. Tapping it opens [path] (a deep link under
 * [DEEP_LINK_BASE_URI]). The same shortcut is pinned from the thing's ⋮ menu ([pinHomeShortcut])
 * and listed under "recently opened" on the Feeder icon's long-press menu ([pushRecentShortcut]).
 */
data class HomeShortcut(
    /** Stable per thing: feeds keep their bare id, as the older feed shortcuts did */
    val id: String,
    val label: String,
    val kind: Kind,
    /** e.g. "ebook?book=abc", without the base */
    val path: String,
    /** A picture to load (favicon, channel avatar, thumbnail) when [picture] is null */
    val imageUrl: String? = null,
    /** A picture already in memory (a book cover) */
    val picture: Bitmap? = null,
    /** A site icon or favicon: drawn small in the middle instead of filling the icon */
    val small: Boolean = false,
) {
    enum class Kind(
        val noun: String,
    ) {
        FEED("Feed"),
        FOLDER("Folder"),
        CHANNEL("YouTube channel"),
        EBOOK("Ebook"),
        AUDIOBOOK("Audiobook"),
        ZIM("ZIM"),
        MEDIA("Player"),
        PLAYLIST("Playlist"),
    }

    companion object {
        /** Its favicon is looked up when the icon is drawn */
        fun feed(
            id: Long,
            title: String,
        ) = HomeShortcut("$id", title, Kind.FEED, "feed?id=$id", small = true)

        fun folder(tag: String) = HomeShortcut("folder:$tag", tag, Kind.FOLDER, "feed?id=$ID_UNSET_TEXT&tag=${enc(tag)}")

        fun channel(
            channelId: String,
            title: String,
            avatar: String?,
        ) = HomeShortcut("yt:$channelId", title, Kind.CHANNEL, "youtube/channel?id=${enc(channelId)}", avatar)

        fun ebook(
            book: String,
            title: String,
            cover: Bitmap?,
        ) = HomeShortcut("ebook:$book", title, Kind.EBOOK, "ebook?book=${enc(book)}", picture = cover)

        fun audiobook(
            book: String,
            title: String,
            cover: Bitmap?,
        ) = HomeShortcut("audiobook:$book", title, Kind.AUDIOBOOK, "audiobook?book=${enc(book)}", picture = cover)

        fun zim(
            book: String,
            title: String,
            cover: Bitmap?,
            small: Boolean,
        ) = HomeShortcut("zim:$book", title, Kind.ZIM, "zim?book=${enc(book)}&path=", picture = cover, small = small)

        fun media(
            id: String,
            title: String,
            thumb: String?,
        ) = HomeShortcut("media:$id", title, Kind.MEDIA, "player?id=${enc(id)}", thumb)

        fun playlist(
            id: String,
            name: String,
        ) = HomeShortcut("playlist:$id", name, Kind.PLAYLIST, "playlists?open=${enc(id)}")

        private const val ID_UNSET_TEXT = "0"

        private fun enc(s: String) = android.net.Uri.encode(s)
    }
}

/** How many "recently opened" rows the Feeder icon's long-press menu keeps */
private const val RECENT_COUNT = 4
private const val TAG = "FeederHomeShortcut"

/** "Add to Home screen" for a ⋮ menu: Android then asks with its own sheet. */
@Composable
fun AddToHomeScreenMenuItem(
    shortcut: () -> HomeShortcut?,
    onDismissMenu: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    DropdownMenuItem(
        text = { Text(stringResource(R.string.add_to_home_screen)) },
        leadingIcon = { Icon(Icons.Outlined.AddToHomeScreen, contentDescription = null) },
        onClick = {
            onDismissMenu()
            val s = shortcut() ?: return@DropdownMenuItem
            scope.launch { context.pinHomeShortcut(s) }
        },
    )
}

suspend fun Context.pinHomeShortcut(s: HomeShortcut) {
    if (!ShortcutManagerCompat.isRequestPinShortcutSupported(this)) {
        Toast.makeText(this, R.string.add_to_home_screen_unsupported, Toast.LENGTH_LONG).show()
        return
    }
    try {
        val info = buildShortcut(s)
        val pinned = ShortcutManagerCompat.getShortcuts(this, ShortcutManagerCompat.FLAG_MATCH_PINNED).any { it.id == s.id }
        if (pinned) {
            // A second copy would be clutter: refresh the one there (picture, name, re-enabled)
            ShortcutManagerCompat.enableShortcuts(this, listOf(info))
            ShortcutManagerCompat.updateShortcuts(this, listOf(info))
            Toast.makeText(this, R.string.add_to_home_screen_already, Toast.LENGTH_SHORT).show()
            return
        }
        ShortcutManagerCompat.requestPinShortcut(this, info, null)
    } catch (e: Throwable) {
        Log.w(TAG, "Pin failed", e)
        Toast.makeText(this, R.string.add_to_home_screen_unsupported, Toast.LENGTH_LONG).show()
    }
}

/** Puts [s] first in the long-press menu's "recently opened" rows, dropping the oldest. */
suspend fun Context.pushRecentShortcut(s: HomeShortcut) {
    try {
        val info = buildShortcut(s)
        ShortcutManagerCompat.pushDynamicShortcut(this, info)
        val dynamic = ShortcutManagerCompat.getDynamicShortcuts(this).sortedBy { it.rank }
        if (dynamic.size > RECENT_COUNT) {
            ShortcutManagerCompat.removeDynamicShortcuts(this, dynamic.drop(RECENT_COUNT).map { it.id })
        }
        ShortcutManagerCompat.reportShortcutUsed(this, s.id)
    } catch (e: Throwable) {
        Log.d(TAG, "Recent failed: ${e.message}")
    }
}

private val recentScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

/** [pushRecentShortcut] that outlives the screen it was opened from */
fun Context.noteOpened(s: HomeShortcut) {
    val app = applicationContext
    recentScope.launch { app.pushRecentShortcut(s) }
}

/** The thing is gone: its home screen icons grey out with a note instead of opening nothing. */
fun Context.disableHomeShortcuts(ids: List<String>) {
    if (ids.isEmpty()) return
    try {
        ShortcutManagerCompat.removeDynamicShortcuts(this, ids)
        ShortcutManagerCompat.disableShortcuts(this, ids, getString(R.string.shortcut_gone))
    } catch (e: Throwable) {
        Log.d(TAG, "Disable failed: ${e.message}")
    }
}

private suspend fun Context.buildShortcut(s: HomeShortcut): ShortcutInfoCompat {
    val imageUrl = s.imageUrl ?: if (s.kind == HomeShortcut.Kind.FEED) feedImageUrl(s.id) else null
    val picture = s.picture ?: imageUrl?.let { loadPicture(it) }
    val icon = withContext(Dispatchers.Default) { drawIcon(s, picture) }
    val intent =
        Intent(Intent.ACTION_VIEW, "$DEEP_LINK_BASE_URI/${s.path}".toUri(), this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val label = s.label.ifBlank { s.kind.noun }
    return ShortcutInfoCompat
        .Builder(this, s.id)
        .setShortLabel(label.take(25))
        .setLongLabel(label.take(60))
        .setIcon(IconCompat.createWithAdaptiveBitmap(icon))
        .setIntent(intent)
        .setDisabledMessage(getString(R.string.shortcut_gone))
        .setRank(0)
        .build()
}

/** A feed's favicon, from the database, so callers need only its id */
private suspend fun Context.feedImageUrl(id: String): String? =
    try {
        val di = (applicationContext as DIAware).di
        val repository: Repository by di.instance()
        id.toLongOrNull()?.let { repository.getFeed(it)?.imageUrl?.toString() }
    } catch (e: Throwable) {
        null
    }

private suspend fun Context.loadPicture(url: String): Bitmap? =
    try {
        val request =
            ImageRequest
                .Builder(this)
                .data(url)
                .size(ICON_PX, ICON_PX)
                .allowHardware(false)
                .build()
        (imageLoader.execute(request) as? SuccessResult)?.image?.toBitmap()
    } catch (e: Throwable) {
        null
    }

/** An adaptive icon is 108 dp with a 72 dp circle showing: this is that at 4×. */
private const val ICON_PX = 432

/**
 * The picture fills the icon (covers, avatars) or sits small in the middle on a light ground
 * (favicons, site icons); no picture is a letter on a colour. No type badge: launchers already
 * put Feeder's own icon on every shortcut, and two badges were clutter.
 */
internal fun drawIcon(
    s: HomeShortcut,
    picture: Bitmap?,
): Bitmap {
    val size = ICON_PX
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val c = size / 2f
    // Radius of the part every launcher mask shows
    val visible = size * 72f / 108f / 2f
    val smallPicture = picture != null && (s.small || max(picture.width, picture.height) < 96)
    when {
        picture != null && !smallPicture -> {
            // Centre-crop to a square just bigger than the part that shows, so a launcher's
            // circle doesn't cut off the middle of an avatar or a cover's title
            canvas.drawColor(0xff1c201d.toInt())
            val side = visible * 2.2f
            val scale = side / minOf(picture.width, picture.height)
            val m =
                Matrix().apply {
                    setScale(scale, scale)
                    postTranslate(c - picture.width * scale / 2f, c - picture.height * scale / 2f)
                }
            paint.shader = BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(m) }
            canvas.drawRect(c - side / 2, c - side / 2, c + side / 2, c + side / 2, paint)
            paint.shader = null
        }
        picture != null -> {
            canvas.drawColor(0xfffffdf6.toInt())
            val side = visible * 1.05f
            val scale = side / max(picture.width, picture.height)
            val w = picture.width * scale
            val h = picture.height * scale
            canvas.drawBitmap(picture, null, android.graphics.RectF(c - w / 2, c - h / 2, c + w / 2, c + h / 2), paint)
        }
        else -> {
            canvas.drawColor(letterColor(s.id))
            paint.color = Color.WHITE
            paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            paint.textAlign = Paint.Align.CENTER
            paint.textSize = visible * 0.95f
            val letter = s.label.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "F"
            val bounds = Rect()
            paint.getTextBounds(letter, 0, 1, bounds)
            canvas.drawText(letter, c, c + bounds.height() / 2f, paint)
        }
    }
    return out
}

private fun letterColor(key: String): Int {
    val colors = intArrayOf(0xffc62828.toInt(), 0xffad1457.toInt(), 0xff6a1b9a.toInt(), 0xff283593.toInt(), 0xff1565c0.toInt(), 0xff00838f.toInt(), 0xff2e7d32.toInt(), 0xffef6c00.toInt())
    return colors[abs(key.hashCode()) % colors.size]
}
