package com.xalphiijr.mystremio

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RectF
import android.media.MediaMetadataRetriever
import android.os.Build
import android.util.Base64
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Stills for the Seek Preview plugin (same answer as seek_preview.rs: 192x108, raw RGB, base64).
 * Windows grabs them with a second libmpv; here Android's own frame grabber does it.
 * shortcut: keyframes only, and the stream is opened without request headers. A stream that needs
 * headers or a codec the device cannot decode answers "unavailable". Use a second MPVLib if that matters.
 */
internal class SeekPreview {
    private companion object {
        const val W = 192
        const val H = 108
    }

    // One thread: MediaMetadataRetriever is not thread-safe, and a phone should not open the stream twice.
    private val worker = Executors.newSingleThreadExecutor()
    private var path: String? = null
    private var retriever: MediaMetadataRetriever? = null
    @Volatile private var latest = 0

    /** A newer request overtakes the ones still waiting; those answer "unavailable". */
    fun request(path: String, seconds: Double, reply: (JSONObject) -> Unit) {
        val ticket = ++latest
        worker.execute {
            val frame = if (ticket != latest || path.isEmpty()) null else runCatching { frame(path, seconds) }.getOrNull()
            reply(frame ?: JSONObject().put("unavailable", true))
        }
    }

    fun release() = worker.execute {
        runCatching { retriever?.release() }
        retriever = null
        path = null
    }

    private var reusableOut: Bitmap? = null
    private var reusableCanvas: Canvas? = null
    private val pixels = IntArray(W * H)
    private val rgb = ByteArray(W * H * 3)

    private fun frame(path: String, seconds: Double): JSONObject? {
        if (path != this.path) {
            runCatching { retriever?.release() }
            retriever = null
            this.path = null
            retriever = MediaMetadataRetriever().also { it.setDataSource(path, HashMap()) }
            this.path = path
        }
        val grabber = retriever ?: return null
        val micros = (seconds * 1_000_000).toLong()
        val option = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
        // The scaled call (API 27) never allocates the full 4K frame.
        val source = (if (Build.VERSION.SDK_INT >= 27) grabber.getScaledFrameAtTime(micros, option, W, H) else grabber.getFrameAtTime(micros, option))
            ?: return null
        try {
            // Fit into 192x108 with black bars, whatever the film's shape.
            val scale = minOf(W.toFloat() / source.width, H.toFloat() / source.height)
            val w = source.width * scale
            val h = source.height * scale
            val out = reusableOut ?: Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888).also {
                reusableOut = it
                reusableCanvas = Canvas(it)
            }
            val canvas = reusableCanvas!!
            canvas.drawColor(Color.BLACK)
            canvas.drawBitmap(source, null, RectF((W - w) / 2, (H - h) / 2, (W + w) / 2, (H + h) / 2), null)
            out.getPixels(pixels, 0, W, 0, 0, W, H)
            for (i in pixels.indices) {
                rgb[i * 3] = (pixels[i] shr 16).toByte()
                rgb[i * 3 + 1] = (pixels[i] shr 8).toByte()
                rgb[i * 3 + 2] = pixels[i].toByte()
            }
            return JSONObject().put("w", W).put("h", H).put("rgb", Base64.encodeToString(rgb, Base64.NO_WRAP))
        } finally {
            source.recycle()
        }
    }
}
