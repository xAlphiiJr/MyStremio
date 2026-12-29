# MyStremio for webOS

[MyStremio](../README.md) on LG TVs: the same app as on Windows and Android, with an interface made for a TV screen and a remote control.

> MyStremio is an independent community project and is not affiliated with official Stremio.

[← Back to the MyStremio overview](../README.md) · [Windows](../windows/README.md) · [Android](../android/README.md) · [Download the .ipk](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true)

![Board on webOS with the Spotlight hero](../docs/media/webos-board.jpg)

| Rows with the Meta Hover Panel | Title page with streams |
|---|---|
| ![Board rows on webOS](../docs/media/webos-rows.jpg) | ![Title page on webOS](../docs/media/webos-details.jpg) |

## Install

Download the `.ipk` from the newest [`webos-v…` release](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true) and install it on a TV in developer mode with `ares-install MyStremio-webOS-v<version>.ipk`, or through the Homebrew Channel by adding the repository `https://raw.githubusercontent.com/xAlphiiJr/MyStremio/main/webos/homebrew/apps.json` in its settings.

## What it is

Not the desktop app in a TV window. The interface is written for the TV (`src/`, no framework) in MyStremio's Liquid Glass look as of 3.0: its font, colours and logo, grey glass pills and panels, white as the only accent, the Spotlight hero, the settings with the MyStremio group. Left out is the blur behind the glass, which TV chips cannot afford (the Windows app dropped most of it in 3.0 as well). Under it run the same two engines as in the official Stremio apps:

| Part | What does it |
|---|---|
| Catalogs, addons, library, account, watch progress | **stremio-core** (the patched wasm build of the Windows repo, core 0.67.3 in 3.0.0, taken at build time) through `src/transport.js` |
| Playback | **stremio-video** (`vendor/stremio-video.js`, MIT), the player of the official apps. On a TV it uses its `WebOsVideo`: the TV's hardware player, with audio and subtitle tracks switched through the TV's media service |
| Pages and remote | `src/app.js` (pages), `src/player.js` (player), `src/nav.js` (keys, focus, webOS calls, what the TV can decode), `src/logic.js` (pure rules, unit-tested) |
| Profiles, screensaver, Watch Now screen | `src/profiles.js`, `src/screensaver.js`, `src/loader.js` |
| Ratings, skip times | `src/data.js` asks the services directly; where a service only answers its own website, the app's webOS service (`service/`, one method, a fixed list of hosts) asks instead |

## On a 4K OLED with HDR, Dolby Vision and Atmos

- **Resolution**: webOS draws every web app's interface at 1920x1080 and scales it to the panel; only the video is 4K. That is LG's rule, not a setting.
- **HDR10, HLG, Dolby Vision**: the TV switches by itself from what the stream carries; an app cannot and need not set it. Dolby Vision inside MKV plays as Dolby Vision from webOS 25 (profiles 5 and 8); on older sets it plays as HDR10. Profile 7 (UHD Blu-ray remux, "FEL") is not supported by LG.
- **Audio**: the app asks the TV which formats it decodes. LG's 2025 and 2026 OLEDs decode no DTS and usually no TrueHD; Dolby Digital, Dolby Digital Plus and Atmos over Dolby Digital Plus play. Quick play therefore prefers streams with audio this TV can play and ranks Dolby Vision profile 7 last, the audio track choice skips tracks the TV cannot decode (when the track list names codecs), and the player says so instead of playing silently. Passing sound through to a soundbar is a TV setting (Sound Out).
- **Stream tags**: every stream shows what its name promises: 4K, DV, HDR10+, HDR, Atmos, DD+, DTS, TrueHD.
- **OLED care**: page background as in MyStremio, black in the player; no large white areas (focus is a white ring with a light fill); the display of a paused video dims after 30 s; the screensaver (Settings › MyStremio › Extras, 5 min by default) shows the Spotlight titles and moves its text with every slide, also over a paused video and over the profile picker.
- **Torrents** play on the TV itself (webOS 5 and newer) through a second webOS service (`torrent/`). It runs Stremio's own streaming server for LG TVs, which is not ours to share: the TV downloads it from Stremio when the first torrent is opened and checks its checksum. It starts with a torrent and ends a few seconds after the player closes. While a torrent plays, the TV also uploads parts of the video and its IP address is visible to others; the app says so before the first one. "Watch now" picks torrents only when a streaming server is set up.
- **Subtitles and audio tracks inside MKV files** are listed without a streaming server: the app's webOS service reads the track list from the head of the file (`service/mkv.js`, MKV and WebM), and the TV draws the chosen track. With the address of a PC running MyStremio under Settings › Streaming server, the list comes from there instead. The TV's player cannot draw picture-based subtitles: the app draws PGS itself, VobSub is left out.
- Settings › Help shows what the TV reported: model, webOS version, 4K panel, formats it cannot decode.

## How it is operated

One system everywhere: the **top bar** switches pages, a **page** shows content, every **choice** opens the **side panel**, and every **text entry** happens in a **dialog** where OK on a field starts typing. Arrows move the focus, OK opens. Back climbs one level: board rows → hero → out of the app; a tab → the board; a title → where it was opened from. One Back always leaves the player, back to where playback was started (a title page, or the board for Watch Now, the Play key and Continue watching). The Magic Remote pointer works everywhere too.

- **Board**: one surface. The hero is Stremio's Spotlight (10 titles, 8 s each; left/right switches): *Watch Now*, *More Info*, *Library*. Down slides hero and top bar away and the rows take the screen; the **Meta Hover Panel** shows the focused title over its backdrop (logo, year, ratings, plot, genres, cast) once the focus rests. The Play key on a poster is quick play.
- **Watch Now** (quick play) opens its own loading screen, starts the stream that fits the quick play settings or the next better one and says what it took instead. Back cancels and returns to where it was started.
- **A title**: logo, facts, ratings and plot, the buttons, genres with their icons, and Cast & Crew with photos (TMDB key) or initials; the panel on the right lists the streams in one group per addon (OK opens and closes a group, the state is remembered, the stream used last is marked), or seasons and episodes, with *Mark season watched*.
- **Player**: left/right seek (hold to go further), OK plays or pauses, down reaches the bar of round icon buttons (the focused one names itself above it): Audio, Subtitles · seek back, play/pause, seek forward · Submit timestamp, Dim, Next episode. The audio and subtitle choice is remembered per series through the Stremio account, as on Windows 3.0.
- **Search**: one field as on Windows (OK opens the TV's keyboard, the LG ThinQ app types from the phone), the recent searches under it and results as you type.
- **Profiles**: with more than one profile in the Stremio account, "Who's watching?" appears at the start (PIN with the number keys or on screen), and the account button switches profiles. Quick play settings, plugins and API keys are kept per profile on this TV. Profiles are created and edited in MyStremio on the PC.

## Settings

In the order of Windows 3.0:

- **MyStremio**: *Quick Settings* (audio and subtitle language, up to 6 favourites each, quick play resolution and quality, autoskip) · *Content* (show, hide and reorder catalogs for Board, Discover and Search, and stream addons for Streams; same storage format as Windows) · *Plugins* (API keys on top: TMDB, MDBList, TheIntroDB, IntroDB; then Meta Hover Panel, Enhanced Covers, Skip Intro, Seek Buttons, Dim) · *Extras* (screensaver).
- **Preferences**: *Interface* (Spotlight on or off, up to 3 catalogs for it, catalog rows, poster size, OLED black) · *Player* (subtitles size, colour, background, bold, seek step, next episode).
- **This device**: *Streaming server*: from webOS 5 on the TV plays torrent streams itself (see *Torrents* above). On older TVs, or to let a PC do it, enter the address of a PC running MyStremio.
- **Account**: log in with the phone (code for link.stremio.com) or e-mail, profiles, profile lock.
- **Help**: version, this TV.

**Addons** have their own page: add by address, switch off on this TV, remove, and for the account owner install or remove on all profiles.

## Compared with Windows 3.0

Built: Spotlight hero with catalog choice · Meta Hover Panel · Watch Now with loading screen · quick settings and favourites · Content page · stream groups per addon · stream tags · Skip Intro with autoskip from IntroDB, TheIntroDB and AniSkip, Submit timestamp · Enhanced Covers · Dim · API keys · rating badges · Seek Buttons · per-series audio and subtitle memory · bold subtitles (addon subtitles) · profiles with PIN and lock · screensaver · recent searches · mark season watched · addon on/off switch · Stremio login with sync.

Not built yet: managing profiles (create, edit, delete) · program guide for live TV catalogs · calendar · library collections · trailers · TMDB Data Enrichment beyond cast photos (similar titles, Cast Overlay) · rating a title · renaming catalogs and the metadata-addon choice · search suggestions while typing.

Not possible in a TV app: preload settings and stream cache (the TV's player buffers by itself) · Anime4K shaders and the picture controls besides Dim (webOS draws the video on its own layer) · seek preview frames · picture-in-picture · Discord · sleep timer actions · CSV import and export (no files) · the update button (an `.ipk` is installed with `ares-install`) · audio passthrough, mpv config and external players · interface size (the layout is fixed to the TV's 1080p interface layer).

## Build and run

Needs Node.js 18+. The Windows app is taken from `../windows` (or wherever `MYSTREMIO_UPSTREAM` points).

```
npm run build        # writes build/app, build/service and build/torrent
npm test             # unit tests
npm run simulator    # build, then: ares-launch -s 26 build/app
npm run package      # build, then: ares-package --no-minify build/app build/service build/torrent -o build   (the .ipk for a TV, as release/MyStremio-webOS-v<version>.ipk; older .ipk files there are deleted)
```

The first time, `ares-launch` wants to know where the simulator is: `ares-launch -s 26 -sp <simulator folder> build/app`.
Install the `.ipk` on a TV in developer mode with `ares-install release/MyStremio-webOS-v<version>.ipk`.

The simulator is a desktop Chromium: it plays MP4/WebM only, has no TV media service and no decoder for AC3, E-AC3 or DTS, so such streams play **without sound** there (the app says so) and MKV, HEVC, Dolby audio and track switching can only be judged on a TV.

The simulator starts the app folder only. For the service (IntroDB, submitting to IntroDB) add `build/service` once in the simulator's *JS Service* window; on a TV it is installed with the `.ipk`.

`vendor/stremio-video.js` is `@stremio/stremio-video` 0.0.105 bundled into one file, without the libass renderer (TVs use its canvas renderer). To rebuild it, in an empty folder:

```
npm install @stremio/stremio-video@0.0.105 esbuild
echo module.exports=require("@stremio/stremio-video"); > entry.js
echo throw new Error("ASS subtitle rendering is not bundled"); > stub.js
npx esbuild entry.js --bundle --minify --format=iife --global-name=StremioVideo --target=chrome79 --alias:@stremio/libass-wasm=./stub.js --alias:@stremio/libass-wasm/dist/js/subtitles-octopus-assets=./stub.js --outfile=stremio-video.js
```

## Tested

Aimed at webOS 6 (2021) and newer; the code keeps to what Chromium 79 knows. Unit tests (`npm test`) cover the rules: quick play ranking, content order, track choice, stream tags, skip sources, profiles, screensaver positions. Every page, the player, profiles, the screensaver and quick play were driven with the remote keys in desktop Chrome against simulated Stremio, addon, rating and skip servers.

Run on a real TV (webOS 26) as well: playback, subtitles, the services and torrents, those with a self-made test file in the home network. Not tested: torrents on webOS 5 to 25 and with many participants.

## Patch Notes

### 1.3.0
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon
- **Subtitles** — Fixed subtitles from addons sometimes missing from the list

### 1.2.9
- **Torrents** — Torrent streams now play on the TV without a PC (webOS 5 and newer). Before one plays, the app tells you that the TV also uploads and that your IP address is visible to others
- **Subtitles** — New in Quick Settings: *Subtitle types by audio language*. Choose per audio language which subtitles you want and in which order: Full, CC / SDH, Signs and songs, Forced or Off
- **Subtitles** — Your subtitle choice stays for the whole series, also when the next episode comes from a different release
- **Interface** — New option *OLED black* in Settings > Interface: a pure black background for OLED screens (off by default)
- **Details** — Long descriptions open in full: press Up to select the text, then OK
- **Player** — When a stream can't play, the app says why, for example which video or audio format the TV does not support
- **Player** — Streams that need the login in their link play again instead of ending with error 401
- **UI** — Newer Finnish, Dutch and Swedish texts
- **Navigation** — Right on *See All* or on the last Continue Watching title no longer jumps to another row
- **Navigation** — Holding OK a little too long no longer cancels Watch Now or closes a menu
- **Profiles** — Only the admin profile can manage profiles, PINs and the profile lock
- **App** — Smaller pictures for the loading screen, screensaver and episodes, so they load faster
- **Player** — Picture subtitles and the TV service are more robust

### 1.2.8
- **Player** — When the saved link of a title in Continue watching no longer works, the app looks for a new stream and resumes where you left off
- **Skip Intro** — SkipDB is a new source for skip times. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Skip Intro** — AutoSkip still works after you jump to just before an intro
- **Player** — Skip markers no longer run past the end of the seek bar

### 1.2.7
- **Player** — After skipping, the Skip button no longer comes back while the jump is still loading
- **UI** — Moving between posters on the board is smoother

### 1.2.6
- **Player** — The Skip button now sits above the left end of the bar and shows its countdown as a fill: it fills up until AutoSkip jumps, and drains until the button hides
- **Player** — The Skip button stays on screen for a few seconds, then only shows together with the controls
- **Player** — After skipping, the Skip button no longer comes back for the part you just skipped
- **Player** — Subtitles inside the video file (text and picture subtitles) appear on time on slow connections, without missing lines
- **Plugins** — Skip Intro has a new option "Skip credits to episode end"
- **UI** — An arrow next to the episode name in the stream list leads back to the season's episodes; Back leaves the title straight away
- **UI** — Watching several episodes in a row no longer piles up Back steps: Back leads out of the series at once
- **UI** — In an episode list, Right jumps to the last episode, and on the last one back to the first
- **UI** — The board scrolls more smoothly: posters, logos and backdrops load at the size they are shown

### 1.2.5
- **Player** — While a video loads, the title's backdrop shows with its logo pulsing in the middle
- **Player** — The slow connection hint is shorter, with a warning sign: "Buffering..." with counting dots and your speed next to the speed the video needs
- **UI** — Streams whose audio this TV cannot play get an orange tag in the stream list, so you can skip streams that would play without sound

### 1.2.4
- **UI** — The Loading text shown while a title, catalog or library opens now sits in the middle of the screen
- **UI** — Stream names that are too long stay on one line and slowly scroll when you highlight them
- **Plugins** — New Hide Poster Titles plugin: only the posters show, without the names under them; its settings pick the pages (Board, Discover, Library, Search)
- **UI** — Moving around with the remote is quicker, also on pages with many posters
- **UI** — Seasons with very many episodes open faster and show their episodes in ranges of 50; Up on the first episode jumps to the last
- **Player** — The player bar always has the Next episode button for series, and shows the right season and episode for anime
- **Player** — ASS subtitles inside the video file no longer show style codes like {\fad(0,250)} before the text
- **Player** — Large subtitles no longer overlap; their lines keep their spacing at every size
- **Player** — The subtitle menu shows the format of each track in the file (ASS, SRT and others)
- **Player** — SRT subtitles inside the video file follow your subtitle settings too: size, position, colour and bold
- **Player** — Picture subtitles (PGS, as in Blu-ray remuxes) are shown and can be picked in the subtitle menu
- **Player** — Chapters of the video file are marked on the timeline; chapters named like an opening or ending give the skip button its times when no skip service knows the episode
- **Player** — Skip times from chapters can be switched off in the Skip Intro settings, and a Submit button next to Skip sends them to TheIntroDB or IntroDB in one press
- **Player** — With "ASS styling" turned on in Stremio, ASS subtitles keep their own look and the fonts that come with the file
- **Player** — While buffering, the player says when your connection is slower than the video needs
- **Player** — When the source refuses a stream (no access, not found, too many requests, server problem), the player says so in plain words
- **Player** — Error messages no longer call some TVs a desktop browser
- **Player** — Subtitles inside the video file are read from the video as it plays, with no extra requests to your source (no more "too many requests" errors)

### 1.2.3
- **Languages** — The whole TV interface now follows Stremio's interface language, in all 50 languages Stremio offers
- **Settings** — Settings > Interface has a language picker; the choice is saved to your account like on the other apps
- **Languages** — Types, catalogs, genres and filters use Stremio's own translations; language names always show in their own language
- **Player** — Paused, the controls now hide completely after a minute instead of dimming; any key brings them back
- **Design** — Softer fades on poster cards and the player title bar, with no visible edge where the shade ends

### 1.2.2
- **App icon** — The icon in the TV's app bar has the same size and margins as the other apps
- **Updates** — When a new MyStremio version for webOS is out, the app says so once on start; OK or Back closes the notice and it does not come back for that version
- **Board** — Moving between Watch Now, More info and Library on the featured banner no longer restarts its timer
- **Board** — On the featured banner the IMDb rating no longer breaks onto two lines, the label and the score always stay together
- **UI** — A pointer click outside an open panel or dialog closes it, as a mouse click does on Windows
- **Player** — A click with the Magic Remote pointer on the picture pauses the video, another click plays it again
- **Player** — The subtitle panel has two columns, tracks on the left and size, position, opacity and colour on the right, so the settings are one press away instead of under the track list
- **Board** — The info above the rows looks like the featured banner: the title's backdrop shows behind it and everything has more room
- **Player** — The controls hide again after a side panel such as Cast was open for a while, and stay on screen a little longer before hiding
- **Skip Intro** — Skip times load with your TheIntroDB key, so your own submissions show up as on Windows
- **Skip Intro** — A submitted skip time shows on the bar and can be skipped right away, and the Submit panel closes by itself
- **Skip Intro** — Submit timestamp fills in times as on Windows: intro and recap from the start to now, credits and preview from now to the end

### 1.2.1
- **Player** — Widescreen films and series sit in the middle of the screen again, with even black bars above and below
- **Player** — Subtitles sit at the bottom edge of the picture again
- **Navigation** — Pressing up from a page lands on that page's tab in the top bar
- **Title page** — Descriptions no longer start with a stray space
- **UI** — Menus, dialogs and messages share the player's glass look and round buttons
- **Search** — A single search field as on Windows instead of the on-screen keyboard; the TV's keyboard and the phone still type into it

### 1.2.0
- **Title page** — The remote moves through the episode list smoothly and no longer jumps into the cast row
- **Title page** — Like and Love are back
- **Navigation** — Rows remember where you were when you come back to them
- **Player** — Your audio and subtitle language carries over to the next episode
- **Player** — Subtitles no longer show stray tags like {\an8}
- **Player** — Holding left or right seeks faster the longer you hold
- **Discover and Library** — Large posters fill the whole width
- **UI** — Library, Watched, Like and Love look like in the desktop app

## License

MyStremio's own code is licensed under the [GNU General Public License v2.0 or later](../LICENSE). Includes parts of the Stremio web UI (GPL-2.0), stremio-core (MIT) and stremio-video (MIT); see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
