package com.xalphiijr.mystremio

import android.content.Context
import android.content.IntentSender
import android.content.pm.PackageInstaller
import android.os.Build
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL

/**
 * Android's auto updater. The repo holds Windows, Android and webOS releases, so it reads the release list
 * (not /releases/latest, which is Windows) and takes the newest published android-v<version> tag.
 * Installing goes through PackageInstaller: Android asks the user to confirm and only accepts an APK signed
 * with the same key as the installed app.
 */
class Updater(private val context: Context) {
    class Release(val version: String, val apkUrl: String)

    /** The newest Android release above [current] with an APK for this device, or null. Throws when GitHub can't be read. */
    fun check(current: String): Release? {
        val releases = JSONArray(open(RELEASES, "application/vnd.github+json").inputStream.bufferedReader().use { it.readText() })
        val newest = (0 until releases.length()).map(releases::getJSONObject)
            .filter { !it.optBoolean("draft") && !it.optBoolean("prerelease") && it.optString("tag_name").startsWith(TAG) }
            .maxWithOrNull { a, b -> compare(a.getString("tag_name").removePrefix(TAG), b.getString("tag_name").removePrefix(TAG)) }
            ?: return null
        val version = newest.getString("tag_name").removePrefix(TAG)
        if (compare(version, current) <= 0) return null
        val assets = newest.optJSONArray("assets") ?: return null
        val urls = (0 until assets.length()).map(assets::getJSONObject).associate { it.optString("name") to it.optString("browser_download_url") }
        // The APK for this processor type (file names end in -arm64-v8a.apk etc.), else the universal one.
        val url = (Build.SUPPORTED_ABIS.toList() + "universal").firstNotNullOfOrNull { abi -> urls.entries.firstOrNull { it.key.endsWith("-$abi.apk") }?.value }
            ?: return null
        return Release(version, url)
    }

    /** Downloads the APK into an install session and commits it; the result arrives at [status]. */
    fun install(release: Release, status: IntentSender) {
        val installer = context.packageManager.packageInstaller
        val id = installer.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL))
        try {
            installer.openSession(id).use { session ->
                val download = open(release.apkUrl, "application/octet-stream")
                download.inputStream.use { input ->
                    session.openWrite("MyStremio.apk", 0, download.contentLengthLong).use { output ->
                        input.copyTo(output)
                        session.fsync(output)
                    }
                }
                session.commit(status)
            }
        } catch (e: Exception) {
            // A broken download must not leave a half-written session behind.
            runCatching { installer.abandonSession(id) }
            throw e
        }
    }

    private fun open(url: String, accept: String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 10_000
        connection.readTimeout = 30_000
        connection.setRequestProperty("Accept", accept)
        connection.setRequestProperty("User-Agent", "MyStremio-Android")
        if (connection.responseCode !in 200..299) error("GitHub answered ${connection.responseCode} for $url")
        return connection
    }

    companion object {
        const val TAG = "android-v"
        const val RELEASES = "https://api.github.com/repos/xAlphiiJr/MyStremio/releases?per_page=100"
        // GitHub's release search matches titles, not tags: ?q=android-v finds nothing (1.3.2 to 1.3.4 opened that).
        const val RELEASES_PAGE = "https://github.com/xAlphiiJr/MyStremio/releases?q=MyStremio+Android&expanded=true"

        /** Compares "1.3.10" with "1.3.9" by number; a suffix like "-rc1" is ignored. */
        fun compare(a: String, b: String): Int {
            fun parts(v: String) = v.substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
            val x = parts(a)
            val y = parts(b)
            for (i in 0 until maxOf(x.size, y.size)) {
                val d = x.getOrElse(i) { 0 }.compareTo(y.getOrElse(i) { 0 })
                if (d != 0) return d
            }
            return 0
        }
    }
}
