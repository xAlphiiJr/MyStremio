package com.xalphiijr.mystremio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UnproxyTest {
    @Test
    fun proxiedStreamPlaysOriginWithItsHeaders() {
        // Built the way stremio-web's proxy helper does it (URLSearchParams, then pathname + search).
        val url = "http://127.0.0.1:11470/proxy/d=https%3A%2F%2Fcdn.example.com&h=Authorization%3ABearer+abc&r=content-type%3Avideo%2Fmp4" +
            "/files/ep%201.mkv?token=x"
        val (direct, headers) = unproxy(url)!!
        assertEquals("https://cdn.example.com/files/ep%201.mkv?token=x", direct)
        assertEquals(listOf("Authorization:Bearer abc"), headers)
    }

    @Test
    fun directStreamsAreLeftAlone() {
        assertNull(unproxy("https://cdn.example.com/a.mkv"))
        assertNull(unproxy("http://127.0.0.1:11470/abcdef0123456789abcdef0123456789abcdef01/0"))
    }

    @Test
    fun pictureSettingsFilterBecomesMpvControls() {
        assertEquals(
            mapOf("brightness" to 10, "contrast" to 20, "gamma" to 0, "saturation" to -20),
            eqOf("@mystremio-pic:eq=brightness=0.1:contrast=1.2:gamma=1:saturation=0.8"),
        )
        assertEquals(mapOf("brightness" to 0, "contrast" to 0, "gamma" to 0, "saturation" to 0), eqOf(""))
        assertNull(eqOf("lavfi=[hflip]"))
    }

    @Test
    fun relayAddressBecomesTheHttpsAddress() {
        assertEquals("https://host.tv:8443/a/b.m3u8?x=1", HttpsRelay.target("/k/host.tv:8443/a/b.m3u8?x=1", "k"))
        assertEquals(null, HttpsRelay.target("/other/host.tv/a", "k"))
    }

    @Test
    fun playlistLinksGoThroughTheRelay() {
        val base = java.net.URL("https://tv.example/live/ch1/index.m3u8?t=1")
        val relay = HttpsRelay.url("https://")
        assertEquals(
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"${relay}keys.example/k\"\n${relay}tv.example/live/ch1/seg1.ts\n${relay}tv.example/abs/seg2.ts\n${relay}cdn.example/seg3.ts\nhttp://plain.example/seg4.ts",
            HttpsRelay.playlist("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"https://keys.example/k\"\nseg1.ts\n/abs/seg2.ts\nhttps://cdn.example/seg3.ts\nhttp://plain.example/seg4.ts", base),
        )
    }
}
