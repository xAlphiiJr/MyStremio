# Changelog: MyStremio for Android

[Overview](README.md) · [Install](INSTALL.md) · [All downloads](https://github.com/xAlphiiJr/MyStremio/releases)

## 1.4.5
- **Subtitles** — Fixed lines that appeared twice on top of each other with some subtitles
- **Subtitles** — Subtitles stay where you put them: the player controls and *Player Info* now lie over them instead of pushing them up, so you can judge the position while you set it
- **Phone** — Subtitle size, position and background color are now applied reliably. Size and position changed in the player are kept for all videos
- **Phone** — The gear now opens a plugin's settings in a panel from the bottom, sorted into groups

## 1.4.4
- **Player** — New sound profiles: *Night*, *Clear voices*, *Steady volume* and an equalizer (Android 9 and newer). Choose your default in Settings > Player, or switch in the audio menu while you watch. A TV has ready-made equalizer settings instead of sliders
- **Player** — Fixed a video sometimes staying black when it opens while the phone turns to landscape
- **Plugins** — New plugin *Player Info*, on by default: shows the title and the picture, sound and subtitle details while paused
- **Streams** — Switching off one addon no longer hides the results of other addons with a similar name or on the same server
- **Plugins** — Switching off *Intro Skip* now takes effect at once, without a restart
- **Board** — Posters keep their size when you turn the device
- **Library** — Collections now show all their titles, also in a library with more than 100
- **Addons** — Uninstalling an addon no longer syncs your other unsaved changes, and the type filter works in the addon manager
- **Updates** — *Update* now always installs the newest version
- **App** — On Android 17, addons, media servers and a PC in your home network can be reached again
- **Android TV** — The controls in the player now disappear after 6 seconds instead of 8
- **Phone** — The Back button first closes an open menu instead of leaving the player
- **Downloads** — Several downloads of the same film are now all listed
- **Downloads** — A link that delivers an error page or a live stream instead of a film now says so, and error messages are shown in full
- **Title page** — *Available on* no longer shows names like “Rakuten TV Rent,”
- **Streams** — The merged *Debrid Search* folder now closes all its results at once

## 1.4.3
- **Android TV** — When a new version is out, *Update now* appears in the top bar and installs it with the remote
- **App** — Android's question whether to install an update now waits until your video is closed

## 1.4.2
- **Torrents** — Fixed torrents that kept loading and then said nobody is sharing them, although they played on Windows
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon
- **Android TV** — Fixed subtitles from addons sometimes missing from the list
- **Phone** — The update banner now appears at the top with a cleaner look and is no longer hidden behind the tablet taskbar

## 1.4.1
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

## 1.4.0
- **Skip Intro** — SkipDB is a new source for skip times, on phones and Android TV. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Phone** — Skip times are looked up fresh every time, so corrected times show up right away
- **Phone** — Text on light buttons and badges is dark, so it stays readable in Stremio's pop-ups, and new promo pop-ups match the MyStremio look
- **Android TV** — When the saved link of a title in Continue watching no longer works, the app looks for a new stream and resumes where you left off
- **Android TV** — AutoSkip still works after you jump to just before an intro
- **Android TV** — Skip markers no longer run past the end of the seek bar
- **Android TV** — TV boxes with 32-bit Android 10 or newer (such as the onn 4K Pro) play video in a new way, which should help when the picture freezes

## 1.3.9
- **Phone** — Scrolling and touch react faster: the page no longer holds up every swipe
- **Phone** — The Downloads page uses less battery: it only checks progress while a download is running
- **Android TV** — After skipping, the Skip button no longer comes back while the jump is still loading
- **Android TV** — Moving between posters on the board is smoother
- **Security** — Trailers and other embedded pages can no longer reach the app's own functions

## 1.3.8
- **Android TV** — The Skip button now sits above the left end of the bar and shows its countdown as a fill: it fills up until AutoSkip jumps, and drains until the button hides
- **Android TV** — The Skip button stays on screen for a few seconds, then only shows together with the controls
- **Android TV** — After skipping, the Skip button no longer comes back for the part you just skipped
- **Android TV** — Skip Intro has a new option "Skip credits to episode end"
- **Android TV** — An arrow next to the episode name in the stream list leads back to the season's episodes; Back leaves the title straight away
- **Android TV** — Watching several episodes in a row no longer piles up Back steps: Back leads out of the series at once
- **Android TV** — In an episode list, Right jumps to the last episode, and on the last one back to the first
- **Android TV** — The board scrolls more smoothly: posters, logos and backdrops load at the size they are shown

## 1.3.7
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

## 1.3.6
- **Skip Intro** — Chapters in the video file named like an opening, ending, recap or preview give the skip button its times when no skip service knows them, on phones and Android TV; switch it off in the Skip Intro settings
- **Skip Intro** — A Submit button next to Skip sends such chapter times to TheIntroDB or IntroDB in one press
- **Plugins** — New Hide Poster Titles plugin: only the posters show, without the names under them; its settings pick the pages (Board, Discover, Library, Search)
- **Android TV** — The interface no longer shrinks when the on-screen keyboard opens
- **Android TV** — Moving around with the remote is quicker, also on pages with many posters
- **Android TV** — Stream names that are too long stay on one line and slowly scroll when you highlight them
- **Android TV** — Seasons with very many episodes open faster and show their episodes in ranges of 50; Up on the first episode jumps to the last
- **Android TV** — The player bar always has the Next episode button for series, and shows the right season and episode for anime
- **Android TV** — Chapters of the video file are marked on the timeline

## 1.3.5
- **Updates** — The app updates itself: when a new version is out, a banner offers it on start, and Settings > Help has Update now; Android asks once to confirm the install
- **Languages** — MyStremio's own texts on phones and Android TV now follow Stremio's interface language, in all 50 languages Stremio offers
- **Android TV** — The TV interface can be switched to another language in Settings > Interface, like on webOS
- **Android TV** — Paused, the controls now hide completely after a minute instead of dimming; any key brings them back
- **Design** — Softer fades on artwork and the player title bar, with no visible edge where the shade ends

## 1.3.4
- **Continue Watching** — Tapping the X on a title removes it instead of opening the title
- **Player** — The picture no longer stays black after turning the screen off or leaving picture-in-picture
- **Player** — Next Episode is a floating panel at the bottom right with round buttons, like on Windows
- **Player** — The speed menu shows its values as round buttons, and all menu titles line up
- **Tab bar** — Icons of the tabs you are not on show at full size again
- **Player** — Subtitles are larger and easier to read, with proper spaces between words

## 1.3.3
- **Discover** — Tapping a title opens its page again
- **Settings** — All lists open again
- **Player** — The controls stay centred on phones with a camera hole
- **Player** — The download button is gone. To download, hold a stream on the title page and pick Download
- **Player** — Your audio and subtitle language carries over to the next episode
- **Discover filters** — The sheet is readable again and no longer hidden by the tab bar
- **UI** — Smaller layout fixes in the addon manager, the details page and the Add addon dialog

## 1.3.2
- MyStremio for Android now lives in the main MyStremio repository
- One app for phone, tablet and Android TV: the MyStremio interface on phones, the TV interface on Android TV
- Same plugins, themes, ratings and Skip Intro as on Windows, played with mpv
- Downloads for watching without internet, with a Downloads page grouped by title
- Android TV: Continue watching on the launcher, frame rate matching and quick play with the Play key
- Enhanced Covers: Continue Watching cards are the size of a poster turned on its side
- Long press on a poster shows its details again, the Details / Dismiss menu is gone
- Enhanced Titlebar is off by default on new installs, turn it on under Settings → MyStremio → Plugins
- Includes the 3.0.1 StreamUI changes: grouping options and "Merge Debrid Search addons"
- Installs over earlier versions, sign-in and settings are kept
