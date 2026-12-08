package com.nononsenseapps.feeder.ui.compose.youtube

import android.app.Application
import android.content.Context
import androidx.compose.runtime.Immutable
import androidx.core.content.edit
import androidx.lifecycle.viewModelScope
import com.nononsenseapps.feeder.base.DIAwareViewModel
import com.nononsenseapps.feeder.model.youtube.ChannelPage
import com.nononsenseapps.feeder.model.youtube.InnerTube
import com.nononsenseapps.feeder.model.youtube.RelatedVideo
import com.nononsenseapps.feeder.model.youtube.SearchFilter
import com.nononsenseapps.feeder.model.youtube.SearchItem
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.kodein.di.DI
import org.kodein.di.instance

@Immutable
data class YouTubeSearchState(
    /** The query the results are for ("" before the first search). */
    val query: String = "",
    val filter: SearchFilter = SearchFilter.ALL,
    val items: List<SearchItem> = emptyList(),
    val next: String? = null,
    val loading: Boolean = false,
    val failed: Boolean = false,
    /** Newest first. */
    val recent: List<String> = emptyList(),
)

/** Search all of YouTube (InnerTube's search, like Flow and NewPipe), with recent searches kept on this device. */
class YouTubeSearchViewModel(
    di: DI,
) : DIAwareViewModel(di) {
    private val app: Application by instance()
    private val innerTube: InnerTube by instance()
    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private val _state = MutableStateFlow(YouTubeSearchState(recent = loadRecent()))
    val state: StateFlow<YouTubeSearchState> = _state.asStateFlow()
    private var job: Job? = null

    fun search(
        query: String,
        filter: SearchFilter = _state.value.filter,
    ) {
        val q = query.trim()
        if (q.isEmpty()) return
        remember(q)
        job?.cancel()
        _state.update { it.copy(query = q, filter = filter, items = emptyList(), next = null, loading = true, failed = false) }
        job =
            viewModelScope.launch {
                val page = innerTube.search(q, filter)
                _state.update {
                    if (page == null) {
                        it.copy(loading = false, failed = true)
                    } else {
                        it.copy(items = page.items, next = page.next, loading = false)
                    }
                }
            }
    }

    fun setFilter(filter: SearchFilter) {
        val s = _state.value
        if (filter == s.filter) return
        if (s.query.isEmpty()) _state.update { it.copy(filter = filter) } else search(s.query, filter)
    }

    /** The next page, once the list is scrolled near its end. */
    fun loadMore() {
        val s = _state.value
        val token = s.next ?: return
        if (s.loading) return
        _state.update { it.copy(loading = true) }
        job =
            viewModelScope.launch {
                val page = innerTube.more(token, channel = false)
                _state.update {
                    if (page == null) {
                        it.copy(loading = false, next = null)
                    } else {
                        it.copy(items = (it.items + page.items).distinctBy { i -> i.key }, next = page.next, loading = false)
                    }
                }
            }
    }

    fun forget(query: String) {
        val recent = _state.value.recent - query
        saveRecent(recent)
        _state.update { it.copy(recent = recent) }
    }

    private fun remember(query: String) {
        val recent = (listOf(query) + _state.value.recent.filterNot { it.equals(query, ignoreCase = true) }).take(MAX_RECENT)
        saveRecent(recent)
        _state.update { it.copy(recent = recent) }
    }

    private fun loadRecent(): List<String> =
        prefs
            .getString(KEY_RECENT, "")
            .orEmpty()
            .split('\n')
            .filter { it.isNotBlank() }

    private fun saveRecent(recent: List<String>) = prefs.edit { putString(KEY_RECENT, recent.joinToString("\n")) }

    companion object {
        private const val PREFS = "youtube_tab"
        private const val KEY_RECENT = "search_recent"
        private const val MAX_RECENT = 12
    }
}

@Immutable
data class YouTubeChannelState(
    val page: ChannelPage? = null,
    val videos: List<RelatedVideo> = emptyList(),
    val next: String? = null,
    val loading: Boolean = true,
    val failed: Boolean = false,
)

/** A channel's page from search results or the video page: its header and newest videos. */
class YouTubeChannelViewModel(
    di: DI,
) : DIAwareViewModel(di) {
    private val innerTube: InnerTube by instance()
    private val _state = MutableStateFlow(YouTubeChannelState())
    val state: StateFlow<YouTubeChannelState> = _state.asStateFlow()
    private var channelId: String? = null

    fun load(id: String) {
        if (id == channelId && !_state.value.failed) return
        channelId = id
        _state.value = YouTubeChannelState()
        viewModelScope.launch {
            val page = innerTube.channel(id)
            _state.value =
                if (page == null) {
                    YouTubeChannelState(loading = false, failed = true)
                } else {
                    YouTubeChannelState(page = page, videos = page.videos, next = page.next, loading = false)
                }
        }
    }

    fun loadMore() {
        val s = _state.value
        val token = s.next ?: return
        val page = s.page ?: return
        if (s.loading) return
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            val more = innerTube.more(token, channel = true)
            _state.update {
                if (more == null) {
                    it.copy(loading = false, next = null)
                } else {
                    val videos =
                        more.items
                            .filterIsInstance<SearchItem.Video>()
                            .map { v -> v.video.copy(channel = v.video.channel.ifBlank { page.title }, channelId = page.channelId) }
                    it.copy(videos = (it.videos + videos).distinctBy { v -> v.videoId }, next = more.next, loading = false)
                }
            }
        }
    }
}
