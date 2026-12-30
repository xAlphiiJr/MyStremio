# Install MyStremio on Windows

[Overview](README.md) · [Changelog](CHANGELOG.md)

You need Windows 10 or 11 (64-bit) and an internet connection.

## Install

1. Download `MyStremioSetup-v<version>_x64.exe` from the [latest release](https://github.com/xAlphiiJr/MyStremio/releases/latest). The `.minisig` file next to it is only for the updater.
2. Run it. It also installs the WebView2 runtime if it is missing, and can link `.torrent` files to MyStremio.
3. Start MyStremio and log in with your Stremio account. On the first start it downloads Stremio's streaming server.

For ratings, cast photos and submitting skip times, add your free API keys under **Settings → MyStremio → Plugins**.

## Update

MyStremio offers new versions on start. **Settings → Help → Update now** installs one right away. Your settings stay.

## Uninstall

Use **Windows Settings → Apps**. The uninstaller asks whether to remove your data too, downloads included. Export your library collections first (**Settings → MyStremio → Extras**), they are only stored on this PC.

| What | Where |
|---|---|
| App | `%LOCALAPPDATA%\Programs\MyStremio\` |
| Settings, plugins and downloads | `%APPDATA%\MyStremio\` |

## Problems

| Problem | Fix |
|---|---|
| Microsoft Defender quarantines `mystremio-shell.exe` | A known false alarm, because the app is not signed with a paid certificate. Tick *Show how to add a Windows Defender exclusion* during setup and follow the guide. |
| Ratings or cast photos are missing | Add the TMDB and MDBList keys under **Settings → MyStremio → Plugins**. |
