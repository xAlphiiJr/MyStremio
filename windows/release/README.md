# Releases

One repo, three apps, each with its own version and its own tag prefix:

| App | Version lives in | Tag | Assets |
|---|---|---|---|
| Windows | `version` in `windows/stremio-shell/stremio-shell-ng-main/Cargo.toml` | `windows-v{version}` | `MyStremioSetup-v{version}_x64.exe`, `SHA256SUMS.txt` |
| Android | `mystremioVersion` in `android/gradle.properties` | `android-v{version}` | the APKs from `android/build-apk.bat` |
| webOS | `version` in `webos/appinfo.json` | `webos-v{version}` | `MyStremio-webOS-v{version}.ipk` from `npm run package` in `webos/` |

Release notes live per app: `windows/release/notes/`, `android/release/notes/`, `webos/release/notes/`. Notes covering several apps (like the Reddit launch post) stay in `windows/release/notes/`.

Only **Windows** releases are marked **"Set as the latest release"** on GitHub. Untick it for Android and webOS releases, so the README's "latest release" link and badge keep pointing at Windows.

Installer binaries (`.exe`, `.zip`, `.apk`, `.ipk`) are gitignored and must not be committed. `SHA256SUMS.txt` in the repo is only a convenience copy for developers: the **in-app updater reads it from the GitHub Release assets**, not from the source tree.

## Windows release checklist

1. Bump `version` in `windows/stremio-shell/stremio-shell-ng-main/Cargo.toml`
2. Run `windows/stremio-shell/stremio-shell-ng-main/package-release.ps1`
3. Create a GitHub Release with tag `windows-v{version}` (example: `windows-v3.0.2`), marked as latest
4. Attach `MyStremioSetup-v{version}_x64.exe` and `SHA256SUMS.txt` from `windows/release/`

### Transition from 3.0.0 (one time)

MyStremio 3.0.0 and older ask GitHub for the *latest* release and only understand tags like `v3.0.1`. So **Windows 3.0.1 is released under the old tag `v3.0.1`**, marked as latest. 3.0.1 and later read all releases and take the newest `windows-v…` tag (old `v…` tags still count), so from 3.0.2 on every Windows release uses `windows-v{version}`.

## In-app updater (Windows)

The app reads `https://api.github.com/repos/xAlphiiJr/MyStremio/releases` and takes the highest version among the published `windows-v…` and `v…` tags (pre-releases only with the release-candidate option). Android and webOS releases are skipped.

For automatic updates to work:

1. The tag's version must be **higher** than the installed version (semver, e.g. `3.0.1` → `3.0.2`).
2. Both assets must be attached to that release (installer + `SHA256SUMS.txt`).
3. Names must match: `MyStremioSetup-v3.0.2_x64.exe` and a `SHA256SUMS.txt` line for that exact filename.

Android has no in-app updater: Settings › Help › Update opens the `android-v…` releases. webOS apps are installed with `ares-install` or the Homebrew Channel.
