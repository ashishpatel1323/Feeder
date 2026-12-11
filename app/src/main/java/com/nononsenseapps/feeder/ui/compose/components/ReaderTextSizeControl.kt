package com.nononsenseapps.feeder.ui.compose.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.ui.compose.utils.ReaderText
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance
import kotlin.math.roundToInt

/** The reading text size in use on this device (sp), from the repository. */
@Composable
fun rememberReaderTextSp(): Float {
    val repository: Repository by LocalDI.current.instance()
    val stored by repository.readerTextSize.collectAsStateWithLifecycle()
    return ReaderText.sizeSp(stored, LocalConfiguration.current.smallestScreenWidthDp)
}

/**
 * Reading text size for articles, ebooks and ZIM pages on this device: smaller A, a slider,
 * bigger A, and a way back to the device's default. In Settings and in the readers' Text size sheet.
 */
@Composable
fun ReaderTextSizeControl(modifier: Modifier = Modifier) {
    val repository: Repository by LocalDI.current.instance()
    val stored by repository.readerTextSize.collectAsStateWithLifecycle()
    val sw = LocalConfiguration.current.smallestScreenWidthDp
    val size = ReaderText.sizeSp(stored, sw)
    val default = ReaderText.defaultSp(sw)
    fun set(sp: Float) = repository.setReaderTextSize(ReaderText.toStored(sp, sw))
    val label = stringResource(R.string.reader_text_size)
    Column(modifier) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedIconButton(onClick = { set(size - 1) }, enabled = size > ReaderText.MIN_SP) {
                Text("A", fontSize = 13.sp, modifier = Modifier.semantics { contentDescription = "Smaller text" })
            }
            Slider(
                value = size,
                onValueChange = { set(it) },
                valueRange = ReaderText.MIN_SP..ReaderText.MAX_SP,
                steps = (ReaderText.MAX_SP - ReaderText.MIN_SP).roundToInt() - 1,
                modifier =
                    Modifier.weight(1f).semantics {
                        contentDescription = label
                        stateDescription = "${size.roundToInt()} sp"
                    },
            )
            OutlinedIconButton(onClick = { set(size + 1) }, enabled = size < ReaderText.MAX_SP) {
                Text("A", fontSize = 20.sp, modifier = Modifier.semantics { contentDescription = "Larger text" })
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                "${size.roundToInt()} sp",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f).padding(start = 4.dp),
            )
            if (stored > 0f) {
                TextButton(onClick = { repository.setReaderTextSize(0f) }) {
                    Text(stringResource(R.string.reader_text_size_default, default.roundToInt()))
                }
            }
        }
    }
}

/** The readers' Text size sheet (from their ⋮ menu): the text reflows behind it as you drag. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReaderTextSizeSheet(onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.padding(start = 24.dp, end = 24.dp, bottom = 32.dp)) {
            Text(stringResource(R.string.reader_text_size), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 12.dp))
            ReaderTextSizeControl()
        }
    }
}
