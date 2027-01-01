package com.xalphiijr.mystremio

import android.content.Context
import android.hardware.display.DisplayManager
import android.os.Build
import android.view.Surface
import android.view.SurfaceHolder
import dev.jdtech.mpv.MPVLib
import dev.jdtech.mpv.MPVLib.MpvEvent
import dev.jdtech.mpv.MPVLib.MpvFormat
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.util.concurrent.Executors

/**
 * Kotlin port of the Windows shell's stremio_player (player.rs + communication.rs):
 * same mpv-* messages in, same mpv-prop-change / mpv-event-ended out.
 */
class Player(
    private val context: Context,
    private val tv: Boolean,
    /** Whether the screen turns to landscape for a video. */
    private val turns: () -> Boolean,
    private val send: (args: JSONArray) -> Unit,
) : MPVLib.EventObserver, MPVLib.LogObserver, SurfaceHolder.Callback {

    private companion object {
        val BOOL = setOf("pause", "paused-for-cache", "seeking", "eof-reached", "keepaspect", "sub-bold")
        val INT = setOf("aid", "vid", "sid", "cache-secs", "demuxer-readahead-secs", "cache-speed", "file-size")
        val FP = setOf(
            "time-pos", "mute", "volume", "brightness", "contrast", "gamma", "saturation", "duration",
            "sub-delay", "sub-scale", "cache-buffering-state", "demuxer-cache-time", "sub-pos", "speed", "panscan",
        )
        val JSON = setOf("track-list", "video-params", "metadata", "chapter-list")
        // Re-applied around loadfile like player.rs does, so shaders and subtitle style survive the next file.
        val STICKY = setOf(
            "glsl-shaders", "glsl-shader-opts", "sub-scale", "sub-pos", "sub-delay",
            "sub-ass-override", "sub-color", "sub-back-color", "sub-border-color",
        )
        // Everything the page (stremio-video, shell scripts, plugins, tv-shell.js) sends. mpv itself can also start
        // programs and write files, which nothing on a page may reach. Refused ones are logged.
        val COMMANDS = setOf("loadfile", "stop", "seek", "sub-add", "sub-remove")
        val LOAD_OPTION = Regex("replace|-1|start=\\+\\d+")
        val SETTABLE = STICKY + setOf(
            "aid", "sid", "pause", "time-pos", "speed", "volume", "mute", "audio-spdif", "keepaspect", "panscan",
            "sub-ass-force-margins", "sub-bold", "sub-border-style", "blend-subtitles", "vo", "hwdec", "vf", "osc",
            "input-default-bindings", "input-vo-keyboard", "brightness", "contrast", "gamma", "saturation",
            "cache-secs", "demuxer-readahead-secs", "demuxer-max-bytes", "demuxer-seekable-cache",
        )
    }

    // TVs get mpv's older renderer, the one mpv-android ships: TV chips are often OpenGL ES 2 only, and the
    // newer one is not tested on them.
    private val vo = if (tv) "gpu" else "gpu-next,gpu"
    // One thread like the Windows message thread: commands stay in order.
    private val worker = Executors.newSingleThreadExecutor()
    // Volatile: surfaceDestroyed reads it on the UI thread, the worker creates and destroys it.
    @Volatile private var mpv: MPVLib? = null
    @Volatile private var holder: SurfaceHolder? = null
    private val sticky = LinkedHashMap<String, Any>()
    // Sound profiles run as an Android effect on this audio session, which mpv plays into.
    private val audioSession = context.getSystemService(android.media.AudioManager::class.java).generateAudioSessionId()
    private val effects = SoundEffects(audioSession)
    private var sound: Sound? = null
    // Properties the web UI sets before the first player opens; applied when mpv is created.
    private val early = LinkedHashMap<String, JSONArray>()
    // The web UI sizes mpv's cache for a desktop (up to 8 GiB); Android kills apps long before that.
    private val cacheCapMiB = if ((context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager).isLowRamDevice) 48 else 160
    private var lastStats = 0L
    // Orientation of the surface the current video output was made for (worker thread only).
    private var landscape = false
    // Orientation of the surface as it is now.
    @Volatile private var wide = false
    @Volatile private var stopRequested = false
    // The last loadfile command, and whether it already went through HttpsRelay.
    @Volatile private var lastLoad: Array<String>? = null
    @Volatile private var relayed = false
    // Counts the videos asked for; see the "mpv-event-video-ready" messages.
    @Volatile private var loadId = 0L
    @Volatile private var fileActive = false
    @Volatile private var timePos = 0.0
    @Volatile var duration = 0.0
        private set
    // Frames per second of the open video; 0 = none, the display runs as it likes.
    @Volatile private var frameRate = 0f
    @Volatile private var cacheTime = 0.0

    fun onMessage(args: JSONArray) = worker.execute {
        try {
            // mpv (decoder threads, GL context) is created when the first player opens, not at app start:
            // plugins set properties long before that, and "stop" has nothing to stop yet.
            if (mpv == null) {
                val kind = args.optString(0)
                if (kind == "mpv-set-prop" || kind == "mpv-set-audio-profile") {
                    early[if (kind == "mpv-set-prop") args.getJSONArray(1).getString(0) else kind] = args
                    return@execute
                }
                if (kind == "mpv-command" && args.getJSONArray(1).optString(0) == "stop") return@execute
            }
            val m = mpv ?: lib().also { created -> early.values.forEach { handle(created, it) }; early.clear() }
            handle(m, args)
        } catch (e: Exception) {
            // Without the arguments: a stream's address can hold the user's access keys.
            android.util.Log.w("MyStremio", "mpv message failed: ${args.optString(0)}", e)
            note("${args.optString(0)} failed: $e")
        }
    }

    fun setPaused(paused: Boolean) = worker.execute { mpv?.setPropertyBoolean("pause", paused) }

    fun togglePause() = worker.execute { mpv?.command(arrayOf("cycle", "pause")) }

    fun seek(seconds: Int) = worker.execute { mpv?.command(arrayOf("seek", seconds.toString(), "relative")) }

    fun seekTo(seconds: Double) = worker.execute { mpv?.command(arrayOf("seek", seconds.toString(), "absolute")) }

    /** The player screen was left: the display may go back to its own refresh rate. */
    fun videoClosed() {
        frameRate = 0f
        matchFrameRate()
    }

    /**
     * Tells the display how many frames per second the video has. A 24 fps film on a 60 Hz screen stutters
     * every few frames; with this hint the screen runs at a multiple of 24 where it can. Switching the HDMI
     * mode blanks a TV for a second, so that is only asked for if the user chose "Always" under
     * "Match content frame rate" in the TV's settings; otherwise only switches without a blank are made.
     */
    private fun matchFrameRate() {
        if (Build.VERSION.SDK_INT < 30) return
        val surface = holder?.surface?.takeIf { it.isValid } ?: return
        val rate = frameRate
        runCatching {
            if (Build.VERSION.SDK_INT >= 31) {
                val always = context.getSystemService(DisplayManager::class.java).matchContentFrameRateUserPreference ==
                    DisplayManager.MATCH_CONTENT_FRAMERATE_ALWAYS
                surface.setFrameRate(
                    rate, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE,
                    if (always) Surface.CHANGE_FRAME_RATE_ALWAYS else Surface.CHANGE_FRAME_RATE_ONLY_IF_SEAMLESS,
                )
            } else {
                surface.setFrameRate(rate, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE)
            }
            android.util.Log.i("MyStremio", "display asked for $rate fps (0 = its own rate)")
        }
    }

    fun destroy() = worker.execute {
        effects.apply(null)
        mpv?.destroy()
        mpv = null
    }

    private fun lib(): MPVLib = mpv ?: MPVLib.create(context)!!.also { m ->
        val configDir = File(context.filesDir, "mpv").apply { mkdirs() }
        // Subtitles get one fixed font. The system's "sans-serif" differs per phone maker and is a variable font
        // since Android 12; libass drew it with missing spaces between words and digits in another size.
        // System fonts still fill in scripts this one lacks (CJK, Arabic). Roboto, Apache License 2.0.
        // libmpv runs without a config, so "~~/subfont.ttf" and "~~/fonts" are never read: the folder is named below.
        File(configDir, "subfont.ttf").delete() // unused copy of the system Roboto left by 1.3.3 and older
        val fontsDir = File(configDir, "fonts").apply { mkdirs() }
        File(fontsDir, "RobotoStatic-Regular.ttf").takeUnless { it.exists() }?.let { font ->
            context.assets.open("mpv/RobotoStatic-Regular.ttf").use { input -> font.outputStream().use { input.copyTo(it) } }
        }
        mapOf(
            // mpv's own preset for weak GPUs (what mpv-android uses): plain scalers, no HDR peak detection.
            // The desktop defaults made high-resolution and HDR streams stutter.
            "profile" to "fast",
            "config-dir" to configDir.absolutePath,
            "vo" to vo,
            "gpu-context" to "android",
            "opengl-es" to "yes",
            "hwdec" to hwdec(),
            "hwdec-codecs" to "all",
            "ao" to "audiotrack,opensles",
            "audiotrack-session-id" to maxOf(audioSession, 0).toString(),
            "force-window" to "no",
            // Otherwise every address mpv cannot open is tried again as a YouTube page, with errors that mislead.
            "ytdl" to "no",
            "osd-level" to "0",
            "osd-bar" to "no",
            "volume-max" to "200",
            "sub-fonts-dir" to fontsDir.absolutePath,
            "sub-font" to "RobotoStatic",
            // Draws the lines of typeset subtitles once, as an overlay of mpv's (see the script).
            "osd-fonts-dir" to fontsDir.absolutePath,
            "scripts" to File(context.filesDir, "bundled/shaders/mystremio-subtitles.lua").absolutePath,
            // mpv's default (38) is sized for a desktop monitor; on a phone held at arm's length it reads too small.
            // The size setting scales from here.
            "sub-font-size" to if (tv) "38" else "55",
            // The preload setting overrides these at runtime, within the limits in handle().
            "cache" to "yes",
            "cache-secs" to "60",
            "demuxer-readahead-secs" to "60",
            "demuxer-max-bytes" to "${cacheCapMiB}MiB",
            "cache-pause-initial" to "no",
        ).forEach { (k, v) -> m.setOptionString(k, v) }
        m.init()
        m.addObserver(this)
        if (tv) m.addLogObserver(this)
        note("mpv created")
        for (name in listOf("time-pos", "duration", "demuxer-cache-time", "container-fps")) m.observeProperty(name, MpvFormat.MPV_FORMAT_DOUBLE)
        mpv = m
        holder?.let { attach(m, it) }
    }

    private fun handle(m: MPVLib, args: JSONArray) {
        when (args.getString(0)) {
            "mpv-observe-prop" -> {
                val name = args.getString(1)
                m.observeProperty(name, formatOf(name))
            }
            "mpv-set-prop" -> {
                val prop = args.getJSONArray(1)
                val name = prop.getString(0)
                if (name !in SETTABLE) return refused("property $name")
                // Anime4K hands over a Windows list: backslashes, ";" between files. mpv on Android wants "/" and ":".
                val value: Any = prop.get(1).let {
                    when {
                        name == "glsl-shaders" -> it.toString().replace('\\', '/').replace(';', ':')
                        // "no" (ASS styling on) also ignores size and position for picture subtitles (PGS). Styled
                        // tracks look the same with "scale": stremio-video sends size 1 and position 100 for them.
                        name == "sub-ass-override" && it == "no" -> "scale"
                        else -> it
                    }
                }
                if (name in STICKY) sticky[name] = value
                // mpv only draws a box behind subtitles in this style; the colour ("#AARRGGBB") alone changes nothing.
                if (name == "sub-back-color") m.setPropertyString("sub-border-style", if (value.toString().startsWith("#00")) "outline-and-shadow" else "background-box")
                when (name) {
                    // The web UI asks for desktop outputs ("libmpv", "gpu"); the surface callbacks own vo here.
                    "vo" -> Unit
                    // "d3d11va" / "auto-copy" are Windows decoders.
                    "hwdec" -> m.setPropertyString("hwdec", if (value == "no") "no" else hwdec())
                    // The desktop default buffers 10 s ahead. On Wi-Fi that stalls on every hiccup and the
                    // buffer bar never seems to grow, so Android keeps at least a minute (within the byte cap).
                    "cache-secs", "demuxer-readahead-secs" ->
                        m.setPropertyDouble(name, maxOf((value as? Number)?.toDouble() ?: 0.0, 60.0))
                    "demuxer-max-bytes" -> {
                        val asked = Regex("""(\d+)MiB""").find(value.toString())?.groupValues?.get(1)?.toIntOrNull()
                        m.setPropertyString(name, "${minOf(asked ?: cacheCapMiB, cacheCapMiB)}MiB")
                    }
                    // Picture Settings (TV) sends its tone sliders as a software filter. That cannot touch frames
                    // decoded straight to the GPU, and would cost CPU on every frame; mpv's renderer does the same.
                    "vf" -> {
                        val eq = eqOf(value.toString())
                        if (eq == null) return refused("filter $value")
                        m.setPropertyString("vf", "")
                        for ((control, amount) in eq) m.setPropertyInt(control, amount)
                    }
                    else -> set(m, name, value)
                }
            }
            "mpv-set-audio-profile" -> {
                val (profile, gains) = args.getJSONArray(1).let { it.getString(0) to it.getJSONArray(1) }
                sound = if (SoundEffects.available) soundOf(profile, List(gains.length()) { gains.optDouble(it) }) else null
                effects.apply(sound)
            }
            "mpv-command" -> {
                val cmd = args.getJSONArray(1)
                val argv = Array(cmd.length()) { cmd.get(it).toString() }
                val loadfile = argv.firstOrNull() == "loadfile"
                if (argv.firstOrNull() !in COMMANDS || loadfile && !argv.drop(2).all(LOAD_OPTION::matches)) return refused("command ${argv.firstOrNull()}")
                // The file being replaced or stopped ends with reason "stop"; a new file that fails must not.
                if (loadfile || argv.firstOrNull() == "stop") stopRequested = fileActive
                if (loadfile) runCatching { applyStored(m, readVolume = true) }.onFailure { android.util.Log.w("MyStremio", "applyStored", it) }
                if (loadfile && argv.size > 1) {
                    val direct = unproxy(argv[1])
                    // shortcut: mpv splits this list on commas, so a header value with a comma breaks; fine for auth/referer headers.
                    m.setPropertyString("http-header-fields", direct?.second?.joinToString(",").orEmpty())
                    if (direct != null) argv[1] = direct.first
                    Torrents.play(argv[1])
                    // A torrent may take a while to find someone who sends it; Torrents.kt itself gives up in time.
                    m.setPropertyString("network-timeout", if (Torrents.isTorrent(argv[1])) "1800" else "60")
                    // A stream that is in Downloads plays from its file, from where it was left (Downloads.kt).
                    if (!tv) m.setOptionString("start", Downloads.play(context, argv))
                }
                if (loadfile) {
                    lastLoad = argv.copyOf()
                    // On a 32-bit TV mpv's own HTTPS hung for a minute before failing, so there the relay goes first.
                    relayed = tv && Build.SUPPORTED_64_BIT_ABIS.isEmpty() && argv.getOrNull(1)?.startsWith("https://") == true
                    if (relayed) argv[1] = HttpsRelay.url(argv[1])
                    note("loadfile ${argv.getOrNull(1)}")
                    videoReady(++loadId, false)
                    awaitTurn(m)
                }
                m.command(argv)
                if (loadfile) runCatching { applyStored(m, readVolume = false) }.onFailure { android.util.Log.w("MyStremio", "applyStored", it) }
            }
        }
    }

    /**
     * A file opens only once the screen has turned to landscape for it. Turning makes a new video output, and each one
     * restarts the video decoder and rewinds: with a file that was just opening, the decoder could go silent for good
     * (black picture, 0:00).
     */
    private fun awaitTurn(m: MPVLib) {
        val until = android.os.SystemClock.elapsedRealtime() + 3000
        while (!wide && holder != null && turns() && android.os.SystemClock.elapsedRealtime() < until) Thread.sleep(20)
        holder?.let { turned(m, it) }
    }

    private fun refused(what: String) {
        android.util.Log.w("MyStremio", "mpv $what refused: not in the lists of Player.kt")
    }

    /**
     * TV boxes cannot copy 4K frames back from the decoder fast enough, so they decode straight to a GPU
     * texture and fall back to copying. Phones copy: decoding straight to the GPU was tried there and gave
     * stutter and broken frames for the first 10-20 seconds of every video. 32-bit TVs up to Android 9 copy
     * too: they are old sets without 4K whose chips lack what decoding straight to the GPU needs.
     * Newer 32-bit ones can be 4K boxes: the onn 4K Pro runs 32-bit Android on a 64-bit chip.
     */
    private fun hwdec() =
        if (tv && (Build.SUPPORTED_64_BIT_ABIS.isNotEmpty() || Build.VERSION.SDK_INT > 28)) "mediacodec,mediacodec-copy" else "mediacodec-copy"

    /** A TV has no log to look at: mpv's messages go to the player, which shows them if a video does not start (tv-shell.js). */
    override fun logMessage(prefix: String, level: Int, text: String) {
        if (level <= MPVLib.MpvLogLevel.MPV_LOG_LEVEL_INFO) note("$prefix: ${text.trim()}")
    }

    /**
     * Tells the TV interface when a video really plays, the way the Windows shell does. Without it the web
     * player waits for a duration, which live TV never has, and shows "Loading" forever.
     */
    private fun videoReady(id: Long, ready: Boolean) {
        if (tv) send(JSONArray().put("mpv-event-video-ready").put(JSONObject().put("loadId", id).put("ready", ready)))
    }

    // Addresses are cut to the host: stream links carry the user's access keys, and the screen gets photographed.
    private val urlStripRegex = Regex("""(https?://[^/\s]+)\S*""")
    private fun note(text: String) {
        if (tv) send(JSONArray().put("mpv-log").put(text.replace(urlStripRegex, "$1/…").take(160)))
    }

    private fun applyStored(m: MPVLib, readVolume: Boolean = true) {
        if (readVolume) {
            // Volume persists through the Rust API, as on Windows.
            Core.handle("""{"stremioCustom":true,"id":0,"method":"get-player-volume"}""")
                ?.let { runCatching { JSONObject(it).optJSONObject("result") }.getOrNull() }
                ?.let { v ->
                    // A fresh install has no saved volume yet: the API answers {"level":null}.
                    v.optDouble("level").takeUnless { it.isNaN() }?.let { m.setPropertyDouble("volume", it.coerceIn(0.0, 200.0)) }
                    if (v.opt("muted") is Boolean) m.setPropertyBoolean("mute", v.getBoolean("muted"))
                }
        }
        sticky.forEach { (name, value) -> if (value != JSONObject.NULL) set(m, name, value) }
    }

    private fun set(m: MPVLib, name: String, value: Any) = when (value) {
        is Boolean -> m.setPropertyBoolean(name, value)
        is Number -> m.setPropertyDouble(name, value.toDouble())
        else -> m.setPropertyString(name, value.toString())
    }

    private fun formatOf(name: String) = when (name) {
        in BOOL -> MpvFormat.MPV_FORMAT_FLAG
        in INT -> MpvFormat.MPV_FORMAT_INT64
        in FP -> MpvFormat.MPV_FORMAT_DOUBLE
        else -> MpvFormat.MPV_FORMAT_STRING
    }

    private fun propChange(name: String, data: Any) =
        send(JSONArray().put("mpv-prop-change").put(JSONObject().put("name", name).put("data", data)))

    override fun eventProperty(property: String) = Unit
    override fun eventProperty(property: String, value: Long) = propChange(property, value)
    override fun eventProperty(property: String, value: Boolean) = propChange(property, value)
    override fun eventProperty(property: String, value: Double) {
        if (property == "container-fps") {
            // Containers can carry nonsense here (1000 for some WebM files); only believable rates are passed on.
            if (value in 10.0..121.0 && value.toFloat() != frameRate) {
                frameRate = value.toFloat()
                matchFrameRate()
            }
            return
        }
        // mpv reports these on every frame, once per observer; each report is a JS call on the UI thread.
        // The UI needs a few per second. A seek jumps further and passes.
        if (property == "time-pos") {
            if (kotlin.math.abs(value - timePos) < 0.25) return
            timePos = value
            logStats()
            Downloads.position(context, value, duration)
        }
        if (property == "demuxer-cache-time") {
            if (kotlin.math.abs(value - cacheTime) < 0.5) return
            cacheTime = value
        }
        if (property == "duration") duration = value
        propChange(property, value)
    }
    /** One line every 15 s of playback: enough to tell a slow network from a slow decoder or renderer in a log. */
    private fun logStats() {
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastStats < 15_000) return
        lastStats = now
        worker.execute {
            val m = mpv ?: return@execute
            fun p(name: String) = runCatching { m.getPropertyString(name) }.getOrNull()
            android.util.Log.i(
                "MyStremio",
                "playback: ${p("video-codec")} ${p("width")}x${p("height")} hwdec=${p("hwdec-current")} " +
                    "dropped vo=${p("frame-drop-count")} decoder=${p("decoder-frame-drop-count")} " +
                    "buffered=${p("demuxer-cache-duration")}s net=${p("cache-speed")}B/s waiting=${p("paused-for-cache")}",
            )
        }
    }

    override fun eventProperty(property: String, value: String) {
        val data: Any = if (property in JSON) runCatching { JSONTokener(value).nextValue() }.getOrDefault(value) else value
        propChange(property, data)
    }

    override fun event(eventId: Int) {
        when (eventId) {
            MpvEvent.MPV_EVENT_START_FILE -> {
                fileActive = true
                stopRequested = false
                // Negative: the first position of the new file always passes the throttle, 0 included.
                timePos = -1.0
                cacheTime = -1.0
                duration = 0.0
            }
            MpvEvent.MPV_EVENT_PLAYBACK_RESTART -> videoReady(loadId, true)
            MpvEvent.MPV_EVENT_END_FILE -> {
                fileActive = false
                // shortcut: this libmpv binding drops the end-file reason, so it is inferred.
                // A stream that dies in its last 2 s reads as eof; expose the reason in the JNI if that matters.
                val reason = when {
                    stopRequested -> "stop"
                    duration > 0 && timePos >= duration - 2 -> "eof"
                    else -> "error"
                }
                stopRequested = false
                // Never opened (no duration): mpv's own HTTPS may be what failed (TVs and phones); see HttpsRelay.
                val load = lastLoad
                if (reason == "error" && duration == 0.0 && !relayed && load != null && load.getOrNull(1)?.startsWith("https://") == true) {
                    relayed = true
                    note("could not open the stream, trying again through Android's HTTPS")
                    worker.execute { mpv?.command(load.copyOf().also { it[1] = HttpsRelay.url(load[1]) }) }
                    return
                }
                val ended = JSONObject().put("reason", reason)
                // "critical" shows it as the player's error page; otherwise it is a short note, hidden while the video loads.
                val torrent = Torrents.problem?.takeIf { Torrents.isTorrent(load?.getOrNull(1)) }
                if (reason == "error") ended.put("error", JSONObject().put("message", torrent ?: I18n.msT("Unknown error")).put("critical", torrent != null))
                send(JSONArray().put("mpv-event-ended").put(ended))
            }
        }
    }

    // Surface handling as in mpv-android's MPVView.
    override fun surfaceCreated(h: SurfaceHolder) {
        holder = h
        worker.execute { mpv?.let { attach(it, h) } }
    }

    override fun surfaceChanged(h: SurfaceHolder, format: Int, width: Int, height: Int) {
        wide = width > height
        worker.execute {
            val m = mpv ?: return@execute
            turned(m, h)
            m.setPropertyString("android-surface-size", "${width}x$height")
        }
    }

    // Suspected cause of the occasional black picture with sound (in that log mpv presented frames
    // nobody saw): the player turns the screen to landscape right as a stream starts, and mpv keeps
    // the GL surface it made for the portrait screen. A turned surface gets a fresh video output,
    // the same way a surface that was destroyed and created again does (returning from the background).
    // shortcut: not proven; the "layers:" log line (MainActivity) settles it if the black picture returns.
    private fun turned(m: MPVLib, h: SurfaceHolder) {
        if (wide == landscape) return
        android.util.Log.i("MyStremio", "surface turned, landscape=$wide, new video output")
        m.setPropertyString("vo", "null")
        m.detachSurface()
        attach(m, h)
        landscape = wide
    }

    override fun surfaceDestroyed(h: SurfaceHolder) {
        holder = null
        // Synchronous: the surface is gone once this returns. libmpv is thread-safe.
        mpv?.run {
            setPropertyString("vo", "null")
            setOptionString("force-window", "no")
            detachSurface()
        }
    }

    private fun attach(m: MPVLib, h: SurfaceHolder) {
        // Queued on the worker: the surface may be gone by now (screen off, picture-in-picture closed).
        if (holder !== h || !h.surface.isValid) return
        m.attachSurface(h.surface)
        m.setOptionString("force-window", "yes")
        m.setPropertyString("vo", vo)
        // A video output that failed earlier (made for a surface that was gone by then) leaves mpv with
        // "Video: no video": the sound plays on and the picture stays black. Take the video track back.
        if (fileActive && m.getPropertyString("vid") == "no") {
            val video = (0 until (m.getPropertyInt("track-list/count") ?: 0))
                .firstOrNull { m.getPropertyString("track-list/$it/type") == "video" }
            if (video != null) m.setPropertyInt("vid", m.getPropertyInt("track-list/$video/id")!!)
        }
        val frame = h.surfaceFrame
        landscape = frame.width() > frame.height()
        m.setPropertyString("android-surface-size", "${frame.width()}x${frame.height()}")
        // A new surface (back from the background) knows nothing of the hint given to the old one.
        if (frameRate > 0) matchFrameRate()
    }
}

/**
 * Picture Settings' filter "@mystremio-pic:eq=brightness=0.1:contrast=1.2:gamma=1:saturation=0.8" (or "" for
 * none) as mpv's own controls, each -100..100 with 0 = unchanged. Null for any other filter.
 */
internal fun eqOf(vf: String): Map<String, Int>? {
    if (vf.isNotEmpty() && !vf.startsWith("@mystremio-pic:eq=")) return null
    val given = Regex("""(brightness|contrast|gamma|saturation)=(-?[\d.]+)""").findAll(vf)
        .associate { it.groupValues[1] to it.groupValues[2].toDouble() }
    // The filter counts brightness from 0 and the other three from 1.
    return listOf("brightness", "contrast", "gamma", "saturation").associateWith { name ->
        val neutral = if (name == "brightness") 0.0 else 1.0
        Math.round(((given[name] ?: neutral) - neutral) * 100).toInt().coerceIn(-100, 100)
    }
}

/**
 * stremio-web sends streams that carry proxyHeaders through the streaming server's
 * /proxy/d=<origin>&h=<Name:value>/<path>. No server runs on the phone, so mpv plays the
 * origin URL itself with those request headers. Returns null for any other URL.
 */
internal fun unproxy(url: String): Pair<String, List<String>>? {
    val prefix = "http://127.0.0.1:11470/proxy/"
    if (!url.startsWith(prefix)) return null
    val rest = url.substring(prefix.length)
    val slash = rest.indexOf('/')
    val query = if (slash < 0) rest else rest.substring(0, slash)
    val tail = if (slash < 0) "" else rest.substring(slash)
    var origin: String? = null
    val headers = mutableListOf<String>()
    for (pair in query.split('&')) {
        val eq = pair.indexOf('=')
        if (eq < 0) continue
        val value = java.net.URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
        when (pair.substring(0, eq)) {
            "d" -> origin = value
            "h" -> headers += value
        }
    }
    return origin?.let { it + tail to headers }
}
