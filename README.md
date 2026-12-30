<div align="center">

<img src="docs/media/logo.png" alt="MyStremio icon" width="72">

# MyStremio

**One Stremio, made yours: on your PC, your phone and your TV.**

A community-built Stremio client with a calmer interface, a smarter player and the tools Stremio is missing:
quick play, skip intro, profiles, stream groups, content ordering and more.

[![Windows](https://img.shields.io/github/v/release/xAlphiiJr/MyStremio?label=windows&logo=windows)](https://github.com/xAlphiiJr/MyStremio/releases/latest)
[![Android](https://img.shields.io/github/v/release/xAlphiiJr/MyStremio?filter=android-v*&label=android&logo=android&logoColor=white&color=3DDC84)](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true)
[![webOS](https://img.shields.io/github/v/release/xAlphiiJr/MyStremio?filter=webos-v*&label=webOS&logo=lg&logoColor=white&color=A50034)](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true)
[![Downloads](https://img.shields.io/github/downloads/xAlphiiJr/MyStremio/total)](https://github.com/xAlphiiJr/MyStremio/releases)

[Windows](windows/README.md) · [Android](android/README.md) · [webOS](webos/README.md) · [Support on Ko-fi](https://ko-fi.com/xalphiijr)

</div>

![MyStremio on Windows, Android and LG webOS](docs/media/mystremio-platforms.jpg)

https://github.com/user-attachments/assets/9fe48db7-f136-4eb0-bb52-a4b044351306

> MyStremio is an independent community project and is not affiliated with official Stremio.

## The idea

Stremio is a great engine: your account, your addons, your library and your watch progress, everywhere. MyStremio keeps all of that and puts a more personal app on top of it. It is built from the Stremio Web 5.2.0 source code with MyStremio's changes applied, so you log in with your normal Stremio account and everything you already have is there.

The same ideas run on every screen. Pick your languages and quality once and **Watch Now** starts the right stream. Intros, recaps and credits get skipped. Streams arrive sorted into tidy groups per addon. Catalogs show up in the order you want, and everyone in the house gets their own profile.

## Pick your platform

| [Windows](windows/README.md) | [Android](android/README.md) | [LG webOS](webos/README.md) |
|---|---|---|
| The full desktop app with mpv, every plugin, themes, downloads and the in-app updater. | One APK for phones, tablets and Android TV, with downloads for offline watching. | A TV interface built for the remote, with HDR, Dolby Vision and Atmos via the TV's own player. |
| [Download the installer](https://github.com/xAlphiiJr/MyStremio/releases/latest) | [Download the APK](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true) | [Download the .ipk](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true) |
| [Install](windows/INSTALL.md) · [Changelog](windows/CHANGELOG.md) | [Install](android/INSTALL.md) · [Changelog](android/CHANGELOG.md) | [Install](webos/INSTALL.md) · [Changelog](webos/CHANGELOG.md) |

## Highlights

**Home and discovery**
- Spotlight hero with up to 3 catalogs of your choice, plus a Meta Hover Panel with ratings, plot and cast at a glance
- **Watch Now** plays the stream that matches your quick play resolution, quality and languages, from the hero or any poster
- A Content page to reorder and hide catalogs and stream addons for Board, Discover, Search and Streams

**Title pages and streams**
- Ratings from IMDb, Rotten Tomatoes, TMDb, Metacritic, Trakt and more, plus cast photos, after-credits info and where a title streams
- Streams grouped per addon in collapsible folders, so long stream lists stay readable

**Player**
- Skip intros, recaps, credits and previews automatically with TheIntroDB, IntroDB, AniSkip and SkipDB, and submit your own timestamps
- Sound profiles for night, clear voices and steady volume, plus an equalizer (on LG TVs for Dolby Digital sound)
- Favorite audio and subtitle languages, seek buttons, picture controls, Anime4K, sleep timer, picture-in-picture and a screensaver (features vary by platform)

**You and your household**
- Profiles from your Stremio account with an optional PIN, each with its own addons and settings
- Addon on/off switches, catalog renaming and API keys managed in one place

Each app's page lists everything it can do and what is different there: [Windows](windows/README.md), [Android](android/README.md), [webOS](webos/README.md).

## Repository layout

```
windows/   Windows app, and the web UI, plugins and themes the other two reuse
android/   Android app for phones, tablets and Android TV
webos/     LG webOS app; its TV interface is also the one on Android TV
docs/      Pictures and video for these pages
```

Every app folder has the same three pages: `README.md` (features and building from source), `INSTALL.md` and `CHANGELOG.md`. Each app has its own version and release tag: `v…` for Windows, `android-v…` and `webos-v…`.

## AI transparency

MyStremio is developed with AI assistance. Most of the code, patches and documentation are written together with Anthropic's Claude, then reviewed, tested on real devices and released by me. If something looks off, please [open an issue](https://github.com/xAlphiiJr/MyStremio/issues).

## Support and feedback

MyStremio started as a fun personal project, is built with the help of AI and grows step by step. If you find a bug or have an idea, please [open an issue](https://github.com/xAlphiiJr/MyStremio/issues). If you would like to support the work, a small tip on [Ko-fi](https://ko-fi.com/xalphiijr) is very much appreciated.

MyStremio builds on the work of [Stremio](https://github.com/Stremio), [REVENGE977/stremio-enhanced](https://github.com/REVENGE977/stremio-enhanced), [Fxy6969/Stremio-Glass-Theme](https://github.com/Fxy6969/Stremio-Glass-Theme), [allecsc/Stremio-Kai](https://github.com/allecsc/Stremio-Kai), [bloc97/Anime4K](https://github.com/bloc97/Anime4K), [TheIntroDB](https://theintrodb.org/), [IntroDB](https://introdb.app/) and [SkipDB](https://skipdb.tv/).

## Privacy

MyStremio has no server of its own and collects nothing. Your device talks directly to the services you use, and like every internet request this shows them your IP address. Depending on your settings and plugins these are Stremio and your addons, TMDB, MDBList, Trakt, TheIntroDB, IntroDB, AniSkip, SkipDB, Kitsu, Jikan, IMDb (search suggestions), TVmaze, Wikidata, community rating services, GitHub (updates) and Discord (only with Discord presence on). API keys you enter stay on your device and are only sent to the service they belong to.

## License

MyStremio's own code is licensed under the [GNU General Public License v2.0 or later](LICENSE). The Windows shell is based on [stremio-shell-ng](https://github.com/Stremio/stremio-shell-ng) and is licensed as a whole under the [GNU General Public License v3.0](LICENSE-GPL-3.0). MyStremio includes and builds on third-party software under their own licences, among them the Stremio web UI (GPL-2.0), libmpv and FFmpeg; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
