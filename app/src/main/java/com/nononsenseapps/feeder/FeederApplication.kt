package com.nononsenseapps.feeder

import android.app.Application
import android.app.job.JobScheduler
import android.content.ContentResolver
import android.content.SharedPreferences
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import androidx.preference.PreferenceManager
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.annotation.ExperimentalCoilApi
import coil3.disk.DiskCache
import coil3.memory.MemoryCache
import coil3.memoryCacheMaxSizePercentWhileInBackground
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import coil3.request.maxBitmapSize
import coil3.size.Size
import com.danielrampelt.coil.ico.IcoDecoder
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.db.room.AppDatabase
import com.nononsenseapps.feeder.db.room.BlocklistDao
import com.nononsenseapps.feeder.db.room.FeedDao
import com.nononsenseapps.feeder.db.room.FeedItemDao
import com.nononsenseapps.feeder.db.room.ReadStatusSyncedDao
import com.nononsenseapps.feeder.db.room.RemoteFeedDao
import com.nononsenseapps.feeder.db.room.RemoteReadMarkDao
import com.nononsenseapps.feeder.db.room.Sync2Dao
import com.nononsenseapps.feeder.db.room.SyncDeviceDao
import com.nononsenseapps.feeder.db.room.SyncRemoteDao
import com.nononsenseapps.feeder.di.androidModule
import com.nononsenseapps.feeder.di.archModelModule
import com.nononsenseapps.feeder.di.networkModule
import com.nononsenseapps.feeder.model.AlwaysUseCacheIfPossibleRequestsInterceptor
import com.nononsenseapps.feeder.model.ForceCacheOnSomeFailuresInterceptor
import com.nononsenseapps.feeder.model.OneRequestPerImageInterceptor
import com.nononsenseapps.feeder.model.PodcastPlayerStateHolder
import com.nononsenseapps.feeder.model.RateLimitedInterceptor
import com.nononsenseapps.feeder.model.ReadAloudQueue
import com.nononsenseapps.feeder.model.SmallImageCache
import com.nononsenseapps.feeder.model.SmallerImageUrlInterceptor
import com.nononsenseapps.feeder.model.TTSStateHolder
import com.nononsenseapps.feeder.model.TooManyRequestsInterceptor
import com.nononsenseapps.feeder.model.UserAgentInterceptor
import com.nononsenseapps.feeder.model.offline.OfflineImageInterceptor
import com.nononsenseapps.feeder.notifications.NotificationsWorker
import com.nononsenseapps.feeder.util.FilePathProvider
import com.nononsenseapps.feeder.util.ToastMaker
import com.nononsenseapps.feeder.util.currentlyUnmetered
import com.nononsenseapps.feeder.util.filePathProvider
import com.nononsenseapps.feeder.util.logDebug
import com.nononsenseapps.jsonfeed.cachingHttpClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.withContext
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okio.Path.Companion.toOkioPath
import org.kodein.di.DI
import org.kodein.di.DIAware
import org.kodein.di.bind
import org.kodein.di.direct
import org.kodein.di.instance
import org.kodein.di.singleton
import java.io.File
import java.util.concurrent.TimeUnit

@OptIn(ExperimentalCoilApi::class)
class FeederApplication :
    Application(),
    DIAware,
    SingletonImageLoader.Factory {
    private val applicationCoroutineScope = ApplicationCoroutineScope()

    // Lazy: its init reads SharedPreferences, which needs the base context attached first
    private val ttsStateHolder by lazy { TTSStateHolder(this, applicationCoroutineScope) }
    private val podcastPlayerStateHolder = PodcastPlayerStateHolder(this, applicationCoroutineScope)

    override val di by DI.lazy {
        bind<FilePathProvider>() with
            singleton {
                filePathProvider(cacheDir = cacheDir, filesDir = filesDir)
            }
        bind<Application>() with singleton { this@FeederApplication }
        bind<AppDatabase>() with singleton { AppDatabase.getInstance(this@FeederApplication) }
        bind<FeedDao>() with singleton { instance<AppDatabase>().feedDao() }
        bind<FeedItemDao>() with singleton { instance<AppDatabase>().feedItemDao() }
        bind<SyncRemoteDao>() with singleton { instance<AppDatabase>().syncRemoteDao() }
        bind<ReadStatusSyncedDao>() with singleton { instance<AppDatabase>().readStatusSyncedDao() }
        bind<RemoteReadMarkDao>() with singleton { instance<AppDatabase>().remoteReadMarkDao() }
        bind<RemoteFeedDao>() with singleton { instance<AppDatabase>().remoteFeedDao() }
        bind<SyncDeviceDao>() with singleton { instance<AppDatabase>().syncDeviceDao() }
        bind<Sync2Dao>() with singleton { instance<AppDatabase>().sync2Dao() }
        bind<com.nononsenseapps.feeder.db.room.YouTubeVideoMetaDao>() with singleton { instance<AppDatabase>().youTubeVideoMetaDao() }
        bind<BlocklistDao>() with singleton { instance<AppDatabase>().blocklistDao() }

        import(androidModule)

        import(archModelModule)

        bind<ContentResolver>() with singleton { contentResolver }
        bind<JobScheduler>() with singleton { getSystemService(JobScheduler::class.java) }
        bind<ToastMaker>() with
            singleton {
                object : ToastMaker {
                    override suspend fun makeToast(text: String) =
                        withContext(Dispatchers.Main) {
                            Toast.makeText(this@FeederApplication, text, Toast.LENGTH_SHORT).show()
                        }

                    override suspend fun makeToast(resId: Int) =
                        withContext(Dispatchers.Main) {
                            Toast.makeText(this@FeederApplication, resId, Toast.LENGTH_SHORT).show()
                        }
                }
            }
        bind<NotificationManagerCompat>() with singleton { NotificationManagerCompat.from(this@FeederApplication) }
        bind<SharedPreferences>() with
            singleton {
                PreferenceManager.getDefaultSharedPreferences(
                    this@FeederApplication,
                )
            }

        bind<OkHttpClient>() with
            singleton {
                val filePathProvider = instance<FilePathProvider>()
                cachingHttpClient(
                    cacheDirectory = filePathProvider.httpCacheDir,
                    cacheSize = 200L * 1024 * 1024,
                ) {
                    addNetworkInterceptor(UserAgentInterceptor)
                    addNetworkInterceptor(RateLimitedInterceptor)
                    addNetworkInterceptor(ForceCacheOnSomeFailuresInterceptor)
                    addNetworkInterceptor(TooManyRequestsInterceptor)
                    if (BuildConfig.DEBUG) {
                        addInterceptor { chain ->
                            val request = chain.request()
                            logDebug(
                                "FEEDER",
                                "Request ${request.url} headers [${request.headers}]",
                            )

                            chain.proceed(request).also {
                                logDebug(
                                    "FEEDER",
                                    "Response ${it.request.url} code ${it.networkResponse?.code} cached ${it.cacheResponse != null}",
                                )
                            }
                        }
                    }
                }
            }
        bind<ImageLoader>() with
            singleton {
                val filePathProvider = instance<FilePathProvider>()
                val repository = instance<Repository>()
                val okHttpClient =
                    instance<OkHttpClient>()
                        .newBuilder()
                        // Use a separate cache for images so we don't evict feed responses
                        // Note that coil has its own cache, so this is only for the network
                        .cache(Cache(filePathProvider.httpImageCacheDir, 300L * 1024 * 1024))
                        .addInterceptor(AlwaysUseCacheIfPossibleRequestsInterceptor)
                        .addInterceptor { chain ->
                            chain.proceed(
                                // Offline mode: only images already here
                                when (
                                    !repository.offlineMode.value &&
                                        (!repository.loadImageOnlyOnWifi.value || currentlyUnmetered(this@FeederApplication))
                                ) {
                                    true -> chain.request()
                                    false -> {
                                        // Forces only cached responses to be used - if no cache then 504 is thrown
                                        chain
                                            .request()
                                            .newBuilder()
                                            .cacheControl(
                                                CacheControl
                                                    .Builder()
                                                    .onlyIfCached()
                                                    .maxStale(Int.MAX_VALUE, TimeUnit.SECONDS)
                                                    .maxAge(Int.MAX_VALUE, TimeUnit.SECONDS)
                                                    .build(),
                                            ).build()
                                    }
                                },
                            )
                        }.build()

                ImageLoader
                    .Builder(instance())
                    .crossfade(true)
                    // Coil's own threads: lookups start on the caller, so an image already in
                    // memory shows in the first frame instead of fading in again; disk and
                    // network work runs on IO, not on the few CPU threads
                    .maxBitmapSize(Size(2500, 2500))
                    .memoryCacheMaxSizePercentWhileInBackground(0.05)
                    .diskCache(
                        DiskCache
                            .Builder()
                            .directory(filePathProvider.imageCacheDir.toOkioPath())
                            .maxSizeBytes(200L * 1024 * 1024)
                            .build(),
                    ).memoryCache {
                        MemoryCache
                            .Builder()
                            .maxSizeBytes(100 * 1024 * 1024)
                            .build()
                    }.components {
                        add(OneRequestPerImageInterceptor)
                        // Small copies of tiles and icons first, then copies saved for offline reading
                        add(SmallImageCache(filePathProvider.cacheDir.resolve("small_images")))
                        add(OfflineImageInterceptor(instance()))
                        add(SmallerImageUrlInterceptor)
                        add(IcoDecoder.Factory(this@FeederApplication))
                        add(
                            OkHttpNetworkFetcherFactory(
                                callFactory = {
                                    okHttpClient
                                },
                            ),
                        )
                    }.build()
            }
        bind<ApplicationCoroutineScope>() with instance(applicationCoroutineScope)
        import(networkModule)
        bind<TTSStateHolder>() with instance(ttsStateHolder)
        bind<ReadAloudQueue>() with singleton { ReadAloudQueue(di) }
        bind<PodcastPlayerStateHolder>() with instance(podcastPlayerStateHolder)
        bind<NotificationsWorker>() with singleton { NotificationsWorker(di) }
    }

    override fun onCreate() {
        super.onCreate()
        // First, so a crash while starting is logged too (Settings > Crash log)
        com.nononsenseapps.feeder.crashlog.CrashLog
            .install(this)
        @Suppress("DEPRECATION")
        staticFilesDir = filesDir
        // Episodes played in the article screen or a list keep their place like playlist ones
        podcastPlayerStateHolder.positionSink = { itemId, seconds, length ->
            di.direct.instance<com.nononsenseapps.feeder.model.playlists.PlaylistStore>().savePosition(itemId, seconds, length)
        }
        // Paused here, played further on another device: Play carries on from there
        podcastPlayerStateHolder.otherDevicePosition = { itemId ->
            di.direct.instance<com.nononsenseapps.feeder.model.playlists.PlaylistStore>().takeOtherDevicePosition(itemId)
        }
        // The episode's name and picture on Android's media controls, and its key for History
        podcastPlayerStateHolder.infoOf = { itemId ->
            val repository = di.direct.instance<com.nononsenseapps.feeder.archmodel.Repository>()
            repository.getArticle(itemId)?.let { a ->
                val feedImage = if (a.image?.url.isNullOrBlank()) repository.getFeed(a.feedId)?.imageUrl?.toString() else null
                com.nononsenseapps.feeder.model.PodcastEpisodeInfo(
                    title = a.title,
                    feedTitle = a.feedDisplayTitle,
                    artwork = a.image?.url?.takeIf { it.isNotBlank() } ?: feedImage,
                    key = a.articleKey,
                    lengthMs = (a.enclosureDuration ?: 0L) * 1000L,
                )
            }
        }
        // Plays and pauses in History, as audiobooks: the Now playing sheet's listening card counts them
        podcastPlayerStateHolder.onHistory = { episode, action, positionMs, lengthMs, reason ->
            if (episode.key.isNotEmpty()) {
                val clock = com.nononsenseapps.feeder.model.history.ItemHistory.clockText(positionMs.toLong())
                com.nononsenseapps.feeder.model.history.ItemHistory.get(this).record(
                    com.nononsenseapps.feeder.model.history.ItemHistory.PODCAST,
                    episode.key,
                    action,
                    com.nononsenseapps.feeder.model.history.HistoryWhere(
                        p = clock,
                        s = episode.title,
                        f = if (lengthMs > 0) positionMs.toDouble() / lengthMs else -1.0,
                        x = "0:$positionMs",
                    ),
                    reason,
                )
            }
        }
        // History: episodes played outside playlists, and what was there before it existed
        podcastPlayerStateHolder.onPlay = { itemId ->
            di.direct.instance<com.nononsenseapps.feeder.model.history.CentralHistoryRecorder>().itemOpened(itemId)
        }
        di.direct.instance<com.nononsenseapps.feeder.model.history.CentralHistoryRecorder>().backfillOnce()
        // The Continue widget follows what plays and what was opened
        com.nononsenseapps.feeder.widget.ContinueWidgetUpdater
            .startIfPlaced(this)
    }

    override fun onTerminate() {
        applicationCoroutineScope.cancel("Application is being terminated")
        ttsStateHolder.shutdown()
        podcastPlayerStateHolder.shutdown()
        super.onTerminate()
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = di.direct.instance()

    companion object {
        @Deprecated("Only used by an old database migration")
        lateinit var staticFilesDir: File

        private const val LOG_TAG = "FEEDER_APP"
    }
}
