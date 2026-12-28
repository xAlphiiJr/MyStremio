package com.xalphiijr.mystremio

import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * mpv brings its own HTTPS, and on some TVs the server drops its handshake (seen on a 32-bit Mi TV: every
 * stream failed to open while the web page reached the same host). A stream that fails this way is asked for
 * again through Android's HTTPS: mpv gets http://127.0.0.1:<port>/<key>/<host>/<path>, which is fetched as
 * https://<host>/<path>. Redirects and the links inside playlists (live TV) are pointed at the relay as well.
 */
internal object HttpsRelay {
    // Only this app knows the key, so no other app on the device can fetch through the relay.
    private val key = java.util.UUID.randomUUID().toString()
    private val uriRegex = Regex("URI=\"([^\"]+)\"")
    private val skipHeaders = setOf("host", "connection", "accept-encoding")
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "https-relay-worker").apply { isDaemon = true } }
    private val server by lazy {
        // Spelled out: Android's getLoopbackAddress() is the IPv6 one (::1), and mpv is sent to 127.0.0.1.
        ServerSocket(0, 50, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))).also { s ->
            thread(isDaemon = true, name = "https-relay") {
                while (true) {
                    val client = runCatching { s.accept() }.getOrNull() ?: break
                    pool.execute {
                        client.use { runCatching { serve(it) }.onFailure { e -> android.util.Log.w("MyStremio", "relay: $e") } }
                    }
                }
            }
        }
    }

    fun url(https: String) = "http://127.0.0.1:${server.localPort}/$key/" + https.removePrefix("https://")

    internal fun target(path: String, key: String = this.key) = path.removePrefix("/$key/").takeIf { it != path }?.let { "https://$it" }

    /** A link from an answer of [base], as mpv should ask for it: https ones through the relay. */
    private fun through(base: URL, link: String) =
        runCatching { URL(base, link).toString() }.getOrDefault(link).let { if (it.startsWith("https://")) url(it) else it }

    /** An HLS playlist with its links (segment lines and URI="…" attributes) pointed at the relay. */
    internal fun playlist(text: String, base: URL) = text.lines().joinToString("\n") { line ->
        when {
            line.isBlank() -> line
            line.startsWith("#") -> line.replace(uriRegex) { "URI=\"${through(base, it.groupValues[1])}\"" }
            else -> through(base, line.trim())
        }
    }

    private fun serve(client: Socket) {
        client.soTimeout = 10_000
        val input = client.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        val path = input.readLine()?.split(' ')?.getOrNull(1) ?: return
        val headers = generateSequence { input.readLine()?.takeIf { it.isNotEmpty() } }.toList()
        val out = client.getOutputStream()
        val target = target(path)
            ?: return out.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
        val c = URL(target).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000
            // mpv follows redirects itself, so that the links of a playlist are read against its final address.
            c.instanceFollowRedirects = false
            c.readTimeout = 30_000
            for (line in headers) {
                val name = line.substringBefore(':').trim()
                if (name.lowercase() !in skipHeaders) c.setRequestProperty(name, line.substringAfter(':').trim())
            }
            // Unpacked by nobody: the length and range headers must describe the bytes that are passed on.
            c.setRequestProperty("Accept-Encoding", "identity")
            val status = c.responseCode
            android.util.Log.i("MyStremio", "relay: ${c.url.host} answered HTTP $status for ${headers.firstOrNull { it.startsWith("Range", true) } ?: "the whole file"}")
            val isPlaylist = status in 200..299 && (c.contentType.orEmpty().contains("mpegurl", true) || c.url.path.endsWith(".m3u8", true))
            val list = if (isPlaylist) playlist(java.io.ByteArrayOutputStream().also { list -> c.inputStream.use { it.copyAtMost(list, 8L shl 20) } }.toString("UTF-8"), c.url).toByteArray() else null
            val head = StringBuilder("HTTP/1.1 $status ${c.responseMessage.orEmpty()}\r\nConnection: close\r\n")
            for (name in listOf("Content-Type", "Content-Range", "Accept-Ranges")) c.getHeaderField(name)?.let { head.append("$name: $it\r\n") }
            (list?.size?.toString() ?: c.getHeaderField("Content-Length"))?.let { head.append("Content-Length: $it\r\n") }
            c.getHeaderField("Location")?.let { head.append("Location: ${through(c.url, it)}\r\n") }
            out.write(head.append("\r\n").toString().toByteArray(Charsets.ISO_8859_1))
            if (list != null) out.write(list) else (if (status >= 400) c.errorStream else c.inputStream)?.use { it.copyTo(out, 64 * 1024) }
        } finally {
            c.disconnect()
        }
    }
}
