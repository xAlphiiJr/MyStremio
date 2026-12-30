# MyStremio for Windows

[Overview](../README.md) · [Install](INSTALL.md) · [Changelog](CHANGELOG.md) · [Download](https://github.com/xAlphiiJr/MyStremio/releases/latest) · Other apps: [Android](../android/README.md), [webOS](../webos/README.md)

The full desktop app: Stremio Web 5.2.0 with MyStremio's changes, played with mpv.

![Board on Windows](../docs/media/windows-board.jpg)

| Title page | Quick Settings |
|---|---|
| ![Title page on Windows](../docs/media/windows-details.jpg) | ![Quick Settings on Windows](../docs/media/windows-settings.jpg) |

## Features

**Home and discovery**
- Spotlight banner with titles from up to 3 catalogs of your choice (change it or turn it off under **Settings → Interface**)
- **Watch Now** starts the stream that fits your quick play resolution, quality and languages, from the banner or any poster
- Hover panel with ratings, plot, genres and cast
- **Content** page: reorder and hide catalogs and stream addons for Board, Discover, Search and Streams
- Search suggestions, recent searches, calendar and a program guide for live TV addons

**Title pages and streams**
- Ratings from IMDb, Rotten Tomatoes, Metacritic, Trakt and more, cast photos, similar titles, where it streams and after-credits info (needs free TMDB and MDBList keys)
- Streams grouped per addon in collapsible folders
- Downloads for watching without internet: right-click a stream on its title page and pick **Download**. The arrow at the top right opens your downloads. Torrents, live streams and links to websites can't be downloaded

**Player**
- Skip intros, recaps, credits and previews by button or automatically (TheIntroDB, IntroDB, AniSkip, SkipDB, chapters in the file), and submit your own times
- Favorite audio and subtitle languages, and subtitle types in your own order per audio language
- Sound profiles: Night, Clear voices, Steady volume and your own equalizer with five sliders. Set one under **Settings → Player**, or pick another in the audio menu while you watch. *Direct* sends the sound untouched to a receiver
- Cast Overlay, Player Info, Seek Buttons, Seek Preview, Picture Settings, Anime4K, Sleep Timer and picture-in-picture as plugins
- Volume up to 200 %, audio passthrough, your own mpv config, external players

**Settings and profiles**
- Plugins and themes with their own settings, API keys in one place
- Profiles of your Stremio account with an optional PIN
- Addon manager: order, rename, switch off, and choose where metadata comes from
- Interface in 51 languages, interface size up to 250 % per monitor, OLED black, screensaver

Seek Preview, Anime4K, Sleep Timer, Enhanced Title Bar and SlashToSearch are off until you turn them on under **Settings → MyStremio → Plugins**.

## Only on Windows

- Preload length and stream cache folder, mpv config file, audio passthrough
- Library and collections as CSV (export them before you uninstall)
- Discord Rich Presence
- Arrow keys work in the whole app, handy with a TV remote or keyboard on the couch

## Known issues

- The Cast Search addon does not work with the StreamUI plugin: its cast members arrive as streams.
- Episode ratings are missing for some shows, mostly anime, because the services number episodes differently.

## Build from source

Needs Rust (MSVC), Visual Studio Build Tools with C++, Node.js with Corepack, Python 3, Git and an installed Stremio Desktop (for its runtime files and `libmpv-2.dll`).

```powershell
cd windows\shell
.\build-custom.ps1       # web UI and app, in target\x86_64-pc-windows-msvc\release
.\package-release.ps1    # the same plus the installer, in windows\release
```

The installer also needs Inno Setup 6 and a signing key; the script says how to create one.

| Folder | What is in it |
|---|---|
| `shell/src/` | The Rust app: window, mpv player, updater, local API |
| `shell/assets/` | Scripts added to the web UI |
| `shell/patches/` | MyStremio's changes to stremio-web and stremio-core. `scripts/build-webui.ps1` downloads the pinned stremio-web commit, applies them and writes `shell/webui/` |
| `assets-bundle/` | Plugins and themes, also used by Android |
