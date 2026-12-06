package com.nononsenseapps.feeder.ui.compose.feed

import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.core.os.bundleOf
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.savedstate.SavedStateRegistryOwner
import com.nononsenseapps.feeder.base.DIAwareSavedStateViewModelFactory
import com.nononsenseapps.feeder.ui.MainActivityViewModel
import com.nononsenseapps.feeder.ui.compose.feedarticle.ArticleScreen
import com.nononsenseapps.feeder.ui.compose.feedarticle.ArticleViewModel
import org.kodein.di.compose.LocalDI

/**
 * The reader beside the list (Column layout on wide screens): the same article screen as on a
 * phone, in a pane. Back and the screen's ← close it; swiping or a link opens another article here.
 */
@Suppress("ktlint:compose:vm-injection-check")
@Composable
fun ReaderPane(
    itemId: Long,
    mainActivityViewModel: MainActivityViewModel,
    onClose: () -> Unit,
    onOpenArticle: (Long) -> Unit,
    onOpenFeed: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val owner = LocalViewModelStoreOwner.current ?: return
    val registryOwner = owner as? SavedStateRegistryOwner ?: return
    val di = LocalDI.current
    key(itemId) {
        val articleViewModel: ArticleViewModel =
            viewModel(
                viewModelStoreOwner = owner,
                key = "reader-pane-$itemId",
                factory = DIAwareSavedStateViewModelFactory(di, registryOwner, bundleOf("itemId" to itemId)),
            )
        ArticleScreen(
            onNavigateUp = onClose,
            onNavigateToFeed = onOpenFeed,
            viewModel = articleViewModel,
            mainActivityViewModel = mainActivityViewModel,
            modifier = modifier,
            onNavigateToArticle = onOpenArticle,
            onSwipeToArticle = { id, _ -> onOpenArticle(id) },
        )
    }
}
