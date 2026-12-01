package com.nononsenseapps.feeder.ui.compose.shelf

import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.shelf.BookMeta
import com.nononsenseapps.feeder.model.shelf.FoundDetails
import com.nononsenseapps.feeder.model.shelf.PickedDetails
import com.nononsenseapps.feeder.model.shelf.ShelfMarks
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Edit details and "Find genres online" for one listing: [editing] is the item whose sheet is open,
 * [finding] the button's progress while genres are looked up. Same as the web app's useShelfDetails.
 */
@Stable
class ShelfDetailsState(
    private val context: Context,
    private val scope: CoroutineScope,
) {
    var editing by mutableStateOf<ShelfItem?>(null)
    var finding by mutableStateOf<String?>(null)
        private set

    fun findGenres(list: List<ShelfItem>) {
        val todo = list.filter { it.details != null }
        if (todo.isEmpty() || finding != null) return
        scope.launch {
            val marks = ShelfMarks.get(context)
            var found = 0
            todo.forEachIndexed { n, i ->
                finding = context.getString(R.string.shelf_finding_genres, n + 1, todo.size)
                val g = BookMeta.findGenre(listOfNotNull(i.title, i.subtitle).joinToString(" "))
                if (g != null) {
                    marks.setGenre(i.details!!.key, g)
                    found++
                }
            }
            finding = null
            val msg = if (found > 0) context.getString(R.string.shelf_found_genres, found, todo.size) else context.getString(R.string.shelf_no_genres)
            Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
        }
    }
}

@Composable
fun rememberShelfDetailsState(): ShelfDetailsState {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val state = remember { ShelfDetailsState(context, scope) }
    state.editing?.let { item -> BookDetailsDialog(item) { state.editing = null } }
    return state
}

private enum class Field { T, A, NR, G, SE, SRC }

private fun fieldsFor(kind: String): List<Field> =
    when (kind) {
        "audiobook" -> listOf(Field.T, Field.A, Field.NR, Field.G, Field.SE)
        "zim" -> listOf(Field.T, Field.G, Field.SRC)
        BookMeta.MEDIA -> listOf(Field.T, Field.A, Field.G)
        else -> listOf(Field.T, Field.A, Field.G, Field.SE)
    }

/**
 * "Edit details": title, author, genre, series, narrator or source for one book, on every device.
 * What you type wins over what the file says; an empty field shows the file's again. The file in
 * Dropbox is never changed. "Look up online" offers what Open Library and Google Books know.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BookDetailsDialog(
    item: ShelfItem,
    onDismiss: () -> Unit,
) {
    val d = item.details ?: return
    val context = LocalContext.current
    val marks = remember { ShelfMarks.get(context.applicationContext) }
    val saved = remember(d.key) { marks.details.value[d.key] }
    val scope = rememberCoroutineScope()
    var t by remember { mutableStateOf(saved?.t ?: "") }
    var a by remember { mutableStateOf(saved?.a ?: "") }
    var g by remember { mutableStateOf(saved?.g ?: "") }
    var se by remember { mutableStateOf(saved?.se ?: "") }
    var sn by remember { mutableStateOf(saved?.sn ?: "") }
    var nr by remember { mutableStateOf(saved?.nr ?: "") }
    var src by remember { mutableStateOf(saved?.src ?: "") }
    var found by remember { mutableStateOf<List<FoundDetails>?>(null) }
    var looking by remember { mutableStateOf(false) }
    val fields = fieldsFor(d.kind)
    val zim = d.kind == "zim"
    // A ZIM's genre is its category: your own words, offered again from the other ZIMs
    val usedCategories = remember { marks.details.value.filterKeys { it.startsWith("zim:") }.values.mapNotNull { it.g }.distinct().sorted() }

    fun save(clear: Boolean) {
        val picked =
            if (clear) {
                PickedDetails()
            } else {
                PickedDetails(
                    t = t.takeIf { Field.T in fields && it.trim() != d.fileTitle },
                    a = a.takeIf { Field.A in fields && it.trim() != (d.fileAuthor ?: "") },
                    g = g.takeIf { Field.G in fields },
                    se = se.takeIf { Field.SE in fields },
                    sn = sn.takeIf { Field.SE in fields },
                    nr = nr.takeIf { Field.NR in fields },
                    src = src.takeIf { Field.SRC in fields },
                ).cleaned()
            }
        marks.setDetails(d.key, picked)
        Toast.makeText(context, if (picked.isEmpty()) R.string.details_reset_done else R.string.details_saved, Toast.LENGTH_SHORT).show()
        onDismiss()
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.shelf_edit_details)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                fields.forEach { f ->
                    when (f) {
                        Field.T -> TextRow(t, { t = it }, R.string.details_title, d.fileTitle)
                        Field.A -> TextRow(a, { a = it }, R.string.details_author, d.fileAuthor ?: "")
                        Field.NR -> TextRow(nr, { nr = it }, R.string.details_narrator, "")
                        Field.SRC -> TextRow(src, { src = it }, R.string.details_source, "")
                        Field.SE ->
                            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                                OutlinedTextField(se, { se = it }, label = { Text(stringResource(R.string.details_series)) }, singleLine = true, modifier = Modifier.weight(1f))
                                Spacer(Modifier.width(8.dp))
                                OutlinedTextField(
                                    sn,
                                    { sn = it },
                                    label = { Text("#") },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    modifier = Modifier.width(72.dp),
                                )
                            }
                        Field.G -> {
                            TextRow(g, { g = it }, if (zim) R.string.details_category else R.string.details_genre, if (zim) "Work docs, Reference…" else "")
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                (if (zim) usedCategories else BookMeta.GENRES.filter { it != "Other" }).forEach { name ->
                                    FilterChip(selected = g == name, onClick = { g = if (g == name) "" else name }, label = { Text(name) })
                                }
                            }
                        }
                    }
                }
                if (d.kind != "zim") {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            enabled = !looking,
                            onClick = {
                                looking = true
                                scope.launch {
                                    found = BookMeta.lookUp(listOf(t.ifBlank { d.fileTitle }, a.ifBlank { d.fileAuthor ?: "" }).filter { it.isNotBlank() }.joinToString(" "))
                                    looking = false
                                }
                            },
                        ) {
                            Icon(Icons.Outlined.Search, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(stringResource(if (looking) R.string.details_looking else R.string.details_look_up))
                        }
                        d.onCover?.let { cover ->
                            OutlinedButton(onClick = {
                                onDismiss()
                                cover()
                            }) {
                                Icon(Icons.Outlined.Image, null, Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.cover_from_internet))
                            }
                        }
                    }
                }
                if (looking) LinearProgressIndicator(Modifier.fillMaxWidth())
                found?.let { list ->
                    if (list.isEmpty()) {
                        Text(stringResource(R.string.details_nothing_found), style = MaterialTheme.typography.bodyMedium)
                    } else {
                        list.forEach { f ->
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        f.title?.let { t = it }
                                        if (Field.A in fields) f.author?.let { a = it }
                                        if (Field.G in fields) f.genre?.let { g = it }
                                        found = null
                                    }.padding(vertical = 6.dp),
                            ) {
                                Text(listOfNotNull(f.title, f.author).joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    listOfNotNull(f.genre?.let { "Genre: $it" } ?: "No genre", f.year, f.from).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                if (f.subjects.isNotEmpty()) {
                                    Text(f.subjects.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                                }
                            }
                        }
                    }
                }
                Text(stringResource(R.string.details_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (saved != null && !saved.isEmpty()) {
                    TextButton(onClick = { save(clear = true) }) { Text(stringResource(R.string.details_reset)) }
                }
            }
        },
        confirmButton = { TextButton(onClick = { save(clear = false) }) { Text(stringResource(R.string.details_save)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cover_cancel)) } },
    )
}

@Composable
private fun TextRow(
    value: String,
    onChange: (String) -> Unit,
    label: Int,
    placeholder: String,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(stringResource(label)) },
        placeholder = if (placeholder.isNotBlank()) ({ Text(placeholder) }) else null,
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
}
