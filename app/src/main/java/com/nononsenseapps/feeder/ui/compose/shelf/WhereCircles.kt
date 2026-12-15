package com.nononsenseapps.feeder.ui.compose.shelf

import android.text.format.Formatter
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CloudUpload
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.dropbox.DropboxClient
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode

/**
 * Which part of a shelf shows: all of it, one part of the two circles (only here, in both, only in
 * Dropbox), one whole circle (everything on this device, everything in Dropbox), or what is only on
 * other devices. Same as the web app's WhereCircles.tsx.
 */
enum class Show(
    val parts: Set<Where>,
) {
    ALL(Where.entries.toSet()),
    HERE(setOf(Where.DEVICE)),
    BOTH(setOf(Where.BOTH)),
    CLOUD(setOf(Where.CLOUD)),
    DEVICE(setOf(Where.DEVICE, Where.BOTH)),
    DROPBOX(setOf(Where.BOTH, Where.CLOUD)),
    ELSEWHERE(setOf(Where.ELSEWHERE)),
    ;

    /** The filter in force on [places]: one with nothing left in it shows everything instead. */
    fun active(places: List<Where>): Show = if (places.any { it in parts }) this else ALL

    fun count(places: List<Where>): Int = places.count { it in parts }
}

private class WhereColors(
    val device: Color,
    val dropbox: Color,
    val both: Color,
    val deviceOn: Color,
    val dropboxOn: Color,
    val bothOn: Color,
    val deviceInk: Color,
    val dropboxInk: Color,
    val onInk: Color,
    val warn: Color,
    val warnInk: Color,
)

private val LightWhere =
    WhereColors(
        Color(0xFFC9EFD8),
        Color(0xFFCFE0FC),
        Color(0xFF8FC9C6),
        Color(0xFF2A8A59),
        Color(0xFF356FD2),
        Color(0xFF1F716F),
        Color(0xFF0F4A2C),
        Color(0xFF1C4584),
        Color.White,
        Color(0xFFFFF3DC),
        Color(0xFF5C3D00),
    )
private val DarkWhere =
    WhereColors(
        Color(0xFF1F4A33),
        Color(0xFF22395F),
        Color(0xFF2B6466),
        Color(0xFF7FDBA8),
        Color(0xFFA3C4FA),
        Color(0xFF8FDCD9),
        Color(0xFFB9EFCF),
        Color(0xFFC5D9FB),
        Color(0xFF0D1411),
        Color(0xFF3A2D10),
        Color(0xFFFFDF9E),
    )
private val PaperWhere =
    WhereColors(Color.White, Color.White, Color(0xFFD9D9D9), Color.Black, Color.Black, Color.Black, Color.Black, Color.Black, Color.White, Color.White, Color.Black)

/** Each circle's part outside the other one, of the whole width */
private const val SIDE = 0.345f

/**
 * Where the books are, as two overlapping circles that are also the filter: this device and Dropbox
 * share some books, so all three parts always show, 0 included. Tap a part to see just that part, a
 * circle's total for all of that circle, and either again for everything. What only other devices
 * have is in neither circle, so it stands beside (or under) them.
 */
@Composable
fun WhereCircles(
    items: List<ShelfItem>,
    prefs: ShelfPrefs,
    modifier: Modifier = Modifier,
) {
    val places = items.map { it.where }
    val show = prefs.show.active(places)
    val paper = LocalPaperMode.current
    val colors =
        when {
            paper -> PaperWhere
            MaterialTheme.colorScheme.background.luminance() < 0.5f -> DarkWhere
            else -> LightWhere
        }
    val pick: (Show) -> Unit = { prefs.updateShow(if (show == it) Show.ALL else it) }
    val away = Show.ELSEWHERE.count(places)
    BoxWithConstraints(modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp)) {
        val wide = maxWidth >= 600.dp
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (wide) {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Circles(places, show, colors, paper, 116.dp, pick, Modifier.weight(1f, fill = false).widthIn(max = 560.dp))
                    if (away > 0) OtherDevices(away, show == Show.ELSEWHERE, { pick(Show.ELSEWHERE) }, Modifier.padding(bottom = 30.dp))
                }
            } else {
                Circles(places, show, colors, paper, 92.dp, pick)
                if (away > 0) OtherDevices(away, show == Show.ELSEWHERE, { pick(Show.ELSEWHERE) })
            }
            Tip(items, show, colors, paper)
        }
    }
}

@Composable
private fun Circles(
    places: List<Where>,
    show: Show,
    colors: WhereColors,
    paper: Boolean,
    height: Dp,
    pick: (Show) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Total(R.string.where_on_device, Show.DEVICE.count(places), colors.deviceInk, show == Show.DEVICE) { pick(Show.DEVICE) }
            Total(R.string.in_dropbox, Show.DROPBOX.count(places), colors.dropboxInk, show == Show.DROPBOX) { pick(Show.DROPBOX) }
        }
        BoxWithConstraints(Modifier.fillMaxWidth().height(height)) {
            val w = maxWidth
            val line = if (paper) Modifier.border(2.dp, Color.Black, CircleShape) else Modifier

            @Composable
            fun set(
                x: Float,
                width: Float,
                color: Color,
            ) = Box(
                Modifier
                    .offset(x = w * x)
                    .width(w * width)
                    .fillMaxHeight()
                    .background(color, CircleShape)
                    .then(line),
            )
            set(0f, 1f - SIDE, if (show == Show.HERE || show == Show.DEVICE) colors.deviceOn else colors.device)
            set(SIDE, 1f - SIDE, if (show == Show.CLOUD || show == Show.DROPBOX) colors.dropboxOn else colors.dropbox)
            set(SIDE, 1f - 2 * SIDE, if (show == Show.BOTH || show == Show.DEVICE || show == Show.DROPBOX) colors.bothOn else colors.both)
            Row(Modifier.fillMaxWidth()) {
                val ink = MaterialTheme.colorScheme.onSurface
                listOf(Triple(Show.HERE, R.string.where_only_here, SIDE), Triple(Show.BOTH, R.string.where_both, 1f - 2 * SIDE), Triple(Show.CLOUD, R.string.where_only_dropbox, SIDE)).forEach { (part, label, weight) ->
                    val lit = show != Show.ALL && show != Show.ELSEWHERE && show.parts.containsAll(part.parts)
                    Part(part.count(places), label, if (lit) colors.onInk else ink, show == part, weight) { pick(part) }
                }
            }
        }
    }
}

@Composable
private fun Total(
    label: Int,
    count: Int,
    color: Color,
    on: Boolean,
    onClick: () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        modifier =
            Modifier
                .clip(CircleShape)
                .clickable(enabled = count > 0, role = Role.Button, onClick = onClick)
                .semantics { selected = on }
                .heightIn(min = 44.dp)
                .padding(horizontal = 8.dp),
    ) {
        Text(stringResource(label), style = MaterialTheme.typography.labelLarge, color = color, maxLines = 1)
        Text(count.toString(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = color)
    }
}

@Composable
private fun RowScope.Part(
    count: Int,
    label: Int,
    color: Color,
    on: Boolean,
    weight: Float,
    onClick: () -> Unit,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier =
            Modifier
                .weight(weight)
                .fillMaxHeight()
                .clip(CircleShape)
                .clickable(enabled = count > 0, role = Role.Button, onClick = onClick)
                .semantics(mergeDescendants = true) { selected = on }
                .padding(horizontal = 4.dp),
    ) {
        Text(count.toString(), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = if (count == 0) color.copy(alpha = 0.55f) else color)
        Text(stringResource(label), style = MaterialTheme.typography.labelMedium, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun OtherDevices(
    count: Int,
    on: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier =
            modifier
                .clip(RoundedCornerShape(12.dp))
                .background(if (on) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent)
                .clickable(role = Role.Button, onClick = onClick)
                .semantics(mergeDescendants = true) { selected = on }
                .heightIn(min = 44.dp)
                .padding(horizontal = 10.dp),
    ) {
        Icon(Icons.Outlined.Devices, null, Modifier.size(20.dp))
        Text(count.toString(), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        Text(stringResource(R.string.where_only_others), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** What can be done about it: upload what is only here, or download what is only in Dropbox. */
@Composable
private fun Tip(
    items: List<ShelfItem>,
    show: Show,
    colors: WhereColors,
    paper: Boolean,
) {
    val context = LocalContext.current

    fun can(
        kind: ShelfAction.Kind,
        where: Where,
    ) = items.filter { it.where == where && it.busy == null && it.actions.any { a -> a.kind == kind } }

    fun run(
        kind: ShelfAction.Kind,
        list: List<ShelfItem>,
    ) = list.forEach { i -> i.actions.first { it.kind == kind }.run() }

    fun size(list: List<ShelfItem>) = Formatter.formatShortFileSize(context, list.sumOf { it.size })
    val downloads = if (show == Show.CLOUD) can(ShelfAction.Kind.DOWNLOAD, Where.CLOUD) else emptyList()
    val uploads = if (show == Show.ALL || show == Show.HERE || show == Show.DEVICE) can(ShelfAction.Kind.UPLOAD, Where.DEVICE) else emptyList()
    val uploading = items.count { it.where == Where.DEVICE && it.busy != null }
    val neutral = MaterialTheme.colorScheme.surfaceContainerHigh to MaterialTheme.colorScheme.onSurface
    when {
        downloads.isNotEmpty() ->
            TipRow(
                Icons.Outlined.Cloud,
                stringResource(R.string.where_n_only_dropbox, downloads.size),
                stringResource(R.string.where_to_download, size(downloads)),
                neutral,
                paper,
                stringResource(if (downloads.size > 1) R.string.where_download_all else R.string.where_download),
            ) { run(ShelfAction.Kind.DOWNLOAD, downloads) }
        uploads.isNotEmpty() ->
            TipRow(
                Icons.Outlined.CloudOff,
                stringResource(R.string.where_n_not_in_dropbox, uploads.size),
                stringResource(R.string.where_only_this_device, size(uploads)),
                colors.warn to colors.warnInk,
                paper,
                stringResource(if (uploads.size > 1) R.string.where_upload_all else R.string.where_upload),
            ) {
                // Signed out, each upload only says how to sign in: once is enough
                val signedIn = DropboxClient.get(context).link.value != null
                run(ShelfAction.Kind.UPLOAD, if (signedIn) uploads else uploads.take(1))
            }
        uploading > 0 ->
            TipRow(Icons.Outlined.CloudUpload, pluralStringResource(R.plurals.where_uploading, uploading, uploading), stringResource(R.string.where_uploading_hint), neutral, paper)
    }
}

@Composable
private fun TipRow(
    icon: ImageVector,
    title: String,
    text: String,
    colors: Pair<Color, Color>,
    paper: Boolean,
    button: String? = null,
    onClick: () -> Unit = {},
) {
    Surface(
        color = colors.first,
        contentColor = colors.second,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.widthIn(max = 560.dp).fillMaxWidth().then(if (paper) Modifier.border(1.dp, Color.Black, RoundedCornerShape(16.dp)) else Modifier),
    ) {
        Row(Modifier.padding(start = 14.dp, end = 10.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                Text(text, style = MaterialTheme.typography.bodySmall)
            }
            button?.let { FilledTonalButton(onClick = onClick) { Text(it) } }
        }
    }
}
