package com.xalphiijr.mystremio

import android.content.Context
import android.content.pm.PackageManager
import android.content.res.AssetManager
import java.io.File

/** The Windows shell's Rust custom API (core/), loaded over JNI. */
object Core {
    init {
        System.loadLibrary("mystremio_core")
    }

    @JvmStatic external fun init(appData: String, bundledRoot: String)

    /** Blocking. Takes a `stremioCustom` request, returns its reply or null. */
    @JvmStatic external fun handle(request: String): String?

    /** "early" (storage restore) or "plugins" (enabled-plugins refresh). */
    @JvmStatic external fun script(kind: String): String

    /** Unpacks plugins/themes/shaders once per install or update, then starts the API. */
    fun start(context: Context) {
        val bundled = File(context.filesDir, "bundled")
        val stamp = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
        val stampFile = File(bundled, ".stamp")
        if (!stampFile.exists() || stampFile.readText() != stamp) {
            bundled.deleteRecursively()
            copyAssets(context.assets, "upstream/bundled", bundled)
            retirePlugins(context)
            // Picture Settings is for TVs. A phone has its own brightness (and the swipe in the player), so it
            // neither gets the bundled copy nor keeps one an earlier version installed.
            if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
                for (ext in PLUGIN_FILES) {
                    File(bundled, "plugins/player/picture$ext").delete()
                    File(context.filesDir, "MyStremio/plugins/player/picture$ext").delete()
                }
            }
            stampFile.writeText(stamp)
        }
        init(context.filesDir.absolutePath, bundled.absolutePath)
    }

    /**
     * Plugins the Android build no longer ships (build.gradle.kts: retiredPlugins) were copied to the user's
     * plugin folder by an earlier version and would keep loading. Remove them; where one has a successor,
     * a user who had the old one switched on gets the new one switched on.
     */
    private fun retirePlugins(context: Context) {
        val data = File(context.filesDir, "MyStremio")
        val settings = File(data, "mystremio-settings.json")
        for (line in context.assets.open("upstream/retired-plugins.txt").bufferedReader().use { it.readLines() }) {
            val (old, new) = line.split('=', limit = 2).takeIf { it.size == 2 } ?: continue
            for (ext in PLUGIN_FILES) File(data, "plugins/$old$ext").delete()
            if (new.isNotEmpty() && settings.exists()) {
                // enabledPlugins holds file references such as "player/seek-buttons.plugin.js".
                val text = settings.readText()
                val name = old.substringAfterLast('/') + ".plugin.js"
                if (name in text) settings.writeText(text.replace(name, new.substringAfterLast('/') + ".plugin.js"))
            }
        }
    }

    private val PLUGIN_FILES = listOf(".plugin.js", ".plugin.json", ".plugin.schema.json")

    private fun copyAssets(assets: AssetManager, path: String, target: File) {
        val children = assets.list(path).orEmpty()
        if (children.isEmpty()) {
            target.parentFile?.mkdirs()
            assets.open(path).use { input -> target.outputStream().use { input.copyTo(it) } }
            return
        }
        target.mkdirs()
        for (child in children) copyAssets(assets, "$path/$child", File(target, child))
    }
}
