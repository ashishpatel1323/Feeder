package com.nononsenseapps.feeder.archmodel

import android.app.Application
import android.net.Uri
import android.util.Log
import androidx.compose.runtime.Immutable
import androidx.paging.PagingData
import com.nononsenseapps.feeder.ApplicationCoroutineScope
import com.nononsenseapps.feeder.background.runOnceBlocklistUpdate
import com.nononsenseapps.feeder.background.runOnceRssSync
import com.nononsenseapps.feeder.background.runOnceSyncChainGetUpdates
import com.nononsenseapps.feeder.background.runOnceSyncChainSendRead
import com.nononsenseapps.feeder.background.schedulePeriodicRssSync
import com.nononsenseapps.feeder.db.room.Feed
import com.nononsenseapps.feeder.db.room.FeedForSettings
import com.nononsenseapps.feeder.db.room.FeedItem
import com.nononsenseapps.feeder.db.room.FeedItemCursor
import com.nononsenseapps.feeder.db.room.FeedItemForReadMark
import com.nononsenseapps.feeder.db.room.FeedItemIdWithLink
import com.nononsenseapps.feeder.db.room.FeedItemWithFeed
import com.nononsenseapps.feeder.db.room.FeedTitle
import com.nononsenseapps.feeder.db.room.ID_ALL_FEEDS
import com.nononsenseapps.feeder.db.room.ID_SAVED_ARTICLES
import com.nononsenseapps.feeder.db.room.ID_UNSET
import com.nononsenseapps.feeder.db.room.RemoteFeed
import com.nononsenseapps.feeder.db.room.SyncDevice
import com.nononsenseapps.feeder.db.room.SyncRemote
import com.nononsenseapps.feeder.model.FeedUnreadCount
import com.nononsenseapps.feeder.model.ThumbnailImage
import com.nononsenseapps.feeder.model.offline.OfflineFiles
import com.nononsenseapps.feeder.model.syncMutex
import com.nononsenseapps.feeder.model.youtube.VideoPositions
import com.nononsenseapps.feeder.model.youtube.youtubeVideoId
import com.nononsenseapps.feeder.sync.DeviceListResponse
import com.nononsenseapps.feeder.sync.ErrorResponse
import com.nononsenseapps.feeder.sync.SyncRestClient
import com.nononsenseapps.feeder.sync2.DeletedArticles
import com.nononsenseapps.feeder.sync2.Sync2Client
import com.nononsenseapps.feeder.ui.compose.feed.FeedListItem
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListFilter
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListShow
import com.nononsenseapps.feeder.ui.compose.feedarticle.emptyFeedListFilter
import com.nononsenseapps.feeder.ui.compose.settings.FontSelection
import com.nononsenseapps.feeder.util.Either
import com.nononsenseapps.feeder.util.addDynamicShortcutToFeed
import com.nononsenseapps.feeder.util.reportShortcutToFeedUsed
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.instance
import java.net.URL
import java.time.Instant
import java.time.ZonedDateTime

@OptIn(ExperimentalCoroutinesApi::class)
class Repository(
    override val di: DI,
) : DIAware {
    private val settingsStore: SettingsStore by instance()
    private val sessionStore: SessionStore by instance()
    private val feedItemStore: FeedItemStore by instance()
    private val feedStore: FeedStore by instance()
    private val androidSystemStore: AndroidSystemStore by instance()
    private val applicationCoroutineScope: ApplicationCoroutineScope by instance()
    private val offlineFiles: OfflineFiles by instance()
    private val application: Application by instance()
    private val syncRemoteStore: SyncRemoteStore by instance()
    private val syncClient: SyncRestClient by instance()
    private val sync2Client: Sync2Client by instance()
    private val fontStore: FontStore by instance()
    private val centralHistory: com.nononsenseapps.feeder.model.history.CentralHistoryRecorder by instance()

    init {
        addFeederNewsIfInitialStart()
        enableFullTextForAllFeedsOnce()
    }

    /** Fork: full article by default for every feed, applied once to the feeds that already exist. */
    private fun enableFullTextForAllFeedsOnce() {
        if (!settingsStore.enabledFullTextForAllFeeds) {
            applicationCoroutineScope.launch {
                feedStore.enableFullTextForAllFeeds(Instant.now())
                settingsStore.setEnabledFullTextForAllFeeds(true)
            }
        }
    }

    private fun addFeederNewsIfInitialStart() {
        if (!settingsStore.addedFeederNews.value) {
            applicationCoroutineScope.launch {
                val feedId =
                    feedStore.upsertFeed(
                        Feed(
                            title = "Feeder News",
                            url = URL("https://news.nononsenseapps.com/index.atom"),
                            fullTextByDefault = true,
                        ),
                    )
                settingsStore.setAddedFeederNews(true)
                runOnceRssSync(
                    di = di,
                    feedId = feedId,
                    triggeredByUser = false,
                )
            }
        }
    }

    val minReadTime: StateFlow<Instant> = settingsStore.minReadTime

    fun setMinReadTime(value: Instant) = settingsStore.setMinReadTime(value)

    val currentFeedAndTag: StateFlow<Pair<Long, String>> = settingsStore.currentFeedAndTag

    val currentWidgetFeedAndTag: StateFlow<Pair<Long, String>> = settingsStore.currentWidgetFeedAndTag

    fun getUnreadCount(
        feedId: Long,
        tag: String = "",
    ) = feedItemStore.getFeedItemCountRaw(
        feedId = feedId,
        tag = tag,
        minReadTime = Instant.now(),
        filter = emptyFeedListFilter,
        search = "",
    )

    fun setCurrentFeedAndTag(
        feedId: Long,
        tag: String,
    ) {
        if (feedId > ID_UNSET) {
            applicationCoroutineScope.launch {
                application.apply {
                    addDynamicShortcutToFeed(
                        feedStore.getDisplayTitle(feedId) ?: "",
                        feedId,
                        null,
                    )
                    // Report shortcut usage
                    reportShortcutToFeedUsed(feedId)
                }
            }
        }
        if (settingsStore.setCurrentFeedAndTag(feedId, tag)) {
            setMinReadTime(Instant.now())
        }
    }

    /**
     * The user opened an article list (from Home, the drawer, a shortcut). Unlike
     * [setCurrentFeedAndTag], this starts a fresh list even when it is the same feed or folder as
     * last time, so articles read earlier drop out of the Unread list. The list calls it each
     * time it is shown, coming back from an article too, so a read article stays (dimmed) only
     * while it is the one open.
     */
    fun openFeedList(
        feedId: Long,
        tag: String,
    ) {
        setCurrentFeedAndTag(feedId, tag)
        setMinReadTime(Instant.now())
    }

    fun setCurrentWidgetFeedAndTag(
        feedId: Long,
        tag: String,
    ) {
        settingsStore.setCurrentWidgetFeedAndTag(feedId, tag)
    }

    suspend fun renameTag(
        oldTag: String,
        newTag: String,
    ) {
        feedStore.renameTag(oldTag, newTag)
        val (currentFeedId, currentTag) = currentFeedAndTag.value
        if (currentFeedId == ID_UNSET && currentTag == oldTag) {
            setCurrentFeedAndTag(ID_UNSET, newTag)
        }
    }

    val isArticleOpen: StateFlow<Boolean> = settingsStore.isArticleOpen

    fun setIsArticleOpen(open: Boolean) {
        settingsStore.setIsArticleOpen(open)
    }

    val isMarkAsReadOnScroll: StateFlow<Boolean> = settingsStore.isMarkAsReadOnScroll

    fun setIsMarkAsReadOnScroll(value: Boolean) {
        settingsStore.setIsMarkAsReadOnScroll(value)
    }

    val maxLines: StateFlow<Int> = settingsStore.maxLines

    fun setMaxLines(value: Int) {
        settingsStore.setMaxLines(value.coerceAtLeast(1))
    }

    val showOnlyTitle: StateFlow<Boolean> = settingsStore.showOnlyTitle

    fun setShowOnlyTitles(value: Boolean) {
        settingsStore.setShowOnlyTitles(value)
    }

    val feedListFilter: StateFlow<FeedListFilter> = settingsStore.feedListFilter

    fun setFeedListShow(value: FeedListShow) {
        settingsStore.setFeedListShow(value)
    }

    fun setFeedListFilterToday(value: Boolean) {
        settingsStore.setFeedListFilterToday(value)
    }

    /** Offline mode: no feed fetching, no sync, no full-text loading. See [SettingsStore.offlineMode]. */
    val offlineMode: StateFlow<Boolean> = settingsStore.offlineMode

    /** When Offline mode was switched on (epoch millis), 0 when off or unknown. */
    val offlineSince: StateFlow<Long> = settingsStore.offlineSince

    fun setOfflineMode(value: Boolean) {
        val wasOffline = settingsStore.offlineMode.value
        settingsStore.setOfflineMode(value)
        if (wasOffline && !value) {
            // Back online: a refresh syncs first, sending read marks made meanwhile, then fetches
            runOnceRssSync(di = di, forceNetwork = true, triggeredByUser = true)
        }
    }

    val offlineDownloadLimit: StateFlow<Int> = settingsStore.offlineDownloadLimit

    fun setOfflineDownloadLimit(value: Int) = settingsStore.setOfflineDownloadLimit(value)

    val offlineDownloadImages: StateFlow<Boolean> = settingsStore.offlineDownloadImages

    fun setOfflineDownloadImages(value: Boolean) = settingsStore.setOfflineDownloadImages(value)

    /** Count on the Downloaded tab, for the current feed or tag. */
    val downloadedCountInCurrentFeed: Flow<Int>
        get() = currentFeedAndTag.flatMapLatest { (feedId, tag) -> getDownloadedCount(feedId, tag) }

    /** Articles downloaded for offline reading in the current feed or tag, for the Downloaded tab. */
    fun getDownloadedCount(
        feedId: Long,
        tag: String,
    ): Flow<Int> =
        feedItemStore.getFeedItemCountRaw(
            feedId = feedId,
            tag = tag,
            minReadTime = Instant.EPOCH,
            filter = PrefsFeedListFilter(saved = false, recentlyRead = true, read = true, downloaded = true),
            search = "",
        )

    val search: MutableStateFlow<String> = MutableStateFlow("")

    fun searchFor(value: String) = search.update { value }

    val currentArticleId: StateFlow<Long> = settingsStore.currentArticleId

    fun setCurrentArticle(articleId: Long) = settingsStore.setCurrentArticle(articleId)

    suspend fun getCurrentArticle() = feedItemStore.getArticle(currentArticleId.value)

    suspend fun getArticle(itemId: Long): Article? = feedItemStore.getArticle(itemId)?.let { Article(it) }

    fun getArticleFlow(itemId: Long): Flow<Article?> =
        feedItemStore
            .getFeedItem(itemId)
            .map { Article(it) }

    val currentTheme: StateFlow<ThemeOptions> = settingsStore.currentTheme

    fun setCurrentTheme(value: ThemeOptions) = settingsStore.setCurrentTheme(value)

    val preferredDarkTheme: StateFlow<DarkThemePreferences> = settingsStore.darkThemePreference

    fun setPreferredDarkTheme(value: DarkThemePreferences) = settingsStore.setDarkThemePreference(value)

    val blockList: Flow<List<String>> = settingsStore.blockListPreference

    suspend fun addBlocklistPattern(pattern: String) {
        settingsStore.addBlocklistPattern(pattern)
        runOnceBlocklistUpdate(di)
    }

    suspend fun removeBlocklistPattern(pattern: String) {
        settingsStore.removeBlocklistPattern(pattern)
        runOnceBlocklistUpdate(di)
    }

    val applyBlocklistToSummaries: StateFlow<Boolean> = settingsStore.applyBlocklistToSummaries

    fun setApplyBlocklistToSummaries(value: Boolean) {
        settingsStore.setApplyBlocklistToSummaries(value)
        runOnceBlocklistUpdate(di)
    }

    val applyBlocklistToLinks: StateFlow<Boolean> = settingsStore.applyBlocklistToLinks

    fun setApplyBlocklistToLinks(value: Boolean) {
        settingsStore.setApplyBlocklistToLinks(value)
        runOnceBlocklistUpdate(di)
    }

    suspend fun setBlockStatusForNewInFeed(
        feedId: Long,
        blockTime: Instant,
    ) {
        feedItemStore.setBlockStatusForNewInFeed(feedId, blockTime)
    }

    val currentSorting: StateFlow<SortingOptions> = settingsStore.currentSorting

    fun setCurrentSorting(value: SortingOptions) = settingsStore.setCurrentSorting(value)

    val feedListGrouping: StateFlow<FeedListGrouping> = settingsStore.feedListGrouping

    fun setFeedListGrouping(value: FeedListGrouping) = settingsStore.setFeedListGrouping(value)

    val feedListLayout: StateFlow<FeedListLayout> = settingsStore.feedListLayout

    fun setFeedListLayout(value: FeedListLayout) = settingsStore.setFeedListLayout(value)

    val showFab: StateFlow<Boolean> = settingsStore.showFab

    fun setShowFab(value: Boolean) = settingsStore.setShowFab(value)

    val feedItemStyle: StateFlow<FeedItemStyle> = settingsStore.feedItemStyle

    fun setFeedItemStyle(value: FeedItemStyle) = settingsStore.setFeedItemStyle(value)

    val swipeAsRead: StateFlow<SwipeAsRead> = settingsStore.swipeAsRead

    fun setSwipeAsRead(value: SwipeAsRead) = settingsStore.setSwipeAsRead(value)

    val syncOnResume: StateFlow<Boolean> = settingsStore.syncOnResume

    fun setSyncOnResume(value: Boolean) = settingsStore.setSyncOnResume(value)

    val syncOnlyOnWifi: StateFlow<Boolean> = settingsStore.syncOnlyOnWifi

    fun setSyncOnlyOnWifi(value: Boolean) = settingsStore.setSyncOnlyOnWifi(value)

    val syncOnlyWhenCharging: StateFlow<Boolean> = settingsStore.syncOnlyWhenCharging

    fun setSyncOnlyWhenCharging(value: Boolean) = settingsStore.setSyncOnlyWhenCharging(value)

    val loadImageOnlyOnWifi = settingsStore.loadImageOnlyOnWifi

    fun setLoadImageOnlyOnWifi(value: Boolean) = settingsStore.setLoadImageOnlyOnWifi(value)

    val showThumbnails = settingsStore.showThumbnails

    fun setShowThumbnails(value: Boolean) = settingsStore.setShowThumbnails(value)

    val useDetectLanguage = settingsStore.useDetectLanguage

    fun setUseDetectLanguage(value: Boolean) = settingsStore.setUseDetectLanguage(value)

    val readAloudAutoContinue = settingsStore.readAloudAutoContinue

    fun setReadAloudAutoContinue(value: Boolean) = settingsStore.setReadAloudAutoContinue(value)

    val fastReading = settingsStore.fastReading

    fun setFastReading(value: Boolean) = settingsStore.setFastReading(value)

    val showComments = settingsStore.showComments

    fun setShowComments(value: Boolean) = settingsStore.setShowComments(value)

    val useDynamicTheme = settingsStore.useDynamicTheme

    fun setUseDynamicTheme(value: Boolean) = settingsStore.setUseDynamicTheme(value)

    val textScale = settingsStore.textScale

    fun setTextScale(value: Float) = settingsStore.setTextScale(value)

    val justifyText = settingsStore.justifyText

    fun setJustifyText(value: Boolean) = settingsStore.setJustifyText(value)

    val readerTextSize = settingsStore.readerTextSize

    fun setReaderTextSize(value: Float) = settingsStore.setReaderTextSize(value)

    val font = settingsStore.font

    fun setFont(value: FontSelection) = settingsStore.setFont(value)

    suspend fun addFont(uri: Uri): Either<AddFontError, Unit> =
        Either.catching(
            onCatch = { e ->
                Log.e(LOG_TAG, "Failed to add user font", e)
                AddFontError(e)
            },
        ) {
            // Add font to the system
            val userFont = fontStore.addFont(uri)

            // Make it the selected font
            setFont(userFont)
        }

    suspend fun removeFont(font: FontSelection): Either<RemoveFontError, Unit> =
        Either.catching(
            onCatch = { e ->
                Log.e(LOG_TAG, "Failed to remove user font", e)
                RemoveFontError(e)
            },
        ) {
            if (font is FontSelection.UserFont) {
                // Set font to default
                setFont(defaultFont)

                // Now remove the font
                fontStore.removeFont(font)
            }
        }

    val fontOptions = fontStore.fontOptions

    val maximumCountPerFeed = settingsStore.maximumCountPerFeed

    fun setMaxCountPerFeed(value: Int) = settingsStore.setMaxCountPerFeed(value)

    val itemOpener
        get() = settingsStore.itemOpener

    fun setItemOpener(value: ItemOpener) = settingsStore.setItemOpener(value)

    val linkOpener = settingsStore.linkOpener

    fun setLinkOpener(value: LinkOpener) = settingsStore.setLinkOpener(value)

    val useInAppAudioPlayer = settingsStore.useInAppAudioPlayer

    fun setUseInAppAudioPlayer(value: Boolean) = settingsStore.setUseInAppAudioPlayer(value)

    val syncFrequency = settingsStore.syncFrequency

    fun setSyncFrequency(value: SyncFrequency) = settingsStore.setSyncFrequency(value)

    val resumeTime: StateFlow<Instant> = sessionStore.resumeTime

    fun setResumeTime(value: Instant) {
        sessionStore.setResumeTime(value)
    }

    val openAISettings = settingsStore.openAiSettings

    fun setOpenAiSettings(value: OpenAISettings) = settingsStore.setOpenAiSettings(value)

    val translationApiSettings = settingsStore.translationApiSettings

    fun setTranslationApiSettings(value: TranslationApiSettings) = settingsStore.setTranslationApiSettings(value)

    val preferredTranslationLanguage = settingsStore.preferredTranslationLanguage

    fun setPreferredTranslationLanguage(value: String) = settingsStore.setPreferredTranslationLanguage(value)

    val translateArticlePreviewsByDefault = settingsStore.translateArticlePreviewsByDefault

    fun setTranslateArticlePreviewsByDefault(value: Boolean) = settingsStore.setTranslateArticlePreviewsByDefault(value)

    val translateArticlesByDefault = settingsStore.translateArticlesByDefault

    fun setTranslateArticlesByDefault(value: Boolean) = settingsStore.setTranslateArticlesByDefault(value)

    val showTitleUnreadCount = settingsStore.showTitleUnreadCount

    fun setShowTitleUnreadCount(value: Boolean) = settingsStore.setShowTitleUnreadCount(value)

    val isOpenDrawerOnFab = settingsStore.openDrawerOnFab

    fun setOpenDrawerOnFab(value: Boolean) = settingsStore.setOpenDrawerOnFab(value)

    val forceSingleColumn = settingsStore.forceSingleColumn

    fun setForceSingleColumn(value: Boolean) = settingsStore.setForceSingleColumn(value)

    /**
     * Returns true if the latest sync timestamp is within the last 10 seconds
     */
    val currentlySyncing: Flow<Boolean>
        get() =
            feedStore
                .getCurrentlySyncingLatestTimestamp()
                .mapLatest { value ->
                    (value ?: Instant.EPOCH).isAfter(Instant.now().minusSeconds(10))
                }.distinctUntilChanged()

    private val currentFeedListArgs: Flow<FeedListArgs> =
        combine(
            currentFeedAndTag,
            minReadTime,
            combine(currentSorting, feedListGrouping) { sorting, grouping -> sorting to grouping },
            feedListFilter,
            search,
        ) { feedAndTag, minReadTime, (currentSorting, grouping), feedListFilter, search ->
            val (feedId, tag) = feedAndTag
            FeedListArgs(
                feedId = feedId,
                tag = tag,
                minReadTime =
                    when (feedId) {
                        ID_SAVED_ARTICLES -> Instant.EPOCH
                        else -> minReadTime
                    },
                newestFirst = currentSorting == SortingOptions.NEWEST_FIRST,
                filter = feedListFilter,
                search = search,
                sorting = currentSorting,
                grouping = grouping,
            )
        }

    @OptIn(ExperimentalCoroutinesApi::class)
    fun getCurrentFeedListItems(): Flow<PagingData<FeedListItem>> =
        currentFeedListArgs.flatMapLatest {
            feedItemStore.getPagedFeedItemsRaw(
                feedId = it.feedId,
                tag = it.tag,
                minReadTime = it.minReadTime,
                sorting = it.sorting,
                grouping = it.grouping,
                filter = it.filter,
                search = it.search,
            )
        }

    /**
     * Groups of the current article list in list order, with their counts. Empty when the list
     * isn't grouped.
     */
    @OptIn(ExperimentalCoroutinesApi::class)
    val feedListGroups: Flow<List<FeedListGroup>> =
        currentFeedListArgs.flatMapLatest {
            when (it.grouping) {
                FeedListGrouping.NONE -> flowOf(emptyList())
                else ->
                    feedItemStore.getFeedListGroups(
                        feedId = it.feedId,
                        tag = it.tag,
                        minReadTime = it.minReadTime,
                        sorting = it.sorting,
                        filter = it.filter,
                        search = it.search,
                        grouping = it.grouping,
                    )
            }
        }

    suspend fun markGroupAsRead(groupKey: String) {
        val (feedId, tag) = currentFeedAndTag.value
        feedItemStore.markGroupAsRead(
            feedId = feedId,
            tag = tag,
            filter = feedListFilter.value,
            search = search.value,
            minReadTime =
                when (feedId) {
                    ID_SAVED_ARTICLES -> Instant.EPOCH
                    else -> minReadTime.value
                },
            grouping = feedListGrouping.value,
            groupKey = groupKey,
        )
        runOnceSyncChainSendRead(di)
    }

    // The article list as it was when an article was opened from it, so swiping between
    // articles follows what the user saw even after opening marks articles as read (which
    // can drop them from an "Unread only" list or move them to another Status group).
    @Volatile
    private var articleSwipeList: List<Long> = emptyList()

    // The list settings the snapshot was taken with. A snapshot from other settings is stale.
    @Volatile
    private var articleSwipeListKey: Any? = null

    private fun currentArticleSwipeListKey(): Any =
        listOf(
            currentFeedAndTag.value,
            currentSorting.value,
            feedListGrouping.value,
            feedListFilter.value,
            search.value,
        )

    /**
     * Remembers the current list's order for swiping between articles. Call before the opened
     * article is marked as read.
     */
    suspend fun captureArticleSwipeList(openedItemId: Long) {
        articleSwipeListKey = currentArticleSwipeListKey()
        articleSwipeList = loadCurrentFeedListIds(alsoIncludeId = openedItemId)
    }

    /**
     * The article is opened from somewhere other than a feed list, such as a playlist: swiping
     * goes through [ids] in this order, until an article is opened from a feed list again.
     */
    fun setArticleSwipeList(
        source: String,
        ids: List<Long>,
    ) {
        articleSwipeListKey = FixedSwipeList(source)
        articleSwipeList = ids
    }

    /**
     * The articles before and after [itemId] in the list the user came from, null at either end.
     */
    suspend fun getArticleSwipeNeighbors(itemId: Long): Pair<Long?, Long?> {
        var list = articleSwipeList
        var index = list.indexOf(itemId)
        val key = currentArticleSwipeListKey()
        // A playlist's order doesn't depend on the feed list's settings
        val fixed = articleSwipeListKey is FixedSwipeList
        if (index < 0 || (!fixed && key != articleSwipeListKey)) {
            // Opened from somewhere else, like a notification, or the list has changed since:
            // use the list as it is now
            list = loadCurrentFeedListIds(alsoIncludeId = itemId)
            articleSwipeListKey = key
            articleSwipeList = list
            index = list.indexOf(itemId)
        }
        if (index < 0) return null to null
        return list.getOrNull(index - 1) to list.getOrNull(index + 1)
    }

    /** Ids of the Feeds list as shown now (feed or folder, Show filter, Today, search), in list order. */
    suspend fun currentFeedListIds(): List<Long> = loadCurrentFeedListIds(alsoIncludeId = ID_UNSET)

    /** The unread articles of the Feeds list as shown now, newest first, for Catch up. */
    suspend fun currentUnreadItems(): List<FeedListItem> {
        val (feedId, tag) = currentFeedAndTag.value
        val ids =
            feedItemStore.getFeedListItemIds(
                feedId = feedId,
                tag = tag,
                minReadTime = minReadTime.value,
                sorting = SortingOptions.NEWEST_FIRST,
                // Not what was just read and the Unread list still shows
                filter =
                    feedListFilter.value.let {
                        PrefsFeedListFilter(saved = it.saved, recentlyRead = false, read = false, today = it.today, downloaded = it.downloaded)
                    },
                search = search.value,
                grouping = FeedListGrouping.NONE,
            )
        // SQLite limits the ids in one query
        return ids.chunked(MAX_IDS_PER_QUERY).flatMap { feedItemStore.getFeedListItemsByIds(it).first() }.filter { it.unread }
    }

    private suspend fun loadCurrentFeedListIds(alsoIncludeId: Long): List<Long> {
        val (feedId, tag) = currentFeedAndTag.value
        return feedItemStore.getFeedListItemIds(
            feedId = feedId,
            tag = tag,
            minReadTime =
                when (feedId) {
                    ID_SAVED_ARTICLES -> Instant.EPOCH
                    else -> minReadTime.value
                },
            sorting = currentSorting.value,
            filter = feedListFilter.value,
            search = search.value,
            grouping = feedListGrouping.value,
            alsoIncludeId = alsoIncludeId,
        )
    }

    /**
     * The order a mark-above/below follows, or null for the plain date orders.
     */
    private fun currentListOrder(before: Boolean): ListOrder? {
        val sorting = currentSorting.value
        val grouping = feedListGrouping.value
        val plainDateOrder =
            grouping == FeedListGrouping.NONE &&
                (sorting == SortingOptions.NEWEST_FIRST || sorting == SortingOptions.OLDEST_FIRST)
        return if (plainDateOrder) null else ListOrder(grouping, sorting, before)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    fun getCurrentWidgetFeedListItems(): Flow<List<FeedListItem>> =
        currentWidgetFeedAndTag.flatMapLatest { (feedId, tag) ->
            feedItemStore.getWidgetFeedListItems(feedId = feedId, tag = tag)
        }

    @OptIn(ExperimentalCoroutinesApi::class)
    fun getCurrentFeedListVisibleItemCount(): Flow<Int> =
        combine(
            currentFeedAndTag,
            minReadTime,
            feedListFilter,
            search,
        ) { feedAndTag, minReadTime, feedListFilter, search ->
            val (feedId, tag) = feedAndTag
            FeedListArgs(
                feedId = feedId,
                tag = tag,
                minReadTime =
                    when (feedId) {
                        ID_SAVED_ARTICLES -> Instant.EPOCH
                        else -> minReadTime
                    },
                newestFirst = false,
                filter = feedListFilter,
                search = search,
            )
        }.flatMapLatest {
            feedItemStore.getFeedItemCountRaw(
                feedId = it.feedId,
                tag = it.tag,
                minReadTime = it.minReadTime,
                filter = it.filter,
                search = it.search,
            )
        }

    val currentArticle: Flow<Article> =
        currentArticleId
            .flatMapLatest { itemId ->
                feedItemStore.getFeedItem(itemId)
            }.mapLatest { item ->
                Article(item = item)
            }

    suspend fun getFeed(feedId: Long): Feed? = feedStore.getFeed(feedId)

    suspend fun getFeed(url: URL): Feed? = feedStore.getFeed(url)

    suspend fun saveFeed(feed: Feed): Long = feedStore.saveFeed(feed)

    suspend fun setBookmarked(
        itemId: Long,
        bookmarked: Boolean,
    ) {
        feedItemStore.setBookmarked(itemId = itemId, bookmarked = bookmarked)
        runOnceSyncChainSendRead(di)
    }

    suspend fun markAsNotified(itemIds: List<Long>) = feedItemStore.markAsNotified(itemIds)

    suspend fun toggleNotifications(
        feedId: Long,
        value: Boolean,
    ) = feedStore.toggleNotifications(feedId, value)

    val feedNotificationSettings: Flow<List<FeedForSettings>> = feedStore.feedForSettings

    suspend fun markAsReadAndNotified(
        itemId: Long,
        readTimeBeforeMinReadTime: Boolean = false,
    ) {
        minReadTime.value.let { minReadTimeValue ->
            if (readTimeBeforeMinReadTime && minReadTimeValue.isAfter(Instant.EPOCH)) {
                // If read time is not EPOCH, one second before so swipe can get rid of it
                feedItemStore.markAsReadAndNotifiedAndOverwriteReadTime(
                    itemId,
                    minReadTimeValue.minusSeconds(1),
                )
            } else {
                feedItemStore.markAsReadAndNotified(itemId)
            }
        }
        runOnceSyncChainSendRead(di)
    }

    suspend fun markAsUnread(itemId: Long) {
        feedItemStore.markAsUnread(itemId)
        syncRemoteStore.setNotSynced(itemId)
        runOnceSyncChainSendRead(di)
    }

    /** Several at once, in one go for sync. */
    suspend fun markAsReadAndNotified(itemIds: List<Long>) {
        for (id in itemIds) feedItemStore.markAsReadAndNotified(id)
        runOnceSyncChainSendRead(di)
    }

    suspend fun markAsUnread(itemIds: List<Long>) {
        for (id in itemIds) {
            feedItemStore.markAsUnread(id)
            syncRemoteStore.setNotSynced(id)
        }
        runOnceSyncChainSendRead(di)
    }

    suspend fun shouldDisplayFullTextForItemByDefault(itemId: Long): Boolean = feedItemStore.getFullTextByDefault(itemId) && youtubeVideoId(getLink(itemId)) == null

    suspend fun getLink(itemId: Long): String? = feedItemStore.getLink(itemId)

    suspend fun getArticleOpener(itemId: Long): ItemOpener =
        when (feedItemStore.getArticleOpener(itemId)) {
            PREF_VAL_OPEN_WITH_BROWSER -> ItemOpener.DEFAULT_BROWSER
            PREF_VAL_OPEN_WITH_CUSTOM_TAB -> ItemOpener.CUSTOM_TAB
            PREF_VAL_OPEN_WITH_READER -> ItemOpener.READER
            PREF_VAL_OPEN_WITH_WEBVIEW -> ItemOpener.WEB_PAGE
            else -> itemOpener.value // Global default
        }

    fun getScreenTitleForFeedOrTag(
        feedId: Long,
        tag: String,
    ) = getUnreadCount(feedId, tag).mapLatest { unreadCount ->
        ScreenTitle(
            title =
                when {
                    feedId > ID_UNSET -> feedStore.getDisplayTitle(feedId)
                    tag.isNotBlank() -> tag
                    else -> null
                },
            type =
                when (feedId) {
                    ID_UNSET -> FeedType.TAG
                    ID_ALL_FEEDS -> FeedType.ALL_FEEDS
                    ID_SAVED_ARTICLES -> FeedType.SAVED_ARTICLES
                    else -> FeedType.FEED
                },
            unreadCount = unreadCount,
        )
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    fun getScreenTitleForCurrentFeedOrTag(): Flow<ScreenTitle> =
        currentFeedAndTag.flatMapLatest { (feedId, tag) ->
            getUnreadCount(feedId, tag).mapLatest { unreadCount ->
                ScreenTitle(
                    title =
                        when {
                            feedId > ID_UNSET -> feedStore.getDisplayTitle(feedId)
                            tag.isNotBlank() -> tag
                            else -> null
                        },
                    type =
                        when {
                            tag.isNotBlank() -> FeedType.TAG
                            feedId == ID_UNSET || feedId == ID_ALL_FEEDS -> FeedType.ALL_FEEDS
                            feedId == ID_SAVED_ARTICLES -> FeedType.SAVED_ARTICLES
                            else -> FeedType.FEED
                        },
                    unreadCount = unreadCount,
                )
            }
        }

    suspend fun deleteFeeds(feedIds: List<Long>) {
        // History: feeds deleted here (sync deletes with deleteFeed)
        runCatching { centralHistory.feedsDeleted(feedIds.mapNotNull { feedStore.getFeed(it) }) }
        feedStore.deleteFeeds(feedIds)
        androidSystemStore.removeDynamicShortcuts(feedIds)
        if (currentFeedAndTag.value.first in feedIds) {
            setCurrentFeedAndTag(ID_ALL_FEEDS, "")
        }
    }

    suspend fun markAllAsReadInFeedOrTag(
        feedId: Long,
        tag: String,
    ) {
        when {
            feedId > ID_UNSET -> feedItemStore.markAllAsReadInFeed(feedId)
            tag.isNotBlank() -> feedItemStore.markAllAsReadInTag(tag)
            else -> feedItemStore.markAllAsRead()
        }
        runOnceSyncChainSendRead(di)
        setMinReadTime(Instant.now())
    }

    /** Marks what was published before [cutoff] as read, in the feed, the folder or everywhere. */
    suspend fun markOlderThanAsReadInFeedOrTag(
        feedId: Long,
        tag: String,
        cutoff: Instant,
    ) {
        when {
            feedId > ID_UNSET -> feedItemStore.markAsReadOlderThanInFeed(feedId, cutoff)
            tag.isNotBlank() -> feedItemStore.markAsReadOlderThanInTag(tag, cutoff)
            else -> feedItemStore.markAsReadOlderThan(cutoff)
        }
        runOnceSyncChainSendRead(di)
        setMinReadTime(Instant.now())
    }

    suspend fun markBeforeAsRead(
        cursor: FeedItemCursor,
        feedId: Long,
        tag: String,
    ) {
        feedItemStore.markAsReadRaw(
            feedId = feedId,
            tag = tag,
            filter = feedListFilter.value,
            search = search.value,
            minReadTime = minReadTime.value,
            descending = SortingOptions.NEWEST_FIRST != currentSorting.value,
            cursor = cursor,
            listOrder = currentListOrder(before = true),
        )
        runOnceSyncChainSendRead(di)
    }

    suspend fun markAfterAsRead(
        cursor: FeedItemCursor,
        feedId: Long,
        tag: String,
    ) {
        feedItemStore.markAsReadRaw(
            feedId = feedId,
            tag = tag,
            filter = feedListFilter.value,
            search = search.value,
            minReadTime = minReadTime.value,
            descending = SortingOptions.NEWEST_FIRST == currentSorting.value,
            cursor = cursor,
            listOrder = currentListOrder(before = false),
        )
        runOnceSyncChainSendRead(di)
    }

    val allTags: Flow<List<String>> = feedStore.allTags

    fun getPagedNavDrawerItems(): Flow<PagingData<FeedUnreadCount>> =
        expandedTags.flatMapLatest {
            feedStore.getPagedNavDrawerItems(it)
        }

    val getUnreadBookmarksCount
        get() =
            feedItemStore.getFeedItemCountRaw(
                feedId = ID_SAVED_ARTICLES,
                tag = "",
                minReadTime = Instant.EPOCH,
                filter = emptyFeedListFilter,
                search = "",
            )

    @OptIn(ExperimentalCoroutinesApi::class)
    fun getCurrentlyVisibleFeedTitles(): Flow<List<FeedTitle>> =
        currentFeedAndTag.flatMapLatest { (feedId, tag) ->
            feedStore.getFeedTitles(feedId, tag)
        }

    val expandedTags: StateFlow<Set<String>> = sessionStore.expandedTags

    fun toggleTagExpansion(tag: String) = sessionStore.toggleTagExpansion(tag)

    /** Opens every tag (folder) in the navigation drawer. */
    suspend fun expandAllTags() {
        val tags = feedStore.allTags.first()
        sessionStore.setExpandedTags(tags.filterTo(mutableSetOf()) { it.isNotEmpty() })
    }

    /** Closes every tag (folder) in the navigation drawer. */
    fun collapseAllTags() = sessionStore.setExpandedTags(emptySet())

    fun ensurePeriodicSyncConfigured() {
        schedulePeriodicRssSync(di = di, replace = false)
    }

    fun getFeedsItemsWithDefaultFullTextNeedingDownload(): Flow<List<FeedItemIdWithLink>> = feedItemStore.getFeedsItemsWithDefaultFullTextNeedingDownload()

    suspend fun markAsFullTextDownloaded(feedItemId: Long) = feedItemStore.markAsFullTextDownloaded(feedItemId)

    fun getFeedItemsNeedingNotifying(): Flow<List<Long>> = feedItemStore.getFeedItemsNeedingNotifying()

    suspend fun remoteMarkAsRead(
        feedUrl: URL,
        articleGuid: String,
    ) {
        // Always write a remoteReadMark - this is part of concurrency mitigation
        syncRemoteStore.addRemoteReadMark(feedUrl = feedUrl, articleGuid = articleGuid)
        // But also try to get an existing ID and set
        feedItemStore.getFeedItemId(feedUrl = feedUrl, articleGuid = articleGuid)?.let { itemId ->
            syncRemoteStore.setSynced(itemId)
            feedItemStore.markAsReadAndNotified(itemId = itemId, readTime = remoteReadTime())
        }
    }

    /**
     * Read time for an article read on another device. Just before [minReadTime], so it leaves
     * the Unread list at once instead of staying there, dimmed, as if it had been read here
     * while the list was open.
     */
    private fun remoteReadTime(): Instant =
        minReadTime.value.let { cutoff ->
            if (cutoff.isAfter(Instant.EPOCH)) minOf(cutoff.minusSeconds(1), Instant.now()) else Instant.now()
        }

    fun getSyncRemoteFlow(): Flow<SyncRemote?> = syncRemoteStore.getSyncRemoteFlow()

    suspend fun getSyncRemote(): SyncRemote = syncRemoteStore.getSyncRemote()

    suspend fun updateSyncRemote(syncRemote: SyncRemote) {
        syncRemoteStore.updateSyncRemote(syncRemote)
    }

    suspend fun updateSyncRemoteMessageTimestamp(timestamp: Instant) {
        syncRemoteStore.updateSyncRemoteMessageTimestamp(timestamp)
    }

    /**
     * Fork: makes the next sync a full one. Read marks are fetched from the beginning, the
     * remote feed list is applied even if its hash looks unchanged, and every local read mark
     * is sent again. Feeds already known to be deleted elsewhere stay deleted.
     */
    suspend fun prepareForceSync() {
        // Under the sync lock, so a sync already in flight can't write its older SyncRemote back over this reset
        syncMutex.withLock {
            val syncRemote = syncRemoteStore.getSyncRemote()
            if (!syncRemote.hasSyncChain()) return
            syncRemoteStore.deleteAllReadStatusSyncs()
            syncRemoteStore.updateSyncRemote(
                syncRemote.copy(
                    latestMessageTimestamp = Instant.EPOCH,
                    lastFeedsRemoteHash = 0,
                ),
            )
        }
    }

    suspend fun getFeedItemsWithoutSyncedReadMark(): List<FeedItemForReadMark> = syncRemoteStore.getFeedItemsWithoutSyncedReadMark()

    suspend fun setSynced(feedItemId: Long) {
        syncRemoteStore.setSynced(feedItemId)
    }

    suspend fun upsertFeed(feedSql: Feed) = feedStore.upsertFeed(feedSql)

    suspend fun loadFeedItem(
        guid: String,
        feedId: Long,
    ): FeedItem? = feedItemStore.loadFeedItem(guid = guid, feedId = feedId)

    suspend fun loadFeedItems(
        feedId: Long,
        guids: List<String>,
    ): List<FeedItem> = feedItemStore.loadFeedItems(feedId, guids)

    suspend fun upsertFeedItems(
        itemsWithText: List<Pair<FeedItem, String>>,
        block: suspend (FeedItem, String) -> Unit,
    ) {
        feedItemStore.upsertFeedItems(itemsWithText, block)
    }

    suspend fun getItemsToBeCleanedFromFeed(
        feedId: Long,
        keepCount: Int,
    ) = feedItemStore.getItemsToBeCleanedFromFeed(feedId = feedId, keepCount = keepCount)

    suspend fun deleteFeedItems(ids: List<Long>) {
        feedItemStore.deleteFeedItems(ids)
        offlineFiles.deleteDownloads(ids)
    }

    suspend fun deleteStaleRemoteReadMarks() {
        syncRemoteStore.deleteStaleRemoteReadMarks(Instant.now())
    }

    suspend fun getGuidsWhichAreSyncedAsReadInFeed(feed: Feed) = syncRemoteStore.getGuidsWhichAreSyncedAsReadInFeed(feed.url)

    suspend fun applyRemoteReadMarks() {
        val toBeApplied = syncRemoteStore.getRemoteReadMarksReadyToBeApplied()
        val itemIds = toBeApplied.map { it.feedItemId }
        feedItemStore.markAsRead(itemIds, readTime = remoteReadTime())
        for (itemId in itemIds) {
            syncRemoteStore.setSynced(itemId)
        }
        syncRemoteStore.deleteAppliedRemoteReadMarks(toBeApplied.map { it.id })
        // Remove stale marks for items that are already read so they don't override a
        // deliberate "mark as unread" on the next sync.
        syncRemoteStore.deleteRemoteReadMarksForReadItems()
    }

    suspend fun replaceWithDefaultSyncRemote() {
        syncRemoteStore.replaceWithDefaultSyncRemote()
    }

    fun getDevices(): Flow<List<SyncDevice>> = syncRemoteStore.getDevices()

    suspend fun replaceDevices(devices: List<SyncDevice>) {
        syncRemoteStore.replaceDevices(devices)
    }

    suspend fun getFeedsOrderedByUrl(): List<Feed> = feedStore.getFeedsOrderedByUrl()

    suspend fun getRemotelySeenFeeds(): List<URL> = syncRemoteStore.getRemotelySeenFeeds()

    suspend fun deleteFeed(url: URL) {
        feedStore.deleteFeed(url)
    }

    suspend fun replaceRemoteFeedsWith(remoteFeeds: List<RemoteFeed>) {
        syncRemoteStore.replaceRemoteFeedsWith(remoteFeeds)
    }

    suspend fun updateDeviceList(): Either<ErrorResponse, DeviceListResponse> = syncClient.getDevices()

    suspend fun joinSyncChain(
        syncCode: String,
        secretKey: String,
    ): Either<ErrorResponse, String> =
        try {
            sync2Client.join(syncCode = syncCode, secretKey = secretKey)
            runOnceSyncChainGetUpdates(di)
            Either.Right(syncCode)
        } catch (e: Exception) {
            Log.e(LOG_TAG, "joinSyncChain", e)
            Either.Left(ErrorResponse(999, e.message, e))
        }

    suspend fun leaveSyncChain() {
        sync2Client.leave()
    }

    suspend fun removeDevice(deviceId: Long) {
        syncClient
            .removeDevice(deviceId = deviceId)
            .onLeft {
                Log.e(LOG_TAG, "removeDevice: ${it.code}, ${it.body}", it.throwable)
            }
    }

    suspend fun startNewSyncChain(): Either<ErrorResponse, Pair<String, String>> =
        try {
            val syncCode = sync2Client.create()
            runOnceSyncChainGetUpdates(di)
            Either.Right(syncCode to getSyncRemote().secretKey)
        } catch (e: Exception) {
            Log.e(LOG_TAG, "startNewSyncChain", e)
            Either.Left(ErrorResponse(999, e.message, e))
        }

    /** Runs Feeder's own sync once (moving over from the old chain first if needed). */
    suspend fun syncNow(): Boolean = sync2Client.sync()

    suspend fun forceSync() = sync2Client.forceSync()

    suspend fun getSync2State() = sync2Client.getState()

    /** Deletes articles for good, here and (after the next sync) on every other device. */
    suspend fun deleteArticlesForGood(itemIds: List<Long>): DeletedArticles {
        val deleted = sync2Client.hideItems(itemIds)
        runOnceSyncChainSendRead(di)
        return deleted
    }

    /** Undo for [deleteArticlesForGood]. */
    suspend fun undoDeleteArticles(deleted: DeletedArticles) {
        sync2Client.unhideItems(deleted)
        runOnceSyncChainSendRead(di)
    }

    suspend fun syncLoadFeedIfStale(
        feedId: Long,
        staleTime: Long,
        retryAfter: Instant,
    ) = feedStore.syncLoadFeedIfStale(feedId = feedId, staleTime = staleTime, retryAfter = retryAfter)

    suspend fun syncLoadFeed(
        feedId: Long,
        retryAfter: Instant,
    ): Feed? = feedStore.syncLoadFeed(feedId = feedId, retryAfter = retryAfter)

    suspend fun syncLoadFeedsIfStale(
        tag: String,
        staleTime: Long,
        retryAfter: Instant,
    ) = feedStore.syncLoadFeedsIfStale(tag = tag, staleTime = staleTime, retryAfter = retryAfter)

    suspend fun syncLoadFeedsIfStale(
        staleTime: Long,
        retryAfter: Instant,
    ) = feedStore.syncLoadFeedsIfStale(staleTime = staleTime, retryAfter = retryAfter)

    suspend fun syncLoadFeeds(
        tag: String,
        retryAfter: Instant,
    ): List<Feed> = feedStore.syncLoadFeeds(tag = tag, retryAfter = retryAfter)

    suspend fun syncLoadFeeds(retryAfter: Instant): List<Feed> = feedStore.syncLoadFeeds(retryAfter = retryAfter)

    suspend fun setCurrentlySyncingOn(
        feedId: Long,
        syncing: Boolean,
        lastSync: Instant? = null,
    ) = feedStore.setCurrentlySyncingOn(feedId = feedId, syncing = syncing, lastSync = lastSync)

    val isOpenAdjacent: StateFlow<Boolean> = settingsStore.openAdjacent

    fun setOpenAdjacent(value: Boolean) {
        settingsStore.setOpenAdjacent(value)
    }

    val isPagingMode: StateFlow<Boolean> = settingsStore.isPagingMode

    fun setIsPagingMode(value: Boolean) {
        settingsStore.setIsPagingMode(value)
    }

    val isAnimatedPaging: StateFlow<Boolean> = settingsStore.isAnimatedPaging

    fun setIsAnimatedPaging(value: Boolean) {
        settingsStore.setIsAnimatedPaging(value)
    }

    val showReadingTime: StateFlow<Boolean> = settingsStore.showReadingTime

    fun setShowReadingTime(value: Boolean) {
        settingsStore.setShowReadingTime(value)
    }

    suspend fun updateWordCountFull(
        id: Long,
        wordCount: Int,
    ) {
        feedItemStore.updateWordCountFull(id, wordCount)
    }

    suspend fun duplicateStoryExists(
        id: Long,
        title: String,
        link: String?,
    ): Boolean = feedItemStore.duplicateStoryExists(id = id, title = title, link = link)

    val syncWorkerRunning: StateFlow<Boolean> = sessionStore.syncWorkerRunning

    fun setSyncWorkerRunning(running: Boolean) {
        sessionStore.setSyncWorkerRunning(running)
    }

    val isSyncChainConfigured: Boolean
        get() = sync2Client.isConfigured

    /**
     * Set the retry after time for feeds with the given base URL.
     *
     * If a retry after time is already set, the new time will only be set if it is later than the
     * current value.
     */
    suspend fun setRetryAfterForFeedsWithBaseUrl(
        host: String,
        retryAfter: Instant,
    ) {
        feedStore.setRetryAfterForFeedsWithBaseUrl(host = host, retryAfter = retryAfter)
    }

    companion object {
        private const val LOG_TAG = "FEEDER_REPO"
        private const val MAX_IDS_PER_QUERY = 900
    }
}

private data class FeedListArgs(
    val feedId: Long,
    val tag: String,
    val newestFirst: Boolean,
    val minReadTime: Instant,
    val filter: FeedListFilter,
    val search: String,
    val sorting: SortingOptions = SortingOptions.NEWEST_FIRST,
    val grouping: FeedListGrouping = FeedListGrouping.NONE,
)

// Wrapper class because flow combine doesn't like nulls
@Immutable
data class ScreenTitle(
    val title: String?,
    val type: FeedType,
    val unreadCount: Int,
)

enum class FeedType {
    FEED,
    TAG,
    SAVED_ARTICLES,
    ALL_FEEDS,
}

@Immutable
data class Enclosure(
    val present: Boolean = false,
    val link: String = "",
    val name: String = "",
    val type: String = "",
)

val Enclosure.isImage: Boolean
    get() = type.startsWith("image/")

@Immutable
data class Article(
    val item: FeedItemWithFeed?,
) {
    val id: Long = item?.id ?: ID_UNSET
    val link: String? = item?.link
    val feedDisplayTitle: String = item?.feedDisplayTitle ?: ""
    val title: String = item?.plainTitle ?: ""
    val snippet: String = item?.plainSnippet ?: ""
    val enclosure: Enclosure =
        item?.enclosureLink?.let { link ->
            Enclosure(
                present = true,
                link = link,
                name = item.enclosureFilename ?: "",
                type = item.enclosureType ?: "",
            )
        } ?: Enclosure(
            present = false,
        )
    val author: String? = item?.author
    val pubDate: ZonedDateTime? = item?.pubDate
    val feedId: Long = item?.feedId ?: ID_UNSET
    val feedUrl: String? = item?.feedUrl?.toString()
    val bookmarked: Boolean = item?.bookmarked ?: false

    /** YouTube video of the article link, played in the reader instead of a full text. */
    val youtubeId: String? = youtubeVideoId(item?.link)

    // A YouTube page has no article text to extract, so videos start on the feed's description
    val fullTextByDefault: Boolean = (item?.fullTextByDefault ?: false) && youtubeId == null

    /** Same key as sync and the saved video positions: feedUrl + "\n" + guid. */
    val articleKey: String = VideoPositions.articleKey(feedUrl, item?.guid)
    val wordCount: Int = item?.wordCount ?: 0
    val wordCountFull: Int = item?.wordCountFull ?: 0
    val image: ThumbnailImage? = item?.thumbnailImage
    val isUnread: Boolean = item?.readTime == null

    /** Episode length in seconds from the feed, null when not given. */
    val enclosureDuration: Long? = item?.enclosureDuration
}

enum class TextToDisplay {
    CONTENT,
    LOADING_FULLTEXT,
    FAILED_TO_LOAD_FULLTEXT,
    FAILED_MISSING_BODY,
    FAILED_MISSING_LINK,
    FAILED_NOT_HTML,
    FAILED_FULLTEXT_TOO_LARGE,

    // The site answered with a bot check or refused the app (Ars Technica's AWS WAF captcha, 403, 429)
    FAILED_BLOCKED,
}

/** The key of a swipe list set by [Repository.setArticleSwipeList], such as a playlist's. */
private data class FixedSwipeList(
    val source: String,
)
