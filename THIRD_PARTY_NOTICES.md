# Third-Party Notices

MyStremio's own code is licensed under GPL-2.0-or-later. The Windows shell is based on stremio-shell-ng and is licensed as a whole under GPL-3.0. The patched Stremio web UI stays under GPL-2.0; it is a separate part that runs in the web view and exchanges messages with the shell. The licence texts are in [LICENSE](LICENSE) (GPL version 2; `LICENSE.txt` in the Windows installation) and [LICENSE-GPL-3.0](LICENSE-GPL-3.0) (GPL version 3; `LICENSE-GPL-3.0.txt` in the Windows installation).

MyStremio ships or uses the third-party components below; each stays under its own licence. Components marked "separate program" run as their own process or are loaded as separate files; they are aggregated with MyStremio, not linked into it.

"Stremio" and the Stremio logo are trademarks of Smart Code OOD. MyStremio is not affiliated with Stremio.

## Stremio components

| Component | Where | Licence | Copyright | Link |
|---|---|---|---|---|
| stremio-web 5.2.0 (patched) | `windows/shell/patches/stremio-web/` and the web UI built with it (all three apps) | GPL-2.0 | © 2017-2026 Smart Code OOD | https://github.com/Stremio/stremio-web |
| stremio-core / stremio-core-web (patched) | `windows/shell/patches/stremio-core-web/`, built wasm (all three apps) | MIT | © 2019 SmartCode OOD | https://github.com/Stremio/stremio-core |
| stremio-video (bundled build, includes hls.js) | `webos/vendor/stremio-video.js` (also Android TV) | MIT (hls.js: Apache-2.0) | © Smart Code OOD; hls.js © video-dev | https://github.com/Stremio/stremio-video |
| stremio-shell-ng (base of the Windows shell, modified by MyStremio since 2026) | `windows/shell/` | GPL-3.0 | © 2021-2026 Smart Code OOD | https://github.com/Stremio/stremio-shell-ng |
| native-windows-gui (Stremio fork) | Rust dependency of the Windows shell | MIT | © 2019 Gabriel Dube | https://github.com/Stremio/native-windows-gui |
| Stremio streaming server `server.js` | Not distributed by MyStremio: the Windows app downloads it from Stremio (`dl.strem.io`) on first start, the webOS app when the first torrent is opened | Proprietary, separate program | © Smart Code OOD | https://www.stremio.com |
| stremio-runtime.exe (Node.js 18.12.1; includes OpenSSL 3, ICU, libuv, V8) | Windows installer | MIT (Node.js), Apache-2.0 (OpenSSL 3), Unicode-3.0 (ICU); separate program | © Node.js contributors | https://github.com/nodejs/node/blob/v18.12.1/LICENSE |

## Video playback

| Component | Where | Licence | Copyright | Source |
|---|---|---|---|---|
| libmpv (mpv-winbuild-cmake build, mpv commit f6c116491) | Windows installer `libmpv-2.dll` | GPL-2.0-or-later (GPL-3.0-or-later with its bundled FFmpeg) | © mpv developers | https://github.com/mpv-player/mpv, https://github.com/shinchiro/mpv-winbuild-cmake |
| FFmpeg 4.4.1-Jellyfin (`--enable-gpl --enable-version3`) | Windows installer `ffmpeg.exe`, `ffprobe.exe`, `av*.dll`, `postproc`, `sw*.dll`; separate program / dynamic libraries | GPL-3.0-or-later | © 2000-2021 the FFmpeg developers | https://github.com/jellyfin/jellyfin-ffmpeg (tag v4.4.1) |
| libmpv-android `dev.jdtech.mpv:libmpv:1.0.0` (libmpv, FFmpeg, libplacebo and others) | Android APK | GPL-3.0-or-later (binaries) | © mpv and FFmpeg developers, Ilya Zhuravlev, sfan5 | https://github.com/jarnedemeulemeester/libmpv-android |
| libtorrent4j `org.libtorrent4j:libtorrent4j:2.1.0-39` (libtorrent, Boost, OpenSSL) | Android APK | MIT; libtorrent: BSD-3-Clause; Boost: BSL-1.0; OpenSSL: Apache-2.0 | © Alden Torres; libtorrent © Arvid Norberg | https://github.com/aldenml/libtorrent4j |
| FFmpeg's AC-3 and E-AC-3 coders (commit 60a2818f76dcd1fee3155b1791304af104a0fc1b, LGPL build with Emscripten 4.0.21), the unchanged WebAssembly file of `@mediabunny/ac3` 1.66.8 | `webos/service/ac3.wasm`, a separate file that can be replaced (webOS app) | LGPL-2.1-or-later (FFmpeg, licence text in `webos/service/COPYING.LGPLv2.1`); MPL-2.0 (Mediabunny's bridge code) | © the FFmpeg developers; © Vanilagy and contributors | https://github.com/FFmpeg/FFmpeg, https://github.com/Vanilagy/mediabunny (`packages/ac3`: source, patch and build steps), https://www.npmjs.com/package/@mediabunny/ac3 |
| libmpv2 / libmpv2-sys crates | Rust dependency of the Windows shell | LGPL-2.1 | © libmpv2 authors | https://crates.io/crates/libmpv2 |
| Microsoft Visual C++ runtime (`vcruntime140*.dll`) | Windows installer | Microsoft Visual C++ Redistributable terms | © Microsoft Corporation | https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files |

## Rust crates and Android libraries

Almost all Rust crates (Windows shell and Android core `Cargo.lock`) are MIT, Apache-2.0 or MIT OR Apache-2.0. Others: encoding_rs (adds BSD-3-Clause), subtle (BSD-3-Clause), ring (Apache-2.0 AND ISC), rustls family (Apache-2.0 OR ISC OR MIT), rustls-webpki and untrusted (ISC), webpki-roots (CDLA-Permissive-2.0), ICU4X crates (Unicode-3.0), zlib-rs and nanorand (Zlib), ryu (Apache-2.0 OR BSL-1.0), whoami (Apache-2.0 OR BSL-1.0 OR MIT), minisign-verify (MIT).

Android: AndroidX core-ktx, activity-ktx and webkit, Kotlin standard library: Apache-2.0, © The Android Open Source Project / JetBrains s.r.o.

## Fonts, emoji, shaders

| Component | Where | Licence | Copyright | Link |
|---|---|---|---|---|
| Plus Jakarta Sans | web UI fonts (all platforms) | SIL OFL-1.1 | © 2020 The Plus Jakarta Sans Project Authors | https://github.com/tokotype/PlusJakartaSans |
| Roboto (static) | `android/app/src/main/assets/mpv/` | Apache-2.0 | © 2011 Google Inc. | https://github.com/googlefonts/roboto |
| Twemoji country flags | web UI fonts | CC-BY-4.0 (graphics) | © Twitter, Inc. and other contributors | https://github.com/mozilla/twemoji-colr |
| Anime4K GLSL shaders | `windows/shell/shaders/` (Windows, Android) | MIT | © 2019-2021 bloc97 | https://github.com/bloc97/Anime4K |

## Community plugins and theme

| Component | Where | Licence | Author | Link |
|---|---|---|---|---|
| Discord Rich Presence (based on Stremio Enhanced) | `windows/shell/assets/custom_discord_presence.js` | MIT | © 2026 REVENGE977 | https://github.com/REVENGE977/stremio-enhanced |
| Detail Slogan (based on Stremio-Kai) | `windows/assets-bundle/plugins/metadata/detail-slogan.plugin.js`; separate plugin file | GPL-3.0-or-later | allecsc, adapted by MyStremio | https://github.com/allecsc/Stremio-Kai |
| Liquid Glass theme (modified) | `windows/assets-bundle/themes/liquid-glass.theme.css` | No licence published upstream; used with credit | Fxy (Fxy6969) | https://github.com/Fxy6969/Stremio-Glass-Theme |
| Enhanced Title Bar, EnhancedCovers (modified) | `windows/assets-bundle/plugins/interface/` | No licence published upstream; used with credit | Fxy, MrBlu03 | https://github.com/Fxy6969/Stremio-Glass-Theme |
| SlashToSearch | `windows/assets-bundle/plugins/interface/SlashToSearch.plugin.js` | No licence published upstream; used with credit | REVENGE977 | https://github.com/REVENGE977/SlashToSearch |
| Data Enrichment (modified) | `windows/assets-bundle/plugins/metadata/data-enrichment.plugin.js` | Unknown; used with credit | MrBlu03 | |

## Online services

Used at runtime under their own terms: TMDB (this product uses the TMDB API but is not endorsed or certified by TMDB), IntroDB (data under ODbL: "Contains data from IntroDB (introdb.app), available under the ODbL"), SkipDB (data under ODbL: "Contains data from SkipDB (skipdb.tv), available under the ODbL"), TheIntroDB, AniSkip, MDBList, Trakt, Kitsu, Jikan.
