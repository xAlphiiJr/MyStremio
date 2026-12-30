package com.xalphiijr.mystremio

import android.app.DownloadManager
import android.content.Context
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebResourceResponse
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Downloads for watching without internet, phone and tablet. The page side is assets/android/downloads.js.
 *
 * The video is fetched by Android's own DownloadManager into the app's folder on the shared storage. It
 * carries on when the app is closed or the screen is off, shows its progress as a system notification, waits
 * for the network and picks up again, sends the request headers a stream asks for, follows redirects, and
 * needs neither a storage permission nor a service of our own. Uninstalling the app removes the files.
 * shortcut: DownloadManager only resumes where the server names the file's version (ETag header). Without
 * it a lost connection fails the download ("cannot resume") and "try again" starts it from zero. Write an
 * own downloader if that turns out to be common with the Debrid hosts in use.
 *
 * One entry per download in the preferences file "downloads", under its uid: what the page sent ([start])
 * plus uid, dm (DownloadManager's id), file, and once finished done, path and size. Every file of a download
 * is named "<uid>.<something>" (video, ".poster", subtitles), so deleting a download deletes exactly those.
 *
 * Playing needs no page of its own: an entry keeps the player link of its stream, the web UI opens it like
 * any stream, and [play] hands mpv the file in place of the address.
 */
object Downloads {
    private const val WIFI_ONLY = "wifiOnly"
    private const val STARTED = "Download started"

    // The download mpv is playing, and the position last written to its entry.
    @Volatile private var playing: String? = null
    @Volatile private var savedAt = 0.0
    private var swept = false

    private fun prefs(c: Context) = c.getSharedPreferences("downloads", Context.MODE_PRIVATE)
    private fun manager(c: Context) = c.getSystemService(DownloadManager::class.java)
    private fun dir(c: Context): File? = c.getExternalFilesDir(Environment.DIRECTORY_MOVIES)
    private fun parse(value: Any?) = (value as? String)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun entries(c: Context) = prefs(c).all.values.mapNotNull(::parse)
    private fun entry(c: Context, uid: String) = parse(prefs(c).getString(uid, null))
    private fun save(c: Context, entry: JSONObject) = prefs(c).edit().putString(entry.getString("uid"), entry.toString()).apply()
    private fun uidOf(file: File) = file.name.takeWhile { it in 'a'..'z' || it in '0'..'9' }
    private fun gb(bytes: Long) = "%.1f GB".format(bytes / (1024.0 * 1024 * 1024))

    /**
     * Starts the download the page describes: url, headers, title, detail, season, episode, episodeTitle, year,
     * stream, size, filename, poster, route, type, metaId, videoId, subtitles [{url, lang}]. Returns the text
     * to show the user.
     * [replaces]: the entry this one is a new attempt for.
     */
    @Synchronized
    fun start(c: Context, request: JSONObject, replaces: String? = null): String {
        try {
            val url = request.optString("url")
            if (entries(c).any { it.optString("url") == url && it.optString("uid") != replaces }) return I18n.msT("Already in Downloads")
            val dir = dir(c) ?: return I18n.msT("Storage is not available")
            val size = request.optLong("size")
            if (size > dir.usableSpace) return I18n.msT("Not enough free space: {needed} needed, {free} free", mapOf("needed" to gb(size), "free" to gb(dir.usableSpace)))
            // Keeps the films out of the gallery on Android 8-10, which scan this folder.
            File(dir, ".nomedia").createNewFile()
            val uid = generateSequence(System.currentTimeMillis()) { it + 1 }.map { it.toString(36) }.first { !prefs(c).contains(it) }
            val entry = JSONObject(request.toString())
                .put("uid", uid)
                .put("added", System.currentTimeMillis())
                .put("file", "$uid.${videoExt(request.optString("filename"), url)}")
                .put("wifiOnly", prefs(c).getBoolean(WIFI_ONLY, true))
            entry.remove("done")
            entry.remove("notVideo")
            entry.remove("path")
            val download = DownloadManager.Request(Uri.parse(url))
                .setTitle(notificationTitle(entry))
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(c, Environment.DIRECTORY_MOVIES, entry.getString("file"))
                // "Wi-Fi only" = no network that is billed by volume. Never while roaming.
                .setAllowedOverMetered(!entry.getBoolean("wifiOnly"))
                .setAllowedOverRoaming(false)
            entry.optJSONObject("headers")?.let { headers ->
                for (name in headers.keys()) download.addRequestHeader(name, headers.optString(name))
            }
            entry.put("dm", manager(c).enqueue(download))
            save(c, entry)
            thread(name = "download-extras") { extras(c, entry) }
            return STARTED
        } catch (e: Exception) {
            Log.w("MyStremio", "download not started", e)
            return I18n.msT("Could not start the download")
        }
    }

    /** Poster and the stream's own subtitles: small files, fetched right away while there is a network. */
    private fun extras(c: Context, entry: JSONObject) {
        val dir = dir(c) ?: return
        val uid = entry.getString("uid")
        fetch(entry.optString("poster"), File(dir, "$uid.poster"))
        val subtitles = entry.optJSONArray("subtitles") ?: JSONArray()
        // One per language, and not the hundreds some addons list.
        val taken = HashSet<String>()
        for (i in 0 until subtitles.length()) {
            val subtitle = subtitles.optJSONObject(i) ?: continue
            val name = subtitleFile(uid, subtitle.optString("lang"), subtitle.optString("url"))
            if (taken.size < 8 && taken.add(name.substringBeforeLast('.'))) fetch(subtitle.optString("url"), File(dir, name))
        }
        // Deleted while this ran: nothing may stay behind.
        if (!prefs(c).contains(uid)) deleteFiles(c, uid)
    }

    private fun fetch(url: String, target: File) {
        if (url.isEmpty()) return
        try {
            // The cast is also the check that the page sent an http(s) address.
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            try {
                connection.inputStream.use { input -> target.outputStream().use { input.copyAtMost(it, 20L shl 20) } }
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            target.delete()
            // Not the message: it can hold the address with the addon's keys.
            Log.w("MyStremio", "download: ${target.name} not fetched: ${e.javaClass.simpleName}")
        }
    }

    /**
     * Asks DownloadManager about the unfinished downloads and returns what the page shows for each (by uid).
     * A finished one is marked done in its entry and is never asked about again.
     */
    private fun sync(c: Context, allEntries: List<JSONObject> = entries(c)): Map<String, JSONObject> {
        val open = allEntries.filter { !it.optBoolean("done") }
        val states = HashMap<String, JSONObject>()
        if (open.isEmpty()) return states
        class Row(val status: Int, val reason: Int, val bytes: Long, val total: Long, val uri: String?)
        val rows = HashMap<Long, Row>()
        manager(c).query(DownloadManager.Query().setFilterById(*open.map { it.optLong("dm") }.toLongArray()))?.use { cursor ->
            fun index(column: String) = cursor.getColumnIndexOrThrow(column)
            while (cursor.moveToNext()) {
                rows[cursor.getLong(index(DownloadManager.COLUMN_ID))] = Row(
                    cursor.getInt(index(DownloadManager.COLUMN_STATUS)),
                    cursor.getInt(index(DownloadManager.COLUMN_REASON)),
                    cursor.getLong(index(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)),
                    cursor.getLong(index(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)),
                    cursor.getString(index(DownloadManager.COLUMN_LOCAL_URI)),
                )
            }
        }
        for (entry in open) {
            val row = rows[entry.optLong("dm")]
            val uid = entry.getString("uid")
            if (entry.has("notVideo")) {
                states[uid] = JSONObject().put("state", "failed").put("note", I18n.msT(entry.getString("notVideo"))).put("bytes", 0L)
                continue
            }
            // Gone from DownloadManager without finishing, e.g. its data was cleared in the system settings.
            if (row == null) {
                states[uid] = JSONObject().put("state", "failed").put("note", I18n.msT("The download was removed")).put("bytes", 0L)
                continue
            }
            val state = JSONObject().put("bytes", row.bytes)
            // The size the server named, else the one the addon named.
            if (row.total > 0) state.put("size", row.total)
            when (row.status) {
                DownloadManager.STATUS_SUCCESSFUL -> {
                    val path = row.uri?.let { Uri.parse(it).path } ?: File(dir(c), entry.getString("file")).absolutePath
                    val problem = notAVideo(File(path))
                    if (problem != null) {
                        File(path).delete()
                        save(c, entry.put("notVideo", problem))
                        states[uid] = state.put("state", "failed").put("note", I18n.msT(problem)).put("bytes", 0L)
                        continue
                    }
                    save(c, entry.put("done", true).put("path", path).put("size", File(path).length()))
                    continue
                }
                DownloadManager.STATUS_FAILED -> state.put("state", "failed").put("note", failure(row.reason))
                DownloadManager.STATUS_PAUSED -> state.put("state", "paused").put(
                    "note",
                    when (row.reason) {
                        DownloadManager.PAUSED_QUEUED_FOR_WIFI -> I18n.msT("Waiting for Wi-Fi")
                        DownloadManager.PAUSED_WAITING_FOR_NETWORK -> I18n.msT("Waiting for network")
                        DownloadManager.PAUSED_WAITING_TO_RETRY -> I18n.msT("Connection lost, trying again")
                        else -> I18n.msT("Paused")
                    },
                )
                DownloadManager.STATUS_RUNNING -> state.put("state", "running")
                else -> state.put("state", "queued").put("note", I18n.msT("Waiting to start"))
            }
            states[uid] = state
        }
        return states
    }

    /** Everything the Downloads page shows, as JSON: items (newest first), used, free, wifiOnly, online. */
    @Synchronized
    fun list(c: Context): String {
        val dir = dir(c)
        val all = entries(c).sortedByDescending { it.optLong("added") }
        val states = sync(c, all)
        val files = dir?.listFiles().orEmpty()
        val fileNames = files.mapTo(HashSet(files.size * 2)) { it.name }
        // Once per app start: files no entry knows (a crash between writing and saving) are removed.
        if (!swept) {
            swept = true
            val known = all.mapTo(HashSet(all.size * 2)) { it.optString("uid") }
            files.filter { !it.name.startsWith(".") && uidOf(it) !in known }.forEach { it.delete() }
        }
        val items = JSONArray()
        for (entry in all) {
            val uid = entry.getString("uid")
            val item = states[uid] ?: when {
                File(entry.optString("path")).exists() -> JSONObject().put("state", "done")
                // Deleted from outside the app (file manager, storage cleaner).
                else -> JSONObject().put("state", "failed").put("note", I18n.msT("The file is gone"))
            }
            if (!item.has("size")) item.put("size", entry.optLong("size"))
            for (key in listOf("uid", "url", "title", "detail", "stream", "route", "type", "metaId", "videoId", "episodeTitle", "year")) {
                item.put(key, entry.optString(key))
            }
            // Season and episode group a series' downloads on the page; absent for films and older downloads.
            for (key in listOf("season", "episode")) if (entry.has(key) && !entry.isNull(key)) item.put(key, entry.optInt(key))
            item.put("added", entry.optLong("added"))
            item.put("position", entry.optDouble("position", 0.0)).put("duration", entry.optDouble("duration", 0.0))
            item.put("poster", "$uid.poster" in fileNames)
            items.put(item)
        }
        // No network state permission or no service: assume online, the page then simply does not say "offline".
        val online = runCatching { c.getSystemService(ConnectivityManager::class.java).activeNetwork != null }.getOrDefault(true)
        return JSONObject()
            .put("items", items)
            .put("used", files.sumOf { it.length() })
            .put("free", dir?.usableSpace ?: 0L)
            .put("wifiOnly", prefs(c).getBoolean(WIFI_ONLY, true))
            .put("online", online)
            .toString()
    }

    /** Cancels or deletes a download with all its files. */
    @Synchronized
    fun remove(c: Context, uid: String) {
        val entry = entry(c, uid) ?: return
        prefs(c).edit().remove(uid).apply()
        if (playing == uid) playing = null
        // Stops a running download and takes its notification away; it deletes the video file as well.
        runCatching { manager(c).remove(entry.optLong("dm")) }
        deleteFiles(c, uid)
    }

    private fun deleteFiles(c: Context, uid: String) {
        dir(c)?.listFiles()?.filter { uidOf(it) == uid }?.forEach { it.delete() }
    }

    /** A failed download again, from the start. The old entry stays if the new attempt cannot even begin. */
    @Synchronized
    fun retry(c: Context, uid: String): String {
        val old = entry(c, uid) ?: return I18n.msT("This download no longer exists")
        return start(c, old, replaces = uid).also { if (it == STARTED) remove(c, uid) }
    }

    /**
     * DownloadManager cannot change a download it already has, so those still waiting start again under the
     * new rule. Running ones are left alone (they would lose what they have) and keep the rule they began with.
     */
    @Synchronized
    fun setWifiOnly(c: Context, on: Boolean) {
        prefs(c).edit().putBoolean(WIFI_ONLY, on).apply()
        for ((uid, state) in sync(c)) {
            if (state.optString("state") in setOf("paused", "queued") && entry(c, uid)?.optBoolean("wifiOnly") != on) retry(c, uid)
        }
    }

    /**
     * Called by Player for every video it is asked to load, with mpv's loadfile command. A stream that is
     * downloaded plays from its file: the address in [argv] is replaced by the file's path. Returns the value
     * for mpv's "start" option ("none" = from the beginning, or from where the command itself says).
     */
    @Synchronized
    fun play(c: Context, argv: Array<String>): String {
        playing = null
        sync(c)
        val entry = entries(c).firstOrNull { it.optBoolean("done") && it.optString("url") == argv[1] } ?: return "none"
        val file = File(entry.optString("path")).takeIf { it.exists() } ?: return "none"
        Log.i("MyStremio", "playing the downloaded file ${file.name}")
        argv[1] = file.absolutePath
        val saved = entry.optDouble("position", 0.0)
        savedAt = saved
        playing = entry.getString("uid")
        return resumeAt(argv, saved.toLong())
    }

    /**
     * Playback position of the download that is playing, kept in its entry. The web UI only knows where a
     * title was left while it can load the title's details, which it cannot without internet.
     */
    fun position(c: Context, seconds: Double, duration: Double) {
        if (playing == null) return
        // Below 1 s is mpv opening the file, before it jumps to where playback resumes.
        if (duration <= 0 || seconds < 1 || kotlin.math.abs(seconds - savedAt) < 5) return
        savedAt = seconds
        // Locked only here, every 5 s: mpv's event thread asks several times a second and must not wait for the page's list().
        synchronized(this) {
            val entry = entry(c, playing ?: return) ?: return
            // In the credits = watched: the next time starts from the beginning.
            save(c, entry.put("position", if (seconds > duration * 0.95) 0.0 else seconds).put("duration", duration))
        }
    }

    /** Poster of a download for the page: /__mystremio/downloads/<uid>. Null = no such file. */
    fun poster(c: Context, path: String): WebResourceResponse? {
        val uid = path.substringAfterLast('/')
        if (uid.isEmpty() || !uid.all { it in 'a'..'z' || it in '0'..'9' }) return null
        val file = File(dir(c) ?: return null, "$uid.poster").takeIf { it.isFile } ?: return null
        // The real type (JPEG, PNG, WebP) is read from the content by the WebView.
        return WebResourceResponse("image/jpeg", null, file.inputStream())
    }

    /** What the page calls: window.MyStremioDownloads. [check] rejects callers without the bridge key (MainActivity.BRIDGE_GATE). */
    class Bridge(private val context: Context, private val check: (String) -> Unit) {
        @JavascriptInterface
        fun list(key: String): String { check(key); return Downloads.list(context) }

        @JavascriptInterface
        fun start(key: String, request: String) {
            check(key)
            toast(Downloads.start(context, runCatching { JSONObject(request) }.getOrNull() ?: return))
        }

        @JavascriptInterface
        fun retry(key: String, uid: String) { check(key); toast(Downloads.retry(context, uid)) }

        @JavascriptInterface
        fun remove(key: String, uid: String) { check(key); Downloads.remove(context, uid) }

        @JavascriptInterface
        fun setWifiOnly(key: String, on: Boolean) { check(key); Downloads.setWifiOnly(context, on) }

        private fun toast(text: String) {
            Handler(Looper.getMainLooper()).post { Toast.makeText(context, I18n.msT(text), Toast.LENGTH_LONG).show() }
        }
    }
}

/**
 * The name in the system's download notification: "Criminal Minds · S03E13 · Limelight" for an episode,
 * "Dune (2021)" for a film.
 */
internal fun notificationTitle(entry: JSONObject): String {
    val title = entry.optString("title").ifEmpty { I18n.msT("Download") }
    if (entry.has("season") && !entry.isNull("season") && entry.has("episode") && !entry.isNull("episode")) {
        val code = "S%02dE%02d".format(entry.optInt("season"), entry.optInt("episode"))
        return listOf(title, code, entry.optString("episodeTitle")).filter { it.isNotEmpty() }.joinToString(" · ")
    }
    val year = entry.optString("year").takeWhile { it.isDigit() }.takeIf { it.length == 4 }
    return if (entry.optString("detail").isNotEmpty()) "$title · ${entry.optString("detail")}" else if (year != null) "$title ($year)" else title
}

/** Like copyTo, but gives up on an answer above [max] bytes instead of filling the memory or the storage. */
internal fun java.io.InputStream.copyAtMost(out: java.io.OutputStream, max: Long) {
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
        val count = read(buffer)
        if (count < 0) return
        total += count
        if (total > max) throw java.io.IOException("answer bigger than $max bytes")
        out.write(buffer, 0, count)
    }
}

/** Why DownloadManager gave up, in words. It reports its own codes or the server's HTTP status. */
internal fun failure(reason: Int) = when (reason) {
    DownloadManager.ERROR_INSUFFICIENT_SPACE -> I18n.msT("Not enough free space")
    DownloadManager.ERROR_CANNOT_RESUME -> I18n.msT("Connection lost and the server cannot resume")
    DownloadManager.ERROR_DEVICE_NOT_FOUND -> I18n.msT("Storage is not available")
    DownloadManager.ERROR_FILE_ERROR -> I18n.msT("Could not write the file")
    in 400..599 -> I18n.msT("The server refused (HTTP {code}), the link may have expired", mapOf("code" to reason))
    else -> I18n.msT("Download failed")
}

/**
 * What a server sent as if it was the video, a playlist or an error message, in words (English, the key of the
 * translation): they are text, videos are not. The Windows twin is not_a_video in custom_api/downloads.rs.
 */
internal fun notAVideo(file: File): String? {
    val head = runCatching { file.inputStream().use { input -> ByteArray(1024).let { it.copyOf(maxOf(input.read(it), 0)) } } }.getOrNull() ?: return null
    val start = String(head, Charsets.ISO_8859_1).removePrefix("\u00EF\u00BB\u00BF").trimStart()
    val utf16 = String(head.copyOf(2), Charsets.ISO_8859_1) in setOf("\u00FF\u00FE", "\u00FE\u00FF")
    val text = start.take(8).all { it in ' '..'~' || it in "\t\r\n" }
    // An AVI file whose size happens to look like letters.
    if (!(utf16 || text) || start.startsWith("RIFF")) return null
    return if (start.startsWith("#EXTM3U")) "Live streams can't be downloaded" else "This stream is not a video file"
}

private val VIDEO_TYPES = setOf(
    "mkv", "mp4", "m4v", "webm", "avi", "mov", "ts", "m2ts", "mts", "mpg", "mpeg", "vob", "wmv", "asf", "flv", "ogv", "3gp", "divx",
)

/**
 * The video's file extension, from the stream's file name or else its address. mpv reads the format from the content
 * anyway. Only video types: an addon must not put an .apk or .html on the storage.
 */
internal fun videoExt(filename: String, url: String): String =
    listOf(filename, url.substringBefore('?').substringBefore('#').substringAfterLast('/'))
        .map { it.substringAfterLast('.', "").lowercase() }
        .firstOrNull { it in VIDEO_TYPES } ?: "mkv"

/**
 * "<video name>.<language>.<type>": mpv loads subtitle files named like the video by itself and takes the
 * language from the name, so they show up in the player's subtitle menu with no further code.
 * shortcut: the language is the first three letters of what the addon calls it ("eng", "English" -> "eng"),
 * which is only a label in the menu.
 */
internal fun subtitleFile(video: String, lang: String, url: String): String {
    val code = lang.lowercase().filter { it in 'a'..'z' }.take(3).takeIf { it.length >= 2 } ?: "und"
    val ext = url.substringBefore('?').substringAfterLast('.', "").lowercase().takeIf { it in setOf("srt", "vtt", "ass", "ssa", "sub") } ?: "srt"
    return "$video.$code.$ext"
}

/**
 * Where a downloaded video resumes: the later of the position kept with the download ([saved], seconds) and
 * the one the web UI put into the loadfile command ("start=+<seconds>", only there when it is not 0). The
 * command's own value is rewritten in place; without one the result is the value for mpv's "start" option.
 */
internal fun resumeAt(argv: Array<String>, saved: Long): String {
    val i = argv.indexOfFirst { it.startsWith("start=+") }
    if (i < 0) return if (saved > 0) "+$saved" else "none"
    argv[i] = "start=+" + maxOf(saved, argv[i].substring(7).toLongOrNull() ?: 0L)
    return "none"
}
