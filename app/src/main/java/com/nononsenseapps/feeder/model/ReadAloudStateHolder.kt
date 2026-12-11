package com.nononsenseapps.feeder.model

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.util.Log
import android.view.textclassifier.TextClassificationManager
import android.view.textclassifier.TextLanguage
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Immutable
import androidx.compose.ui.text.AnnotatedString
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.crashlog.CrashLog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale
import java.util.UUID

@Immutable
data class ReadAloudProgress(
    val articleId: Long? = null,
    val text: String = "",
    val positionMillis: Long = 0,
    val durationMillis: Long = 0,
    val preparationProgress: Float? = null,
    val segment: SpeechSegment? = null,
    // The word being spoken within segment, for word-by-word highlighting
    val word: SpeechSegment? = null,
    val error: String? = null,
    val generatedMillis: Long = 0,
    val isDurationEstimated: Boolean = false,
    val synthesisProgress: Float = 0f,
    val focusRequestId: Long = 0,
    val followSpokenText: Boolean = false,
    val speed: Float = 1f,
    // Why reading paused when it wasn't the pause button in the app (another app's sound,
    // headphones unplugged, a media button); null while playing or after the app's own pause
    val pauseReason: String? = null,
)

/** Speeds offered by the read-aloud player. Playback speed changes keep the highlight in sync. */
val READ_ALOUD_SPEEDS = listOf(0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f, 2.5f, 3f, 3.5f, 4f)

/** Application facade; the foreground service owns the player and its lifetime. */
class TTSStateHolder(
    val context: Context,
    val coroutineScope: CoroutineScope,
) {
    private val _ttsState = MutableStateFlow(PlaybackStatus.STOPPED)
    val ttsState = _ttsState.asStateFlow()
    private val _progress = MutableStateFlow(ReadAloudProgress())
    val progress = _progress.asStateFlow()
    private val _language = MutableStateFlow<LocaleOverride>(AppSetting)
    val language: StateFlow<LocaleOverride> = _language.asStateFlow()
    private val _availableLanguages = MutableStateFlow<List<Locale>>(emptyList())
    val availableLanguages = _availableLanguages.asStateFlow()
    private var request: SpeechRequest? = null
    private var player: ExoPlayer? = null
    private var preparation: Job? = null
    private var ticker: Job? = null
    private var segments = emptyList<SpeechSegment>()

    /**
     * Called once a text read aloud live has been spoken to its end into [File] (from where reading
     * began), with its sentence and word timelines, so it can be kept (the ebook chapter being read).
     * The file goes when read aloud starts something else.
     */
    var onSpoken: ((articleId: Long, text: String, audio: File, segments: List<SpeechSegment>, words: List<SpeechSegment>) -> Unit)? = null
    private var words = emptyList<SpeechSegment>()
    private var playWhenReady = true
    private var cacheDirectory: File? = null
    private var service: ReadAloudService? = null
    private var pendingServiceStart = false
    private var audioBuffer: SpeechAudioBuffer? = null
    private var focusSequence = 0L
    private val preferences by lazy { context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE) }
    private var playbackSpeed = 1f

    // The app itself is pausing (its pause button, a hand-off): no reason is shown for that
    private var appPausing = false

    // A media control (notification, lock screen, headset, watch) is pausing, and which app it is
    private var controllerPausing: String? = null

    // Recent read-aloud events, newest last, for the diagnostics dialog (long-press play)
    private val events = ArrayDeque<String>()
    private val eventClock = java.text.SimpleDateFormat("HH:mm:ss", Locale.US)

    /** Notes what happened, for the diagnostics dialog and the crash log. Any thread. */
    internal fun logEvent(message: String) {
        val line = "${eventClock.format(java.util.Date())} $message"
        synchronized(events) {
            events.addLast(line)
            while (events.size > MAX_EVENTS) events.removeFirst()
        }
        Log.i(LOG_TAG, message)
        CrashLog.breadcrumb("Read aloud", message)
    }

    /** A media control pauses the player in [pause]; [packageName] is the app that sent it, if known. */
    internal fun pauseFromController(
        packageName: String?,
        pause: () -> Unit,
    ) {
        controllerPausing = packageName ?: "unknown"
        try {
            pause()
        } finally {
            controllerPausing = null
        }
    }

    private fun pauseReasonText(reason: Int): String? {
        val controller = controllerPausing
        return when {
            appPausing -> null
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> context.getString(R.string.read_aloud_paused_audio_focus)
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> context.getString(R.string.read_aloud_paused_noisy)
            controller != null -> context.getString(R.string.read_aloud_paused_media_control, appLabel(controller))
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST -> null
            else -> context.getString(R.string.read_aloud_paused_other, reason)
        }
    }

    private fun appLabel(packageName: String): String =
        when (packageName) {
            context.packageName -> context.getString(R.string.read_aloud_paused_by_notification)
            else ->
                runCatching {
                    val pm = context.packageManager
                    pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString()
                }.getOrDefault(packageName)
        }

    private fun reasonName(reason: Int): String =
        when (reason) {
            Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST -> "user request"
            Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "audio focus lost"
            Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "audio becoming noisy"
            Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE -> "remote"
            Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "end of media item"
            Player.PLAY_WHEN_READY_CHANGE_REASON_SUPPRESSED_TOO_LONG -> "suppressed too long"
            else -> "reason $reason"
        }

    private fun positionText(): String {
        val p = _progress.value
        val made = if (p.isDurationEstimated) " (made ${formatMillis(p.generatedMillis)}, ${(p.synthesisProgress * 100).toInt()}%)" else ""
        return "at ${formatMillis(p.positionMillis)}$made"
    }

    private fun formatMillis(millis: Long): String = "%d:%02d".format(Locale.ROOT, millis / 60_000, millis / 1000 % 60)

    /** Moves read aloud between articles in the list; set by [ReadAloudQueue]. */
    interface ArticleNavigator {
        fun hasPrevious(): Boolean

        fun hasNext(): Boolean

        fun previous()

        fun next()

        fun onArticleFinished(articleId: Long)

        /** Whether reading goes on when the user moves to another article, as a playlist does. */
        val goesOnWhenLeft: Boolean
            get() = false
    }

    var articleNavigator: ArticleNavigator? = null

    /**
     * The user moved away from the article being read aloud (swiped to another article, flipped
     * to another card): reading stops, since it is no longer about what is on screen. Articles in
     * [stayingOn] are still on screen. A playlist (also in the car) is meant to go on by itself,
     * so it keeps playing; so do ebooks and ZIM pages, which have negative ids.
     */
    fun stopOnLeavingArticle(stayingOn: Collection<Long> = emptyList()) {
        val id = _progress.value.articleId ?: return
        if (id <= 0 || id in stayingOn) return
        if (articleNavigator?.goesOnWhenLeft == true) return
        logEvent("Stopped: moved away from the article")
        stop()
    }

    /**
     * Used when no screen set [articleNavigator]: the feed's article queue. Kept apart so that
     * creating the queue (when the read-aloud service first starts) can't replace the navigator
     * of a screen that is reading, such as an ebook's chapters.
     */
    var defaultNavigator: ArticleNavigator? = null

    /** Reading of a flip card that the article screen continues in the full article. */
    data class Handoff(
        val articleId: Long,
        // The sentence being spoken, found again in the article; null starts from the top
        val sentence: String?,
        val createdAt: Long = System.currentTimeMillis(),
    )

    private var handoff: Handoff? = null

    /**
     * Pauses reading of [articleId] so that the article screen, once it shows its text, goes on
     * reading from [sentence] there.
     */
    fun handOff(
        articleId: Long,
        sentence: String?,
    ) {
        handoff = Handoff(articleId, sentence)
        pause()
    }

    /** The hand-off for [articleId], once; null when there is none or it is stale. */
    fun takeHandoff(articleId: Long): Handoff? {
        val pending = handoff?.takeIf { it.articleId == articleId } ?: return null
        handoff = null
        val fresh = System.currentTimeMillis() - pending.createdAt < HANDOFF_MAX_AGE_MS
        return pending.takeIf { fresh && _progress.value.articleId == articleId }
    }

    init {
        coroutineScope.launch(Dispatchers.IO) {
            val saved = preferences.getFloat(PREF_SPEED, 1f).coerceIn(MIN_SPEED, MAX_SPEED)
            withContext(Dispatchers.Main.immediate) {
                playbackSpeed = saved
                player?.playbackParameters = PlaybackParameters(saved)
                _progress.value = _progress.value.copy(speed = saved)
            }
        }
    }

    /** Changes speed in the player, not the engine, so the synthesized timeline stays valid. */
    fun setSpeed(speed: Float) {
        val value = speed.coerceIn(MIN_SPEED, MAX_SPEED)
        coroutineScope.launch(Dispatchers.Main.immediate) {
            playbackSpeed = value
            player?.playbackParameters = PlaybackParameters(value)
            _progress.value = _progress.value.copy(speed = value)
        }
        coroutineScope.launch(Dispatchers.IO) {
            preferences.edit { putFloat(PREF_SPEED, value) }
        }
    }

    fun requestSpokenTextFocus(): Long? {
        val current = _progress.value
        val articleId = current.articleId ?: return null
        _progress.value =
            current.copy(
                focusRequestId = ++focusSequence,
                followSpokenText = true,
                segment = current.segment ?: segments.lastOrNull { it.startMillis <= current.positionMillis },
            )
        return articleId
    }

    fun stopFollowingSpokenText() {
        _progress.value = _progress.value.copy(followSpokenText = false)
    }

    private val artwork by lazy {
        runCatching {
            val size = 256
            val drawable = context.packageManager.getApplicationIcon(context.packageName)
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(Canvas(bitmap))
            ByteArrayOutputStream().use { output ->
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)
                output.toByteArray()
            }
        }.getOrNull()
    }

    fun tts(
        textArray: List<AnnotatedString>,
        useDetectLanguage: Boolean,
        articleId: Long,
        title: String = "",
        author: String = "",
        feedTitle: String = "",
        startOffset: Int = 0,
    ) {
        val text = textArray.filterNot { it.isBlank() }.joinToString("\n\n") { it.text }
        if (text.isBlank()) return
        start(SpeechRequest(articleId, text, useDetectLanguage, title, author, feedTitle, startOffset.coerceIn(0, text.length - 1)))
    }

    /**
     * Reads [text] from audio made earlier ([prepared], e.g. an ebook chapter prepared ahead), so
     * nothing has to be synthesized before it plays.
     */
    fun playPrepared(
        articleId: Long,
        text: String,
        prepared: PreparedSpeech,
        useDetectLanguage: Boolean,
        title: String = "",
        author: String = "",
        feedTitle: String = "",
        startOffset: Int = 0,
    ) {
        if (text.isBlank()) return
        start(SpeechRequest(articleId, text, useDetectLanguage, title, author, feedTitle, startOffset.coerceIn(0, text.length - 1), prepared))
    }

    private fun start(next: SpeechRequest) {
        val text = next.text
        val articleId = next.articleId
        coroutineScope.launch(Dispatchers.Main.immediate) {
            logEvent("Start article ${next.articleId}${if (next.prepared != null) " (prepared audio)" else ""}, ${next.text.length} characters, ${playbackSpeed}x")
            request = next
            playWhenReady = true
            _ttsState.value = PlaybackStatus.PLAYING
            _progress.value = ReadAloudProgress(articleId = articleId, text = text, preparationProgress = 0f, followSpokenText = true, focusRequestId = ++focusSequence, speed = playbackSpeed)
            try {
                pendingServiceStart = true
                ContextCompat.startForegroundService(context, Intent(context, ReadAloudService::class.java).setAction(ReadAloudService.ACTION_PREPARE))
            } catch (e: Exception) {
                pendingServiceStart = false
                fail(e)
            }
        }
    }

    internal fun attach(
        service: ReadAloudService,
        player: ExoPlayer,
    ) {
        ticker?.cancel()
        this.service = service
        this.player = player
        player.playbackParameters = PlaybackParameters(playbackSpeed)
        player.addListener(
            object : Player.Listener {
                override fun onPlayWhenReadyChanged(
                    playWhenReady: Boolean,
                    reason: Int,
                ) {
                    if (request != null) {
                        val source =
                            when {
                                appPausing -> "app"
                                controllerPausing != null -> "media control $controllerPausing"
                                else -> reasonName(reason)
                            }
                        logEvent("${if (playWhenReady) "Play" else "Pause"} ($source) ${positionText()}")
                        _progress.value = _progress.value.copy(pauseReason = if (playWhenReady) null else pauseReasonText(reason))
                    }
                    controllerPausing = null
                    if (_progress.value.preparationProgress != null && request != null) {
                        this@TTSStateHolder.playWhenReady = playWhenReady
                        _ttsState.value = if (playWhenReady) PlaybackStatus.PLAYING else PlaybackStatus.PAUSED
                    }
                }

                override fun onEvents(
                    player: Player,
                    events: Player.Events,
                ) {
                    if (request != null && events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED)) {
                        val state =
                            when (player.playbackState) {
                                Player.STATE_BUFFERING -> "Waiting for audio"
                                Player.STATE_READY -> "Ready"
                                Player.STATE_ENDED -> "Ended"
                                else -> "Idle"
                            }
                        logEvent("$state ${positionText()}")
                    }
                    if (_progress.value.preparationProgress == null && _progress.value.error == null && request != null) {
                        _ttsState.value =
                            if (player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE) PlaybackStatus.PLAYING else PlaybackStatus.PAUSED
                        updatePosition()
                    }
                    val finished = request
                    if (finished != null &&
                        events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED) &&
                        player.playbackState == Player.STATE_ENDED &&
                        !_progress.value.isDurationEstimated &&
                        _progress.value.error == null
                    ) {
                        (articleNavigator ?: defaultNavigator)?.onArticleFinished(finished.articleId)
                    }
                }

                override fun onPlayerError(error: PlaybackException) {
                    fail(error)
                }
            },
        )
        ticker =
            coroutineScope.launch(Dispatchers.Main.immediate) {
                while (isActive) {
                    updatePosition()
                    delay(100)
                }
            }
    }

    internal fun prepare() {
        // Only a user request through tts() may start or replace synthesis.
        if (!pendingServiceStart) {
            if (request == null) service?.stopSelf()
            return
        }
        pendingServiceStart = false
        val current =
            request ?: run {
                service?.stopSelf()
                return
            }
        val previous = preparation
        audioBuffer?.abort()
        audioBuffer = null
        previous?.cancel()
        service?.setArticle(current.articleId)
        player?.stop()
        player?.clearMediaItems()
        player?.playWhenReady = playWhenReady
        segments = emptyList()
        words = emptyList()
        current.prepared?.let { prepared ->
            preparation = null
            startPreparedPlayback(current, prepared)
            return
        }
        preparation =
            coroutineScope.launch(Dispatchers.Main.immediate) {
                try {
                    previous?.join()
                    // Each job owns a separate engine and directory so stale callbacks cannot
                    // corrupt a replacement article or language-change request.
                    val directory =
                        withContext(Dispatchers.IO) {
                            File(context.cacheDir, "read-aloud").apply { mkdirs() }.let { root ->
                                root.listFiles()?.forEach { it.deleteRecursively() }
                                File(root, UUID.randomUUID().toString()).apply { mkdirs() }
                            }
                        }
                    cacheDirectory = directory
                    val audio = File(directory, "article.wav")
                    // No limit on the whole text: a long ebook chapter on a slow voice takes many
                    // minutes, and each sentence has its own time limit (synthesizeSpeech)
                    val (timeline, spokenWords) = synthesize(current, directory, audio)
                    if (request !== current) return@launch
                    onSpoken?.invoke(current.articleId, current.text, audio, timeline, spokenWords)
                    segments = timeline
                    logEvent("All audio made: ${timeline.size} sentences")
                    val duration = timeline.lastOrNull()?.endMillis ?: error("No speech audio")
                    _progress.value = _progress.value.copy(durationMillis = duration, generatedMillis = duration, isDurationEstimated = false)
                } catch (e: TimeoutCancellationException) {
                    if (request === current) fail(e)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if (request === current) fail(e)
                }
            }
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private fun startProgressivePlayback(
        current: SpeechRequest,
        buffer: SpeechAudioBuffer,
    ) {
        audioBuffer = buffer
        val item =
            MediaItem
                .Builder()
                .setMediaId(current.articleId.toString())
                .setUri(android.net.Uri.fromFile(buffer.file))
                .setMediaMetadata(
                    MediaMetadata
                        .Builder()
                        .setTitle(current.title.ifBlank { context.getString(R.string.read_article) })
                        .setArtist(current.feedTitle.ifBlank { current.author }.ifBlank { context.getString(R.string.app_name) })
                        .setArtworkData(artwork, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                        .build(),
                ).build()
        _progress.value = _progress.value.copy(preparationProgress = null)
        player?.apply {
            setMediaSource(speechMediaSource(buffer, item))
            playbackParameters = PlaybackParameters(playbackSpeed)
            prepare()
            playWhenReady = this@TTSStateHolder.playWhenReady
        }
    }

    private fun startPreparedPlayback(
        current: SpeechRequest,
        prepared: PreparedSpeech,
    ) {
        if (!prepared.audio.isFile || prepared.segments.isEmpty()) {
            fail(IllegalStateException("Prepared audio is missing"))
            return
        }
        segments = prepared.segments
        words = prepared.words
        val startAt = prepared.segments.firstOrNull { it.end > current.startOffset }?.startMillis ?: 0L
        val item =
            MediaItem
                .Builder()
                .setMediaId(current.articleId.toString())
                .setUri(android.net.Uri.fromFile(prepared.audio))
                .setMediaMetadata(
                    MediaMetadata
                        .Builder()
                        .setTitle(current.title.ifBlank { context.getString(R.string.read_article) })
                        .setArtist(current.feedTitle.ifBlank { current.author }.ifBlank { context.getString(R.string.app_name) })
                        .setArtworkData(artwork, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                        .build(),
                ).build()
        _progress.value =
            _progress.value.copy(
                preparationProgress = null,
                durationMillis = prepared.durationMillis,
                generatedMillis = prepared.durationMillis,
                isDurationEstimated = false,
                synthesisProgress = 1f,
                positionMillis = startAt,
            )
        player?.apply {
            setMediaItem(item, startAt)
            playbackParameters = PlaybackParameters(playbackSpeed)
            prepare()
            playWhenReady = this@TTSStateHolder.playWhenReady
        }
    }

    private suspend fun synthesize(
        current: SpeechRequest,
        directory: File,
        audio: File,
    ): Pair<List<SpeechSegment>, List<SpeechSegment>> {
        var speech = openSpeechEngine(context, current.text, _language.value, current.detectLanguage)
        try {
            _availableLanguages.value = speech.available
            val parts = speechParts(current.text, speech.locale, current.startOffset).ifEmpty { error("No text to read") }
            val readStart = parts.first().start
            var buffer: SpeechAudioBuffer? = null
            var finished = false
            try {
                val made =
                    synthesizeSpeech(
                        speech.engine,
                        current.text,
                        parts,
                        directory,
                        audio,
                        reopenEngine = {
                            // A hung engine rarely answers again: start a fresh one
                            speech.shutdown()
                            openSpeechEngine(context, current.text, _language.value, current.detectLanguage).also { speech = it }.engine
                        },
                        onEvent = ::logEvent,
                    ) { made ->
                        val streaming = buffer ?: SpeechAudioBuffer(audio, made.wave.audioFormat()).also { buffer = it }
                        streaming.publish(made.wave.sizeBytes(), finished = made.isLast)
                        val end = made.timeline.last().endMillis
                        withContext(Dispatchers.Main.immediate) {
                            if (request === current) {
                                segments = made.timeline
                                words = made.words
                                val fraction = (made.part.end - readStart).toDouble() / (current.text.length - readStart)
                                _progress.value =
                                    _progress.value.copy(
                                        durationMillis = (end / fraction).toLong().coerceAtLeast(end),
                                        generatedMillis = end,
                                        isDurationEstimated = !made.isLast,
                                        synthesisProgress = fraction.toFloat(),
                                    )
                                if (audioBuffer !== streaming) startProgressivePlayback(current, streaming)
                            }
                        }
                    }
                finished = true
                return made
            } finally {
                if (!finished) buffer?.abort()
            }
        } finally {
            speech.shutdown()
        }
    }

    fun resumeIfPausedOn(articleId: Long): Boolean {
        if (_ttsState.value != PlaybackStatus.PAUSED || _progress.value.articleId != articleId) return false
        play()
        return true
    }

    fun play() {
        coroutineScope.launch(Dispatchers.Main.immediate) {
            playWhenReady = true
            if (_progress.value.error != null) {
                request?.let { tts(listOf(AnnotatedString(it.text)), it.detectLanguage, it.articleId, it.title, it.author, it.feedTitle, it.startOffset) }
            } else {
                player?.let {
                    if (it.playbackState == Player.STATE_ENDED) it.seekTo(0)
                    if (it.playbackState == Player.STATE_IDLE && it.mediaItemCount > 0) it.prepare()
                    it.play()
                }
                if (request != null) _ttsState.value = PlaybackStatus.PLAYING
            }
        }
    }

    fun pause() {
        coroutineScope.launch(Dispatchers.Main.immediate) {
            playWhenReady = false
            appPausing = true
            try {
                player?.pause()
            } finally {
                appPausing = false
            }
            if (request != null) _ttsState.value = PlaybackStatus.PAUSED
        }
    }

    fun seekTo(positionMillis: Long) {
        coroutineScope.launch(Dispatchers.Main.immediate) {
            if (_progress.value.preparationProgress == null) {
                player?.seekTo(positionMillis.coerceIn(0, _progress.value.generatedMillis))
                updatePosition()
            }
        }
    }

    /**
     * Jumps to [offset] in [text] when that part is already prepared for this article.
     * Returns false when reading has to be started again from there instead.
     */
    fun playFromPreparedText(
        articleId: Long,
        text: String,
        offset: Int,
    ): Boolean {
        val current = _progress.value
        val speaking = request ?: return false
        if (current.articleId != articleId || current.text != text || current.error != null || current.preparationProgress != null) return false
        val first = segments.firstOrNull() ?: return false
        // Text before the first prepared sentence was never synthesized
        if (offset < first.start && speaking.startOffset > 0) return false
        val target = segments.firstOrNull { it.end > offset } ?: return false
        _progress.value = current.copy(followSpokenText = true)
        seekTo(target.startMillis)
        play()
        return true
    }

    fun skipNext() {
        val position = _progress.value.positionMillis
        seekTo(segments.firstOrNull { it.startMillis > position + 50 }?.startMillis ?: _progress.value.durationMillis)
    }

    fun setLanguage(lang: LocaleOverride) {
        coroutineScope.launch(Dispatchers.Main.immediate) {
            _language.value = lang
            request?.let { tts(listOf(AnnotatedString(it.text)), it.detectLanguage, it.articleId, it.title, it.author, it.feedTitle, it.startOffset) }
        }
    }

    fun stop() {
        coroutineScope.launch(Dispatchers.Main.immediate) {
            val pending = preparation
            audioBuffer?.abort()
            audioBuffer = null
            pending?.cancel()
            pendingServiceStart = false
            request = null
            player?.stop()
            player?.clearMediaItems()
            _ttsState.value = PlaybackStatus.STOPPED
            _progress.value = ReadAloudProgress(speed = playbackSpeed)
            segments = emptyList()
            words = emptyList()
            val directory = cacheDirectory
            cacheDirectory = null
            coroutineScope.launch(Dispatchers.IO) {
                pending?.join()
                directory?.deleteRecursively()
                withContext(Dispatchers.Main.immediate) {
                    if (preparation === pending) preparation = null
                }
            }
            service?.stopForeground(android.app.Service.STOP_FOREGROUND_REMOVE)
            service?.stopSelf()
        }
    }

    private fun updatePosition() {
        val player = player ?: return
        if (_progress.value.preparationProgress != null || _progress.value.error != null || request == null) return
        val position = player.currentPosition.coerceAtLeast(0)
        _progress.value = _progress.value.copy(positionMillis = position, segment = segments.segmentAt(position), word = words.segmentAt(position))
    }

    private fun fail(error: Exception) {
        if (request == null) return
        preparation?.cancel()
        audioBuffer?.abort()
        Log.e(LOG_TAG, "Read-aloud failed", error)
        logEvent("Failed ${positionText()}: ${error.message ?: error.javaClass.simpleName}")
        player?.pause()
        _ttsState.value = PlaybackStatus.PAUSED
        _progress.value =
            _progress.value.copy(preparationProgress = null, error = context.getString(R.string.read_aloud_failed_reason, error.message ?: error.javaClass.simpleName), segment = null, word = null)
        service?.stopForeground(android.app.Service.STOP_FOREGROUND_REMOVE)
    }

    internal fun detach(owner: ReadAloudService) {
        if (service !== owner) return
        audioBuffer?.abort()
        audioBuffer = null
        ticker?.cancel()
        val pending = preparation
        pending?.cancel()
        player = null
        service = null
        segments = emptyList()
        words = emptyList()
        // A new user request may already be starting a replacement service instance.
        if (!pendingServiceStart) {
            request = null
            _ttsState.value = PlaybackStatus.STOPPED
            _progress.value = ReadAloudProgress(speed = playbackSpeed)
        }
        val directory = cacheDirectory
        cacheDirectory = null
        coroutineScope.launch(Dispatchers.IO) {
            pending?.join()
            directory?.deleteRecursively()
        }
    }

    fun shutdown() = stop()

    /** Read-aloud state as Android sees it, for the diagnostics dialog. */
    fun diagnostics(): String =
        "App state: ${_ttsState.value}\n" +
            "Recent events, newest first:\n" + synchronized(events) { events.reversed().joinToString("\n") } + "\n\n" +
            (service?.diagnostics() ?: "Read-aloud service: not running")

    private data class SpeechRequest(
        val articleId: Long,
        val text: String,
        val detectLanguage: Boolean,
        val title: String,
        val author: String,
        val feedTitle: String,
        // Where in text reading started, for "read aloud from here"
        val startOffset: Int = 0,
        // Audio made earlier for this text; nothing is synthesized when set
        val prepared: PreparedSpeech? = null,
    )

    companion object {
        private const val LOG_TAG = "FEEDER_READ_ALOUD"
        private const val PREFERENCES_NAME = "read_aloud"
        private const val PREF_SPEED = "playback_speed"
        private const val MIN_SPEED = 0.5f
        private const val MAX_SPEED = 4f
        private const val HANDOFF_MAX_AGE_MS = 15_000L
        private const val MAX_EVENTS = 40
    }
}

fun Context.getLocales(): Sequence<Locale> =
    sequence {
        val locales = resources.configuration.locales

        for (i in 0 until locales.size()) {
            yield(locales[i])
        }
    }

@RequiresApi(Build.VERSION_CODES.Q)
fun Context.detectLocaleFromText(
    text: CharSequence,
    minConfidence: Float = 80.0f,
): Sequence<LocaleWithConfidence> {
    val textClassificationManager = getSystemService(TextClassificationManager::class.java)
    val textClassifier = textClassificationManager.textClassifier

    val textRequest = TextLanguage.Request.Builder(text).build()
    val detectedLanguage = textClassifier.detectLanguage(textRequest)

    return sequence {
        for (i in 0 until detectedLanguage.localeHypothesisCount) {
            val localeDetected = detectedLanguage.getLocale(i)
            val confidence = detectedLanguage.getConfidenceScore(localeDetected) * 100.0f
            if (confidence >= minConfidence) {
                yield(
                    LocaleWithConfidence(
                        locale = localeDetected.toLocale(),
                        confidence = confidence,
                    ),
                )
            }
        }
    }
}

data class LocaleWithConfidence(
    val locale: Locale,
    val confidence: Float,
)

/** Speech audio made ahead of time, with when each sentence and word starts in it. */
data class PreparedSpeech(
    val audio: File,
    val segments: List<SpeechSegment>,
    val words: List<SpeechSegment>,
    val durationMillis: Long,
)

enum class PlaybackStatus {
    STOPPED,
    PAUSED,
    PLAYING,
}

@Immutable
sealed class LocaleOverride

@Immutable
object AppSetting : LocaleOverride()

@Immutable
object ForcedAuto : LocaleOverride()

@Immutable
data class ForcedLocale(
    val locale: Locale,
) : LocaleOverride()
