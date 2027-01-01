# MyStremio for LG webOS

[Overview](../README.md) · [Install](INSTALL.md) · [Changelog](CHANGELOG.md) · [Download](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true) · Other apps: [Windows](../windows/README.md), [Android](../android/README.md)

MyStremio for LG TVs with webOS 6 (2021) or newer, made for the remote. Videos play in the TV's own player, with HDR, Dolby Vision and Dolby Atmos.

![Board on webOS](../docs/media/webos-board.jpg)

| Title page | Settings |
|---|---|
| ![Title page on webOS](../docs/media/webos-details.jpg) | ![Settings on webOS](../docs/media/webos-settings.jpg) |

## Features

**Home and discovery**
- Spotlight banner with titles from up to 3 catalogs of your choice
- **Watch Now** starts the stream that fits your quick play resolution, quality and languages, and prefers audio your TV can play. The Play key does the same on any poster
- Info panel with ratings, plot and cast of the selected title
- **Content** page: reorder and hide catalogs and stream addons for Board, Discover, Search and Streams

**Title pages and streams**
- Ratings, cast photos and similar titles (needs free TMDB and MDBList keys)
- Streams grouped per addon, with tags for 4K, HDR, Dolby Vision and audio. Orange means your TV can't play the sound

**Player**
- Skip intros, recaps, credits and previews by button or automatically, and submit your own times
- Sound profiles for night, clear voices and steady volume, plus equalizer settings
- Favorite audio and subtitle languages, and subtitle types in your own order per audio language
- Subtitles and audio tracks inside MKV files, including styled (ASS) and picture (PGS) subtitles
- Torrents play on the TV itself. The app warns you first: the TV also uploads, and others can see your IP address
- Cast Overlay, Player Info, Seek Buttons and Dim as plugins
- If a stream can't play, the app says why

**Settings and profiles**
- Profiles of your Stremio account with an optional PIN
- API keys in one place, interface in 51 languages, OLED black, screensaver
- Addons: add, switch off on this TV, remove
- Log in by scanning a code with your phone

## Remote

| Key | What it does |
|---|---|
| Arrows, OK | Move and select. In the player, left and right seek (hold to go faster) and down opens the controls |
| Back | One step back. From the player it leads to where you started the video |
| Play | On a poster: Watch Now |
| Magic Remote pointer | Works everywhere |

## Different from Windows

- Only the plugins named above, no themes. Of the picture controls only Dim, no Anime4K.
- No downloads.
- Sound profiles work with Dolby Digital and Dolby Digital Plus (up to 5.1) in MKV files, on webOS 24 and newer. Other sound plays unchanged. While a profile is on, Dolby Atmos plays as normal 5.1. The equalizer has ready-made settings instead of sliders.
- No Seek Preview, picture-in-picture, Sleep Timer, preload settings, Discord or CSV export.
- No calendar, live TV program guide, trailers or library collections.
- Addons can't be renamed, and you can't choose where metadata comes from. Do that on Windows or a phone, it is saved to your account.
- The TV decides which formats play. Many LG TVs have no DTS or TrueHD sound, and Dolby Vision in MKV files needs webOS 25.

## Known issues

- VobSub subtitles (from DVDs) are not shown.
- Torrents are tested on webOS 26 only.

## Build from source

Needs Node.js 18 or newer, LG's `@webos-tools/cli`, and a built web UI from `windows/` (see [Windows](../windows/README.md#build-from-source)).

```
cd webos
npm run build        # the app, in build/
npm run package      # the .ipk, in release/
npm run simulator    # run it in LG's simulator (webOS 26)
```

| Folder | What is in it |
|---|---|
| `src/` | The TV interface, also used by Android TV |
| `service/` | Service on the TV: reads subtitles and chapters from the video, asks the skip services |
| `torrent/` | Service on the TV: torrents. It downloads Stremio's streaming server on first use |
| `vendor/` | Stremio's player library [stremio-video](https://github.com/Stremio/stremio-video) 0.0.105 as one file |
| `homebrew/` | The repository file for the Homebrew Channel |

<details>
<summary>Rebuild <code>vendor/stremio-video.js</code></summary>

In an empty folder:

```
npm install @stremio/stremio-video@0.0.105 esbuild
echo module.exports=require("@stremio/stremio-video"); > entry.js
echo throw new Error("ASS subtitle rendering is not bundled"); > stub.js
npx esbuild entry.js --bundle --minify --format=iife --global-name=StremioVideo --target=chrome79 --alias:@stremio/libass-wasm=./stub.js --alias:@stremio/libass-wasm/dist/js/subtitles-octopus-assets=./stub.js --outfile=stremio-video.js
```

Before the last command, change `cuesByTime[cuesByTime.times[timeIndex]]` in `node_modules/@stremio/stremio-video/src/withHTMLSubtitles/subtitlesRenderer.js` to leave out cues whose text another cue already has (the same change as in `windows/shell/scripts/build-webui.ps1`).

</details>
