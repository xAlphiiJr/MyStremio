package com.xalphiijr.mystremio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import androidx.core.content.ContextCompat

/**
 * What Android expects of a video player besides the picture: it makes room for calls and for other apps'
 * sound, stops when the headphones are pulled out, and answers the buttons of headsets, cars and watches
 * (also in the picture-in-picture window, where key presses do not reach the Activity).
 * All calls and callbacks are on the main thread.
 * shortcut: no lock-screen or notification controls. The app pauses when it leaves the screen; playing on
 * in the background needs a foreground service with a media notification.
 */
class PlaybackSession(private val context: Context, private val player: Player) {

    private val audio = context.getSystemService(AudioManager::class.java)
    private var open = false
    private var paused = false
    private var hasFocus = false
    private var durationMs = -1L
    private var shownTitle = ""
    // Paused by a call or a navigation prompt, not by the user: continue when it is over.
    private var resumeOnGain = false

    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build(),
        )
        .setOnAudioFocusChangeListener { change ->
            when (change) {
                // Another app plays now (music, a different video).
                AudioManager.AUDIOFOCUS_LOSS -> {
                    hasFocus = false
                    resumeOnGain = false
                    player.setPaused(true)
                }
                // A call, an alarm, a navigation prompt: Android gives the sound back afterwards.
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                    resumeOnGain = !paused
                    player.setPaused(true)
                }
                AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnGain) {
                    resumeOnGain = false
                    player.setPaused(false)
                }
                // AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK: Android turns the volume down by itself.
            }
        }
        .build()

    /** Headphones unplugged or Bluetooth gone: the sound would continue on the speaker. */
    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = player.setPaused(true)
    }

    private val session = MediaSession(context, "MyStremio").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = player.setPaused(false)
            override fun onPause() = player.setPaused(true)
            override fun onStop() = player.setPaused(true)
            override fun onSeekTo(pos: Long) = player.seekTo(pos / 1000.0)
            override fun onFastForward() = player.seek(10)
            override fun onRewind() = player.seek(-10)
        })
    }

    /** A video opened or closed. */
    fun setOpen(on: Boolean) {
        if (open == on) return
        open = on
        resumeOnGain = false
        durationMs = -1
        if (on) {
            ContextCompat.registerReceiver(
                context, noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED,
            )
        } else {
            audio.abandonAudioFocusRequest(focus)
            hasFocus = false
            context.unregisterReceiver(noisy)
        }
        session.isActive = on
    }

    /** Call when playback pauses, continues or jumps; in between, Android counts the position on by itself. */
    fun update(paused: Boolean, positionSeconds: Double, durationSeconds: Double, title: String?) {
        if (!open) return
        // Asked for when sound actually starts, not while a paused video is merely on screen: that would stop
        // the user's music for nothing. Refused (a call is going on): the video plays on, the next update asks again.
        if (!paused && !hasFocus) hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        this.paused = paused
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                        PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND,
                )
                .setState(
                    if (paused) PlaybackState.STATE_PAUSED else PlaybackState.STATE_PLAYING,
                    (positionSeconds.coerceAtLeast(0.0) * 1000).toLong(),
                    if (paused) 0f else 1f,
                )
                .build(),
        )
        val duration = (durationSeconds * 1000).toLong()
        val name = title?.takeIf { it.isNotBlank() } ?: "MyStremio"
        if (duration != durationMs || name != shownTitle) {
            durationMs = duration
            shownTitle = name
            session.setMetadata(
                MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, name)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, duration)
                    .build(),
            )
        }
    }

    fun release() {
        setOpen(false)
        session.release()
    }
}
