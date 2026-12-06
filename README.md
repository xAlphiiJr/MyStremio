<div align="center">

<img src="webos/largeIcon.png" alt="MyStremio icon" width="88">

# MyStremio

**One Stremio, made yours: on your PC, your phone and your TV.**

A community-built Stremio client with a calmer interface, a smarter player and the tools Stremio is missing:
quick play, skip intro, profiles, stream groups, content ordering and more.

[![Windows](https://img.shields.io/github/v/release/xAlphiiJr/MyStremio?label=windows&logo=windows)](https://github.com/xAlphiiJr/MyStremio/releases/latest)
[![Android](https://img.shields.io/badge/android-1.3.2-3DDC84?logo=android&logoColor=white)](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true)
[![webOS](https://img.shields.io/badge/webOS-1.1.8-A50034?logo=lg&logoColor=white)](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true)
[![Downloads](https://img.shields.io/github/downloads/xAlphiiJr/MyStremio/total)](https://github.com/xAlphiiJr/MyStremio/releases)

[Windows](windows/README.md) · [Android](android/README.md) · [webOS](webos/README.md) · [Support on Ko-fi](https://ko-fi.com/xalphiijr)

</div>

![MyStremio on Windows: Spotlight hero, catalog rows and the hover panel](docs/media/windows-board-tour.gif)

> MyStremio is an independent community project and is not affiliated with official Stremio.

## The idea

Stremio is a great engine: your account, your addons, your library and your watch progress, everywhere. MyStremio keeps all of that and puts a more personal app on top of it. It is built from the Stremio Web 5.2.0 source code with MyStremio's changes applied, so you log in with your normal Stremio account and everything you already have is there.

The same ideas run on every screen. Pick your languages and quality once and **Watch Now** starts the right stream. Intros, recaps and credits get skipped. Streams arrive sorted into tidy groups per addon. Catalogs show up in the order you want, and everyone in the house gets their own profile.

## Pick your platform

| | | |
|---|---|---|
| **[Windows](windows/README.md)**<br>The full desktop app with mpv, every plugin, themes and the in-app updater.<br><br>[Download the installer](https://github.com/xAlphiiJr/MyStremio/releases/latest) | **[Android](android/README.md)**<br>One APK for phones, tablets and Android TV, with downloads for offline watching.<br><br>[Download the APK](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true) | **[LG webOS](webos/README.md)**<br>A TV interface built for the remote, with HDR, Dolby Vision and Atmos via the TV's own player.<br><br>[Download the .ipk](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true) |
| <img src="docs/media/windows-details.jpg" alt="Title page on Windows" width="300"> | <img src="docs/media/android-board.jpg" alt="Board on Android" width="150"> | <img src="docs/media/webos-rows.jpg" alt="Board rows on webOS" width="300"> |

## Highlights

**Home and discovery**
- Spotlight hero with up to 3 catalogs of your choice, plus a Meta Hover Panel with ratings, plot and cast at a glance
- **Watch Now** plays the stream that matches your quick play resolution, quality and languages, from the hero or any poster
- A Content page to reorder and hide catalogs and stream addons for Board, Discover, Search and Streams

**Title pages and streams**
- Ratings from IMDb, Rotten Tomatoes, TMDb, Metacritic, Trakt and more, plus cast photos, after-credits info and where a title streams
- Streams grouped per addon in collapsible folders, so long stream lists stay readable

**Player**
- Skip intros, recaps, credits and previews automatically with TheIntroDB, IntroDB and AniSkip, and submit your own timestamps
- Favorite audio and subtitle languages, seek buttons, picture controls, Anime4K, sleep timer, picture-in-picture and a screensaver (features vary by platform)

**You and your household**
- Profiles from your Stremio account with an optional PIN, each with its own addons and settings
- Addon on/off switches, catalog renaming and API keys managed in one place

<p align="center">
  <img src="docs/media/windows-quick-settings.png" alt="Quick Settings on Windows" width="49%">
  <img src="docs/media/windows-content.png" alt="Content page on Windows" width="49%">
</p>

Every platform README lists exactly what it has and what it leaves out: [Windows](windows/README.md#features), [Android](android/README.md#android-behaviour), [webOS](webos/README.md#compared-with-windows-30).

## Repository layout

```
windows/   Windows app: Rust shell, Stremio web UI build, plugins and themes, installer
android/   Android app (phone and TV), builds on top of windows/ and webos/
webos/     LG webOS app, uses stremio-core from windows/
docs/      Screenshots and recordings used in these READMEs
```

Each app has its own version and its own release tag (`windows-v…`, `android-v…`, `webos-v…`). Build steps are in each platform's README; release rules are in [`windows/release/README.md`](windows/release/README.md).

## Support and feedback

MyStremio started as a fun personal project and grows step by step. If you find a bug or have an idea, please [open an issue](https://github.com/xAlphiiJr/MyStremio/issues). If you would like to support the work, a small tip on [Ko-fi](https://ko-fi.com/xalphiijr) is very much appreciated.

MyStremio builds on the work of [Stremio](https://github.com/Stremio), [REVENGE977/stremio-enhanced](https://github.com/REVENGE977/stremio-enhanced), [Fxy6969/Stremio-Glass-Theme](https://github.com/Fxy6969/Stremio-Glass-Theme), [allecsc/Stremio-Kai](https://github.com/allecsc/Stremio-Kai), [bloc97/Anime4K](https://github.com/bloc97/Anime4K), [TheIntroDB](https://theintrodb.org/) and [IntroDB](https://introdb.app/). See [LICENSE](LICENSE).
