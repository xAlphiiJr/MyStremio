# Changelog: MyStremio for webOS

[Overview](README.md) · [Install](INSTALL.md) · [All downloads](https://github.com/xAlphiiJr/MyStremio/releases)

## 1.3.2
- **Subtitles** — Fixed lines that appeared twice on top of each other with some subtitles
- **Subtitles** — Subtitles stay where you put them: the player controls and *Player Info* now lie over them instead of pushing them up, so you can judge the position while you set it

## 1.3.1
- **Player** — New sound profiles: *Night*, *Clear voices*, *Steady volume* and ready-made equalizer settings. Choose your default in Settings > Player, or switch in the audio menu while you watch. Works with Dolby Digital sound in MKV files on webOS 24 and newer
- **Plugins** — New plugin *Player Info*, on by default: shows the title and the picture, sound and subtitle details while paused
- **Player** — The controls now disappear after 6 seconds instead of 8
- **Player** — When a film plays without sound because the TV does not support its format, for example DTS, newer TVs now say so too

## 1.3.0
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon
- **Subtitles** — Fixed subtitles from addons sometimes missing from the list

## 1.2.9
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

## 1.2.8
- **Player** — When the saved link of a title in Continue watching no longer works, the app looks for a new stream and resumes where you left off
- **Skip Intro** — SkipDB is a new source for skip times. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Skip Intro** — AutoSkip still works after you jump to just before an intro
- **Player** — Skip markers no longer run past the end of the seek bar

## 1.2.7
- **Player** — After skipping, the Skip button no longer comes back while the jump is still loading
- **UI** — Moving between posters on the board is smoother

## 1.2.6
- **Player** — The Skip button now sits above the left end of the bar and shows its countdown as a fill: it fills up until AutoSkip jumps, and drains until the button hides
- **Player** — The Skip button stays on screen for a few seconds, then only shows together with the controls
- **Player** — After skipping, the Skip button no longer comes back for the part you just skipped
- **Player** — Subtitles inside the video file (text and picture subtitles) appear on time on slow connections, without missing lines
- **Plugins** — Skip Intro has a new option "Skip credits to episode end"
- **UI** — An arrow next to the episode name in the stream list leads back to the season's episodes; Back leaves the title straight away
- **UI** — Watching several episodes in a row no longer piles up Back steps: Back leads out of the series at once
- **UI** — In an episode list, Right jumps to the last episode, and on the last one back to the first
- **UI** — The board scrolls more smoothly: posters, logos and backdrops load at the size they are shown

## 1.2.5
- **Player** — While a video loads, the title's backdrop shows with its logo pulsing in the middle
- **Player** — The slow connection hint is shorter, with a warning sign: "Buffering..." with counting dots and your speed next to the speed the video needs
- **UI** — Streams whose audio this TV cannot play get an orange tag in the stream list, so you can skip streams that would play without sound

## 1.2.4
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

## 1.2.3
- **Languages** — The whole TV interface now follows Stremio's interface language, in all 50 languages Stremio offers
- **Settings** — Settings > Interface has a language picker; the choice is saved to your account like on the other apps
- **Languages** — Types, catalogs, genres and filters use Stremio's own translations; language names always show in their own language
- **Player** — Paused, the controls now hide completely after a minute instead of dimming; any key brings them back
- **Design** — Softer fades on poster cards and the player title bar, with no visible edge where the shade ends

## 1.2.2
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

## 1.2.1
- **Player** — Widescreen films and series sit in the middle of the screen again, with even black bars above and below
- **Player** — Subtitles sit at the bottom edge of the picture again
- **Navigation** — Pressing up from a page lands on that page's tab in the top bar
- **Title page** — Descriptions no longer start with a stray space
- **UI** — Menus, dialogs and messages share the player's glass look and round buttons
- **Search** — A single search field as on Windows instead of the on-screen keyboard; the TV's keyboard and the phone still type into it

## 1.2.0
- **Title page** — The remote moves through the episode list smoothly and no longer jumps into the cast row
- **Title page** — Like and Love are back
- **Navigation** — Rows remember where you were when you come back to them
- **Player** — Your audio and subtitle language carries over to the next episode
- **Player** — Subtitles no longer show stray tags like {\an8}
- **Player** — Holding left or right seeks faster the longer you hold
- **Discover and Library** — Large posters fill the whole width
- **UI** — Library, Watched, Like and Love look like in the desktop app

## 1.1.9
- Subtitles inside the video file now work on the TV, no PC or streaming server needed
- Size, position and brightness of the subtitles change with left/right in the player's subtitle menu
- Subtitles can be made smaller (50 %)
- Background for subtitles from the file works

## 1.1.8
- MyStremio for LG webOS now lives in the main MyStremio repository
- Interface made for the TV and the remote, in the MyStremio 3.0 look
- Spotlight hero, Meta Hover Panel and Watch Now with loading screen
- Plays 4K, HDR10, Dolby Vision and Dolby Atmos through the TV's own player, quick play prefers streams with audio the TV can play
- Skip Intro with autoskip, ratings, Enhanced Covers and per-series audio and subtitle memory
- Profiles with PIN, screensaver and Stremio login with sync
