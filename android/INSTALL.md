# Install MyStremio on Android

[Overview](README.md) · [Changelog](CHANGELOG.md)

You need a phone, tablet or TV with Android 8 or newer.

## Install

1. Open the newest [`android-v…` release](https://github.com/xAlphiiJr/MyStremio/releases?q=android-v&expanded=true) and download the APK for your device:

   | File ends with | For |
   |---|---|
   | `arm64-v8a.apk` | Phones, tablets and current TVs |
   | `armeabi-v7a.apk` | Older TV boxes |
   | `universal.apk` | If you are not sure, works on both |
   | `x86_64.apk` | Emulators only |

2. Open the file. Android asks once to allow installs from your browser or file manager.
3. Start MyStremio and log in with your Stremio account.

On a TV, open the APK with a file manager or a downloader app, or install it from a PC with `adb install`.

For ratings, cast photos and submitting skip times, add your free API keys under **Settings → MyStremio → Plugins**.

## Update

- **Phone and tablet:** MyStremio offers new versions on start and under **Settings → Help → Update now**. Android asks once to allow installs from MyStremio. Version 1.3.4 and older can't do this yet: install the new APK by hand once.
- **Android TV:** when a new version is out, **Update now** appears in the top bar. Android asks once to allow installs from MyStremio. Version 1.4.2 and older can't do this yet: install the new APK over the old one once.

Your settings stay.

## Uninstall

Uninstall it like any other app. Downloaded videos are deleted with it.

## Problems

| Problem | Fix |
|---|---|
| "App not installed" | The APK does not fit the device. Take the `universal` one. |
| Films stutter slightly on a TV | Set *Match content frame rate* to *Always* in the TV's settings. |
| A TV says "Android System WebView" is too old | Update *Android System WebView* in the Play Store. |
| Torrents don't play | They need Android 9 or newer. |
