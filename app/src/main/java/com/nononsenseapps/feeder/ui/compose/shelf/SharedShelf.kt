package com.nononsenseapps.feeder.ui.compose.shelf

import android.content.Context
import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.shelf.BookStatus
import com.nononsenseapps.feeder.model.shelf.CatalogBook
import com.nononsenseapps.feeder.model.shelf.CatalogRules
import com.nononsenseapps.feeder.model.shelf.DropboxProblem
import com.nononsenseapps.feeder.model.shelf.LibraryCatalog
import com.nononsenseapps.feeder.sync2.ThisDevice
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance

/** "Pixel 8", "Pixel 8 and Mac app", "Pixel 8, Mac app and 1 more". */
fun holdersText(
    context: Context,
    names: List<String>,
): String =
    when (names.size) {
        0 -> context.getString(R.string.shelf_another_device)
        1 -> names[0]
        2 -> context.getString(R.string.shelf_and, names[0], names[1])
        else -> context.getString(R.string.shelf_and_more, names[0], names[1], names.size - 2)
    }

@Composable
fun DropboxProblem?.text(): String? =
    when (this) {
        DropboxProblem.UNREACHABLE -> stringResource(R.string.shelf_dropbox_unreachable)
        DropboxProblem.EXPIRED -> stringResource(R.string.shelf_dropbox_expired)
        null -> null
    }

/**
 * The Books tabs' part of the shared library ([LibraryCatalog], same as the web app's
 * components/elsewhere.ts): says what this phone has, and returns shelf items for what only other
 * devices have, so every device lists the same books. [books] null = not read yet. [complete] =
 * false while Dropbox couldn't be read, so books missing from the list aren't taken off.
 */
@Composable
fun rememberSharedShelf(
    kind: String,
    books: List<CatalogBook>?,
    complete: Boolean,
    /** When this phone last read Dropbox in full, or null: older word from other devices about Dropbox is ignored */
    listedAt: Long?,
    signedIn: Boolean,
    problem: DropboxProblem?,
    fallback: ImageVector,
    coverFit: CoverFit = CoverFit.FILL,
    onRefresh: (() -> Unit)? = null,
    statusOf: (String) -> BookStatus? = { null },
    progressOf: (String) -> Float? = { null },
): List<ShelfItem> {
    val context = LocalContext.current
    val di = LocalDI.current
    val catalog: LibraryCatalog by di.instance()
    val device = remember { ThisDevice.get(context) }
    val name by device.name.collectAsState()
    LaunchedEffect(kind, books, complete, name) {
        if (books != null) catalog.publish(kind, books, complete, device.id, name)
    }
    val rows by catalog.rows.collectAsState()
    val details = rememberDetails()
    if (books == null) return emptyList()
    val here = books.mapTo(HashSet()) { it.id }
    val problemText = problem.text()
    return CatalogRules.elsewhere(rows.values, kind, here, device.id, listedAt = listedAt.takeIf { signedIn }).map { b ->
        val who = holdersText(context, b.holders)
        ShelfItem(
            key = "elsewhere:${b.id}",
            title = b.title,
            subtitle = b.author.ifBlank { null },
            detail =
                if (!b.inDropbox) {
                    context.getString(R.string.shelf_only_on, who)
                } else if (b.holders.isNotEmpty()) {
                    context.getString(R.string.shelf_listed_by, who)
                } else {
                    null
                },
            fallback = fallback,
            coverFit = coverFit,
            where = if (b.inDropbox) Where.CLOUD else Where.ELSEWHERE,
            whereText = who,
            size = b.size,
            progress = progressOf(b.id),
            status = statusOf(b.id) ?: BookStatus.NEW,
            sortAt = b.ts,
            onOpen = {
                val text =
                    when {
                        !b.inDropbox -> context.getString(R.string.shelf_elsewhere_toast, b.title, who)
                        !signedIn -> context.getString(R.string.shelf_elsewhere_sign_in, b.title)
                        problemText != null -> problemText
                        else -> {
                            onRefresh?.invoke()
                            context.getString(R.string.shelf_elsewhere_looking, b.title)
                        }
                    }
                Toast.makeText(context, text, Toast.LENGTH_LONG).show()
            },
        ).withDetails(details["$kind:${b.id}"])
    }
}
