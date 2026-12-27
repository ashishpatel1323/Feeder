package com.nononsenseapps.feeder.model

import android.content.Context
import android.content.Intent
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.nononsenseapps.feeder.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/**
 * The players that have no service of their own (the article's podcast bar, a saved video played
 * in its article) put themselves here while they play, so Android sees them as media: media
 * panel, lock screen, headset and Bluetooth buttons. One at a time; the newest wins.
 */
object LooseMedia {
    private val _player = MutableStateFlow<Player?>(null)
    val player: StateFlow<Player?> = _player.asStateFlow()

    /** [player] is playing: show it to Android. Call on the main thread. */
    fun show(
        context: Context,
        player: Player,
    ) {
        _player.value = player
        try {
            context.applicationContext.startService(Intent(context.applicationContext, LooseMediaService::class.java))
        } catch (_: Exception) {
            // Not allowed from the background right now; the session comes with the next play
        }
    }

    /** [player] is gone (stopped or released): its session goes too. */
    fun hide(player: Player) {
        if (_player.value === player) _player.value = null
    }
}

/** The media session for [LooseMedia]'s player. The player is its owner's: only the session is made here. */
@androidx.annotation.OptIn(UnstableApi::class)
class LooseMediaService : MediaSessionService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var session: MediaSession? = null

    override fun onCreate() {
        super.onCreate()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider
                .Builder(this)
                .setNotificationId(NOTIFICATION_ID)
                .setChannelId(CHANNEL_ID)
                .setChannelName(R.string.loose_media_channel)
                .build()
                .apply { setSmallIcon(R.drawable.ic_stat_f) },
        )
        scope.launch {
            LooseMedia.player
                .distinctUntilChanged { a, b -> a === b }
                .collect { player ->
                    session?.let {
                        removeSession(it)
                        it.release()
                    }
                    session = null
                    if (player == null) {
                        stopSelf()
                        return@collect
                    }
                    session =
                        MediaSession
                            .Builder(this@LooseMediaService, player)
                            // Read aloud, playlists, Downloads and YouTube have their own sessions: ids must differ
                            .setId(SESSION_ID)
                            .build()
                            .also { addSession(it) }
                }
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiping the app away while paused ends it; while playing it keeps going
        session?.player?.let { if (!it.playWhenReady) LooseMedia.hide(it) }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        scope.cancel()
        session?.let {
            removeSession(it)
            it.release()
        }
        session = null
        super.onDestroy()
    }

    companion object {
        private const val SESSION_ID = "feeder-loose"
        private const val CHANNEL_ID = "loose-media-playback"
        private const val NOTIFICATION_ID = 2405
    }
}
