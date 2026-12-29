# MyStremio for Android

Android (phone + TV) build of [MyStremio](../README.md).

> MyStremio is an independent community project and is not affiliated with official Stremio.

[← Back to the MyStremio overview](../README.md) · [Windows](../windows/README.md) · [webOS](../webos/README.md) · [Download the APK](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true)

<p>
  <img src="../docs/media/android-board.jpg" alt="Board on a phone" width="260">
  <img src="../docs/media/android-details.jpg" alt="Title page on a phone" width="260">
  <img src="../docs/media/android-settings.jpg" alt="Settings with the MyStremio group" width="260">
</p>

## Install

Download the newest [`android-v…` release](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true) and install the APK that fits your device: `arm64-v8a` for phones and current TVs, `armeabi-v7a` for older TV boxes, or `universal` if unsure (it holds both). `x86_64` is only for emulators and the few devices with an Intel or AMD processor. Android asks once to allow installs from your browser or file manager.

## How it works

The Windows app is a thin native shell around a Stremio web UI plus plugins; since MyStremio 3.0 that web UI is built from the Stremio Web 5.2.0 source with MyStremio's changes (new settings pages, Content, Profiles, Spotlight). This app is the same idea for Android:

| Windows (`windows/`) | Android |
|---|---|
| WebView2 + `window.chrome.webview` IPC | Android WebView + `app/src/main/assets/android/shim.js` (same IPC) |
| Injected scripts in `wevbiew.rs` | Same scripts, same order, read from `wevbiew.rs` at build time |
| `custom_api` (ratings, intro skip, plugins, API keys, settings) | Same Rust code, compiled for Android in `core/` |
| libmpv player (`stremio_player`) | libmpv for Android, `Player.kt` speaks the same `mpv-*` messages |

This folder lives inside the MyStremio repo, next to the Windows app in `windows/`. Plugins, themes, the web UI and the shell scripts are **not** copied here; every build takes them from `../windows`. The app has its own version, `mystremioVersion` in `gradle.properties`, and is released under the tag `android-v<version>`.

Phone and TV are one app (one APK) with two interfaces. Android tells the app whether it runs on a TV (`FEATURE_LEANBACK`, `isTv` in `MainActivity.kt`), and the app then serves one of two sets of pages:

- **Phone/tablet:** the Windows web UI with all plugins, plus `mobile.js` / `mobile.css` (touch, phone layout) in `app/src/main/assets/android/`. Android-only plugins live in `app/src/main/plugins/`.
- **TV:** the interface of MyStremio for webOS, which is written for a remote control and weak TV chips. The build copies it from `../webos` (or set `MYSTREMIO_WEBOS`) and only reads it. `tv-shell.js` connects it to the app, so videos play through mpv like on the phone. The TV interface has no plugins and no themes: no Data Enrichment, Cast Overlay, Picture Settings, Anime4K or sleep timer there.

Both use the same stremio-core, account, addons, player (`Player.kt`) and Rust API.

Windows files are never edited for Android. The few Android-only changes (sleep timer options, the Anime4K default, TMDB error messages, one German text, one download less in the addon manager) are text replacements that `app/build.gradle.kts` applies to build copies (`patch(...)`); the build fails with a clear message if upstream changed such a line. The Rust `custom_api` is compiled from the Windows source unchanged.

The web UI asks the shell what it can do (the handshake in `MainActivity.kt`). Android only reports its version, so the Windows-only settings of 3.0 (cache folder picker, own mpv config file, audio passthrough, interface size per monitor) are not shown; Interface Size falls back to Stremio's own, saved in the account.

## Android behaviour

- Player: pauses for calls and when another app starts playing, pauses when headphones are unplugged, answers headset / car / watch buttons (`PlaybackSession.kt`). Swipe up or down on the picture for brightness (left half) and volume (right half), double tap to seek.
- The display is told the video's frame rate (`Player.matchFrameRate`), so 24 fps films run without the 60 Hz stutter where the screen can switch. A TV only changes its HDMI mode for this if *Match content frame rate* is set to *Always* in the TV's settings.
- Android TV: a stream that mpv's own HTTPS cannot open is asked for again through Android's HTTPS (`HttpsRelay.kt`); seen on a 32-bit Mi TV, where the server dropped every handshake from mpv.
- Android TV: the launcher's *Continue watching* row shows the app's Continue Watching titles (`WatchNext.kt`).
- Android TV: what the webOS interface asks of an LG TV is answered by the app (`tv-shell.js`): the remote's media keys arrive as the LG ones (Play on a poster is quick play), Back, device info for *Settings › Help*, and the request service for skip times (`MainActivity.tvFetch`).
- Torrents play on the device itself, on Android 9 and newer (`Torrents.kt`, over libtorrent). The part of Stremio's streaming server that this needs starts when a torrent is opened and stops, with its files deleted, when the video is closed; in the background it is paused. Before a torrent plays, the app says that the device also uploads and that its IP address is visible to others. It loads about 190 MB ahead, keeps at most 3 GB and always leaves 500 MB of storage free.
- Leaving the app while a video plays continues it in a picture-in-picture window, if the Picture in Picture plugin is enabled.
- Downloads for watching without internet (phone and tablet, `Downloads.kt`, `downloads.js`), see [Download a video](#download-a-video). Android's DownloadManager fetches the file into the app's own folder, so it carries on with the app closed and shows its progress as a notification ("Criminal Minds · S03E13 · Limelight"). A downloaded stream always plays from its file, also when it is picked on its title's page.
- Phone: a tap on a title in Discover opens its page (Stremio 5.2 would open a preview sheet; `mobile.js`), and every list in Settings opens as a sheet from the bottom (`mobile.css`). Both lean on Stremio's markup (`data-index` on Discover posters, the `portal-menu` popup box), so check them after every web UI update.
- Picture Settings is not offered: `Core.kt` removes it on phones, and the TV interface has no plugins. Its tone sliders reach mpv as renderer controls instead of a software filter (`eqOf` in `Player.kt`), so they also work on frames decoded straight to the GPU.
- Not built: lock-screen / notification controls and playing on in the background (the app pauses when it leaves the screen).

## Download a video

On a phone or tablet:

1. Open a movie or an episode and press and hold a stream in its list.
2. Pick *Download*. If the stream can't be downloaded, the entry says why (torrents, links to websites, live streams).
3. Open the Downloads page with the round arrow at the top of the home screen. It shows a dot while something loads. A movie is one row; a series is one card that opens to its episodes by season.

Without internet the app says so above the tab bar and links to the Downloads page; started offline, it opens that page by itself.

## Build

One-time setup:

1. Android Studio, with **SDK Manager → SDK Tools → NDK (Side by side)** installed.
2. Rust (`rustup`), then:
   ```
   rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
   cargo install cargo-ndk
   ```
3. `git clone https://github.com/xAlphiiJr/MyStremio`, then open the `android` folder

Then open the folder in Android Studio and press Run, or:

```
gradlew assembleDebug
```

The debug APKs land in `app/build/outputs/apk/debug/`, named `MyStremio-v<version>-<type>-debug.apk`: one per processor type (`arm64-v8a` for phones and current TVs, `armeabi-v7a` for older TV boxes, `x86_64` for emulators) and a larger `universal` one that runs everywhere.

To get APKs to pass on, double-click `build-apk.bat`: it builds them and puts them into the folder `release` (next to `release/notes`), named `MyStremio-v<version>-<type>.apk`. The `universal` one leaves out `x86_64` there.

## Release signing

Release APKs are signed with a private key that must stay the same forever, or users cannot update. Create `keystore.properties` next to this README (it is git-ignored):

```
storeFile=mystremio-release.jks
storePassword=...
keyAlias=mystremio
keyPassword=...
```

Without that file `gradlew assembleRelease` builds an unsigned APK.

## Not on Android (yet)

- Discord Rich Presence (it needs a Discord program on the same machine), tray
- Windows plugins left out on purpose: Seek Buttons (replaced by the Android plugin *Double-Tap Seek*), SlashToSearch, Screensaver (a phone turns its screen off by itself); Picture Settings
- Cache folder picker, own mpv config file, audio passthrough (see the handshake above)
- Sleep timer: instead of sleep/shutdown it offers *Screen off* (pauses; the screen then turns off after the system timeout), *Do not disturb* and *Close*. Airplane mode cannot be switched by an app.

## Patch Notes

### 1.4.2
- **Torrents** — Fixed torrents that kept loading and then said nobody is sharing them, although they played on Windows
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon
- **Android TV** — Fixed subtitles from addons sometimes missing from the list
- **Phone** — The update banner now appears at the top with a cleaner look and is no longer hidden behind the tablet taskbar

### 1.4.1
- **Torrents** — Torrent streams now play on phones, tablets and Android TV without a PC (Android 9 and newer). Before one plays, the app tells you that your device also uploads and that your IP address is visible to others
- **Subtitles** — New in Quick Settings: *Subtitle types by audio language*. Choose per audio language which subtitles you want and in which order: Full, CC / SDH, Signs and songs, Forced or Off
- **Subtitles** — Your subtitle choice stays for the whole series, also when the next episode comes from a different release
- **Interface** — New option *OLED black* in Settings > Interface: a pure black background for OLED screens (off by default)
- **Details** — Long descriptions open in full with *Show more*; on Android TV press Up to select the text, then OK
- **Phone** — Clearer addon manager: the metadata source is explained and easier to choose, a pencil renames addons and catalogs, and addon cards can be put in order by dragging
- **Phone** — Leaving the addons page with unsynced changes asks whether you want to discard or sync them
- **Phone** — Faster start: only the language you use is loaded
- **Phone** — Settings changed quickly one after another are all saved
- **Phone** — Stremio's newest translations, mostly for Catalan, Czech, Finnish, Dutch and Swedish
- **Android TV** — Newer Finnish, Dutch and Swedish texts
- **App** — The universal APK is about 40 MB smaller. It holds everything phones and TVs need; emulators use the x86_64 APK
- **Phone** — Audio and subtitle track names with accents and umlauts are shown correctly
- **Phone** — Switching addons off and choosing the metadata source also works for addons hosted directly on a domain
- **Phone** — Plugins with their own category show up in the settings
- **Phone** — Less background work on the search, details, addons and player pages
- **Phone** — The downloads list no longer flickers while something downloads
- **Android TV** — Right on *See All* or on the last Continue Watching title no longer jumps to another row
- **Android TV** — Only the admin profile can manage profiles, PINs and the profile lock
- **Android TV** — Holding OK a little too long no longer cancels Watch Now or closes a menu
- **Android TV** — Smaller pictures for the loading screen, screensaver and episodes, so they load faster
- **Security** — Safer player and torrent streaming
- **Privacy** — Skip Intro on phones no longer sends anonymous usage data, and its setting is gone

### 1.4.0
- **Skip Intro** — SkipDB is a new source for skip times, on phones and Android TV. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Phone** — Skip times are looked up fresh every time, so corrected times show up right away
- **Phone** — Text on light buttons and badges is dark, so it stays readable in Stremio's pop-ups, and new promo pop-ups match the MyStremio look
- **Android TV** — When the saved link of a title in Continue watching no longer works, the app looks for a new stream and resumes where you left off
- **Android TV** — AutoSkip still works after you jump to just before an intro
- **Android TV** — Skip markers no longer run past the end of the seek bar
- **Android TV** — TV boxes with 32-bit Android 10 or newer (such as the onn 4K Pro) play video in a new way, which should help when the picture freezes

### 1.3.9
- **Phone** — Scrolling and touch react faster: the page no longer holds up every swipe
- **Phone** — The Downloads page uses less battery: it only checks progress while a download is running
- **Android TV** — After skipping, the Skip button no longer comes back while the jump is still loading
- **Android TV** — Moving between posters on the board is smoother
- **Security** — Trailers and other embedded pages can no longer reach the app's own functions

### 1.3.8
- **Android TV** — The Skip button now sits above the left end of the bar and shows its countdown as a fill: it fills up until AutoSkip jumps, and drains until the button hides
- **Android TV** — The Skip button stays on screen for a few seconds, then only shows together with the controls
- **Android TV** — After skipping, the Skip button no longer comes back for the part you just skipped
- **Android TV** — Skip Intro has a new option "Skip credits to episode end"
- **Android TV** — An arrow next to the episode name in the stream list leads back to the season's episodes; Back leaves the title straight away
- **Android TV** — Watching several episodes in a row no longer piles up Back steps: Back leads out of the series at once
- **Android TV** — In an episode list, Right jumps to the last episode, and on the last one back to the first
- **Android TV** — The board scrolls more smoothly: posters, logos and backdrops load at the size they are shown

### 1.3.7
- **Player** — The loading screen shows the backdrop and logo of the title you start, no longer those of a title you touched before
- **Player** — While buffering, the player says when your connection is slower than the video needs: "Buffering..." with counting dots and your speed next to the speed the video needs, on phones and Android TV
- **Player** — Dragging the seek bar shows the time you are about to jump to
- **Player** — Holding a finger on the seek bar no longer makes the phone vibrate
- **Player** — Leaving picture-in-picture no longer leaves a black screen over the video
- **Player** — Torrent streams now say that they don't play on Android yet, instead of "Unknown error"
- **Player** — Streams that fail to open on a phone are tried once more through Android's own secure connection, as on Android TV
- **Updates** — The update button says "Installing update…" right after you tap it; if the update fails, the releases page opens so you can install the APK by hand
- **UI** — Stremio's news popups (such as addon offers) match the MyStremio look, and their button is readable again
- **UI** — Tapping the update banner no longer opens the info panel of the poster under it
- **Android TV** — While a video loads, the title's backdrop shows with its logo pulsing in the middle

### 1.3.6
- **Skip Intro** — Chapters in the video file named like an opening, ending, recap or preview give the skip button its times when no skip service knows them, on phones and Android TV; switch it off in the Skip Intro settings
- **Skip Intro** — A Submit button next to Skip sends such chapter times to TheIntroDB or IntroDB in one press
- **Plugins** — New Hide Poster Titles plugin: only the posters show, without the names under them; its settings pick the pages (Board, Discover, Library, Search)
- **Android TV** — The interface no longer shrinks when the on-screen keyboard opens
- **Android TV** — Moving around with the remote is quicker, also on pages with many posters
- **Android TV** — Stream names that are too long stay on one line and slowly scroll when you highlight them
- **Android TV** — Seasons with very many episodes open faster and show their episodes in ranges of 50; Up on the first episode jumps to the last
- **Android TV** — The player bar always has the Next episode button for series, and shows the right season and episode for anime
- **Android TV** — Chapters of the video file are marked on the timeline

### 1.3.5
- **Updates** — The app updates itself: when a new version is out, a banner offers it on start, and Settings > Help has Update now; Android asks once to confirm the install
- **Languages** — MyStremio's own texts on phones and Android TV now follow Stremio's interface language, in all 50 languages Stremio offers
- **Android TV** — The TV interface can be switched to another language in Settings > Interface, like on webOS
- **Android TV** — Paused, the controls now hide completely after a minute instead of dimming; any key brings them back
- **Design** — Softer fades on artwork and the player title bar, with no visible edge where the shade ends

### 1.3.4
- **Continue Watching** — Tapping the X on a title removes it instead of opening the title
- **Player** — The picture no longer stays black after turning the screen off or leaving picture-in-picture
- **Player** — Next Episode is a floating panel at the bottom right with round buttons, like on Windows
- **Player** — The speed menu shows its values as round buttons, and all menu titles line up
- **Tab bar** — Icons of the tabs you are not on show at full size again
- **Player** — Subtitles are larger and easier to read, with proper spaces between words

### 1.3.3
- **Discover** — Tapping a title opens its page again
- **Settings** — All lists open again
- **Player** — The controls stay centred on phones with a camera hole
- **Player** — The download button is gone. To download, hold a stream on the title page and pick Download
- **Player** — Your audio and subtitle language carries over to the next episode
- **Discover filters** — The sheet is readable again and no longer hidden by the tab bar
- **UI** — Smaller layout fixes in the addon manager, the details page and the Add addon dialog

## License

MyStremio's own code is licensed under the [GNU General Public License v2.0 or later](../LICENSE). Bundles libmpv/FFmpeg (GPL-3.0-or-later via `dev.jdtech.mpv:libmpv`), libtorrent (BSD-3-Clause via `org.libtorrent4j:libtorrent4j`, MIT) and the Stremio web UI (GPL-2.0); see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
