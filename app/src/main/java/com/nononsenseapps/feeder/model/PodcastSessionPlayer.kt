package com.nononsenseapps.feeder.model

import android.net.Uri
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * The article's podcast bar ([PodcastPlayerStateHolder], an Android MediaPlayer) as a media3
 * Player, so [LooseMediaService] can give it a media session: the episode's picture, play / pause,
 * seek and back 10 / ahead 30 s from the media panel, lock screen, headset and Bluetooth.
 */
@androidx.annotation.OptIn(UnstableApi::class)
class PodcastSessionPlayer(
    private val holder: PodcastPlayerStateHolder,
) : SimpleBasePlayer(Looper.getMainLooper()),
    LooseMediaSkips {
    override val backMs = 10_000
    override val aheadMs = 30_000

    override fun skip(ms: Int) = holder.seekBy(ms)

    /** Call on the main thread when the holder's state changed. */
    fun refresh() = invalidateState()

    override fun getState(): State {
        val s = holder.playerState.value
        val builder =
            State
                .Builder()
                .setAvailableCommands(
                    Player.Commands
                        .Builder()
                        .addAll(
                            Player.COMMAND_PLAY_PAUSE,
                            Player.COMMAND_STOP,
                            Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
                            Player.COMMAND_GET_TIMELINE,
                            Player.COMMAND_GET_METADATA,
                        ).apply {
                            if (s.canSeek) {
                                addAll(
                                    Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
                                    Player.COMMAND_SEEK_BACK,
                                    Player.COMMAND_SEEK_FORWARD,
                                )
                            }
                        }.build(),
                ).setSeekBackIncrementMs(backMs.toLong())
                .setSeekForwardIncrementMs(aheadMs.toLong())
        if (!s.isVisible) {
            return builder
                .setPlaybackState(Player.STATE_IDLE)
                .setPlayWhenReady(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
                .build()
        }
        val item =
            MediaItemData
                .Builder("podcast:${s.itemId ?: 0}")
                .setMediaItem(
                    MediaItem
                        .Builder()
                        .setMediaId("podcast:${s.itemId ?: 0}")
                        .setMediaMetadata(
                            MediaMetadata
                                .Builder()
                                .setTitle(holder.title.ifBlank { null })
                                .setArtist(holder.feedTitle.ifBlank { null })
                                .setArtworkUri(holder.info?.artwork?.let(Uri::parse))
                                .build(),
                        ).build(),
                ).setDurationUs(if (s.durationMillis > 0) s.durationMillis * 1000L else C.TIME_UNSET)
                .setIsSeekable(s.canSeek)
                .build()
        val pos = s.positionMillis.toLong()
        return builder
            .setPlaylist(listOf(item))
            .setCurrentMediaItemIndex(0)
            .setContentPositionMs(if (s.isPlaying) PositionSupplier.getExtrapolating(pos, s.speed) else PositionSupplier.getConstant(pos))
            .setPlaybackParameters(PlaybackParameters(s.speed))
            .setPlaybackState(
                when {
                    s.isLoading || s.isBuffering -> Player.STATE_BUFFERING
                    s.durationMillis > 0 && !s.isPlaying && s.positionMillis >= s.durationMillis -> Player.STATE_ENDED
                    else -> Player.STATE_READY
                },
            ).setPlayWhenReady(s.isPlaying || s.isLoading, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        if (playWhenReady) holder.play() else holder.pause(PodcastPlayerStateHolder.REASON_NOTIFICATION)
        return Futures.immediateVoidFuture()
    }

    override fun handleStop(): ListenableFuture<*> {
        holder.stop()
        return Futures.immediateVoidFuture()
    }

    override fun handleSeek(
        mediaItemIndex: Int,
        positionMs: Long,
        seekCommand: Int,
    ): ListenableFuture<*> {
        holder.seekTo(positionMs.toInt())
        return Futures.immediateVoidFuture()
    }
}
