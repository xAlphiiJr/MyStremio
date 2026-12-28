package com.xalphiijr.mystremio

import android.content.Context
import android.content.SharedPreferences
import android.content.res.AssetManager
import org.json.JSONArray
import org.json.JSONObject

/**
 * Android-only texts in the Stremio interface language, like msT in the web UI (mystremioI18n): the English
 * text is the key and the fallback, assets/android/i18n/<code>.json map it per language. The page reports
 * the language (setLanguage); it is kept so texts shown before the page has loaded use it too.
 */
object I18n {
    private const val LANGUAGE = "language"
    private var assets: AssetManager? = null
    private var prefs: SharedPreferences? = null
    private var language = "en-US"
    @Volatile private var catalog: Map<String, String> = emptyMap()

    fun init(context: Context) {
        assets = context.assets
        prefs = context.getSharedPreferences("i18n", Context.MODE_PRIVATE).also { load(it.getString(LANGUAGE, null) ?: language) }
    }

    /** Either code Stremio stores ("de-DE" or "deu"); catalogs are named by the first one of interfaceLanguages.json. */
    @Synchronized
    fun setLanguage(code: String) {
        val name = resolve(code)
        if (name == language) return
        prefs?.edit()?.putString(LANGUAGE, name)?.apply()
        load(name)
    }

    fun msT(text: String, vars: Map<String, Any?> = emptyMap()): String =
        vars.entries.fold(catalog[text]?.takeIf { it.isNotEmpty() } ?: text) { s, (key, value) -> s.replace("{$key}", value.toString()) }

    private fun load(name: String) {
        language = name
        catalog = runCatching {
            val json = JSONObject(assets!!.open("android/i18n/$name.json").bufferedReader().use { it.readText() })
            json.keys().asSequence().associateWith { json.getString(it) }
        }.getOrDefault(emptyMap())
    }

    private var codeMap: Map<String, String>? = null

    private fun resolve(code: String): String {
        val map = codeMap ?: runCatching {
            val all = JSONArray(assets!!.open("upstream/shell/interfaceLanguages.json").bufferedReader().use { it.readText() })
            buildMap {
                for (i in 0 until all.length()) {
                    val codes = all.getJSONObject(i).getJSONArray("codes")
                    val canonical = codes.getString(0)
                    // "por" and "zho" are listed for several languages: the first one counts, as in the web UI.
                    for (j in 0 until codes.length()) putIfAbsent(codes.getString(j).lowercase(), canonical)
                }
            }
        }.getOrDefault(emptyMap()).also { codeMap = it }
        return map[code.lowercase()] ?: "en-US"
    }
}
