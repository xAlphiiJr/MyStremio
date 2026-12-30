# MyStremio for Android

[Overview](../README.md) · [Install](INSTALL.md) · [Changelog](CHANGELOG.md) · [Download](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true) · Other apps: [Windows](../windows/README.md), [webOS](../webos/README.md)

One app for phones, tablets and Android TV, played with mpv. Phones and tablets get the Windows interface made for touch, Android TV gets the [webOS interface](../webos/README.md) made for the remote.

<p>
  <img src="../docs/media/android-board.jpg" alt="Board on a phone" width="260">
  <img src="../docs/media/android-details.jpg" alt="Title page on a phone" width="260">
  <img src="../docs/media/android-settings.jpg" alt="Settings on a phone" width="260">
</p>

## Features

**Home and discovery**
- Spotlight banner with titles from up to 3 catalogs of your choice
- **Watch Now** starts the stream that fits your quick play resolution, quality and languages
- Press and hold a poster for its info panel
- **Content** page: reorder and hide catalogs and stream addons
- Android TV: Continue watching also shows on the TV's home screen

**Title pages and streams**
- Ratings, cast photos and similar titles (needs free TMDB and MDBList keys)
- Streams grouped per addon in collapsible folders
- Phone and tablet: [downloads](#download-a-video) for watching without internet

**Player**
- Skip intros, recaps, credits and previews by button or automatically, and submit your own times
- Favorite audio and subtitle languages, and subtitle types in your own order per audio language
- Sound profiles: Night, Clear voices, Steady volume and an equalizer, set under **Settings → Player** or in the audio menu while you watch (Android 9 and newer; ready-made equalizer settings on a TV)
- Torrents play on the device itself (Android 9 and newer). The app warns you first: your device also uploads, and others can see your IP address
- The screen follows the video's frame rate where it can. On a TV, set *Match content frame rate* to *Always*
- Phone and tablet: swipe up or down for brightness (left) and volume (right), double tap to seek, picture-in-picture when you leave the app
- Phone and tablet: Cast Overlay, Player Info, Seek Preview, Anime4K and Sleep Timer as plugins

**Settings and profiles**
- Profiles of your Stremio account with an optional PIN
- API keys in one place, interface in 51 languages, OLED black
- Phone and tablet: plugins, themes and the addon manager from Windows

## Different from Windows

- **Phone and tablet:** Double-Tap Seek replaces the Seek Buttons. The Sleep Timer offers *Screen off*, *Do not disturb* and *Close*. Picture Settings, the screensaver, Discord and CSV export are not there.
- **Android TV:** the list under [Different from Windows](../webos/README.md#different-from-windows) for webOS applies here too, except that mpv plays the video, so more formats work and sound profiles are there.
- The app pauses when it leaves the screen, unless picture-in-picture is on.

## Download a video

On a phone or tablet, press and hold a stream on its title page and pick **Download**. The round arrow at the top of the home screen opens your downloads. Torrents, live streams and links to websites can't be downloaded.

## Build from source

Needs Android Studio with the NDK, Rust with the Android targets, and a built web UI from `windows/` (see [Windows](../windows/README.md#build-from-source)).

```
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cargo install cargo-ndk
cd android
gradlew assembleDebug
```

The APKs land in `app/build/outputs/apk/debug/`. `build-apk.bat` builds signed release APKs into `android/release`; it needs your own key in `keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`).

| Folder | What is in it |
|---|---|
| `app/src/main/java/` | The Kotlin app: mpv player, downloads, torrents, updater |
| `app/src/main/assets/android/` | Touch layout and the bridge for the TV interface |
| `core/` | The Windows app's local API, compiled for Android |

Web UI, plugins and themes come from `windows/`, the TV interface from `webos/`. The build copies them.
