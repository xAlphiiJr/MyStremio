package com.xalphiijr.mystremio

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class DownloadsTest {
    @Test
    fun videoKeepsTheExtensionOfItsFileNameOrAddress() {
        assertEquals("mp4", videoExt("Film.2024.1080p.MP4", "https://host/dl/abc"))
        assertEquals("mkv", videoExt("", "https://host/files/ep%201.mkv?token=a.b"))
        assertEquals("mkv", videoExt("", "https://host.example/dl/abcdef"))
    }

    @Test
    fun subtitlesAreNamedSoMpvLoadsThemWithTheVideo() {
        assertEquals("k3x.eng.srt", subtitleFile("k3x", "eng", "https://subs.example/1.srt?x=1"))
        assertEquals("k3x.eng.vtt", subtitleFile("k3x", "English", "https://subs.example/a/b.VTT"))
        assertEquals("k3x.und.srt", subtitleFile("k3x", "", "https://subs.example/get/123"))
    }

    @Test
    fun downloadResumesAtTheLaterPosition() {
        // The web UI knows no position (offline): mpv's start option carries the saved one.
        assertEquals("+600", resumeAt(arrayOf("loadfile", "/f.mkv"), 600))
        assertEquals("none", resumeAt(arrayOf("loadfile", "/f.mkv"), 0))
        // Both know one: the command keeps the later.
        val behind = arrayOf("loadfile", "/f.mkv", "replace", "-1", "start=+120")
        assertEquals("none", resumeAt(behind, 600))
        assertArrayEquals(arrayOf("loadfile", "/f.mkv", "replace", "-1", "start=+600"), behind)
        val ahead = arrayOf("loadfile", "/f.mkv", "replace", "start=+900")
        assertEquals("none", resumeAt(ahead, 600))
        assertArrayEquals(arrayOf("loadfile", "/f.mkv", "replace", "start=+900"), ahead)
    }
}
