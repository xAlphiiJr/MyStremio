# Upstream stremio-web bundle

Checked-in `webui/` is the **patched MyStremio output**, not a stock Stremio build.

Upstream: stremio-web 5.2.0, commit `39897a627acbcb6226c453e600af2766256f3316` (pinned in `patches/stremio-web/UPSTREAM_REF`).

To rebuild from a clean input:

1. Run `scripts/fetch-stremio-web.ps1` (clones https://github.com/Stremio/stremio-web into repo-root `.tmp/stremio-web`).
2. Run `scripts/build-webui.ps1`. It checks out the pinned commit, copies `patches/stremio-web/overlay/` and applies `patches/stremio-web/*.patch`, swaps in the patched core wasm from `patches/stremio-core-web/`, builds, copies the build over `webui/` (keeping this file) and applies every entry in `scripts/patches.json`.

The webpack content-hash folder under `webui/` is discovered at patch time from `index.html` / `scripts/main.js`. Do not hardcode it.

`mystremio-preboot.js` is generated from `assets/custom_preboot.js` during `cargo build` and `build-webui.ps1`. Do not edit it by hand.
