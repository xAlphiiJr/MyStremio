package com.xalphiijr.mystremio

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import org.libtorrent4j.AddTorrentParams
import org.libtorrent4j.AlertListener
import org.libtorrent4j.ErrorCode
import org.libtorrent4j.Priority
import org.libtorrent4j.SessionHandle
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TcpEndpoint
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import org.libtorrent4j.alerts.Alert
import org.libtorrent4j.alerts.AlertType
import org.libtorrent4j.swig.error_code
import org.libtorrent4j.swig.settings_pack
import org.libtorrent4j.swig.torrent_info
import java.io.BufferedReader
import java.io.File
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Plays torrents without a PC: the part of Stremio's streaming server that the web UI and mpv need for them, on
 * the address the web UI expects (127.0.0.1:11470), over libtorrent.
 *
 * It runs only for a torrent: started by the web UI's "create" call or by mpv being sent to a torrent, and shut
 * down (connections, port, files) as soon as that video is closed. While the app is in the background it is paused.
 */
internal object Torrents {
    private const val TAG = "MyStremio"
    private const val PORT = 11470
    private const val ORIGIN = "http://127.0.0.1:11475"
    // Downloaded ahead of the place being played; the rest of the file is not asked for.
    private const val AHEAD = 192L shl 20
    // Most that one torrent keeps on the device, and what always stays free for everything else.
    private const val KEEP = 3L shl 30
    private const val SPARE = 500L shl 20
    private const val UPLOAD_LIMIT = 1 shl 20 // bytes per second, so that uploading does not slow the download
    private const val PATIENCE = 90_000L // without any data
    private const val UNUSED = 20_000L // opened by the web UI, but mpv never came
    private val PATH = Regex("^/([0-9a-fA-F]{40})/([^/?]+)$")
    // Asked when a stream names no tracker: the list of Stremio's own server (server.js), which does the same.
    private val TRACKERS = listOf(
        "udp://tracker.opentrackr.org:1337/announce",
        "udp://open.stealth.si:80/announce",
        "udp://tracker.torrent.eu.org:451/announce",
        "udp://open.demonii.com:1337/announce",
        "udp://open.tracker.cl:1337/announce",
        "udp://exodus.desync.com:6969/announce",
        "udp://tracker.qu.ax:6969/announce",
        "udp://tracker.ducks.party:1984/announce",
        "udp://tracker-udp.gbitt.info:80/announce",
        "udp://tracker.nyaa.vc:6969/announce",
        "udp://tracker.tryhackx.org:6969/announce",
        "http://tracker2.dler.org:80/announce",
        "udp://tracker.corpscorp.online:80/announce",
        "udp://tracker.bittor.pw:1337/announce",
        "http://tracker.dler.org:6969/announce",
        "udp://explodie.org:6969/announce",
        "udp://tracker.theoks.net:6969/announce",
        "http://tracker.dler.com:6969/announce",
        "http://tracker.renfei.net:8080/announce",
        "udp://tracker.peerfect.org:6969/announce",
    )
    private val STATS = Regex("^/([0-9a-fA-F]{40})(?:/([^/?]+))?/stats\\.json$")

    /** The library needs a function that Android's C library has since Android 9. */
    val supported = Build.VERSION.SDK_INT >= 28

    /** Why the last torrent did not play, in the interface language. */
    @Volatile var problem: String? = null
        private set

    private lateinit var folder: File
    private val torrents = ConcurrentHashMap<String, Torrent>()
    // Starting, stopping and cleaning up happen under this object's lock, never on the UI thread.
    private val housekeeping = Executors.newSingleThreadScheduledExecutor { Thread(it, "torrents").apply { isDaemon = true } }
    private val news = Object() // notified when a piece or a torrent's file list has arrived
    private var session: SessionManager? = null
    private var server: ServerSocket? = null
    @Volatile private var playing: String? = null
    @Volatile private var paused = false

    fun init(context: Context) {
        folder = File(context.noBackupFilesDir, "torrents")
        // Left over if Android ended the app during a video.
        housekeeping.execute { synchronized(this) { if (torrents.isEmpty()) folder.deleteRecursively() } }
        housekeeping.scheduleWithFixedDelay({
            val now = SystemClock.elapsedRealtime()
            if (!paused) torrents.values.forEach { it.search() }
            torrents.values.filter { it.hash != playing && it.users == 0 && now - it.used > UNUSED }.forEach { close(it.hash) }
        }, 5, 5, TimeUnit.SECONDS)
    }

    /** mpv is about to open [url] (null: it stopped): a torrent is made ready, the one played before is closed. */
    fun play(url: String?) {
        val path = url?.takeIf { it.startsWith("http://127.0.0.1:$PORT/") }?.removePrefix("http://127.0.0.1:$PORT")
        val hash = path?.substringBefore('?')?.let { PATH.find(it) }?.groupValues?.get(1)?.lowercase()
        val before = playing
        playing = hash
        if (before != null && before != hash) housekeeping.execute { if (playing != before) close(before) }
        if (hash != null) open(hash, trackers(values(path.substringAfter('?', ""), "tr")))
    }

    fun isTorrent(url: String?) = url != null && url.startsWith("http://127.0.0.1:$PORT/") && PATH.matches(url.removePrefix("http://127.0.0.1:$PORT").substringBefore('?'))

    fun setPaused(on: Boolean) {
        paused = on
        housekeeping.execute { synchronized(this) { session?.run { if (on) pause() else resume() } } }
    }

    /** The page is about to send its "create" call for a torrent. */
    fun prepare() { start() }

    /** What the web UI shows about a running torrent; null if this is not a question about one. */
    fun stats(path: String): String? {
        val (hash, index) = STATS.find(path)?.destructured ?: return null
        // Locked against [Torrent.renew], which swaps the torrent in libtorrent; asking the old one throws.
        return torrents[hash.lowercase()]?.use { t -> synchronized(t) { runCatching { t.stats(index.toIntOrNull()) }.getOrNull() } }
    }

    // ---- start and stop ----

    @Synchronized
    private fun start(): Boolean {
        if (session != null) return true
        problem = null
        if (!supported) {
            problem = I18n.msT("Torrents need Android 9 or newer.")
            return false
        }
        var socket: ServerSocket? = null
        return runCatching {
            // Taken if another Stremio app runs its own server; the web UI and mpv then reach that one.
            socket = ServerSocket(PORT, 50, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)))
            folder.deleteRecursively()
            val settings = SettingsPack()
                .listenInterfaces("0.0.0.0:0,[::]:0")
                .uploadRateLimit(UPLOAD_LIMIT)
                // No opening of ports on the router, no search in the home network.
                .setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), false)
                .setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), false)
                .setBoolean(settings_pack.bool_types.enable_lsd.swigValue(), false)
                // Whenever nothing is asked for (before the first piece, everything ahead loaded) the torrent counts as
                // finished; by default libtorrent then drops everyone who has the whole file, for a minute.
                .setBoolean(settings_pack.bool_types.close_redundant_connections.swigValue(), false)
                // By default only the first tracker that answers is asked, and dead ones before it one after the other.
                .setBoolean(settings_pack.bool_types.announce_to_all_trackers.swigValue(), true)
                .setBoolean(settings_pack.bool_types.announce_to_all_tiers.swigValue(), true)
                // Seconds until a peer is tried again (default 60): after a pause all of them are such peers.
                .setInteger(settings_pack.int_types.min_reconnect_time.swigValue(), 5)
            val manager = SessionManager()
            manager.addListener(object : AlertListener {
                override fun types() = intArrayOf(AlertType.PIECE_FINISHED.swig(), AlertType.METADATA_RECEIVED.swig(), AlertType.TORRENT_ERROR.swig(), AlertType.FILE_ERROR.swig())
                override fun alert(alert: Alert<*>) {
                    if (alert.type() == AlertType.TORRENT_ERROR || alert.type() == AlertType.FILE_ERROR) Log.w(TAG, "torrent: ${alert.message()}")
                    synchronized(news) { news.notifyAll() }
                }
            })
            // Plain file access: the default maps files into memory, which crashes the app when the storage is full.
            manager.start(SessionParams(settings).apply { setPosixDiskIO() })
            if (paused) manager.pause()
            session = manager
            server = socket
            thread(isDaemon = true, name = "torrent-server") { listen(socket!!) }
            Log.i(TAG, "torrent server started")
        }.onFailure {
            Log.w(TAG, "torrent server not started", it)
            runCatching { socket?.close() }
        }.isSuccess
    }

    @Synchronized
    private fun open(hash: String, trackers: List<String>): Torrent? {
        torrents[hash]?.let { return it }
        if (!start()) return null
        val room = minOf(KEEP, folder.apply { mkdirs() }.usableSpace - SPARE)
        if (room < 256L shl 20) {
            problem = I18n.msT("Not enough free storage on this device for this torrent.")
            return null
        }
        problem = null
        return Torrent(hash, trackers, room).also { torrents[hash] = it }
    }

    @Synchronized
    private fun close(hash: String) {
        val torrent = torrents.remove(hash) ?: return
        torrent.close()
        Log.i(TAG, "torrent closed")
        if (torrents.isNotEmpty()) return
        runCatching { server?.close() }
        server = null
        session?.stop()
        session = null
        folder.deleteRecursively()
        Log.i(TAG, "torrent server stopped")
    }

    // ---- one torrent ----

    /** The torrent in libtorrent with its files. Replaced by an empty one when it has grown too big (see [Torrent.renew]). */
    private class Copy(val handle: TorrentHandle, val folder: File) {
        // libtorrent throws once the torrent has been replaced, which another request may do at any moment.
        fun has(piece: Int) = runCatching { handle.havePiece(piece) }.getOrDefault(false)
        fun status() = runCatching { handle.status() }.getOrNull()
    }

    /** One open request of mpv; [from]..[to] are the pieces asked for on its behalf. */
    private class Reader { var from = 0; var to = -1 }

    private class Torrent(val hash: String, private val trackers: List<String>, private val room: Long) {
        @Volatile var used = SystemClock.elapsedRealtime()
        @Volatile var users = 0
            private set
        @Volatile var closed = false
            private set
        @Volatile private var info: TorrentInfo? = null
        @Volatile private var played = 0 // the file mpv asked for last
        private var copies = 0
        private val readers = mutableSetOf<Reader>()
        private val clients = mutableSetOf<Socket>()
        @Volatile private var copy = add(null, emptyList())

        /** Runs [block] unless the torrent is closed; closing waits for it, as libtorrent must not be stopped meanwhile. */
        inline fun <T> use(block: (Torrent) -> T): T? {
            synchronized(this) { if (closed) return null; users++ }
            try {
                return block(this)
            } finally {
                synchronized(this) { users--; used = SystemClock.elapsedRealtime(); (this as Object).notifyAll() }
            }
        }

        fun close() {
            synchronized(this) {
                closed = true
                clients.forEach { runCatching { it.close() } }
                val end = SystemClock.elapsedRealtime() + 5000
                synchronized(news) { news.notifyAll() }
                while (users > 0 && SystemClock.elapsedRealtime() < end) (this as Object).wait(200)
            }
            remove(copy)
        }

        private fun remove(old: Copy) {
            runCatching { session?.remove(old.handle) }
            old.folder.deleteRecursively()
        }

        private fun add(known: TorrentInfo?, peers: List<TcpEndpoint>): Copy {
            val place = File(folder, "$hash-${copies++}").apply { mkdirs() }
            // Not by the magnet link once the file list is known: a torrent can have a second hash, which that link lacks.
            val params = if (known != null) AddTorrentParams().apply { setTrackers(this@Torrent.trackers) } else AddTorrentParams.parseMagnetUri(
                "magnet:?xt=urn:btih:$hash" + trackers.joinToString("") { "&tr=" + java.net.URLEncoder.encode(it, "UTF-8") },
            )
            params.savePath = place.absolutePath
            params.flags = params.flags.and_(TorrentFlags.PAUSED.or_(TorrentFlags.AUTO_MANAGED).inv()).or_(TorrentFlags.SEQUENTIAL_DOWNLOAD)
            if (known != null) {
                params.torrentInfo = known
                params.piecePriorities(Priority.array(Priority.IGNORE, known.numPieces()))
            }
            if (peers.isNotEmpty()) params.peers(peers)
            return Copy(SessionHandle(session!!.swig()).addTorrent(params, ErrorCode(error_code())), place)
        }

        /** The torrent's file list, which comes from other users first; null if nobody sends it. */
        fun info(): TorrentInfo? {
            info?.let { return it }
            val arrived = await { copy.status()?.hasMetadata() == true }
            if (!arrived) return null
            return synchronized(this) {
                // A copy of its own: what libtorrent hands out is freed together with the torrent (see [renew]).
                info ?: copy.handle.torrentFile()?.let { TorrentInfo(torrent_info(it.swig())) }?.also {
                    // Nothing is downloaded but what a reader asks for.
                    copy.handle.prioritizePieces(Priority.array(Priority.IGNORE, it.numPieces()))
                    info = it
                }
            }
        }

        fun files(info: TorrentInfo) = info.files().let { files -> (0 until files.numFiles()).map { files.filePath(it) to files.fileSize(it) } }

        /** Waits for [done]; false when the torrent was closed, [alive] ended or no data came for too long. */
        private inline fun await(alive: () -> Boolean = { true }, done: () -> Boolean): Boolean {
            var quiet = 0L
            var last = SystemClock.elapsedRealtime()
            var received: Long? = -1L
            while (!closed) {
                if (done()) return true
                if (!alive()) return false
                val now = SystemClock.elapsedRealtime()
                val total = copy.status()?.totalPayloadDownload()
                quiet = if (total != received || paused) 0 else quiet + now - last
                last = now
                received = total
                if (quiet > PATIENCE) {
                    Log.w(TAG, "torrent: no data for ${PATIENCE / 1000} s")
                    problem = I18n.msT("Nobody is sharing this torrent right now. Try another stream.")
                    return false
                }
                synchronized(news) { news.wait(300) }
            }
            return false
        }

        /**
         * Asks the DHT again while few users are connected. By itself libtorrent asks when the torrent is added, when it
         * may not know anyone in the DHT yet, and then only after 15 minutes. Without [use]: that would keep it open.
         */
        fun search() = synchronized(this) { if (!closed) runCatching { if (copy.handle.status().numPeers() < 10) copy.handle.forceDHTAnnounce() } }

        /** Asks for the pieces from [piece] on, up to [last] or [AHEAD]; the nearest ones are urgent. */
        private fun want(reader: Reader, piece: Int, last: Int, info: TorrentInfo) = synchronized(this) {
            if (reader in readers && piece == reader.from) return@synchronized
            if (copy.handle.status().totalDone() > room) renew(info)
            val length = info.pieceLength().toLong()
            val to = minOf(last.toLong(), piece + maxOf(minOf(AHEAD, room / 4) / length, 2)).toInt()
            for (p in piece..to) if (p !in reader.from..reader.to) copy.handle.piecePriority(p, Priority.DEFAULT)
            for (p in piece..minOf(to.toLong(), piece + maxOf((8L shl 20) / length, 1)).toInt()) copy.handle.setPieceDeadline(p, (p - piece) * 250)
            reader.from = piece
            reader.to = to
            readers += reader
        }

        private fun leave(reader: Reader) = synchronized(this) {
            readers -= reader
            for (p in reader.from..reader.to) if (readers.none { p in it.from..it.to }) {
                copy.handle.resetPieceDeadline(p)
                copy.handle.piecePriority(p, Priority.IGNORE)
            }
        }

        /**
         * libtorrent cannot give back single pieces, so a video bigger than the room for it starts over with
         * empty files from the place being played, with the same peers.
         * shortcut: what was loaded ahead (up to AHEAD) is fetched twice, once per [KEEP] watched.
         */
        private fun renew(info: TorrentInfo) {
            val old = copy
            val peers = old.handle.peerInfo().mapNotNull { peer ->
                val address = peer.ip().substringAfter("://") // "tcp://1.2.3.4:5" or "utp://[::1]:5"
                val port = address.substringAfterLast(':').toIntOrNull() ?: return@mapNotNull null
                runCatching { TcpEndpoint(address.substringBeforeLast(':').trim('[', ']'), port) }.getOrNull()
            }
            // First out, then in: libtorrent answers a torrent that it already has with the old one.
            remove(old)
            copy = add(info, peers)
            readers.forEach { r -> for (p in r.from..r.to) copy.handle.piecePriority(p, Priority.DEFAULT) }
            Log.i(TAG, "torrent storage emptied, going on with ${peers.size} peers")
        }

        /** Writes bytes [start]..[end] of file [index] as they arrive. */
        fun send(info: TorrentInfo, index: Int, start: Long, end: Long, client: Socket, input: BufferedReader) {
            played = index
            val files = info.files()
            val offset = files.fileOffset(index)
            val length = info.pieceLength().toLong()
            val last = ((offset + files.fileSize(index) - 1) / length).toInt()
            val out = client.getOutputStream()
            val buffer = ByteArray(256 * 1024)
            val reader = Reader()
            var opened: Copy? = null
            var file: RandomAccessFile? = null
            // Without this a request that mpv gave up (a seek) would keep loading its part of the file.
            client.soTimeout = 1
            val alive = { try { input.read() >= 0 } catch (e: SocketTimeoutException) { true } catch (e: java.io.IOException) { false } }
            synchronized(this) { clients += client }
            try {
                var at = start
                while (at <= end && !closed) {
                    val piece = ((offset + at) / length).toInt()
                    want(reader, piece, last, info)
                    val from = copy
                    if (!from.has(piece)) {
                        if (!await(alive) { copy !== from || from.has(piece) }) return
                        continue
                    }
                    if (from !== opened) {
                        file?.close()
                        // Gone already if it was renewed this very moment; then the new one is asked.
                        file = runCatching { RandomAccessFile(files.filePath(index, from.folder.absolutePath), "r") }.getOrNull()
                        opened = from
                        if (file == null) { if (copy === from) return; continue }
                    }
                    val count = minOf(buffer.size.toLong(), end - at + 1, (piece + 1) * length - offset - at).toInt()
                    file!!.seek(at)
                    file.readFully(buffer, 0, count)
                    out.write(buffer, 0, count)
                    at += count
                }
            } finally {
                file?.close()
                synchronized(this) { clients -= client }
                leave(reader)
            }
        }

        /** The fields stremio-core's Statistics reads, about file [asked] or else the one that plays. */
        fun stats(asked: Int?): String? {
            val info = info ?: return null
            val index = asked?.takeIf { it >= 0 } ?: played
            val files = info.files()
            if (index !in 0 until files.numFiles()) return null
            val status = copy.handle.status()
            val size = files.fileSize(index)
            val list = JSONArray()
            for (i in 0 until files.numFiles()) list.put(
                JSONObject().put("name", files.fileName(i)).put("path", files.filePath(i)).put("length", files.fileSize(i)).put("offset", files.fileOffset(i)),
            )
            val search = JSONObject().put("max", 200).put("min", 40).put("sources", JSONArray())
            val options = JSONObject().put("connections", 200).put("dht", true).put("growler", JSONObject().put("flood", 0).put("pulse", 0))
                .put("handshakeTimeout", 20000).put("path", "").put("peerSearch", search).put("swarmCap", JSONObject().put("maxSpeed", 0).put("minPeers", 0))
                .put("timeout", 4000).put("tracker", true).put("virtual", true)
            return JSONObject().put("name", info.name()).put("infoHash", hash).put("files", list).put("sources", JSONArray()).put("opts", options)
                .put("downloadSpeed", status.downloadPayloadRate()).put("uploadSpeed", status.uploadPayloadRate())
                .put("downloaded", status.totalPayloadDownload()).put("uploaded", status.totalPayloadUpload())
                .put("unchoked", status.numUploads()).put("peers", status.numPeers()).put("queued", status.connectCandidates())
                .put("unique", status.listPeers()).put("connectionTries", 0).put("peerSearchRunning", true)
                .put("streamLen", size).put("streamName", files.fileName(index))
                .put("streamProgress", if (size > 0) copy.handle.fileProgress(TorrentHandle.PIECE_GRANULARITY)[index].toDouble() / size else 0.0)
                .put("swarmConnections", status.numConnections()).put("swarmPaused", paused).put("swarmSize", status.listPeers())
                .toString()
        }
    }

    // ---- http ----

    private fun listen(socket: ServerSocket) {
        while (true) {
            val client = runCatching { socket.accept() }.getOrNull() ?: return
            thread(isDaemon = true, name = "torrent-request") {
                client.use { runCatching { serve(it) }.onFailure { e -> Log.i(TAG, "torrent request ended: $e") } }
            }
        }
    }

    private fun serve(client: Socket) {
        client.soTimeout = 10_000
        val input = client.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        val (method, target) = input.readLine()?.split(' ')?.takeIf { it.size >= 2 } ?: return
        val headers = generateSequence { input.readLine()?.takeIf { it.isNotEmpty() } }
            .associate { it.substringBefore(':').trim().lowercase() to it.substringAfter(':').trim() }
        val out = client.getOutputStream()
        fun answer(status: String, fields: String = "", body: String = "") = out.write(
            ("HTTP/1.1 $status\r\nConnection: close\r\nAccess-Control-Allow-Origin: $ORIGIN\r\nContent-Length: ${body.length}\r\n$fields\r\n$body").toByteArray(Charsets.ISO_8859_1),
        )
        // Any web page open in a browser on this device can send requests here; only the app's own page may.
        if (headers["origin"].let { it != null && it != ORIGIN }) return answer("403 Forbidden")
        if (method == "OPTIONS") return answer("204 No Content", "Access-Control-Allow-Methods: GET, HEAD, POST\r\nAccess-Control-Allow-Headers: content-type, range\r\n")
        val (id, name) = PATH.find(target.substringBefore('?'))?.destructured ?: return answer("404 Not Found")
        val hash = id.lowercase()
        if (method == "POST" && name == "create") {
            if (headers["origin"] != ORIGIN) return answer("403 Forbidden")
            val size = headers["content-length"]?.toIntOrNull()?.takeIf { it in 0..(1 shl 20) } ?: return answer("400 Bad Request")
            val body = CharArray(size)
            var read = 0
            while (read < size) read += input.read(body, read, size - read).also { if (it < 0) return }
            val request = JSONObject(String(String(body).toByteArray(Charsets.ISO_8859_1)))
            val list = request.optJSONObject("peerSearch")?.optJSONArray("sources")
            val torrent = open(hash, trackers((0 until (list?.length() ?: 0)).map { list!!.optString(it) }))
            // With the file known there is nothing to wait for: mpv waits, and says why if nothing comes.
            val guess = request.optJSONObject("guessFileIdx")
            val index = if (guess == null || torrent == null) -1 else torrent.use {
                it.info()?.let { info -> guessFile(it.files(info), guess.optInt("season", -1), guess.optInt("episode", -1)) }
            } ?: -1
            return answer("200 OK", "Content-Type: application/json\r\n", """{"infoHash":"$hash","guessedFileIdx":$index}""")
        }
        if (method != "GET" && method != "HEAD") return answer("404 Not Found")
        val torrent = torrents[hash] ?: return answer("404 Not Found")
        torrent.use {
            val info = it.info() ?: return answer("504 Gateway Timeout")
            // -1: the stream names no file number, at most (f=) the file's name.
            val index = (if (name == "-1") guessFile(it.files(info), names = values(target.substringAfter('?', ""), "f")) else name.toIntOrNull() ?: -1)
                .takeIf { i -> i in 0 until info.numFiles() } ?: return answer("404 Not Found")
            val size = info.files().fileSize(index)
            val asked = headers["range"]
            val range = byteRange(asked, size) ?: return answer("416 Range Not Satisfiable", "Content-Range: bytes */$size\r\n")
            out.write(
                ("HTTP/1.1 ${if (asked == null) "200 OK" else "206 Partial Content"}\r\nConnection: close\r\nAccept-Ranges: bytes\r\n" +
                    "Content-Type: application/octet-stream\r\nContent-Length: ${range.last - range.first + 1}\r\n" +
                    (if (asked == null) "" else "Content-Range: bytes ${range.first}-${range.last}/$size\r\n") + "\r\n").toByteArray(),
            )
            if (method == "GET") it.send(info, index, range.first, range.last, client, input)
        }
    }

    private fun values(query: String, name: String) =
        query.split('&').filter { it.startsWith("$name=") }.map { URLDecoder.decode(it.substringAfter('='), "UTF-8") }

    /** Stremio's sources are "tracker:<address>" and "dht:<hash>"; the DHT is searched anyway. */
    private fun trackers(sources: List<String>) = sources.filter { !it.startsWith("dht:") }.map { it.removePrefix("tracker:") }.distinct().ifEmpty { TRACKERS }
}

/** The bytes asked for by a Range header (none: all of them); null if the file has no such bytes. */
internal fun byteRange(header: String?, size: Long): LongRange? {
    if (header == null) return 0 until size
    val (from, to) = Regex("^bytes=(\\d*)-(\\d*)$").find(header.trim())?.destructured ?: return null
    val start = from.toLongOrNull() ?: return to.toLongOrNull()?.takeIf { it > 0 }?.let { maxOf(0, size - it) until size }
    val end = minOf(to.toLongOrNull() ?: (size - 1), size - 1)
    return if (start <= end) start..end else null
}

/** The file to play when the stream gives no number: one called like [names], the episode, or the biggest video. -1: none. */
internal fun guessFile(files: List<Pair<String, Long>>, season: Int = -1, episode: Int = -1, names: List<String> = emptyList()): Int {
    files.indexOfFirst { (path, _) -> path.substringAfterLast('/') in names }.let { if (it >= 0) return it }
    val video = Regex("\\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|flv)$", RegexOption.IGNORE_CASE)
    val videos = files.indices.filter { video.containsMatchIn(files[it].first) }
    val wanted = Regex("(?<![a-z0-9])(s0*$season[ ._-]*e0*$episode|$season" + "x0*$episode)(?!\\d)", RegexOption.IGNORE_CASE)
    val matches = videos.filter { season >= 0 && episode >= 0 && wanted.containsMatchIn(files[it].first.substringAfterLast('/')) }
    return matches.ifEmpty { videos }.maxByOrNull { files[it].second } ?: -1
}
