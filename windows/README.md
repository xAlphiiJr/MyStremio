# MyStremio for Windows

**MyStremio** is a personalized Windows desktop client built on the Stremio shell stack.
Since 3.0.0 it is built from the Stremio Web 5.2.0 source code with MyStremio's changes applied on top.
It combines UI upgrades, player improvements, plugins/themes and library tools in one installer.

[![Latest Windows release](https://img.shields.io/github/v/release/xAlphiiJr/MyStremio?label=windows)](https://github.com/xAlphiiJr/MyStremio/releases/latest)
[![Downloads (total)](https://img.shields.io/github/downloads/xAlphiiJr/MyStremio/total)](https://github.com/xAlphiiJr/MyStremio/releases)

> **Disclaimer:** MyStremio is an independent community project and is not affiliated with official Stremio.

[← Back to the MyStremio overview](../README.md) · [Android](../android/README.md) · [webOS](../webos/README.md)

![MyStremio board on Windows](../docs/media/windows-board.jpg)

---

## Table of Contents

- [How MyStremio differs from official Stremio](#how-mystremio-differs-from-official-stremio)
- [Support](#support)
- [Features](#features)
  - [UI](#ui)
  - [Settings](#settings)
  - [Player](#player)
  - [Content and Addons](#content-and-addons)
- [Patch Notes](#patch-notes)
- [Known Issues](#known-issues)
- [Installation](#installation)
  - [Install paths](#install-paths)
  - [Requirements](#requirements)
  - [Uninstall](#uninstall)
  - [Build from source (developers)](#build-from-source-developers)
- [Privacy and local data](#privacy-and-local-data)
- [Important Info](#important-info)
- [Credits](#credits)
- [Feedback](#feedback)

---

## How MyStremio differs from official Stremio

- MyStremio uses MPV as the native video player
- Improved player tooling (TheIntroDB/IntroDB with auto-skip options, controllable preload behavior, brightness control, volume up to 200%)
- Better stream organization and metadata presentation (enrichment panels and collapsible stream groups)
- Content page to reorder and hide catalogs and stream addons for Board, Discover, Search and Streams
- Custom library collections with CSV import/export
- Profiles: switch between the profiles of your Stremio account from the account menu and manage them in the settings
- Additional user tools such as addon/plugin toggles, search suggestions and Discord Rich Presence
- Packaged as a ready-to-use single installer

---

## Support

If you want to support my work you can leave a small tip on [ko-fi](https://ko-fi.com/xalphiijr), I would really appreciate it! <3

---

## Features

### UI

MyStremio offers its own UI enhancements and combines it with already existing plugins made by the community.

#### Board hero home view

The board opens with a hero banner that rotates through 10 titles, with a timer showing when the next one comes up. Since 3.0.0 it is Stremio's own Spotlight, restyled for MyStremio, and you can pick up to 3 catalogs for it under **Settings → Interface**. Click "Watch now" to instantly play a stream matching the quick play settings and your set language (using your set favorite languages as fallback). The stream loads on its own fullscreen loading screen.

#### Hover metadata in catalogs

While browsing catalogs, hover cards show key information (ratings, plot, genres, cast) without forcing a page change. NEW for 2.5.0: Now features a play button to instantly play a file matching the preferences set in the quick settings.

![Catalog hover metadata](../docs/media/windows-hover-panel.jpg)

#### Detail view with metadata and stream sidebar

The Data Enrichment Plugin by MrBlu03 (if a TMDB and MDBList API key is set under **Settings → MyStremio → Plugins → API Keys**) offers an enhanced detail page with ratings, cast and similar titles. The action buttons keep a fixed place so the layout doesn't jump while the page loads.
The StreamUI plugin offers a clean and modern sidebar with folders to pick streams from. Stream groups can be collapsed and expanded. (The plugin works for the following addons: Most torrent addons, most usenet addons, [WatchHub](https://stremio-addons.net/addons/watchhub), [Ratings Aggregator](https://stremio-addons.net/addons/ratings-aggregator), [IMDb Ratings](https://stremio-addons.net/addons/imdb-ratings), [AfterCredits](https://aftercredits.almosteffective.com/configure.html)).

![Detail page with ratings, cast and stream sidebar](../docs/media/windows-details.jpg)

#### Horizontal Navigation

This plugin allows you to scroll through catalogues right from the board without the need to click on "See All" and switch to the discovery page. Enabling this plugin might cause some performance issues depending on hardware and amount of catalogues.

---

### Settings

MyStremio comes with a few custom settings including Favorite Languages, Plugins and Buffering. Since 3.0.0 they are native pages in Stremio's new settings, grouped under **MyStremio** at the top of the settings menu: Quick Settings, Content, Plugins and Extras. All of them can be found with the settings search.

#### Quick Settings

The first page of the MyStremio group. Quick Select reads your favorite languages and exposes them as one-click subtitle/audio buttons. How to define favorites is explained in the section below. Next is Quick Play resolution/quality, which you can adjust to your preferences to always play the correct file when using watch now/quick play. Additionally you can enable autoskip for individual segment types.

<img src="../docs/media/windows-quick-settings.png" alt="Quick Settings page" width="640">

#### Favorite subtitle and audio languages

Inside the **Quick Settings**, you can define up to five favorite subtitle and audio languages that act as your preferred language pool.
This preference layer is used by the quick language actions shown in the previous section. Stremio itself now remembers the audio and subtitle language you picked for a series, your favorites are used as the fallback.

#### MyStremio

In the Stremio settings you will find the **MyStremio** group. Besides the Quick Settings it includes pages for content, plugins and extras.

- **Content** lets you reorder and hide catalogs and stream addons, see [Content and Addons](#content-and-addons).
- **Plugins** can be managed directly from settings, each with its own settings, including quick access to the plugins folder. There are MyStremio exclusive plugins and community made plugins built into the installer. The following plugins from [REVENGE977's/stremio-enhanced](https://github.com/REVENGE977/stremio-enhanced) are tested and work with MyStremio: Enhanced Title Bar by Fxy, EnhancedCovers by Fxy, SlashtoSearch by REVENGE977. Data Enrichment by MrBlu03 is slightly tuned to fit into MyStremio.
- **API Keys** are managed centrally at the top of the Plugins page (one key for all installed plugins that need it).
- **Preload** settings (Extras) determine how much of the video gets buffered ahead. You can choose from buffering only the next 10 seconds, the entire file or a custom duration (10 to 600 seconds).
- **Library** CSV (Extras) can be imported or exported to keep your library safe or import it on another device, for movies, series or both. Your library collections have their own CSV export and import. Updating the app won't remove your collections, but if you decide to uninstall MyStremio and reinstall it in the future you will need the CSV to get them back.
- **Discord** Rich Presence (Extras) by [REVENGE977](https://github.com/REVENGE977/) shows additional info including the poster of the title you are currently watching. You can choose whether the paused and browsing states are shown.
- **MyStremio on GitHub** and **Update now** are found on the **Help** page. Update now updates immediately without the update pop-up.

<img src="../docs/media/windows-plugins.png" alt="Plugins page with API keys and player plugins" width="640">

#### Interface Size

Stremio's Interface Size setting scales the whole app and goes up to 250% in MyStremio, which is useful for 4K TVs. The size is saved per monitor: the slider and Ctrl +/- always apply to the monitor the window is on.

#### Profiles

MyStremio supports the profiles of your Stremio account. At startup a "Who's watching?" screen lets you pick a profile, protected with a 4-digit PIN if you like, and you can switch profiles from the account menu at any time. The admin profile can add, edit and delete profiles under **Settings → Manage Profiles**. Every profile has its own addons, and addons can be installed or uninstalled on all profiles at once. Settings saved on this device are kept per profile.

---

### Player

MyStremio offers some quality of life changes available as plugins so you can enable/disable them to further customize your experience.
Built in: the mouse wheel raises the volume up to 200%, hovering the seek bar shows the time, and the Stremio player settings for audio passthrough, your own mpv config file and an external player (for example VLC) work in MyStremio. Since 3.0.0 all plugin panels and Stremio's own player menus share the same look.

#### Skip Intro Plugin

Allows to receive and contribute segment timestamps to TheIntroDB and/or IntroDB while watching. Open the contribute panel from the player, mark times, pick the segment type, and submit — helps improve skip data for everyone. You have to set your personal API Key in the settings in order to use the submit feature! Since 2.3.3 AniSkip has been integrated into the Skip Intro Plugin! You can enable autoskip for different segment types in the quick settings and set a skip duration in the Skip Intro plugin settings for how fast the segment gets skipped.

#### Seek Buttons Plugin

This plugin adds configurable skip-back and skip-forward controls to the player bar — useful for quick rewinds or jumping ahead without scrubbing. The skip interval can be changed in the settings: MyStremio → Plugins → Player → Seek Buttons.

#### Picture Settings Plugin

This plugin adds a Master Dim slider plus Contrast, Brightness, Gamma, and Saturation controls.

#### Cast Overlay Plugin

This plugin adds a cast section directly into the player. For TV shows it displays the cast of the season you're currently watching.

#### Anime4K Plugin

Built in shader plugin by [bloc97/Anime4K](https://github.com/bloc97/Anime4K) designed for anime. If enabled you can access the different shaders directly from the player. You can pick the shader quality in the plugin settings.

#### Sleep Timer Plugin

Built in Sleep Timer with the options to Shutdown, Sleep or Close. Can be set as countdown, a certain time or until the end of the file. You can also pick actions simultaneously for example close and sleep together.

#### Seek Preview

This plugin displays a preview frame when hovering the seek bar.

#### Picture in Picture (PiP)

This plugin allows to open the stream in a small resizable always on top window with minimal UI.

#### Screensaver

Enable and set a custom idle time after which a screensaver appears while you're away, also in the paused player. The slides show the same titles as the hero banner and cross-fade into each other. The text changes its position with every slide to prevent burn-in.

---

### Content and Addons

Under **Settings → MyStremio → Content** you can drag catalogs and stream addons into your preferred order and show or hide them, separately for Board, Discover, Search and Streams. Discover opens with your first visible catalog. These choices are saved on this device.

<img src="../docs/media/windows-content.png" alt="Content page, Streams tab" width="640">

The addons page still has MyStremio's addon manager: you can put the addons in order, rename addons and catalogs (pencil) and restore an addon's original catalogs. The order here does not touch the order on the Content page. If you leave with unsynced changes, it asks whether to discard or sync them. Those edits are stored in the addon manifest on your Stremio account when you sync, the same way the community addon managers do.
Additionally you can pick which addons can contribute metadata for your streams. This can help to avoid having duplicate titles in the library. That choice is stored in the same manifest: addons you did not pick lose their metadata resource until you turn them back on.
MyStremio also adds **On/Off toggles** on the Addons page: Disabled addons stay installed but stop contributing catalogs/streams in this desktop client. This only works locally!

---

### Planned Features

- Right now there are no planned features on my side.
- **Your suggestions:** Please let me know if you have any feature requests for MyStremio, I'd be happy to further improve the app for everyone! <3

---

## Patch Notes

### 3.1.0
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon

### 3.0.9
- **Subtitles** — New in Quick Settings: *Subtitle types by audio language*. Choose per audio language which subtitles you want and in which order: Full, CC / SDH, Signs and songs, Forced or Off
- **Subtitles** — Your subtitle choice stays for the whole series, also when the next episode comes from a different release
- **Navigation** — The arrow keys now work in the whole app, and Back returns to the title you came from
- **Interface** — New option *OLED black* in Settings > Interface: a pure black background for OLED screens (off by default)
- **Details** — Long descriptions open in full with *Show more*
- **Addons** — Clearer addon manager: the metadata source is explained and easier to choose, a pencil renames addons and catalogs, and addon cards can be put in order by dragging
- **Addons** — Leaving the addons page with unsynced changes asks whether you want to discard or sync them
- **App** — Faster start: only the language you use is loaded
- **App** — API keys and login no longer get lost when the settings file is briefly locked by another program
- **App** — Stremio's newest translations, mostly for Catalan, Czech, Finnish, Dutch and Swedish
- **Board** — The hover panel opens only after the mouse rests on a title for half a second, and never under a pop-up
- **Board** — The three dots on the highlighted title are gone; right-click still opens the menu
- **Player** — Audio and subtitle track names with accents and umlauts are shown correctly
- **Addons** — Switching addons off and choosing the metadata source also works for addons hosted directly on a domain
- **Plugins** — Plugins with their own category show up in the settings
- **Settings** — Clearing the stream cache no longer changes your cache size limit
- **App** — Less background work on the search, details, addons and player pages
- **Setup** — MyStremio now shows up as an app for .torrent files if you choose that during setup
- **Security** — Safer handling of stream links, subtitle names and plugin settings
- **Privacy** — Skip Intro no longer sends anonymous usage data, and its setting is gone

### 3.0.8
- **Skip Intro** — SkipDB is a new source for skip times. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Skip Intro** — Skip times are looked up fresh every time, so corrected times show up right away
- **UI** — Text on light buttons and badges is dark, so it stays readable in Stremio's pop-ups
- **UI** — Stremio's new promo pop-ups match the MyStremio look

### 3.0.7
- **App** — The startup screen no longer shows a white border
- **App** — Media keys work while MyStremio is in the background
- **App** — Sound comes back by itself when an audio device such as headphones is plugged back in
- **App** — Opening a second MyStremio or a magnet link during startup no longer opens a second window
- **App** — The minimum window size is right on monitors with different scaling
- **App** — Updates are now signed: the app only installs updates that really come from MyStremio
- **App** — The streaming server is updated to Stremio's latest version and is downloaded from Stremio on the first start
- **App** — .torrent files stay linked to MyStremio after an update
- **UI** — The info panel when pointing at a poster has a single clean frame again and opens faster
- **UI** — The board reacts faster and uses less CPU while idle
- **Security** — Trailers and other embedded pages can no longer reach your account or the app's own functions

### 3.0.6
- **Player** — The loading screen shows the backdrop and logo of the title you start, no longer those of a title you pointed at before
- **Player** — While buffering, the player says when your connection is slower than the video needs: "Buffering..." with counting dots and your speed next to the speed the video needs
- **UI** — Stremio's news popups (such as addon offers) match the MyStremio look, and their button is readable again
- **UI** — Pointing at or clicking the update banner no longer opens the info panel of the poster under it

### 3.0.5
- **Skip Intro** — Chapters in the video file named like an opening, ending, recap or preview give the skip button its times when no skip service knows them; switch it off with Chapters in the plugin settings
- **Skip Intro** — A Submit button next to Skip sends such chapter times to TheIntroDB or IntroDB in one click
- **Plugins** — New Hide Poster Titles plugin: only the posters show, without the names under them; its settings pick the pages (Board, Discover, Library, Search)

### 3.0.4
- **Languages** — MyStremio's own menus, settings pages, plugins and messages now follow Stremio's interface language, in all 50 languages Stremio offers
- **Navigation** — After switching the interface language, the tab labels in the glass navigation bar change right away
- **Liquid Glass** — The update banner keeps its glass look again with the Liquid Glass theme
- **Liquid Glass** — Softer fades on the Spotlight backdrop, with no visible edge where the shade ends

### 3.0.3
- **Player** — The Next Episode panel shares the glass look and round buttons of the other player panels, also without a theme
- **Updates** — Updating from the update banner or Settings no longer closes the app without starting the installer
- **Installer** — The optional Defender exclusion now opens Windows Security with a short guide, so Defender no longer flags the installer

### 3.0.2
- **Player** — Your audio and subtitle language carries over to the next episode again
### 3.0.1
- **StreamUI** — The stream grouping options are back: turn off the collapsible sections for torrent/debrid or Usenet addons to show their streams without a folder
- **StreamUI** — NEW option "Merge Debrid Search addons" puts Intelligent Debrid Search, Debrid Search and StremThru Store (Store | RD/TB/…) into one section with a combined stream count
- **Ratings** — Going back from an episode to the series no longer shows the IMDb button twice or leaves the episode ratings on screen

### 3.0.0
- **Stremio 5.2.0** — MyStremio is now built from the Stremio Web 5.2.0 source code (core 0.67.3) instead of patching the finished app. You get all new Stremio features, including the redesigned settings and details page, and future Stremio updates can be brought in much faster
- **Hero Banner** — Now based on Stremio's Spotlight and restyled for MyStremio. NEW: pick up to 3 catalogs for the banner under Settings → Interface
- **Screensaver** — Now cross-fades between slides and moves the text with every slide to prevent burn-in
- **Settings** — NEW MyStremio group with native pages: Quick Settings, Content, Plugins (incl. API Keys) and Extras. "MyStremio on GitHub" and "Update now" moved to the Help page
- **Content** — NEW page to reorder and hide catalogs and stream addons for Board, Discover, Search and Streams. Replaces the catalog order and visibility controls of the addon manager
- **Profiles** — NEW: switch profiles from the account menu (PIN supported), manage them under Settings → Manage Profiles, and install or uninstall addons on all profiles at once
- **Extras** — NEW custom preload duration from 10 to 600 seconds. The preload options are now simply named after their length, for example "1 minute" or "Entire stream"
- **Addon Manager** — Cleaner addon page with roomier addon details
- **Details page** — New Stremio layout with fixed action buttons. Streams are grouped in one collapsible group per addon, so the grouping options of the StreamUI plugin were removed. Ratings, After credits and Available on now share one calmer look
- **Discover** — NEW program guide for live TV catalogs of addons that support it
- **Interface Size** — Replaces MyStremio's UI scale. Now a native setting that also works with Ctrl +/-, goes up to 250% and is still saved per monitor
- **Player** — All player panels have been redesigned with one shared look: same sizes, spacing, buttons and icons that match Stremio's control bar, including a new Anime4K icon
- **Player** — Plugin panels, Stremio's own player menus and the episode list now share the same, less transparent background (88%), so they stay readable over bright scenes
- **Player** — Hover time on the seek bar and remembering audio/subtitle languages per series are now native Stremio features, so the Hover Timestamps plugin and MyStremio's own language memory were removed
- **Player** — Audio passthrough, your own mpv config file and external players (for example VLC) now work in MyStremio
- **Subtitles** — NEW Stremio setting for bold subtitles
- **Picture Settings** — The sliders now fill from the center and the reset buttons only show up for changed values
- **Streaming** — The cache folder can be chosen in the settings
- **UI** — Polished look across the whole app: calmer colors and shadows, and more consistent text sizes and spacing on the board, library, details page, settings and addon page. Keyboard focus is now visible in the navigation bar, the addon page and the player panels
- **UI** — Faster startup
- **Context Menu Fix** — Removed, Stremio now has its own context menu

### 2.5.5
- **Settings** — Settings → General now has "MyStremio on GitHub" and "Update now", which updates immediately without the update pop-up
- **Screensaver** — NEW plugin that shows a slideshow of the hero titles after an adjustable idle time, also in the paused player
- **Watch now** — The loading screen is now its own fullscreen screen
- **Seek Preview** — No more stale frame from the previous stream, and faster previews thanks to a longer-lived preview player, non-blocking seeks and a bigger frame cache
- **UI** — Smoother start: the splash screen stays until all plugins are loaded and the board fades in smoothly
- **Fullscreen** — No more Windows 7 style frame or white bar

### 2.5.4
- **Installer** — Added option to exclude mystremio-shell.exe from MS Defender to avoid MyStremio getting quarantined
- **UI** — Page/-state changes reduced visual artifacts
- **UI** — Fixed loading screen icon overlap
- **Player** — Optimized player loading and stream buffering in combination with the new seek preview plugin

---

## Known Issues

- **Cast Search Addon:** The Cast Search Addon is not compatible with the StreamUI plugin as the cast members load the same way as video streams which messes with correct grouping.
- **Episode Ratings:** For some shows, episode ratings are currently not working, the issue mainly occurs for anime because of different episode numbering across metadata providers and rating sites.

---

## Installation

1. Download the latest installer from the **[Releases](https://github.com/xAlphiiJr/MyStremio/releases/latest)** page.
2. Run `MyStremioSetup-v<version>_x64.exe` from the latest release.
3. The installer sets up:
   - App binaries (`mystremio-shell.exe`, FFmpeg, libmpv); Stremio's streaming server is downloaded from Stremio on first start
   - Bundled plugins and themes
   - Prebuilt local Web UI
   - WebView2 runtime (if missing)
   - Protocol handlers (`stremio://`, `magnet:`, optional `.torrent`)
4. Launch MyStremio from the Start menu or desktop shortcut.

Looking for the phone, Android TV or LG TV app? See [Android](../android/README.md) and [webOS](../webos/README.md).

### Install paths

- App: `%LOCALAPPDATA%\Programs\MyStremio\`
- User data (settings/addons): `%APPDATA%\MyStremio\`

### Requirements

- Windows 10/11 (64-bit)
- Internet connection (addons, metadata sources, streaming)
- Optional API keys for plugins (for example TMDB, TheIntroDB) under **Settings → MyStremio → Plugins → API Keys**

### Uninstall

Use **Windows Apps & Features** or the Start menu uninstaller.
Optionally delete `%APPDATA%\MyStremio\` to remove all local user data.

### Build from source (developers)

Requires Rust (MSVC), Visual Studio Build Tools, Inno Setup 6, Node.js with pnpm (optional, for Web UI rebuild), and an installed Stremio Desktop runtime (for `libmpv-2.dll`).

```powershell
cd windows\stremio-shell\stremio-shell-ng-main
.\package-release.ps1
```

Output: `windows\release\MyStremioSetup-v<version>_x64.exe`. How versions, tags and the in-app updater fit together is described in [`release/README.md`](release/README.md).

The repo includes a prebuilt `windows/stremio-shell/stremio-shell-ng-main/webui/` bundle. It is built from [stremio-web](https://github.com/Stremio/stremio-web) 5.2.0 (commit pinned in `patches/stremio-web/UPSTREAM_REF`) plus MyStremio's source changes in `patches/stremio-web/` (new files in `overlay/`, edits to Stremio files as `*.patch`) and a patched stremio-core-web in `patches/stremio-core-web/`. To rebuild it, from `windows/stremio-shell/stremio-shell-ng-main` run `.\scripts\fetch-stremio-web.ps1` then `.\scripts\build-webui.ps1`. See `windows/stremio-shell/stremio-shell-ng-main/webui/UPSTREAM.md`.

Plugins and themes live in [`assets-bundle/`](assets-bundle); the Android app uses the same folder.

---

## Privacy and local data

- API keys, personal settings and library structure are stored locally in `%APPDATA%\MyStremio\`.
- Discord Rich Presence only sends data when enabled and connected.

---

## Important Info

- MyStremio is built with the help of AI
- English is the only fully supported language
- Since Version 2.5.0 MyStremio triggers a false alarm on MS Defender which quarantines the suspected files, unfortunately I can't do anything about that without paying for a license (x100€/year). I decided to add an option into the installer to exclude MyStremio (mystremio-shell.exe) from MS Defender to bypass this for now. I already submitted my project to MS to get it checked and stop the false trojan claims, I do not have high hopes though.. I'm really sorry for the inconvenience, unfortunately this seems to happen to many small github projects with .exe files in it :|

---

## Credits

MyStremio includes parts of the following independent community projects:

- [REVENGE977/stremio-enhanced](https://github.com/REVENGE977/stremio-enhanced)
- [Fxy6969/Stremio-Glass-Theme](https://github.com/Fxy6969/Stremio-Glass-Theme)
- [allecsc/Stremio-Kai](https://github.com/allecsc/Stremio-Kai)
- [bloc97/Anime4K](https://github.com/bloc97/Anime4K)
- [TheIntroDB](https://theintrodb.org/)
- [IntroDB](https://introdb.app/)
- [SkipDB](https://skipdb.tv/)

These are the projects I used as inspiration and some of their features for my own custom build. Definitely check out TheIntroDB and IntroDB, both of them deliver intro timestamps for us to enjoy for free.

---

## Feedback

This started as a fun personal project and is improved iteratively.
If you find reproducible bugs or have ideas, please share feedback or open an issue.
