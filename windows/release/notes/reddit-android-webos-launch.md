# Reddit post: MyStremio on Android and LG webOS

Subreddit: r/StremioMods · Post type: Images & Video (gallery)

How to paste: copy each grey block with its copy button. In the Reddit editor switch to **Markdown** mode first (the "Markdown" toggle / "Switch to Markdown Editor"), then paste the text blocks one after another, each separated by an empty line. If the gallery post won't take this much text, post the text as the first comment instead.

---

## 1. Title

```text
MyStremio is now on Android, Android TV and LG webOS (plus Windows 3.0.1): one customized Stremio, on your PC, your phone and your TV
```

---

## 2. Images (upload in this order, paste the caption into each image)

Image 1: `docs/media/mystremio-platforms.jpg`
```text
One MyStremio on Windows, Android and LG webOS
```

Image 2: `docs/media/webos-board.jpg`
```text
LG webOS: the Spotlight hero on the TV, made for the remote
```

Image 3: `docs/media/android-board.jpg`
```text
Android: the same board on a phone, with downloads in the top bar
```

Image 4: `docs/media/windows-board.jpg`
```text
Windows 3.0.1: the desktop app it all started with
```

Image 5: `docs/media/webos-rows.jpg`
```text
webOS: Meta Hover Panel with logo, ratings, plot and cast once the focus rests
```

Image 6: `docs/media/android-details.jpg`
```text
Android: title page with ratings and streams grouped per addon
```

Image 7: `docs/media/windows-hover-panel.jpg`
```text
Windows: Meta Hover Panel on the board with every rating at a glance
```

Image 8: `docs/media/windows-quick-settings.png`
```text
Quick Settings: languages and quality once, Watch Now does the rest
```

Image 9: `docs/media/windows-content.png`
```text
Content page: reorder and hide catalogs and stream addons
```

---

## 3. Text (paste the blocks in this order)

### Intro

```markdown
Hey everyone!

For a while now, MyStremio has been a Windows app. Today that changes: **MyStremio is now available on Android (phones, tablets and Android TV) and on LG TVs running webOS.** Same idea, same features where the hardware allows it, one repo, and you just log in with your normal Stremio account.

If you've never heard of it, here's the short version.
```

### What is MyStremio?

```markdown
## What is MyStremio?

MyStremio is a community-built Stremio client. Stremio is a great engine (your account, addons, library and watch progress everywhere), and MyStremio keeps all of that and puts a more personal app on top of it. Since 3.0 it is built from the **Stremio Web 5.2.0 source code** with my changes applied, so nothing you already have gets lost and new Stremio features come in much faster.

What it adds on every platform:

- **Watch Now:** set your languages, resolution and quality once, and one click (or the Play key on your remote) starts the stream that fits. If it has to take something else, it tells you what.
- **Skip Intro:** intros, recaps, credits and previews are skipped automatically using TheIntroDB, IntroDB and AniSkip. You can submit your own timestamps too.
- **Stream groups:** streams arrive sorted into one collapsible group per addon, so long stream lists stay readable. NEW in 3.0.1: "Merge Debrid Search addons" puts Intelligent Debrid Search, Debrid Search and StremThru Store into one section.
- **Spotlight hero and Meta Hover Panel:** a big hero banner from up to 3 catalogs of your choice, and logo, ratings, plot and cast as soon as you rest on a poster.
- **Ratings everywhere:** IMDb, Rotten Tomatoes, TMDb, Metacritic, Trakt and more, plus cast photos and after-credits info.
- **Content page:** reorder and hide catalogs and stream addons for Board, Discover, Search and Streams.
- **Profiles:** everyone in the house gets their own profile from your Stremio account, with an optional PIN.
- **Screensaver:** a slideshow of your Spotlight titles after an idle time you choose.
```

### Android 1.3.2

```markdown
## NEW: MyStremio for Android 1.3.2

One APK, two interfaces. On a phone or tablet you get the full MyStremio interface with plugins and themes, on Android TV you get the TV interface built for the remote.

- Plays with **mpv**, same plugins, themes, ratings and Skip Intro as on Windows
- **Downloads for offline watching:** long press a stream and pick Download. It keeps going with the app closed, and a Downloads page groups everything by title (series open into seasons and episodes). Without internet the app takes you straight there.
- Phone gestures: swipe for brightness and volume, double tap to seek, picture-in-picture when you leave the app
- **Android TV:** your Continue Watching shows up on the launcher, frame rate matching (no more 24 fps stutter on 60 Hz), Play key on a poster starts quick play
- Pauses for calls, when headphones are unplugged, and answers headset and car buttons
- Not sure which APK? Take `universal`. Most phones and TVs also run the smaller `arm64-v8a`, older 32-bit TV boxes need `armeabi-v7a`.
```

### webOS 1.1.8

```markdown
## NEW: MyStremio for LG webOS 1.1.8

This is not the desktop app in a TV window. The interface is written from scratch for the TV and the remote, in the MyStremio 3.0 look.

- Plays **4K, HDR10, Dolby Vision and Dolby Atmos** through the TV's own hardware player (the same player the official apps use)
- The app asks your TV which audio formats it can actually decode, so quick play prefers streams that won't play silently. Every stream shows its tags: 4K, DV, HDR10+, Atmos, DD+, DTS, TrueHD.
- Spotlight hero, Meta Hover Panel, Watch Now with its own loading screen
- Skip Intro with autoskip, ratings, Enhanced Covers, and your audio and subtitle choice remembered per series through your Stremio account
- Profiles with PIN, a burn-in friendly screensaver for OLEDs, and login with your phone via link.stremio.com
- Install with the Homebrew Channel or `ares-install MyStremio-webOS-v1.1.8.ipk` (developer mode)
```

### Windows 3.0.1

```markdown
## Windows 3.0.1

The Windows app got a small update alongside:

- StreamUI grouping options are back: torrent/debrid and Usenet streams can be shown without a folder
- NEW "Merge Debrid Search addons" option with a combined stream count
- Hero and screensaver now say whether a title is a movie or a series
- Fixed the IMDb button showing twice, the Sleep Timer panel growing over the seek bar, and "No metadata" in the hover panel with Cinemeta
- The updater is ready for the new Android and webOS releases
```

### Good to know

```markdown
## Good to know

- **Torrents on TVs:** a TV app can't run a Stremio streaming server, so on webOS and Android TV torrent streams need the address of a PC running MyStremio (Settings → Streaming server). Debrid and Usenet streams work right away.
- Each platform README lists exactly what it has and what it leaves out (no Anime4K on TVs, no Discord on Android, and so on). I'd rather be upfront than have you find out after installing.
- Android and webOS are brand new, so I'd really love your feedback, especially from LG owners with Dolby Vision and Atmos setups and from Android TV boxes I don't have.
```

### Links and closing

```markdown
## Links

- GitHub (all platforms): https://github.com/xAlphiiJr/MyStremio
- Windows 3.0.1: https://github.com/xAlphiiJr/MyStremio/releases/latest
- Android 1.3.2: https://github.com/xAlphiiJr/MyStremio/releases/tag/android-v1.3.2
- webOS 1.1.8: https://github.com/xAlphiiJr/MyStremio/releases/tag/webos-v1.1.8

MyStremio started as a fun personal project, is built with the help of AI and keeps growing step by step, a lot of it thanks to your suggestions in the last posts. If you find a bug or have an idea, open an issue or drop a comment here. And if you'd like to support the work, a small tip on [Ko-fi](https://ko-fi.com/xalphiijr) is very much appreciated! <3

*MyStremio is an independent community project and is not affiliated with official Stremio. Huge thanks to Stremio, REVENGE977 (stremio-enhanced), Fxy6969 (Glass Theme), allecsc (Stremio-Kai), bloc97 (Anime4K), TheIntroDB and IntroDB.*
```
