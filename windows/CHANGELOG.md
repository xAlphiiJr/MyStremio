# Changelog: MyStremio for Windows

[Overview](README.md) · [Install](INSTALL.md) · [All downloads](https://github.com/xAlphiiJr/MyStremio/releases)

## 3.1.3
- **Subtitles** — Fixed lines that appeared twice on top of each other with some subtitles
- **Subtitles** — Subtitles stay where you put them: the player controls and *Player Info* now lie over them instead of pushing them up, so you can judge the position while you set it
- **Subtitles** — Size, position and background color are now applied reliably. Size and position changed in the player are kept for all videos
- **Plugins** — The gear now opens a plugin's settings in a panel beside the list, sorted into groups

## 3.1.2
- **Downloads** — New: save films and episodes to watch without internet. Right-click a stream on its title page and pick *Download*; the arrow at the top right opens your downloads
- **Player** — New sound profiles: *Night*, *Clear voices*, *Steady volume* and an equalizer with five sliders. Choose your default in Settings > Player, or switch in the audio menu while you watch
- **Player** — New sound profile *Direct*: sends the sound untouched to your receiver
- **Plugins** — New plugin *Player Info*, on by default: shows the title and the picture, sound and subtitle details while paused
- **Player** — Fixed silent playback when audio passthrough is on but your device can't play the format
- **Plugins** — Switching off *Intro Skip* or *Picture Settings* now takes effect at once, without a restart
- **Board** — Posters keep their size when you resize the window
- **Library** — Collections now show all their titles, also in a library with more than 100
- **Addons** — Uninstalling an addon no longer syncs your other unsaved changes, and the type filter works in the addon manager
- **Updates** — *Update* now always installs the newest version, and old installers are deleted
- **Streams** — Switching off one addon no longer hides the results of other addons with a similar name or on the same server
- **Interface** — The right-click menu of streams and episodes is readable again
- **Settings** — The search in Settings no longer suggests films
- **Title page** — *Available on* no longer shows names like “Rakuten TV Rent,”
- **Streams** — The merged *Debrid Search* folder now closes all its results at once
- **App** — The dark start screen now shows reliably, and no old files are used after an update

## 3.1.1
- **Board** — With the Spotlight switched off, the first heading is no longer hidden behind the navigation
- **Board** — The Spotlight is now on by default for new installations. If you already use MyStremio, your setting stays as it is

## 3.1.0
- **Subtitles** — Automatic subtitles now strictly follow your own type order for each audio language, whether they come from the video or an addon

## 3.0.9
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

## 3.0.8
- **Skip Intro** — SkipDB is a new source for skip times. It fills in what the other services don't know and can be switched off in the plugin settings
- **Skip Intro** — The countdown on the Skip button waits while the video is buffering or paused
- **Skip Intro** — Skip times are looked up fresh every time, so corrected times show up right away
- **UI** — Text on light buttons and badges is dark, so it stays readable in Stremio's pop-ups
- **UI** — Stremio's new promo pop-ups match the MyStremio look

## 3.0.7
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

## 3.0.6
- **Player** — The loading screen shows the backdrop and logo of the title you start, no longer those of a title you pointed at before
- **Player** — While buffering, the player says when your connection is slower than the video needs: "Buffering..." with counting dots and your speed next to the speed the video needs
- **UI** — Stremio's news popups (such as addon offers) match the MyStremio look, and their button is readable again
- **UI** — Pointing at or clicking the update banner no longer opens the info panel of the poster under it

## 3.0.5
- **Skip Intro** — Chapters in the video file named like an opening, ending, recap or preview give the skip button its times when no skip service knows them; switch it off with Chapters in the plugin settings
- **Skip Intro** — A Submit button next to Skip sends such chapter times to TheIntroDB or IntroDB in one click
- **Plugins** — New Hide Poster Titles plugin: only the posters show, without the names under them; its settings pick the pages (Board, Discover, Library, Search)

## 3.0.4
- **Languages** — MyStremio's own menus, settings pages, plugins and messages now follow Stremio's interface language, in all 50 languages Stremio offers
- **Navigation** — After switching the interface language, the tab labels in the glass navigation bar change right away
- **Liquid Glass** — The update banner keeps its glass look again with the Liquid Glass theme
- **Liquid Glass** — Softer fades on the Spotlight backdrop, with no visible edge where the shade ends

## 3.0.3
- **Player** — The Next Episode panel shares the glass look and round buttons of the other player panels, also without a theme
- **Updates** — Updating from the update banner or Settings no longer closes the app without starting the installer
- **Installer** — The optional Defender exclusion now opens Windows Security with a short guide, so Defender no longer flags the installer

## 3.0.2
- **Player** — Your audio and subtitle language carries over to the next episode again

## 3.0.1
- **StreamUI** — The stream grouping options are back: turn off the collapsible sections for torrent/debrid or Usenet addons to show their streams without a folder
- **StreamUI** — NEW option "Merge Debrid Search addons" puts Intelligent Debrid Search, Debrid Search and StremThru Store (Store | RD/TB/…) into one section with a combined stream count
- **Ratings** — Going back from an episode to the series no longer shows the IMDb button twice or leaves the episode ratings on screen
- The home hero and the screensaver now say whether a title is a movie or a series, like the TV app
- Fixed the Sleep Timer panel growing over the seek bar when switching to Countdown or Clock
- Fixed the Meta Hover Panel showing "No metadata" when Cinemeta is the metadata source
- Enhanced Titlebar is off by default on new installs
- Updater is ready for the Android and webOS releases that now live in this repository

## 3.0.0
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

## 2.5.5
- **Settings** — Settings → General now has "MyStremio on GitHub" and "Update now", which updates immediately without the update pop-up
- **Screensaver** — NEW plugin that shows a slideshow of the hero titles after an adjustable idle time, also in the paused player
- **Watch now** — The loading screen is now its own fullscreen screen
- **Seek Preview** — No more stale frame from the previous stream, and faster previews thanks to a longer-lived preview player, non-blocking seeks and a bigger frame cache
- **UI** — Smoother start: the splash screen stays until all plugins are loaded and the board fades in smoothly
- **Fullscreen** — No more Windows 7 style frame or white bar

## 2.5.4
- **Installer** — Added option to exclude mystremio-shell.exe from MS Defender to avoid MyStremio getting quarantined
- **UI** — Page/-state changes reduced visual artifacts
- **UI** — Fixed loading screen icon overlap
- **Player** — Optimized player loading and stream buffering in combination with the new seek preview plugin
