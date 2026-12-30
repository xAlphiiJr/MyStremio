package com.xalphiijr.mystremio

import android.media.audiofx.AudioEffect
import android.media.audiofx.DynamicsProcessing
import android.os.Build
import android.util.Log

/** Turns down what is louder than [threshold], in the range below one of [SPLITS]. The ratio 1 changes nothing. */
internal data class Range(val threshold: Float, val ratio: Float, val makeup: Float)

/** One sound profile as values for Android's DynamicsProcessing effect. */
internal data class Sound(
    val gains: List<Float> = BANDS.map { 0f },
    val inputGain: Float = 0f,
    val ranges: List<Range> = SPLITS.map { Range(0f, 1f, 0f) },
    val attack: Float = 50f,
    val release: Float = 500f,
    val limit: Float = -3f,
)

/** Where each of the equalizer's five bands ends, in Hz (audioProfile.ts names the ranges). */
private val BANDS = listOf(100f, 400f, 1600f, 6000f, 20000f)

/** Rumble, voices, hiss: the finished stereo mix has no centre channel, so voices are told apart by their pitch. */
private val SPLITS = listOf(150f, 5000f, 20000f)

/** The same profiles as audio_profile.rs on Windows. Null = the sound stays untouched. */
internal fun soundOf(profile: String, gains: List<Double>): Sound? = when (profile) {
    "night" -> Sound(ranges = listOf(Range(-42f, 6f, 6f), Range(-37f, 6f, 9.5f), Range(-45f, 5f, 8f)), limit = -9f)
    "voices" -> Sound(listOf(-9f, -3f, 2f, 4f, 0f), ranges = listOf(Range(-40f, 4f, 0f), Range(-28f, 2.5f, 3f), Range(-45f, 3f, 0f)))
    "steady" -> Sound(ranges = List(3) { Range(-48f, 5f, 17f) }, attack = 120f, release = 1500f)
    "equalizer" -> BANDS.indices.map { (gains.getOrNull(it)?.takeIf(Double::isFinite) ?: 0.0).coerceIn(-12.0, 12.0).toFloat() }
        .takeIf { list -> list.any { it != 0f } }
        ?.let { Sound(it, inputGain = -maxOf(it.max(), 0f) / 2) }
    else -> null
}

/** libmpv is built without filters here, so the profiles run as an Android effect on mpv's audio session. */
internal class SoundEffects(private val session: Int) {
    companion object {
        val available by lazy {
            Build.VERSION.SDK_INT >= 28 && runCatching {
                AudioEffect.queryEffects().any { it.type == AudioEffect.EFFECT_TYPE_DYNAMICS_PROCESSING }
            }.getOrDefault(false)
        }
    }

    private var effect: AudioEffect? = null

    fun apply(sound: Sound?) {
        if (Build.VERSION.SDK_INT < 28) return
        if (sound == null) {
            effect?.release()
            effect = null
            return
        }
        try {
            val fx = effect as? DynamicsProcessing ?: create().also { effect = it }
            fx.setInputGainAllChannelsTo(sound.inputGain)
            sound.gains.forEachIndexed { i, gain -> fx.setPreEqBandAllChannelsTo(i, DynamicsProcessing.EqBand(true, BANDS[i], gain)) }
            sound.ranges.forEachIndexed { i, (threshold, ratio, makeup) ->
                fx.setMbcBandAllChannelsTo(
                    i,
                    DynamicsProcessing.MbcBand(true, SPLITS[i], sound.attack, sound.release, ratio, threshold, 6f, -90f, 1f, 0f, makeup),
                )
            }
            // The limiter keeps the boosted signal from clipping.
            fx.setLimiterAllChannelsTo(DynamicsProcessing.Limiter(true, true, 0, 1f, 60f, 10f, sound.limit, 0f))
            fx.enabled = true
        } catch (e: RuntimeException) {
            // The phone's audio system can take an effect away: the sound goes on without it.
            Log.w("MyStremio", "sound profile failed", e)
            effect?.release()
            effect = null
        }
    }

    @androidx.annotation.RequiresApi(28)
    private fun create(): DynamicsProcessing {
        // A config must have as many channels as the output, which only an effect on this session can tell.
        val probe = DynamicsProcessing(0, session, null)
        val channels = probe.channelCount
        probe.release()
        return DynamicsProcessing(
            0, session,
            DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION, channels, true, BANDS.size, true, SPLITS.size, false, 0, true,
            ).build(),
        )
    }
}
