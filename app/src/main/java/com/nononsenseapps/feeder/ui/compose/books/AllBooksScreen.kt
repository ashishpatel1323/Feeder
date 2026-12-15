package com.nononsenseapps.feeder.ui.compose.books

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.ui.compose.shelf.LibraryListingScreen
import com.nononsenseapps.feeder.ui.compose.shelf.ShelfAdd
import com.nononsenseapps.feeder.ui.compose.shelf.ShelfJob
import com.nononsenseapps.feeder.ui.compose.shelf.rememberShelfPrefs

private val SHELVES = BookTab.entries - BookTab.ALL

/**
 * Books > All: ebooks, audiobooks, ZIM sites and the Player's files on one shelf, so one pair of
 * circles says where everything is. The other subtabs stay composed beside it and hand up what they
 * list (BooksPageChrome), so each item keeps its own tab's actions and dialogs. Same as the web
 * app's AllBooksPage.tsx.
 */
@Composable
fun AllBooksScreen(host: BooksHost) {
    val pages = SHELVES.map { it to host.pages.getValue(it) }
    val kinds =
        mapOf(
            BookTab.EBOOKS to stringResource(R.string.where_kind_ebook),
            BookTab.AUDIOBOOKS to stringResource(R.string.where_kind_audiobook),
            BookTab.ZIM to stringResource(R.string.tab_zim),
        )
    val labels = SHELVES.associateWith { stringResource(it.label()) }
    LibraryListingScreen(
        title = stringResource(R.string.where_all_books),
        prefs = rememberShelfPrefs("allbooks", defaultCards = true),
        items = pages.flatMap { (tab, page) -> page.items.map { it.copy(key = "${tab.name}:${it.key}", kindLabel = kinds[tab] ?: it.kindLabel) } },
        emptyIcon = Icons.AutoMirrored.Outlined.MenuBook,
        emptyText = stringResource(R.string.where_all_empty),
        addLabel = stringResource(R.string.add_book),
        addActions = pages.flatMap { (tab, page) -> if (page.addLabels.isEmpty()) emptyList() else page.addActions.map { ShelfAdd(it.icon, "${labels[tab]}: ${it.label}", it.run) } },
        dropbox = {
            val ebooks = host.pages.getValue(BookTab.EBOOKS)
            if (ebooks.registered) ebooks.dropbox?.invoke()
        },
        onRefresh = if (pages.any { it.second.hasRefresh }) ({ pages.forEach { it.second.onRefresh?.invoke() } }) else null,
        refreshing = pages.any { it.second.refreshing },
        loading = pages.any { !it.second.registered },
        jobs = pages.flatMap { (tab, page) -> page.jobs.map { ShelfJob("${tab.name}:${it.key}", it.label, it.done, it.total, it.onCancel) } },
        problem = pages.firstNotNullOfOrNull { it.second.problem },
    )
}
