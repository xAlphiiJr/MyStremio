package com.xalphiijr.mystremio

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.util.Rational
import android.view.KeyEvent
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

/**
 * Android counterpart of the Windows shell (app.rs + wevbiew.rs): hosts the same patched
 * web UI, answers the same IPC, and plays through mpv under a transparent WebView.
 */
class MainActivity : ComponentActivity() {

    private companion object {
        const val ORIGIN = "http://127.0.0.1:11475"
        // Same origin as WEB_ENDPOINT in constants.rs. Its ?streamingServerUrl= is left out:
        // it would reset a server the user entered in Settings on every start.
        const val ENTRY = "$ORIGIN/index.html#/"
        const val DISMISS_BOOT = "try{window.__stremioCustomDismissStartupOverlays&&window.__stremioCustomDismissStartupOverlays();" +
            "window.__stremioCustomRemoveBootSeal&&window.__stremioCustomRemoveBootSeal();" +
            "window.__stremioCustomNudgeBoardCatalogLoadRange&&window.__stremioCustomNudgeBoardCatalogLoadRange('splash-hide');}catch(e){}"
        // What stremio-core needs to treat a streaming server as online.
        const val SERVER_SETTINGS = """{"baseUrl":"http://127.0.0.1:11470/","values":{"appPath":"","cacheRoot":"","serverVersion":"4.20.8",""" +
            """"remoteHttps":null,"transcodeProfile":null,"cacheSize":0,"proxyStreamsEnabled":false,"btMaxConnections":55,""" +
            """"btHandshakeTimeout":20000,"btRequestTimeout":4000,"btDownloadSpeedSoftLimit":2621440,""" +
            """"btDownloadSpeedHardLimit":3670016,"btMinPeersForStable":5}}"""
        const val PIP_TOGGLE = "com.xalphiijr.mystremio.PIP_TOGGLE"
        const val INSTALL_STATUS = "com.xalphiijr.mystremio.INSTALL_STATUS"
        const val CORS_HOSTS = "corsHosts"
        // One at a time and in order, so an older value never lands after a newer one.
        val settingsWrites: java.util.concurrent.ExecutorService = Executors.newSingleThreadExecutor()
        // Chromium's console text for an answer it discarded because that header was missing.
        val CORS_BLOCKED = Regex("""^Access to fetch at 'https://([^/':]+)[^']*' from origin .* No 'Access-Control-Allow-Origin' header""")
        val BACKGROUND = Color.rgb(20, 20, 20)
        // What tvFetch may reach and pass on; the lists of the webOS app's service.
        val TV_FETCH_HOSTS = setOf(
            "api.introdb.app", "api.theintrodb.org", "api.aniskip.com", "api.skipdb.tv", "kitsu.io", "api.jikan.moe",
            "api.mdblist.com", "api.themoviedb.org", "v3-cinemeta.strem.io",
        )
        val TV_FETCH_HEADERS = setOf("accept", "content-type", "authorization", "x-api-key")
        // Runs in frames of ORIGIN only (addDocumentStartJavaScript) and swaps the native objects for wrappers that
        // pass the bridge key first; callers keep calling MyStremioNative.translate(text) etc. unchanged.
        const val BRIDGE_GATE = """(function (key) {
  function gate(name, methods) {
    var raw = window[name];
    if (!raw) return;
    var safe = {};
    methods.forEach(function (m) { safe[m] = function () { return raw[m].apply(raw, [key].concat([].slice.call(arguments))); }; });
    Object.defineProperty(window, name, { value: safe, configurable: true, writable: true });
  }
  gate('MyStremioNative', ['postMessage', 'playerLevel', 'setLanguage', 'translate', 'soundProfiles']);
  gate('MyStremioDownloads', ['list', 'start', 'retry', 'remove', 'setWifiOnly']);
})('KEY');"""
        // One Activity per process, see onCreate.
        var hadActivity = false
    }

    private lateinit var webView: WebView
    private lateinit var surface: SurfaceView
    private lateinit var player: Player
    private lateinit var session: PlaybackSession
    // Android hands the JavascriptInterface objects to every frame, third-party iframes (trailers) included.
    // Each call must carry this per-launch key, which only frames of ORIGIN get (BRIDGE_GATE).
    private val bridgeKey = java.util.UUID.randomUUID().toString()
    private val checkKey: (String) -> Unit = { require(it == bridgeKey) { "bridge call from a foreign frame" } }
    private val customApi = Executors.newCachedThreadPool()
    private var fullscreen = false
    private var destroyed = false
    @Volatile private var safe = androidx.core.graphics.Insets.NONE
    private val isTv by lazy { packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) }
    private val stopPlaying = Runnable { setPlaying(false) }
    private var playing = false
    private var paused = false
    // What the web UI last asked for; applied only while a video plays (see applyWebBackground).
    private var webTransparent = false
    private var background = BACKGROUND
    private val seekPreview = SeekPreview()
    // Last position mpv reported, to notice jumps (seeks) for the media session.
    @Volatile private var position = 0.0
    // Set by the brightness swipe in the player; negative = the system's own brightness.
    @Volatile private var brightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    // A title picked on the TV home screen before the web UI was up (see routeOf).
    private var pendingRoute: String? = null
    // Addon servers whose answers the WebView threw away for lack of a CORS header (see corsFallback).
    private val corsHosts: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    // The Picture in Picture plugin is switched on (read from the page in updateSession).
    private var pipPlugin = false
    /**
     * A video without a picture can be mpv's surface being black or the web page above it not being
     * see-through; from outside they look the same. Every 15 s of playback this logs one pixel of each:
     * "page" #00000000 is see-through, anything with FF in front covers the video. Once a picture was visible it
     * stops, until the next video or the return to the app.
     */
    private val logLayers = object : Runnable {
        override fun run() {
            if (!playing || destroyed) return
            webView.postDelayed(this, 15_000)
            val handler = android.os.Handler(mainLooper)
            val video = Bitmap.createBitmap(16, 9, Bitmap.Config.ARGB_8888)
            val page = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            val x = webView.width / 2
            val y = webView.height / 2
            runCatching {
                PixelCopy.request(surface, video, { videoResult ->
                    runCatching {
                        PixelCopy.request(window, Rect(x, y, x + 1, y + 1), page, { pageResult ->
                            Log.i(
                                "MyStremio",
                                "layers: video=#%08X (copy %d) page=#%08X (copy %d)"
                                    .format(video.getPixel(8, 4), videoResult, page.getPixel(0, 0), pageResult),
                            )
                            val visible = videoResult == PixelCopy.SUCCESS && video.getPixel(8, 4) and 0xFFFFFF != 0 && Color.alpha(page.getPixel(0, 0)) == 0
                            if (visible) webView.removeCallbacks(this)
                            video.recycle()
                            page.recycle()
                        }, handler)
                    }.onFailure { video.recycle(); page.recycle() }
                }, handler)
            }.onFailure { video.recycle(); page.recycle() }
        }
    }
    private val pipToggle = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = player.togglePause()
    }
    private val updater by lazy { Updater(this) }
    // The release the update banner was shown for (app-ready check).
    @Volatile private var bannerRelease: Updater.Release? = null
    // Android's install question, kept back while a video plays or the app is off screen (see askInstall).
    private var installQuestion: Intent? = null
    // Answers of the install session that "Update now" commits (see updateNow).
    private val installStatus = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                // Android's own "Do you want to update this app?" dialog (it first asks to allow installs from MyStremio).
                PackageInstaller.STATUS_PENDING_USER_ACTION -> @Suppress("DEPRECATION") intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                    ?.let { installQuestion = it; askInstall() }
                // On success Android replaces and closes the app, so nothing to do.
                PackageInstaller.STATUS_SUCCESS -> {}
                PackageInstaller.STATUS_FAILURE_ABORTED -> updateStatus("")
                else -> {
                    Log.w("MyStremio", "Update not installed: ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                    updateFailed()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // On device, a second Activity in a live process (after back or a recreate) stayed black: its page
        // never loaded. A fresh process always loads, so a recreated Activity restarts the process instead.
        if (hadActivity) return restartProcess()
        hadActivity = true
        I18n.init(applicationContext)
        Torrents.init(applicationContext)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        // TV: the keyboard slides the page up when it would cover the text field, the page keeps its size.
        if (isTv) window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN)
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)

        player = Player(this, isTv, turns = { !isTv && !isTablet() && !isInMultiWindowMode }) { args ->
            val prop = args.optJSONObject(1)
            when (prop?.optString("name")) {
                "pause" -> runOnUiThread { onPauseChanged(prop.optBoolean("data")) }
                "time-pos" -> {
                    val now = prop.optDouble("data")
                    val jumped = kotlin.math.abs(now - position) > 3
                    position = now
                    if (jumped) runOnUiThread { updateSession() }
                }
            }
            deliver(transport(args))
        }
        session = PlaybackSession(this, player)
        pendingRoute = routeOf(intent)
        corsHosts += getPreferences(MODE_PRIVATE).getStringSet(CORS_HOSTS, emptySet()).orEmpty()
        ContextCompat.registerReceiver(this, pipToggle, IntentFilter(PIP_TOGGLE), ContextCompat.RECEIVER_NOT_EXPORTED)
        ContextCompat.registerReceiver(this, installStatus, IntentFilter(INSTALL_STATUS), ContextCompat.RECEIVER_NOT_EXPORTED)
        surface = SurfaceView(this).apply { holder.addCallback(player) }
        webView = WebView(this).apply {
            setBackgroundColor(BACKGROUND)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false
            settings.setSupportMultipleWindows(false)
            // The layout is sized in CSS px; Android's font scale would only make it overflow.
            settings.textZoom = 100
            // The TV interface is laid out 1920 px wide (its viewport tag) and shown scaled to the screen.
            settings.useWideViewPort = isTv
            settings.loadWithOverviewMode = isTv
            // Nothing in the app is meant to be zoomed, and a remote control cannot zoom back out.
            settings.setSupportZoom(false)
            isVerticalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
            webChromeClient = object : WebChromeClient() {
                // Web UI errors land in Logcat under the tag MyStremioWeb.
                override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                    val priority = when (m.messageLevel()) {
                        ConsoleMessage.MessageLevel.ERROR -> Log.ERROR
                        ConsoleMessage.MessageLevel.WARNING -> Log.WARN
                        else -> Log.INFO
                    }
                    Log.println(priority, "MyStremioWeb", "${m.message()} (${m.sourceId().orEmpty().substringAfterLast('/')}:${m.lineNumber()})")
                    // Chromium reports a blocked answer only here. Remembered across starts, so the
                    // addon works from the second request on, for good.
                    CORS_BLOCKED.find(m.message())?.groupValues?.get(1)?.let { host ->
                        if (corsHosts.add(host)) getPreferences(MODE_PRIVATE).edit().putStringSet(CORS_HOSTS, corsHosts.toSet()).apply()
                    }
                    return true
                }
            }
            addJavascriptInterface(Bridge(), "MyStremioNative")
            // Downloads for watching offline (Downloads.kt, downloads.js): phone and tablet only.
            if (!isTv) addJavascriptInterface(Downloads.Bridge(applicationContext, checkKey), "MyStremioDownloads")
            // Without document-start scripts (WebView from before 2021) no frame learns the key: the bridges stay shut.
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(this, BRIDGE_GATE.replace("KEY", bridgeKey), setOf(ORIGIN))
            } else {
                Log.e("MyStremio", "WebView too old for document-start scripts, native bridges disabled")
            }
            webViewClient = Client()
        }
        val root = FrameLayout(this).apply {
            addView(surface)
            addView(webView)
        }
        // Keep the UI clear of status and navigation bars; fullscreen hides them and the padding drops to 0.
        // The web UI draws under the status and navigation bars like phone streaming apps and pads
        // itself with these sizes (--mp-safe-*). Only the keyboard shrinks the view, and only on the phone: the TV
        // interface scales itself to the window height (nav.js fit), so a shorter view made the whole UI smaller.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(0, 0, 0, if (isTv) 0 else insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
            applySafeArea()
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        webView.requestFocus()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Leaving keeps the loaded UI alive, like Home; finish() would throw it away and reload on return.
                // The TV interface handles Back itself (menus, player, pages) and asks to leave with "tv-leave".
                if (isTv) webView.evaluateJavascript("window.__mystremioBack?window.__mystremioBack():MyStremioNative.postMessage('{\"id\":1,\"args\":[\"tv-leave\"]}')", null)
                else webView.evaluateJavascript("!!window.__mystremioSheetBack&&window.__mystremioSheetBack()") { closed ->
                    if (closed == "true" || destroyed) Unit
                    else if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
                }
            }
        })

        // First start unpacks plugins/shaders; keep it off the UI thread.
        Thread {
            Core.start(this)
            runOnUiThread { webView.loadUrl(ENTRY) }
        }.start()
    }

    override fun onStart() {
        super.onStart()
        Torrents.setPaused(false)
        // Same warm-resume signal the Windows shell sends when its window is shown again.
        deliver(transport(JSONArray().put("mystremio-window-resumed")))
        if (playing) {
            session.setOpen(true)
            updateSession()
            watchLayers()
        }
    }

    override fun onResume() {
        super.onResume()
        routeChanged(webView.url)
        webView.post(::askInstall) // posted: the app counts as resumed only after this method
    }

    /** The app was already running when a title was picked on the TV home screen. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        routeOf(intent)?.let(::openRoute)
    }

    /**
     * "Continue watching" on the TV home screen (WatchNext.kt) starts the app with mystremio://open/detail/…;
     * the path is a page of the web UI. Any app can send such an intent, so only a title's page is accepted.
     */
    private fun routeOf(intent: Intent?): String? = intent?.data
        ?.takeIf { it.scheme == WatchNext.SCHEME }?.encodedPath
        ?.takeIf { it.startsWith("/detail/") }?.let { "#$it" }

    private fun openRoute(route: String) = webView.evaluateJavascript("location.hash=${JSONObject.quote(route)}", null)

    /**
     * Home button or home gesture while a video plays: it carries on in the small window, if the user has
     * the Picture in Picture plugin switched on. Not called when the screen is turned off.
     */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (pipPlugin && playing && !paused && !isTv) enterPip()
    }

    override fun onStop() {
        super.onStop()
        player.setPaused(true)
        Torrents.setPaused(true)
        // Off screen the video stays paused: a headset button must not start its sound in the background.
        session.setOpen(false)
        resetBrightness()
    }

    override fun onPictureInPictureModeChanged(inPip: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(inPip, newConfig)
        Log.i("MyStremio", "picture-in-picture=$inPip")
        // The PiP plugin's button marks the page with html.mystremio-pip, which paints the player black for as
        // long as the video is in another window. Windows clears it when its window closes (app.rs); here the
        // mark stayed, so the full player kept a black page over the video, even for the next stream.
        if (!inPip) webView.evaluateJavascript("try{window.__stremioPipOnClosed&&window.__stremioPipOnClosed()}catch(e){}", null)
        // The small window went away while the app is stopped = the user closed it (expanding it starts the app
        // first). Turning the screen off stops the app too but keeps the window, so onStop cannot tell them apart.
        // Like other video apps that ends playback: the web UI leaves the player and saves the position.
        if (!inPip && !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            Log.i("MyStremio", "picture-in-picture closed, leaving the player")
            webView.evaluateJavascript("if(/^#\\/player/.test(location.hash))history.back()", null)
        }
        // The brightness swipe belongs to the full-screen player: the small window must not dim the whole phone.
        if (inPip) resetBrightness()
        // The small window shows the video only. alpha, not visibility: the page keeps running unchanged.
        webView.alpha = if (inPip) 0f else 1f
    }

    override fun onDestroy() {
        destroyed = true
        unregisterReceiver(pipToggle)
        unregisterReceiver(installStatus)
        session.release()
        player.destroy()
        webView.destroy()
        super.onDestroy()
    }

    /** Media keys on TV remotes and Bluetooth headsets. Arrows and OK go to the TV interface. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // The TV interface handles the media keys itself, under the codes of an LG remote (nav.js of the webOS
        // app): Play on a poster is quick play, and in the player they seek by the step chosen in Settings.
        if (isTv) {
            val code = when (event.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> if (playing && !paused) 19 else 415
                KeyEvent.KEYCODE_MEDIA_PLAY -> 415
                KeyEvent.KEYCODE_MEDIA_PAUSE -> 19
                KeyEvent.KEYCODE_MEDIA_STOP -> 413
                KeyEvent.KEYCODE_MEDIA_REWIND -> 412
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> 417
                else -> return super.dispatchKeyEvent(event)
            }
            if (event.action == KeyEvent.ACTION_DOWN) {
                webView.evaluateJavascript("window.__mystremioKey&&window.__mystremioKey($code,${event.repeatCount > 0})", null)
            }
            return true
        }
        if (!playing) return super.dispatchKeyEvent(event)
        val seek = when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> 0
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> 10
            KeyEvent.KEYCODE_MEDIA_REWIND -> -10
            else -> return super.dispatchKeyEvent(event)
        }
        if (event.action == KeyEvent.ACTION_DOWN) {
            if (seek == 0) player.togglePause() else player.seek(seek)
        }
        return true
    }

    private fun restartProcess() {
        // Fails quietly from the background (no activity starts allowed there); the next launch is a cold start anyway.
        runCatching { startActivity(Intent.makeRestartActivityTask(componentName)) }
        Runtime.getRuntime().exit(0)
    }

    // ---- shell -> web UI ----

    private fun transport(args: JSONArray) =
        JSONObject().put("id", 1).put("object", "transport").put("type", 1).put("args", args).toString()

    private fun visibilityChanged() = transport(
        JSONArray().put("win-visibility-changed").put(
            JSONObject().put("visible", true).put("visibility", 1).put("isFullscreen", fullscreen),
        ),
    )

    private fun reply(id: Any?, result: Any) =
        deliver(JSONObject().put("stremioCustom", true).put("id", id ?: JSONObject.NULL).put("result", result).toString())

    private fun deliver(message: String) {
        // mpv events can still arrive after onDestroy.
        webView.post { if (!destroyed) webView.evaluateJavascript("window.__mystremioShellDeliver&&window.__mystremioShellDeliver(${JSONObject.quote(message)})", null) }
    }

    // ---- web UI -> shell ----

    private inner class Bridge {
        @JavascriptInterface
        fun postMessage(key: String, raw: String) {
            checkKey(key)
            val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return
            if (msg.optBoolean("stremioCustom")) customRequest(msg, raw) else rpc(msg)
        }

        /**
         * Swipe gestures in the player (mobile.js): [kind] is "volume" (the phone's media volume) or
         * "brightness" (this window only). [value] 0..1 sets the level, a negative value only reads it.
         * Returns the level afterwards.
         */
        @JavascriptInterface
        fun playerLevel(key: String, kind: String, value: Double): Double {
            checkKey(key)
            if (kind == "volume") {
                val audio = getSystemService(AudioManager::class.java)
                val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                // Throws in Do not disturb mode on some devices; the level then simply stays.
                if (value >= 0) runCatching {
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(value.coerceAtMost(1.0) * max).toInt(), 0)
                }
                return audio.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / max
            }
            if (value >= 0) {
                brightness = value.coerceIn(0.01, 1.0).toFloat()
                runOnUiThread { applyBrightness() }
            } else if (brightness < 0) {
                // shortcut: the system setting is 0..255 on a curve of its own (and unreliable with adaptive
                // brightness), so the first swipe can start a little off; it is only the starting point.
                return (Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255.0).coerceIn(0.01, 1.0)
            }
            return brightness.toDouble()
        }

        /** The Stremio interface language, for the Android-only texts (I18n). */
        @JavascriptInterface
        fun setLanguage(key: String, code: String) { checkKey(key); I18n.setLanguage(code) }

        /** An Android-only text of the page (assets/android) in that language. */
        @JavascriptInterface
        fun translate(key: String, text: String): String { checkKey(key); return I18n.msT(text) }

        @JavascriptInterface
        fun soundProfiles(key: String): Boolean { checkKey(key); return SoundEffects.available }
    }

    private fun rpc(msg: JSONObject) {
        val args = msg.optJSONArray("args")
        val method = args?.optString(0)
        if (args == null || method.isNullOrEmpty()) {
            if (msg.optLong("id", -1) == 0L) deliver(handshake())
            return
        }
        val params = args.opt(1)
        when {
            method.startsWith("mpv-") -> {
                if (method == "mpv-command") when ((params as? JSONArray)?.optString(0)) {
                    "loadfile" -> webView.post { setPlaying(true) }
                    // Delayed: the next episode sends stop and then loadfile.
                    "stop" -> webView.post { webView.removeCallbacks(stopPlaying); webView.postDelayed(stopPlaying, 800) }
                }
                player.onMessage(args)
            }
            method == "app-ready" -> {
                deliver(visibilityChanged())
                offerUpdate()
            }
            // The Windows shell hides its splash here and must clear the web UI's boot seal, or the screen stays dark.
            method == "mystremio-ui-ready" -> {
                webView.post {
                    webView.evaluateJavascript(DISMISS_BOOT, null)
                    pendingRoute?.let(::openRoute)
                    pendingRoute = null
                }
                if (isTv) offerUpdate() // the TV interface sends no app-ready
            }
            method == "tv-leave" -> runOnUiThread { moveTaskToBack(true) }
            method == "win-set-visibility" ->
                (params as? JSONObject)?.takeIf { it.has("fullscreen") }?.let { p -> runOnUiThread { setFullscreen(p.getBoolean("fullscreen")) } }
            // "OLED black" setting: the app's own colour behind the page follows it.
            method == "win-set-oled" -> (params as? JSONObject)?.let { p ->
                runOnUiThread {
                    background = if (p.optBoolean("enabled")) Color.BLACK else BACKGROUND
                    window.decorView.setBackgroundColor(background)
                    @Suppress("DEPRECATION")
                    window.statusBarColor = background
                    @Suppress("DEPRECATION")
                    window.navigationBarColor = background
                    applyWebBackground()
                }
            }
            method == "webview-set-background" -> (params as? JSONObject)?.let { p ->
                runOnUiThread {
                    webTransparent = p.optBoolean("transparent")
                    applyWebBackground()
                }
            }
            method == "open-external" -> openUrl(params as? String)
            method == "play-external" -> playExternal(params as? String)
            // The update banner's button and "Update now" (Settings > Help).
            method == "autoupdater-notif-clicked" || method == "mystremio-update-now" -> customApi.execute { updateNow() }
            method == "quit" || method == "win-close" -> runOnUiThread { finishAndRemoveTask() }
            method == "app-error" -> {
                Log.e("MyStremio", "Web App Error: $params")
                webView.post { webView.evaluateJavascript(DISMISS_BOOT, null) }
            }
            // win-minimize, win-maximize, win-focus, discord-*: nothing to do on Android.
            // pick-cache-directory, pick-mpv-config, win-set-interface-scale never arrive: the handshake does not offer them.
        }
    }

    /**
     * index.html carries these sizes from the moment it was built, and every later change is written into the
     * page. A change that arrives while the page is still loading has no page to be written into yet, which
     * left the top bar under the status bar on some starts; so Client writes them again once the page is there.
     */
    private fun applySafeArea() = webView.evaluateJavascript("document.documentElement.style.cssText+=';${safeAreaCss()}'", null)

    private fun safeAreaCss(): String {
        val d = resources.displayMetrics.density
        fun px(v: Int) = "${(v / d).toInt()}px"
        return "--mp-safe-top:${px(safe.top)};--mp-safe-bottom:${px(safe.bottom)};--mp-safe-left:${px(safe.left)};--mp-safe-right:${px(safe.right)}"
    }

    private fun handshake() = JSONObject()
        .put("id", 0).put("object", "transport").put("type", 3)
        .put(
            "data", JSONObject().put(
                "transport", JSONObject()
                    .put(
                        "properties",
                        JSONArray().put(JSONArray()).put(JSONArray().put("").put("shellVersion").put("").put(versionName()))
                            .put(JSONArray().put("").put("audioProfiles").put("").put(SoundEffects.available.toString())),
                    )
                    .put("signals", JSONArray())
                    .put("methods", JSONArray().put(JSONArray().put("onEvent").put(""))),
            ),
        ).toString()

    private fun versionName() = packageManager.getPackageInfo(packageName, 0).versionName ?: "0"

    /** Statuses as on Windows: latest, installing, error; "" resets the Settings button. Runs off the UI thread. */
    private fun updateStatus(status: String) = deliver(transport(JSONArray().put("mystremio-update-status").put(status)))

    /** Like Windows: a newer Android release shows the update banner (TV: a button in the top bar, tv-shell.js). */
    private fun offerUpdate() = customApi.execute {
        runCatching { updater.check(versionName()) }
            .onFailure { Log.w("MyStremio", "Update check failed", it) }
            .getOrNull()?.let {
                bannerRelease = it
                deliver(transport(JSONArray().put("autoupdater-show-notif")))
            }
    }

    /** The download can end while a video plays: Android's question then waits until the player is closed. */
    private fun askInstall() {
        if (playing || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        val question = installQuestion ?: return
        installQuestion = null
        runCatching { startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    /** Asks GitHub first: a newer version may be out since the banner. If that fails, the banner's release is installed. */
    private fun updateNow() {
        runCatching {
            val release = runCatching { updater.check(versionName()) }.getOrElse { bannerRelease ?: throw it }
                ?: return updateStatus("latest")
            updateStatus("installing")
            val status = PendingIntent.getBroadcast(
                this, 1, Intent(INSTALL_STATUS).setPackage(packageName),
                // Mutable: the installer adds its status extras.
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )
            updater.install(release, status.intentSender)
        }.onFailure {
            Log.w("MyStremio", "Update failed", it)
            updateFailed()
        }
    }

    /** The button shows the error, and on a phone the Android releases open so the APK can be installed by hand. */
    private fun updateFailed() {
        updateStatus("error")
        if (!isTv) openUrl(Updater.RELEASES_PAGE)
    }

    private fun customRequest(msg: JSONObject, raw: String) {
        val id = msg.opt("id")
        val params = msg.optJSONObject("params")
        when (msg.optString("method")) {
            "toggle-player-pip" -> runOnUiThread { reply(id, enterPip()) }
            "power-action" -> {
                val actions = params?.optString("action").orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }
                if ("dnd-access" !in actions) reply(id, true)
                runOnUiThread { powerAction(actions) }
            }
            "open-external-url" -> reply(id, openUrl(params?.optString("url")))
            "open-folder" -> reply(id, false)
            "watch-next" -> {
                reply(id, true)
                val items = params?.optJSONArray("items")
                if (isTv && items != null) customApi.execute { WatchNext.publish(this, items) }
            }
            "tv-fetch" -> customApi.execute { reply(id, tvFetch(params)) }
            "seek-preview" -> seekPreview.request(params?.optString("path").orEmpty(), params?.optDouble("seconds") ?: 0.0) { reply(id, it) }
            else -> {
                val method = msg.optString("method")
                val queue = if (method.startsWith("save-") || method.startsWith("set-")) settingsWrites else customApi
                queue.execute { Core.handle(raw)?.let(::deliver) }
            }
        }
    }

    // ---- platform actions ----

    private fun setFullscreen(on: Boolean) {
        fullscreen = on
        applySystemBars()
        deliver(visibilityChanged())
    }

    private fun applySystemBars() = WindowInsetsControllerCompat(window, window.decorView).run {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (fullscreen || playing) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
    }

    /** A video is on screen: landscape, no system bars, screen stays on. */
    private fun setPlaying(on: Boolean) {
        webView.removeCallbacks(stopPlaying)
        if (playing == on) return
        playing = on
        Log.i("MyStremio", "playing=$on")
        applyOrientation()
        keepScreenOn()
        applyWebBackground()
        applySystemBars()
        session.setOpen(on)
        if (on) updateSession()
        if (!on) {
            seekPreview.release()
            player.videoClosed()
            Torrents.play(null)
            resetBrightness()
            askInstall()
        }
        watchLayers()
    }

    private fun watchLayers() {
        webView.removeCallbacks(logLayers)
        if (playing) webView.postDelayed(logLayers, 5_000)
    }

    /**
     * The only place that sets the orientation: it follows [playing], nothing is saved and restored.
     * A phone turns to landscape for a video. A tablet stays the way it is held (Android 16 ignores the
     * request on large screens anyway). UNSPECIFIED gives rotation back to the system, auto-rotate lock included.
     */
    private fun applyOrientation() {
        if (isTv) return
        requestedOrientation =
            if (playing && !isTablet()) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    // getRealMetrics is the whole screen, also while the app is in a small window; its replacement needs API 30.
    @Suppress("DEPRECATION")
    private fun isTablet(): Boolean {
        val screen = android.util.DisplayMetrics().also { windowManager.defaultDisplay.getRealMetrics(it) }
        return minOf(screen.widthPixels, screen.heightPixels) / screen.density >= 600
    }

    /**
     * The page is somewhere else than the player while a video still counts as playing. Normally the web UI's
     * "stop" has said so already; when that never comes (a stream that died while loading, a redirect), the
     * phone stayed locked in landscape without system bars. Same grace as "stop": a loadfile cancels it.
     */
    private fun routeChanged(url: String?) {
        if (isTv || !playing || url?.substringAfter('#', "")?.startsWith("/player") == true) return
        Log.i("MyStremio", "page left the player without stop")
        webView.removeCallbacks(stopPlaying)
        webView.postDelayed(stopPlaying, 800)
    }

    /**
     * See-through only while a video plays: a failed stream can end without the web UI asking for an opaque
     * view again. And when playback stops and starts again, the web UI does not always repeat its request,
     * so the last one is kept and applied again; otherwise the video plays behind an opaque page.
     */
    private fun applyWebBackground() {
        val transparent = playing && webTransparent
        Log.i("MyStremio", "web layer transparent=$transparent (web asked $webTransparent, playing=$playing)")
        webView.setBackgroundColor(if (transparent) Color.TRANSPARENT else background)
    }

    /** Back to the phone's own brightness. */
    private fun resetBrightness() {
        brightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        applyBrightness()
    }

    private fun applyBrightness() {
        window.attributes = window.attributes.apply { screenBrightness = brightness }
    }

    /**
     * Tells headsets, cars and watches what is playing; the title is the one in the player's top bar.
     * The same question to the page says whether the Picture in Picture plugin is on (onUserLeaveHint).
     */
    private fun updateSession() {
        if (!playing) return
        webView.evaluateJavascript(
            "[(document.querySelector('#ptitle,[class*=\"player-container\"] [class*=\"nav-bar\"] [class*=\"title\"]')||{}).textContent||''," +
                "!!window.__stremioPipPluginReady]",
        ) { result ->
            val info = runCatching { JSONArray(result) }.getOrNull()
            pipPlugin = info?.optBoolean(1) == true
            if (!destroyed) session.update(paused, position, player.duration, info?.optString(0))
        }
    }

    private fun onPauseChanged(nowPaused: Boolean) {
        paused = nowPaused
        updateSession()
        keepScreenOn()
        if (isInPictureInPictureMode) setPictureInPictureParams(pipParams())
    }

    /** Paused video lets the screen time out like any other app; that is also how the sleep timer turns it off. */
    private fun keepScreenOn() {
        if (playing && !paused) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** Android adds close, settings and expand to the window itself; the app adds play/pause. */
    private fun pipParams(): PictureInPictureParams {
        val label = if (paused) I18n.msT("Play") else I18n.msT("Pause")
        val icon = Icon.createWithResource(this, if (paused) android.R.drawable.ic_media_play else android.R.drawable.ic_media_pause)
        val toggle = PendingIntent.getBroadcast(this, 0, Intent(PIP_TOGGLE).setPackage(packageName), PendingIntent.FLAG_IMMUTABLE)
        return PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setActions(listOf(RemoteAction(icon, label, label, toggle)))
            .build()
    }

    private fun enterPip(): Boolean = runCatching { enterPictureInPictureMode(pipParams()) }.getOrDefault(false)

    /**
     * Sleep timer actions. The plugin has paused playback before it calls this.
     * "sleep" (shown as "Screen off"): nothing more to do, a paused player no longer keeps the screen on.
     * "shutdown" (shown as "Do not disturb"): needs the user's one-time permission, asked for by "dnd-access".
     * shortcut: the screen goes dark after the system's screen timeout, not at once; an instant lock needs
     * device-admin rights. Airplane mode cannot be switched by apps at all.
     */
    private fun powerAction(actions: List<String>) {
        val notifications = getSystemService(NotificationManager::class.java)
        if ("dnd-access" in actions) {
            if (notifications.isNotificationPolicyAccessGranted) return
            Toast.makeText(this, I18n.msT("Allow MyStremio to switch on Do not disturb"), Toast.LENGTH_LONG).show()
            runCatching { startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)) }
            return
        }
        if ("shutdown" in actions && notifications.isNotificationPolicyAccessGranted) {
            notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
        }
        if ("close" in actions) finishAndRemoveTask()
    }

    /**
     * Android TV's stand-in for the webOS app's service (service/proxy.js in MyStremio-webOS): asks for the TV
     * interface what its browser engine refuses, e.g. IntroDB, which answers browsers only on its own website
     * (CORS). Same fixed list of hosts and headers, same answer: { returnValue, status, body } or { returnValue: false, errorText }.
     */
    private fun tvFetch(p: JSONObject?): JSONObject = runCatching {
        val url = java.net.URL(p?.optString("url").orEmpty())
        require(isTv && url.protocol == "https" && url.host in TV_FETCH_HOSTS) { "host not allowed" }
        val connection = url.openConnection() as java.net.HttpURLConnection
        try {
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("User-Agent", "MyStremio-Android")
            p?.optJSONObject("headers")?.let { headers ->
                for (name in headers.keys()) if (name.lowercase() in TV_FETCH_HEADERS) connection.setRequestProperty(name, headers.optString(name))
            }
            val post = p?.takeIf { it.optString("method") == "POST" }?.opt("body") as? String
            if (post != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.outputStream.use { it.write(post.toByteArray()) }
            }
            val status = connection.responseCode
            // These services answer in kilobytes.
            val body = (connection.errorStream ?: connection.inputStream).bufferedReader().use { it.readText() }
            JSONObject().put("returnValue", true).put("status", status).put("body", body)
        } finally {
            connection.disconnect()
        }
    }.getOrElse { JSONObject().put("returnValue", false).put("errorText", it.message ?: it.toString()) }

    private fun openUrl(url: String?): Boolean {
        if (url == null || !(url.startsWith("http://", true) || url.startsWith("https://", true))) return false
        return runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.isSuccess
    }

    /**
     * "vlc://http…" from the stream menu, or its M3U playlist link (a data: URI, the stream is the last line):
     * hand the stream to any installed player.
     */
    private fun playExternal(arg: String?) {
        val m3u = "data:application/octet-stream;charset=utf-8;base64,"
        val target = arg?.takeIf { it.startsWith(m3u) }?.let { playlist ->
            runCatching { String(android.util.Base64.decode(playlist.removePrefix(m3u), android.util.Base64.DEFAULT)).trim().lines().last().trim() }.getOrNull()
        } ?: arg?.substringAfter("://", "")
        val url = target?.takeIf { it.startsWith("http", true) } ?: return
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(url), "video/*")
        runCatching { startActivity(Intent.createChooser(intent, null)) }
    }

    // ---- serving the web UI from the APK, at the same origin as on Windows ----

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            if (url.host == "127.0.0.1" && url.port == 11470) {
                val path = url.path.orEmpty()
                Torrents.stats(path)?.let { return serverAnswer(it) }
                // Not a status call: goes to the torrent server, and so does the browser's OPTIONS question before it.
                if (path.endsWith("/create")) { Torrents.prepare(); return null }
                // Not on a TV: its interface plays without a server.
                return if (isTv) null else serverStub(path)
            }
            if (request.method == "GET" && url.scheme == "https" && url.host in corsHosts) return corsFallback(request)
            if (url.host != "127.0.0.1" || url.port != 11475) return null
            val path = url.path.orEmpty().ifEmpty { "/" }
            if (path.split('/').any { it == ".." }) return notFound()
            return when {
                // A TV gets its own interface, made for a remote control; everything else in this list is the phone's.
                isTv && !path.startsWith("/__mystremio/") -> asset("upstream/tv" + if (path == "/") "/index.html" else path)
                path == "/" || path == "/index.html" -> text("text/html", indexHtml())
                path == "/mystremio-preboot.js" -> asset("upstream/shell/custom_preboot.js")
                path == "/__mystremio/early.js" -> text("application/javascript", earlyScript())
                path == "/__mystremio/late.js" -> text("application/javascript", "window.stremio_server_ipc_key='';\n" + Core.script("plugins"))
                path.startsWith("/__mystremio/downloads/") -> Downloads.poster(this@MainActivity, path) ?: notFound()
                path.startsWith("/__mystremio/") -> asset(path.removePrefix("/__mystremio/"))
                else -> asset("upstream/webui$path")
            }
        }

        // Android kills the renderer when memory runs out. Unhandled, that crashes the app; handled, it starts clean.
        override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
            restartProcess()
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            // Safety net like the Windows splash timeout: never stay sealed if bootstrap hangs.
            view.postDelayed({ view.evaluateJavascript(DISMISS_BOOT, null) }, 8000)
        }

        override fun onPageCommitVisible(view: WebView, url: String?) = applySafeArea()

        override fun onPageFinished(view: WebView, url: String?) = applySafeArea()

        // Every route change of the page: links, Back, and pushState/replaceState, which fire no page event.
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = routeChanged(url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (url.startsWith("$ORIGIN/") || url.startsWith("about:")) return false
            openUrl(url)
            return true
        }
    }

    /** index.html with the Windows shell's injected scripts, in the order wevbiew.rs runs them. */
    private fun indexHtml(): String {
        val html = assets.open("upstream/webui/index.html").bufferedReader().use { it.readText() }
        val modules = assets.open("upstream/shell/modules.txt").bufferedReader().use { it.readLines() }.filter { it.isNotBlank() }
        val scripts = listOf(
            "/__mystremio/early.js",
            "/mystremio-preboot.js",
            "/__mystremio/android/shim.js",
            "/__mystremio/late.js",
            "/__mystremio/upstream/shell/bridge.js",
        ) + modules.map { "/__mystremio/upstream/shell/$it" } + "/__mystremio/upstream/shell/post-inject.js" +
            // Touch layer last, so it sees what the shell scripts set up.
            "/__mystremio/android/mobile.js" + "/__mystremio/android/downloads.js"
        // Separate tags so one failing module does not stop the rest, like separate ExecuteScript calls.
        val head = scripts.joinToString("") { "<script src=\"$it\"></script>" } +
            "<link rel=\"stylesheet\" href=\"/__mystremio/android/mobile.css\">" +
            "<link rel=\"stylesheet\" href=\"/__mystremio/android/downloads.css\">"
        return html
            .replaceFirst("<html>", "<html class=\"mystremio-android mystremio-phone\" style=\"${safeAreaCss()}\">")
            .replaceFirst("<head>", "<head>$head")
    }

    /**
     * The web UI refuses to play anything, direct links included, while the server at 127.0.0.1:11470 is
     * offline, so the app answers its status calls itself. The real one (Torrents.kt) only runs for a torrent.
     */
    private fun serverStub(path: String): WebResourceResponse {
        val body = when (path) {
            "/settings" -> SERVER_SETTINGS
            "/network-info" -> """{"availableInterfaces":[]}"""
            "/device-info" -> """{"availableHardwareAccelerations":[]}"""
            "/casting" -> "[]"
            "/heartbeat" -> """{"success":true}"""
            else -> null
        }
        return serverAnswer(body)
    }

    /** Null: not found. */
    private fun serverAnswer(body: String?): WebResourceResponse {
        val cors = mapOf("Access-Control-Allow-Origin" to "*", "Access-Control-Allow-Headers" to "*")
        return WebResourceResponse(
            "application/json", "utf-8", if (body == null) 404 else 200, if (body == null) "Not Found" else "OK",
            cors, ByteArrayInputStream((body ?: "{}").toByteArray()),
        )
    }

    /**
     * The theme is there from the first frame, and once the page's head is complete it moves behind the web
     * UI's own stylesheet. Where both set the same thing (the colour variables on :root, among others) the
     * later one wins; in front of it, the web UI's Stremio purple won. On Windows the theme lands after the
     * stylesheet too (custom_bootstrap.js), so both show the same colours.
     */
    private fun earlyScript(): String {
        val theme = assets.open("upstream/bundled/themes/liquid-glass.theme.css").bufferedReader().use { it.readText() }
        return Core.script("early") + "\n(function(){try{var s=document.createElement('style');s.id='stremio-custom-active-theme';" +
            "s.textContent=${JSONObject.quote(theme)};(document.head||document.documentElement).appendChild(s);" +
            "document.addEventListener('DOMContentLoaded',function(){var t=document.getElementById('stremio-custom-active-theme');" +
            "if(t&&document.head)document.head.appendChild(t);});}catch(e){}})();"
    }

    private fun text(mime: String, body: String) =
        WebResourceResponse(mime, "utf-8", ByteArrayInputStream(body.toByteArray()))

    private fun asset(path: String): WebResourceResponse = runCatching {
        val mime = mime(path)
        val encoding = if (mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json")) "utf-8" else null
        WebResourceResponse(mime, encoding, assets.open(path))
    }.getOrElse { notFound() }

    /**
     * Some addon servers (AfterCredits) answer without the CORS header a browser insists on, so the WebView
     * discards the answer. For such a host the app fetches the address itself and hands the answer to the
     * page with the header added. Only hosts that were blocked before, only GET; null = let the WebView try.
     */
    private fun corsFallback(request: WebResourceRequest): WebResourceResponse? = runCatching {
        val connection = java.net.URL(request.url.toString()).openConnection() as java.net.HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        // Accept-Encoding: HttpURLConnection only unpacks gzip it asked for itself.
        for ((name, value) in request.requestHeaders) {
            if (name.lowercase() !in setOf("x-requested-with", "accept-encoding", "origin", "referer")) connection.setRequestProperty(name, value)
        }
        val status = connection.responseCode
        Log.i("MyStremio", "fetched for the page (no CORS header): ${request.url.host} -> HTTP $status")
        val type = connection.contentType.orEmpty()
        WebResourceResponse(
            type.substringBefore(';').trim().ifEmpty { "application/json" },
            type.substringAfter("charset=", "utf-8").trim(),
            status,
            connection.responseMessage.orEmpty().ifEmpty { "OK" },
            // Not "*": an embedded page (trailer) must not read through the app what the browser denies it.
            mapOf("Access-Control-Allow-Origin" to ORIGIN),
            connection.errorStream ?: connection.inputStream,
        )
    }.onFailure { Log.w("MyStremio", "fetch for the page failed: ${request.url.host}: ${it.javaClass.simpleName}") }.getOrNull()

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun mime(path: String) = when (path.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html"
        "js" -> "application/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "ico" -> "image/x-icon"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        "ttf" -> "font/ttf"
        "wasm" -> "application/wasm"
        else -> "application/octet-stream"
    }
}
