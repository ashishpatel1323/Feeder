package com.nononsenseapps.feeder.ui.compose.home

import android.content.Context
import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.filled.Headphones
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.Public
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.db.room.PlaylistCandidate
import com.nononsenseapps.feeder.model.audiobooks.AudioPositions
import com.nononsenseapps.feeder.model.audiobooks.AudiobookLibrary
import com.nononsenseapps.feeder.model.audiobooks.AudiobookPlayer
import com.nononsenseapps.feeder.model.audiobooks.AudiobookRules
import com.nononsenseapps.feeder.model.briefs.Brief
import com.nononsenseapps.feeder.model.ebooks.BookPositions
import com.nononsenseapps.feeder.model.ebooks.EbookLibrary
import com.nononsenseapps.feeder.model.history.CentralHistory
import com.nononsenseapps.feeder.model.history.ItemHistory
import com.nononsenseapps.feeder.model.playlists.Playlist
import com.nononsenseapps.feeder.model.playlists.formatTotal
import com.nononsenseapps.feeder.model.playlists.items
import com.nononsenseapps.feeder.model.playlists.totalSeconds
import com.nononsenseapps.feeder.model.shelf.CoverBitmaps
import com.nononsenseapps.feeder.model.shelf.ShelfMarks
import com.nononsenseapps.feeder.model.zim.ZimLibrary
import com.nononsenseapps.feeder.model.zim.ZimNative
import com.nononsenseapps.feeder.ui.compose.history.CentralHistoryNav
import com.nononsenseapps.feeder.ui.compose.playlists.PlaylistTile
import com.nononsenseapps.feeder.ui.compose.playlists.PlaylistsViewModel
import com.nononsenseapps.feeder.ui.compose.playlists.playlistArt
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance
import java.io.File

/** Where Home's rows go. */
class HomeShelvesNav(
    val recent: CentralHistoryNav,
    val openPlaylist: (id: String) -> Unit,
    val openSettings: () -> Unit,
    val openBooks: () -> Unit = {},
    val openPlaylists: () -> Unit = {},
)

/**
 * Home: Continue (the audiobooks, ebooks and ZIM sites marked Current in Books, each with a
 * 14-day strip from History and one Play or Open button), then the playlists with what's left
 * and what's new. The web app draws the same in components/HomeShelves.tsx.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeShelvesScreen(
    playlists: PlaylistsViewModel,
    nav: HomeShelvesNav,
    modifier: Modifier = Modifier,
) {
    val rows = rememberContinueRows()
    val state by playlists.viewState.collectAsState()
    var kind by rememberSaveable { mutableStateOf<String?>(null) }
    val kinds = HomeBooks.Kind.entries.filter { k -> rows.any { it.kind == k } }
    // A kind that has nothing in progress any more shows everything
    val shownKind = HomeBooks.Kind.entries.firstOrNull { it.name == kind }?.takeIf { it in kinds }
    val shown = rows.filter { shownKind == null || it.kind == shownKind }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.tab_home)) },
                actions = {
                    IconButton(onClick = nav.openSettings) {
                        Icon(Icons.Outlined.Settings, contentDescription = stringResource(R.string.action_settings))
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            contentPadding = PaddingValues(bottom = FeederTokens.Space.xl),
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            item(key = "continue-head") { SectionHead(stringResource(R.string.home_continue), stringResource(R.string.home_all_books), nav.openBooks) }
            if (kinds.size > 1) {
                item(key = "chips") {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                        modifier = Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = FeederTokens.Space.lg),
                    ) {
                        FilterChip(selected = shownKind == null, onClick = { kind = null }, label = { Text(stringResource(R.string.home_filter_all, rows.size)) })
                        kinds.forEach { k ->
                            val n = rows.count { it.kind == k }
                            val label =
                                when (k) {
                                    HomeBooks.Kind.AUDIOBOOK -> stringResource(R.string.home_filter_audiobooks, n)
                                    HomeBooks.Kind.EBOOK -> stringResource(R.string.home_filter_ebooks, n)
                                    HomeBooks.Kind.ZIM -> stringResource(R.string.home_filter_zim, n)
                                }
                            FilterChip(selected = shownKind == k, onClick = { kind = k.name }, label = { Text(label) })
                        }
                    }
                }
            }
            if (rows.isEmpty()) {
                item(key = "continue-empty") {
                    Text(
                        stringResource(R.string.home_continue_empty),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
                    )
                }
            }
            items(shown, key = { "${it.kind}:${it.id}" }) { r -> BookRow(r, nav.recent) }
            item(key = "pl-head") {
                Column {
                    HorizontalDivider(Modifier.padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.md))
                    SectionHead(stringResource(R.string.home_playlists), stringResource(R.string.home_manage_playlists), nav.openPlaylists)
                }
            }
            items(state.playlists, key = { "pl:${it.id}" }) { pl ->
                val its = remember(pl, state) { pl.items(state.candidates, state.ctx, state.byId) }
                PlaylistRow(pl, its, state, playlists) { nav.openPlaylist(pl.id) }
            }
        }
    }
}

@Composable
private fun SectionHead(
    title: String,
    action: String,
    onAction: () -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.sm)) {
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        TextButton(onClick = onAction) { Text(action) }
    }
}

/** The Current books on this phone, from the libraries, positions, statuses and History. */
@Composable
private fun rememberContinueRows(): List<HomeBooks.Row> {
    val context = LocalContext.current
    val di = LocalDI.current
    val marks: ShelfMarks by di.instance()
    val central: CentralHistory by di.instance()
    val audiobooks = remember { AudiobookLibrary.get(context) }
    val ebooks = remember { EbookLibrary.get(context) }
    val zim = remember { ZimLibrary.get(context) }
    val abooks by audiobooks.books.collectAsState()
    val apos by remember { AudioPositions.get(context) }.all.collectAsState()
    val books by ebooks.books.collectAsState()
    val bpos by remember { BookPositions.get(context) }.all.collectAsState()
    val zims by zim.books.collectAsState()
    val picked by marks.statuses.collectAsState()
    val history by remember { ItemHistory.get(context) }.events.collectAsState()
    val recent by central.entries.collectAsState()
    LaunchedEffect(Unit) { if (ZimNative.available && zims == null) zim.refresh() }
    return remember(abooks, apos, books, bpos, zims, picked, history, recent) {
        val sources =
            abooks.map { b ->
                val p = apos[b.id]
                HomeBooks.Source(HomeBooks.Kind.AUDIOBOOK, b.id, b.title, p?.f, maxOf(b.lastOpenedAt, p?.ts ?: 0), b.lastOpenedAt > 0, lengthMs = AudiobookRules.bookLengthMs(b))
            } +
                books.map { b ->
                    val p = bpos[b.id]
                    HomeBooks.Source(HomeBooks.Kind.EBOOK, b.id, b.title, p?.f, maxOf(b.lastOpenedAt, p?.ts ?: 0), b.lastOpenedAt > 0, page = p?.p ?: 0, pages = p?.n ?: 0)
                } +
                (if (ZimNative.available) zims.orEmpty() else emptyList()).map { z ->
                    HomeBooks.Source(HomeBooks.Kind.ZIM, z.id, z.title, null, 0, zim.lastPath(z.id) != null)
                }
        val zimOpens =
            recent
                .filter { it.t == CentralHistory.ZIM && it.a == CentralHistory.OPEN && !it.d }
                .groupBy({ it.i.substringBefore('\n') }, { it.at })
        HomeBooks.rows(sources, picked, history, zimOpens)
    }
}

@Composable
private fun BookRow(
    r: HomeBooks.Row,
    nav: CentralHistoryNav,
) {
    val di = LocalDI.current
    val player: AudiobookPlayer by di.instance()
    val playing by player.state.collectAsState()
    val isPlaying = r.kind == HomeBooks.Kind.AUDIOBOOK && playing.bookId == r.id && (playing.isPlaying || playing.loading)
    val open = {
        when (r.kind) {
            HomeBooks.Kind.AUDIOBOOK -> nav.openAudiobook(r.id)
            HomeBooks.Kind.EBOOK -> nav.openBook(r.id, null)
            HomeBooks.Kind.ZIM -> nav.openZim(r.id)
        }
    }
    val (icon, label, run) =
        when (r.kind) {
            HomeBooks.Kind.AUDIOBOOK ->
                Triple(
                    if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                    stringResource(if (isPlaying) R.string.home_pause else R.string.home_play, r.title),
                ) { if (isPlaying) player.pause() else player.open(r.id) }
            HomeBooks.Kind.EBOOK ->
                Triple(Icons.Default.Headphones, stringResource(R.string.home_read_aloud, r.title)) {
                    HomeBooks.requestListen(r.id)
                    open()
                }
            HomeBooks.Kind.ZIM -> Triple(Icons.AutoMirrored.Outlined.MenuBook, stringResource(R.string.home_open, r.title), open)
        }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
        modifier = Modifier.fillMaxWidth().clickable(onClick = open).padding(horizontal = FeederTokens.Space.lg, vertical = FeederTokens.Space.sm),
    ) {
        BookCover(r)
        Column(Modifier.weight(1f)) {
            Text(r.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically) {
                KindTag(r.kind)
                Text(
                    r.line,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spark(r.days, pages = r.kind == HomeBooks.Kind.ZIM)
        FilledIconButton(onClick = run, modifier = Modifier.size(40.dp)) {
            Icon(icon, contentDescription = label, modifier = Modifier.size(22.dp))
        }
    }
}

@Composable
private fun KindTag(kind: HomeBooks.Kind) {
    val text =
        stringResource(
            when (kind) {
                HomeBooks.Kind.AUDIOBOOK -> R.string.home_kind_audiobook
                HomeBooks.Kind.EBOOK -> R.string.home_kind_ebook
                HomeBooks.Kind.ZIM -> R.string.home_kind_zim
            },
        )
    Text(
        text.uppercase(),
        fontSize = 10.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 0.4.sp,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier =
            Modifier
                .padding(end = 6.dp)
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(4.dp))
                .padding(horizontal = 4.dp),
    )
}

/** 14 bars, today last and darker; the tallest day sets the scale. */
@Composable
internal fun Spark(
    days: List<Int>,
    pages: Boolean,
    modifier: Modifier = Modifier,
) {
    val max = maxOf(1, days.maxOrNull() ?: 0)
    val total = days.sum()
    val label = stringResource(if (pages) R.string.home_spark_pages else R.string.home_spark_minutes, total)
    val accent = MaterialTheme.colorScheme.primary
    val empty = MaterialTheme.colorScheme.outlineVariant
    Row(
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.Bottom,
        modifier = modifier.width(62.dp).height(24.dp).semantics { contentDescription = label },
    ) {
        days.forEachIndexed { k, v ->
            val today = k == days.lastIndex
            Box(
                Modifier
                    .weight(1f)
                    .then(if (v > 0) Modifier.fillMaxHeight(maxOf(0.14f, v.toFloat() / max)) else Modifier.height(2.dp))
                    .clip(RoundedCornerShape(1.dp))
                    .background(if (v > 0) accent.copy(alpha = if (today) 1f else 0.55f) else empty),
            )
        }
    }
}

@Composable
private fun BookCover(r: HomeBooks.Row) {
    val context = LocalContext.current
    val paper = LocalPaperMode.current
    val cover: ImageBitmap? =
        when (r.kind) {
            HomeBooks.Kind.AUDIOBOOK -> {
                val lib = remember { AudiobookLibrary.get(context) }
                val version by lib.version.collectAsState()
                rememberCoverFile(lib.coverFile(r.id), version)
            }
            HomeBooks.Kind.EBOOK -> {
                val lib = remember { EbookLibrary.get(context) }
                val version by lib.coverVersion.collectAsState()
                rememberCoverFile(lib.coverFile(r.id), version)
            }
            HomeBooks.Kind.ZIM -> {
                val zims by remember { ZimLibrary.get(context) }.books.collectAsState()
                val bytes = zims?.firstOrNull { it.id == r.id }?.icon
                remember(bytes) { bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
            }
        }
    val fallback: ImageVector =
        when (r.kind) {
            HomeBooks.Kind.AUDIOBOOK -> Icons.Default.Headphones
            HomeBooks.Kind.EBOOK -> Icons.AutoMirrored.Outlined.MenuBook
            HomeBooks.Kind.ZIM -> Icons.Outlined.Public
        }
    val shape = RoundedCornerShape(FeederTokens.Radius.sm)
    Box(
        contentAlignment = Alignment.Center,
        modifier =
            Modifier
                .size(48.dp)
                .clip(shape)
                .background(MaterialTheme.colorScheme.secondaryContainer)
                .then(if (paper) Modifier.border(1.dp, MaterialTheme.colorScheme.outline, shape) else Modifier),
    ) {
        if (cover != null) {
            Image(
                cover,
                contentDescription = null,
                contentScale = if (r.kind == HomeBooks.Kind.AUDIOBOOK) ContentScale.Crop else ContentScale.Fit,
                modifier = if (r.kind == HomeBooks.Kind.ZIM) Modifier.size(30.dp) else Modifier.fillMaxSize(),
            )
        } else {
            Icon(fallback, contentDescription = null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
        }
    }
}

@Composable
private fun rememberCoverFile(
    file: File,
    version: Int,
): ImageBitmap? {
    val cover by produceState(remember(file) { CoverBitmaps.peek(file) }, file, version) {
        value = withContext(Dispatchers.IO) { CoverBitmaps.load(file) }
    }
    return cover
}

@Composable
private fun PlaylistRow(
    pl: Playlist,
    its: List<PlaylistCandidate>,
    state: com.nononsenseapps.feeder.ui.compose.playlists.PlaylistsViewState,
    viewModel: PlaylistsViewModel,
    onOpen: () -> Unit,
) {
    val context = LocalContext.current
    val briefs by viewModel.briefs.collectAsState()
    val queue by viewModel.queue.collectAsState()
    // Counts follow the playlist being opened (it marks itself seen) when coming back here
    var resumed by remember { mutableStateOf(0) }
    LifecycleResumeEffect(Unit) {
        resumed++
        onPauseOrDispose { }
    }
    val seenAt = remember(pl.id, resumed) { HomeBooks.seenAt(context, pl.id) }
    val (left, fresh) = remember(its, seenAt) { HomeBooks.counts(its, seenAt, { it.read }, { it.sortTime }) }
    val total = remember(its, state.ctx) { its.filter { !it.read }.totalSeconds(state.ctx).first }
    val briefCount = remember(pl, state) { viewModel.briefArticles(pl).size }
    val toPrepare = remember(pl, state, queue.index, queue.playlistId) { viewModel.nextArticlesToPrepare(pl).size }
    val brief = briefs[pl.id]?.v
    val briefLabel =
        when {
            briefCount == 0 || brief?.isPending() == true -> null
            brief?.s == Brief.DONE -> stringResource(R.string.playlist_brief_new)
            else -> stringResource(R.string.playlist_brief)
        }
    var menu by remember { mutableStateOf(false) }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.md),
        modifier = Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(start = FeederTokens.Space.lg, end = FeederTokens.Space.xs, top = FeederTokens.Space.sm, bottom = FeederTokens.Space.sm),
    ) {
        PlaylistTile(pl.icon, pl.color, 48, images = remember(its) { its.playlistArt() })
        Column(Modifier.weight(1f)) {
            Text(pl.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row {
                Text(
                    if (left > 0) stringResource(R.string.home_left, left) else stringResource(R.string.home_caught_up),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (fresh > 0) {
                    Text(
                        " · " + stringResource(R.string.home_new, fresh),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                if (total > 0) {
                    Text(
                        " · ${formatTotal(total)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        FilledIconButton(onClick = { viewModel.play(pl) }, enabled = its.isNotEmpty(), modifier = Modifier.size(40.dp)) {
            Icon(Icons.Default.PlayArrow, contentDescription = stringResource(R.string.home_play, pl.name), modifier = Modifier.size(22.dp))
        }
        if (briefLabel != null || toPrepare > 0) {
            Box {
                IconButton(onClick = { menu = true }) {
                    Icon(Icons.Default.MoreVert, contentDescription = stringResource(R.string.home_more, pl.name))
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    if (briefLabel != null) {
                        DropdownMenuItem(text = { Text(briefLabel) }, onClick = {
                            menu = false
                            toast(context, context.getString(R.string.playlist_brief_asked, viewModel.askBrief(pl)))
                        })
                    }
                    if (toPrepare > 0) {
                        DropdownMenuItem(text = { Text(stringResource(R.string.playlist_prepare_articles, toPrepare)) }, onClick = {
                            menu = false
                            val n = viewModel.prepareArticles(pl)
                            toast(context, if (n > 0) context.getString(R.string.playlist_prepare_started, n) else context.getString(R.string.playlist_prepare_nothing))
                        })
                    }
                }
            }
        } else {
            Spacer(Modifier.size(48.dp))
        }
    }
}

private fun toast(
    context: Context,
    text: String,
) = Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
