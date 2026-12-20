# Releases

One repo, three apps, each with its own version and its own tag prefix:

| App | Version lives in | Tag | Assets |
|---|---|---|---|
| Windows | `version` in `windows/stremio-shell/stremio-shell-ng-main/Cargo.toml` | `v{version}` | `MyStremioSetup-v{version}_x64.exe`, `MyStremioSetup-v{version}_x64.exe.minisig` |
| Android | `mystremioVersion` in `android/gradle.properties` | `android-v{version}` | the APKs from `android/build-apk.bat` |
| webOS | `version` in `webos/appinfo.json` | `webos-v{version}` | `MyStremio-webOS-v{version}.ipk` from `npm run package` in `webos/` |

Release notes live per app: `windows/release/notes/`, `android/release/notes/`, `webos/release/notes/`. Notes covering several apps (like the Reddit launch post) stay in `windows/release/notes/`.

Only **Windows** releases are marked **"Set as the latest release"** on GitHub. Untick it for Android and webOS releases, so the README's "latest release" link and badge keep pointing at Windows.

Installer binaries (`.exe`, `.zip`, `.apk`, `.ipk`) are gitignored and must not be committed.

## Windows release checklist

1. Bump `version` in `windows/stremio-shell/stremio-shell-ng-main/Cargo.toml`
2. Run `windows/stremio-shell/stremio-shell-ng-main/package-release.ps1` (builds, then signs the installer with the release key)
3. Create a GitHub Release with tag `v{version}` (example: `v3.0.2`), marked as latest
4. Attach `MyStremioSetup-v{version}_x64.exe` and `MyStremioSetup-v{version}_x64.exe.minisig` from `windows/release/`

The `v{version}` tag marked as latest also keeps MyStremio 3.0.0 and older updating: they only read the *latest* release and only understand `v…` tags.

## In-app updater (Windows)

The app reads `https://api.github.com/repos/xAlphiiJr/MyStremio/releases` and takes the highest version among the published `v…` tags (`windows-v…` tags would count too) (pre-releases only with the release-candidate option). Android and webOS releases are skipped.

For automatic updates to work:

1. The tag's version must be **higher** than the installed version (semver, e.g. `3.0.1` → `3.0.2`).
2. Both assets must be attached to that release (installer and `.minisig`).
3. Names must match: `MyStremioSetup-v3.0.2_x64.exe` and `MyStremioSetup-v3.0.2_x64.exe.minisig`.

The download is checked against the SHA-256 digest GitHub computes for every uploaded asset (a `SHA256SUMS.txt` asset still wins if one is attached, as on older releases).

### Release signing key

Since 3.0.7 the updater installs only installers with a valid minisign (Ed25519) signature from the release key; the public key is `RELEASE_PUBLIC_KEY` in `src/stremio_app/updater.rs`. A missing or wrong `.minisig` shows the update error and installs nothing, so a hijacked GitHub account alone can't push an installer to users. Older apps (3.0.6 and below) only check the SHA-256 digest.

- Private key: `%USERPROFILE%\.mystremio\minisign.key` (or the path in `MYSTREMIO_MINISIGN_KEY`). It never goes into the repo. `package-release.ps1` stops if it is missing and signs with `scripts/sign-release.mjs` (Node).
- Keep an offline backup. If the key is lost, installed apps can't auto-update to builds signed with a new key; users would have to install one build by hand.

Android has no in-app updater: Settings › Help › Update opens the `android-v…` releases. webOS apps are installed with `ares-install` or the Homebrew Channel.
