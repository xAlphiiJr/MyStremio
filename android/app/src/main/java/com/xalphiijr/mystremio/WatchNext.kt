package com.xalphiijr.mystremio

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.tv.TvContract.WatchNextPrograms
import android.net.Uri
import android.util.Log
import org.json.JSONArray

/**
 * Android TV home screen: the titles from "Continue watching" in the row the launcher keeps for that
 * ("Play next" / "Continue watching"). tv-shell.js sends the list whenever it changed.
 */
object WatchNext {
    const val SCHEME = "mystremio"

    fun publish(context: Context, items: JSONArray) {
        runCatching {
            val resolver = context.contentResolver
            // The TV provider only ever shows an app its own rows, so this clears MyStremio's and nothing else.
            resolver.delete(WatchNextPrograms.CONTENT_URI, null, null)
            var count = 0
            for (i in 0 until minOf(items.length(), 12)) {
                val item = items.getJSONObject(i)
                val route = item.optString("route")
                if (!route.startsWith("#/detail/")) continue
                // mystremio://open/detail/…: the web UI's page as the path. Read back by MainActivity.routeOf().
                val open = Intent(Intent.ACTION_VIEW, Uri.parse("$SCHEME://open${route.substring(1)}")).setClass(context, MainActivity::class.java)
                val values = ContentValues().apply {
                    put(WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, item.optString("id"))
                    put(
                        WatchNextPrograms.COLUMN_TYPE,
                        if (item.optString("type") == "movie") WatchNextPrograms.TYPE_MOVIE else WatchNextPrograms.TYPE_TV_EPISODE,
                    )
                    put(WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
                    put(WatchNextPrograms.COLUMN_TITLE, item.optString("name"))
                    put(WatchNextPrograms.COLUMN_POSTER_ART_URI, item.optString("poster"))
                    put(WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, WatchNextPrograms.ASPECT_RATIO_2_3)
                    // The list comes most recent first; the launcher sorts by this time.
                    put(WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, System.currentTimeMillis() - i * 1000L)
                    // shortcut: the web UI only knows the watched share (0..100), not minutes. The launcher draws
                    // its progress bar from position / duration, so the share is given as minutes out of 100.
                    put(WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (item.optDouble("progress", 0.0) * 60_000).toLong())
                    put(WatchNextPrograms.COLUMN_DURATION_MILLIS, 100 * 60_000L)
                    put(WatchNextPrograms.COLUMN_INTENT_URI, open.toUri(Intent.URI_INTENT_SCHEME))
                }
                if (resolver.insert(WatchNextPrograms.CONTENT_URI, values) != null) count++
            }
            Log.i("MyStremio", "TV home screen: $count titles in Continue watching")
        }.onFailure { Log.w("MyStremio", "TV home screen: Continue watching not updated", it) }
    }
}
