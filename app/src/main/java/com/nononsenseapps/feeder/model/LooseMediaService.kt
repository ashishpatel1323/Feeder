package com.nononsenseapps.feeder.model

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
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

/**
 * A [LooseMedia] player that skips back and ahead by set amounts (a podcast: 10 and 30 s). Its
 * session shows them as the media card's two side buttons, where previous and next would be.
 */
interface LooseMediaSkips {
    val backMs: Int
    val aheadMs: Int

    fun skip(ms: Int)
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
                    val builder =
                        MediaSession
                            .Builder(this@LooseMediaService, player)
                            // Read aloud, playlists, Downloads and YouTube have their own sessions: ids must differ
                            .setId(SESSION_ID)
                    if (player is LooseMediaSkips) withSkips(builder, player)
                    session = builder.build().also { addSession(it) }
                }
        }
    }

    /**
     * Back and ahead as custom buttons, not previous / next: with no previous / next, Android puts
     * the first two custom buttons in those places on the media card and lock screen.
     */
    private fun withSkips(
        builder: MediaSession.Builder,
        player: LooseMediaSkips,
    ) {
        val back = SessionCommand(ACTION_BACK, Bundle.EMPTY)
        val ahead = SessionCommand(ACTION_AHEAD, Bundle.EMPTY)
        builder
            .setMediaButtonPreferences(
                listOf(
                    CommandButton
                        .Builder(if (player.backMs == 10_000) CommandButton.ICON_SKIP_BACK_10 else CommandButton.ICON_SKIP_BACK)
                        .setSessionCommand(back)
                        .setDisplayName(getString(R.string.seek_back_10_seconds))
                        .setSlots(CommandButton.SLOT_BACK)
                        .build(),
                    CommandButton
                        .Builder(if (player.aheadMs == 30_000) CommandButton.ICON_SKIP_FORWARD_30 else CommandButton.ICON_SKIP_FORWARD)
                        .setSessionCommand(ahead)
                        .setDisplayName(getString(R.string.seek_forward_30_seconds))
                        .setSlots(CommandButton.SLOT_FORWARD)
                        .build(),
                ),
            ).setCallback(
                object : MediaSession.Callback {
                    override fun onConnect(
                        session: MediaSession,
                        controller: MediaSession.ControllerInfo,
                    ): MediaSession.ConnectionResult =
                        MediaSession.ConnectionResult
                            .AcceptedResultBuilder(session)
                            .setAvailableSessionCommands(
                                MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS
                                    .buildUpon()
                                    .add(back)
                                    .add(ahead)
                                    .build(),
                            ).build()

                    override fun onCustomCommand(
                        session: MediaSession,
                        controller: MediaSession.ControllerInfo,
                        customCommand: SessionCommand,
                        args: Bundle,
                    ): ListenableFuture<SessionResult> {
                        when (customCommand.customAction) {
                            ACTION_BACK -> player.skip(-player.backMs)
                            ACTION_AHEAD -> player.skip(player.aheadMs)
                            else -> return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
                        }
                        return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                    }
                },
            )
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
        private const val ACTION_BACK = "feeder.loose.back"
        private const val ACTION_AHEAD = "feeder.loose.ahead"
        private const val CHANNEL_ID = "loose-media-playback"
        private const val NOTIFICATION_ID = 2405
    }
}
