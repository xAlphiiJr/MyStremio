(function () {
  'use strict';

  /**
   * MyStremio Player Session — single authority for player load + MPV visibility.
   *
   * Stremio native layers (poster + pulsing logo) are used while loading.
   * When MPV is ready we punch a transparent viewport hole and hide those layers.
   * Does NOT block ShellVideo loaded/buffering signals.
   */

  if (window.__stremioCustomPlayerSession) return;
  window.__stremioCustomPlayerSession = true;

  const STYLE_ID = 'stremio-custom-player-session-style';
  const SESSION_CLASS = 'mystremio-player-session';
  const MPV_VISIBLE_CLASS = 'mystremio-mpv-visible';
  const PUNCHED_CLASS = 'mystremio-mpv-punched';
  const APP_LOADING_MASK_ID = 'stremio-custom-app-loading-mask';
  const APP_LOADING_STYLE_ID = 'stremio-custom-app-loading-style';
  const TOP_SEAM_FIX_STYLE_ID = 'stremio-custom-top-seam-fix-style';

  const Phase = { IDLE: 'idle', LOADING: 'loading', VIDEO: 'video' };

  const READY_TIME_SEC = 0.35;
  const MAX_LOAD_MS = 20000;
  const VIEWPORT_PUNCH_MS = [0, 120, 350];
  const VIEWPORT_MAINTAIN_MS = 5000;

  let phase = Phase.IDLE;
  let pendingSession = false;
  let maxTimer = null;
  let viewportTimers = [];
  let pollTimer = null;
  let lastViewportMaintainAt = 0;
  let brandObserver = null;
  let layerObserver = null;
  let layerPunchTimer = null;
  let shellBorderlessMsgId = 1;
  let shellBorderlessEnabled = false;

  let artwork = { background: null, logo: null, imdbId: null, id: null };
  let bufferingLogoFailed = false;

  /**
   * Ask the native shell to strip or restore window chrome (caption/frame).
   * Keeps window size; avoids MPV flashing framed borders during load.
   * @param {boolean} enabled
   * @param {boolean} [force] Re-send even if local flag matches (reconcile after maximize).
   */
  function setShellBorderless(enabled, force) {
    const next = Boolean(enabled);
    if (!force && next === shellBorderlessEnabled) return;
    shellBorderlessEnabled = next;
    try {
      if (!window.chrome?.webview?.postMessage) {
        shellBorderlessEnabled = !next;
        return;
      }
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellBorderlessMsgId++,
          args: ['win-set-borderless', { enabled: next }],
        })
      );
    } catch (_) {
      shellBorderlessEnabled = !next;
    }
  }

  function isPlayerRoute() {
    return /#\/player/.test(location.hash || '');
  }

  function shouldEnterPlayerSession() {
    if (!isPlayerRoute()) return false;
    if (typeof window.__stremioCustomIsColdStartPlayerBlocked === 'function') {
      return !window.__stremioCustomIsColdStartPlayerBlocked();
    }
    return true;
  }

  function extractImdbId(value) {
    if (!value || typeof value !== 'string') return null;
    const match = value.match(/tt\d{7,8}/i);
    return match ? match[0] : null;
  }

  function metahubFromId(id) {
    const imdbId = extractImdbId(id);
    if (!imdbId) return null;
    return {
      background: `https://images.metahub.space/background/large/${imdbId}/img`,
      logo: `https://images.metahub.space/logo/medium/${imdbId}/img`,
    };
  }

  function isUsableImageSrc(src) {
    return Boolean(src && typeof src === 'string' && !/^data:,?$/.test(src));
  }

  function isStremioDefaultLogo(src) {
    return Boolean(src && /stremio_symbol|\/logo\.png/i.test(src));
  }

  function fallbackLogoSrc() {
    try {
      return new URL('images/stremio_symbol.png', document.baseURI).href;
    } catch (_) {
      return 'images/stremio_symbol.png';
    }
  }

  /**
   * Buffering paints two imgs (progress fill + dimmed copy). If one falls back to
   * MyStremio while the other still shows the stream logo, both stack — keep one src.
   * @returns {{ src: string, lock: boolean }}
   */
  function pickBufferingLogoSrc(srcs, preferred, failed, fallback) {
    if (failed) return { src: fallback, lock: true };
    let sawFallback = false;
    let sawStream = false;
    for (const src of srcs) {
      if (!isUsableImageSrc(src)) continue;
      if (isStremioDefaultLogo(src)) sawFallback = true;
      else sawStream = true;
    }
    if (sawFallback && sawStream) return { src: fallback, lock: true };
    if (isUsableImageSrc(preferred) && !isStremioDefaultLogo(preferred)) {
      return { src: preferred, lock: false };
    }
    for (const src of srcs) {
      if (isUsableImageSrc(src) && !isStremioDefaultLogo(src)) {
        return { src: src, lock: false };
      }
    }
    return { src: fallback, lock: false };
  }

  function onBufferingLogoError() {
    bufferingLogoFailed = true;
    const root = playerRoot();
    if (root) syncBufferingLogos(root);
  }

  function syncBufferingLogos(root) {
    // shortcut: DOM src sync can fight React Image state; patch Buffering in main.js if flicker returns
    const imgs = root.querySelectorAll('[class*="buffering"] img[class*="logo"]');
    if (!imgs.length) return;

    const srcs = [];
    for (const img of imgs) srcs.push(img.getAttribute('src') || img.src || '');
    const picked = pickBufferingLogoSrc(
      srcs,
      currentArtwork()?.logo || null,
      bufferingLogoFailed,
      fallbackLogoSrc()
    );
    if (picked.lock) bufferingLogoFailed = true;
    const target = picked.src;

    for (const img of imgs) {
      if ((img.getAttribute('src') || '') !== target) img.setAttribute('src', target);
      if (img.dataset.mystremioBufLogo === '1') continue;
      img.dataset.mystremioBufLogo = '1';
      img.addEventListener('error', onBufferingLogoError);
    }
  }

  function enrichArtwork(background, logo, idHint) {
    const hub = metahubFromId(idHint || background || '');
    let bg = background || null;
    let lg = logo || null;
    if (hub) {
      bg = hub.background;
      if (!lg || isStremioDefaultLogo(lg)) lg = hub.logo;
    }
    if (!isUsableImageSrc(bg) && !isUsableImageSrc(lg)) return null;
    return {
      background: bg,
      logo: lg,
      imdbId: extractImdbId(idHint || '') || extractImdbId(bg || '') || null,
    };
  }

  /** The title id of the player route (`/player/:stream/:t?/:m?/:type?/:id?/:videoId?`). */
  function routeTitleId() {
    const parts = (location.hash || '').split('?')[0].split('/');
    if (parts[1] !== 'player' || !parts[6]) return null;
    try {
      return decodeURIComponent(parts[6]);
    } catch (_) {
      return parts[6];
    }
  }

  /**
   * Artwork for the title that is actually loading. Hints (Continue Watching hover/click,
   * quick play) can belong to another title; the route id wins, as in official Stremio.
   * Returns null when the native poster should stay as it is.
   */
  function currentArtwork() {
    const routeId = routeTitleId();
    if (!routeId) return artwork;
    const routeImdb = extractImdbId(routeId);
    if (routeImdb) {
      if (artwork.imdbId === routeImdb) return artwork;
      const hub = metahubFromId(routeImdb);
      return { background: hub.background, logo: hub.logo, imdbId: routeImdb };
    }
    return artwork.id === routeId ? artwork : null;
  }

  function resolveBackgroundUrl() {
    const art = currentArtwork();
    if (!art) return null;
    return metahubFromId(art.imdbId || art.background)?.background || art.background;
  }

  function injectSessionStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html.${SESSION_CLASS} [class*="player-container"],
      html.${SESSION_CLASS} [class*="player-container"] [class*="video-container"],
      html.${SESSION_CLASS} [class*="player-container"] [class*="rendering"],
      html.${SESSION_CLASS} [class*="player-container"] [class*="shell-video"] {
        outline: none !important;
        border-color: transparent !important;
      }
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] {
        background: transparent !important;
        background-color: transparent !important;
      }
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] [class*="video-container"],
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] [class*="rendering"],
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] [class*="shell-video"],
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] > [class*="layer-"]:not([class*="background"]):not([class*="buffering"]):not([class*="control"]):not([class*="nav-bar"]):not([class*="menu"]):not([class*="info"]):not([class*="side-drawer"]):not([class*="indicator"]) {
        background: transparent !important;
        background-color: transparent !important;
      }
      html.${SESSION_CLASS} [class*="player-container"] [class*="background-layer"],
      html.${SESSION_CLASS} [class*="player-container"] [class*="buffering-layer"] {
        pointer-events: none !important;
      }
      /* Once video is up, never show poster/logo again — FS resize briefly buffers and
         would flash the MyStremio icon through the punch hole. */
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] [class*="background-layer"],
      html.${SESSION_CLASS}.${MPV_VISIBLE_CLASS} [class*="player-container"] [class*="buffering-layer"],
      html.${SESSION_CLASS}.${PUNCHED_CLASS} [class*="player-container"] [class*="background-layer"],
      html.${SESSION_CLASS}.${PUNCHED_CLASS} [class*="player-container"] [class*="buffering-layer"] {
        display: none !important;
        visibility: hidden !important;
        pointer-events: none !important;
      }
      html.${SESSION_CLASS}:not(.${MPV_VISIBLE_CLASS}) [class*="player-container"] [class*="background-layer"] [class*="image"] {
        object-fit: cover !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function injectAppLoadingStyles() {
    if (document.getElementById(APP_LOADING_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = APP_LOADING_STYLE_ID;
    style.textContent = `
      #${APP_LOADING_MASK_ID} {
        position: fixed; inset: 0; z-index: 119;
        background: rgb(var(--ms-bg-rgb, 20, 20, 20)); opacity: 0; display: none;
        pointer-events: none; transition: opacity 120ms ease;
      }
      #${APP_LOADING_MASK_ID}.content-only { top: var(--horizontal-nav-bar-size, 5.5rem); }
      #${APP_LOADING_MASK_ID}.visible { display: block; opacity: 1; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureAppLoadingMask() {
    injectAppLoadingStyles();
    let mask = document.getElementById(APP_LOADING_MASK_ID);
    if (!mask) {
      mask = document.createElement('div');
      mask.id = APP_LOADING_MASK_ID;
      document.body.appendChild(mask);
    }
    return mask;
  }

  function ensureTopSeamFix() {
    if (document.getElementById(TOP_SEAM_FIX_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = TOP_SEAM_FIX_STYLE_ID;
    style.textContent = `
      html, body, #app,
      [class*="main-nav-bars-container"], [class*="nav-content-container"],
      #app nav[class*="horizontal-nav-bar"] {
        border-top: 0 !important; margin-top: 0 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  let appMaskTimer = null;
  function showAppLoadingMask(ms = 220, options = {}) {
    const mask = ensureAppLoadingMask();
    if (!mask) return;
    mask.classList.toggle('content-only', Boolean(options.contentOnly));
    mask.style.display = 'block';
    mask.classList.add('visible');
    if (appMaskTimer) clearTimeout(appMaskTimer);
    appMaskTimer = setTimeout(() => {
      mask.classList.remove('visible');
      setTimeout(() => {
        if (!mask.classList.contains('visible')) mask.style.display = 'none';
      }, 140);
    }, ms);
  }

  function hideAppLoadingMask() {
    const mask = document.getElementById(APP_LOADING_MASK_ID);
    if (!mask) return;
    if (appMaskTimer) {
      clearTimeout(appMaskTimer);
      appMaskTimer = null;
    }
    mask.classList.remove('visible');
    mask.style.display = 'none';
    mask.style.opacity = '0';
    mask.style.pointerEvents = 'none';
  }

  window.__stremioCustomHideAppLoadingMask = hideAppLoadingMask;

  function showBootLoadingMaskUntilReady() {
    // Native splash covers cold start; avoid a second full-screen mask that can get stuck.
    hideAppLoadingMask();
  }

  function playerRoot() {
    return document.querySelector('[class*="player-container"]');
  }

  function shellVideoLoaded() {
    const root = playerRoot();
    if (!root) return false;
    return !root.querySelector('[class*="background-layer"]');
  }

  function applySeriesBranding() {
    if (phase !== Phase.LOADING || !isPlayerRoute()) return;
    const root = playerRoot();
    if (!root) return;
    root.querySelector('.mystremio-load-title')?.remove();
    syncBufferingLogos(root);

    const layer = root.querySelector('[class*="background-layer"]');
    if (!layer) return;

    const bgUrl = resolveBackgroundUrl();
    const poster = layer.querySelector('img');
    if (poster && isUsableImageSrc(bgUrl) && poster.getAttribute('src') !== bgUrl) {
      poster.setAttribute('src', bgUrl);
    }
  }

  function mergeArtwork(patch) {
    if (!patch || typeof patch !== 'object') return false;
    const enriched = enrichArtwork(
      patch.background || artwork.background,
      patch.logo || artwork.logo,
      patch.id || patch.imdb_id || patch.imdbId || artwork.imdbId
    );
    if (!enriched) return false;
    artwork = { ...artwork, ...enriched, id: patch.id || patch.imdb_id || patch.imdbId || artwork.id || null };
    applySeriesBranding();
    return true;
  }

  function hasLiveStream() {
    try {
      return Boolean(window.StremioCustomPlayback?.getMpvSnapshot?.()?.hasStream);
    } catch (_) {
      return false;
    }
  }

  /**
   * Keep shell opaque until MPV actually presents (WebView default alpha is 0).
   */
  function ensureOpaqueReconcile() {
    const run = () => {
      try {
        window.__stremioCustomPlayerTransparencyEnsure?.();
      } catch (_) {}
    };
    run();
    requestAnimationFrame(run);
    window.setTimeout(run, 100);
  }

  function clearViewportTimers() {
    for (const id of viewportTimers) window.clearTimeout(id);
    viewportTimers = [];
  }

  let shellBgMsgId = 9200;

  /**
   * Toggle WebView2 DefaultBackgroundColor alpha for MPV punch-through.
   * Cold-start stays opaque (a:255); VIDEO needs a:0.
   * @param {boolean} transparent
   */
  function setWebViewBackgroundTransparent(transparent) {
    if (!window.chrome?.webview?.postMessage) return;
    try {
      shellBgMsgId += 1;
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellBgMsgId,
          args: ['webview-set-background', { transparent: Boolean(transparent) }],
        })
      );
    } catch (_) {}
  }

  function setPunched(on) {
    try {
      document.documentElement.classList.toggle(PUNCHED_CLASS, Boolean(on));
    } catch (_) {}
  }

  function punchMpvViewport(force) {
    if (phase !== Phase.VIDEO) {
      setPunched(false);
      ensureOpaqueReconcile();
      return;
    }
    // force: fullscreen resize. A brief buffer must not leave the black sheet up.
    if (!force && !mpvReadyForVideo()) {
      return;
    }

    setWebViewBackgroundTransparent(true);
    window.__stremioCustomPlayerTransparencyEnsure?.();
    window.StremioCustomPlayback?.refreshMpvViewport?.();

    const root = playerRoot();
    if (!root) return;

    root.style.backgroundColor = 'transparent';
    const transparentSelectors = [
      '[class*="video-container"]',
      '[class*="rendering"]',
      '[class*="shell-video"]',
    ];
    for (const sel of transparentSelectors) {
      for (const el of root.querySelectorAll(sel)) {
        el.style.backgroundColor = 'transparent';
      }
    }
    startLayerObserver();
    setPunched(true);
  }

  function maintainMpvViewport() {
    if (phase !== Phase.VIDEO || !mpvReadyForVideo()) return;
    const now = Date.now();
    if (now - lastViewportMaintainAt < VIEWPORT_MAINTAIN_MS) return;
    lastViewportMaintainAt = now;
    punchMpvViewport();
  }

  function scheduleViewportPunch() {
    if (phase !== Phase.VIDEO) {
      clearViewportTimers();
      ensureOpaqueReconcile();
      return;
    }
    if (!mpvReadyForVideo()) {
      return;
    }
    clearViewportTimers();
    for (const delay of VIEWPORT_PUNCH_MS) {
      viewportTimers.push(window.setTimeout(punchMpvViewport, delay));
    }
  }

  function setPhase(next) {
    phase = next;
    const html = document.documentElement;
    html.classList.toggle(SESSION_CLASS, next !== Phase.IDLE);
    html.classList.toggle(MPV_VISIBLE_CLASS, next === Phase.VIDEO);

    if (next === Phase.VIDEO) {
      stopBrandObserver();
      startLayerObserver();
      scheduleViewportPunch();
    } else if (next === Phase.LOADING) {
      // Stay opaque while loading — punching here exposes white HWND/WebView edges
      // especially when the user enters fullscreen during the poster phase.
      setPunched(false);
      stopLayerObserver();
      setWebViewBackgroundTransparent(false);
      html.classList.remove(MPV_VISIBLE_CLASS);
      applySeriesBranding();
      startBrandObserver();
    } else {
      setPunched(false);
      stopLayerObserver();
      setWebViewBackgroundTransparent(false);
      html.classList.remove(MPV_VISIBLE_CLASS);
      stopBrandObserver();
      clearViewportTimers();
    }
  }

  function mpvReadyForVideo() {
    const snap = window.StremioCustomPlayback?.getMpvSnapshot?.();
    if (!snap?.hasStream) return false;
    if (snap.buffering) return false;
    if (!snap.timeFresh) return false;
    if (snap.position < READY_TIME_SEC) return false;
    return true;
  }

  function checkReady() {
    if (phase !== Phase.LOADING) return;
    if (mpvReadyForVideo()) {
      setPhase(Phase.VIDEO);
      window.StremioCustomPlayback?.nudgePlayback?.();
      scheduleViewportPunch();
      return true;
    }
    return false;
  }

  let pollVideoTicks = 0;
  function startPoll() {
    if (pollTimer) return;
    pollVideoTicks = 0;
    pollTimer = window.setInterval(() => {
      if (phase === Phase.LOADING) {
        pollVideoTicks = 0;
        checkReady();
      } else if (phase === Phase.VIDEO) {
        pollVideoTicks += 1;
        // Maintain viewport every 2s during active video instead of 4x/sec.
        if (pollVideoTicks % 8 === 0) maintainMpvViewport();
      }
    }, 250);
  }

  function stopPoll() {
    if (!pollTimer) return;
    window.clearInterval(pollTimer);
    pollTimer = null;
  }

  function startBrandObserver() {
    if (brandObserver) return;
    const root = playerRoot();
    if (!root) return;
    brandObserver = new MutationObserver(() => {
      if (phase === Phase.LOADING) applySeriesBranding();
      if (phase === Phase.LOADING && shellVideoLoaded()) checkReady();
    });
    brandObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class'] });
  }

  function stopBrandObserver() {
    if (!brandObserver) return;
    brandObserver.disconnect();
    brandObserver = null;
  }

  function startLayerObserver() {
    if (layerObserver) return;
    const root = playerRoot();
    if (!root) return;
    layerObserver = new MutationObserver(() => {
      if (phase !== Phase.VIDEO) return;
      if (layerPunchTimer) return;
      layerPunchTimer = window.setTimeout(() => {
        layerPunchTimer = null;
        if (phase === Phase.VIDEO) punchMpvViewport();
      }, 100);
    });
    layerObserver.observe(root, { childList: true, subtree: false });
  }

  function stopLayerObserver() {
    if (layerPunchTimer) {
      window.clearTimeout(layerPunchTimer);
      layerPunchTimer = null;
    }
    if (!layerObserver) return;
    layerObserver.disconnect();
    layerObserver = null;
  }

  function clearMaxTimer() {
    if (maxTimer) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
  }

  function beginSession() {
    if (!isPlayerRoute()) {
      pendingSession = true;
      return;
    }

    pendingSession = false;

    if (phase === Phase.VIDEO) {
      // Refresh Win11 caption theme only — keep min/max/close.
      setShellBorderless(false, true);
      scheduleViewportPunch();
      return;
    }

    clearMaxTimer();
    bufferingLogoFailed = false;

    injectSessionStyles();
    setShellBorderless(false, true);
    setPhase(Phase.LOADING);
    startPoll();

    applySeriesBranding();
    window.StremioCustomPlayback?.onPlayerSessionStart?.();
    ensureOpaqueReconcile();

    // Never force VIDEO without proven MPV frames — that punches WebView a:0 → black.
    maxTimer = window.setTimeout(() => {
      if (phase !== Phase.LOADING) return;
      if (mpvReadyForVideo()) {
        setPhase(Phase.VIDEO);
        window.StremioCustomPlayback?.nudgePlayback?.();
        scheduleViewportPunch();
        return;
      }
      console.warn(
        '[StremioCustom] Player load timed out without MPV frames — staying opaque (no viewport punch)'
      );
      ensureOpaqueReconcile();
    }, MAX_LOAD_MS);
  }

  function endSession() {
    clearMaxTimer();
    stopPoll();
    setPhase(Phase.IDLE);
    pendingSession = false;
    artwork = { background: null, logo: null, imdbId: null, id: null };
    bufferingLogoFailed = false;
    setShellBorderless(false, true);
    window.StremioCustomPlayback?.onPlayerSessionEnd?.();
    ensureOpaqueReconcile();
  }

  function onStreamStarted() {
    beginSession();
  }

  /**
   * Dead `#/player` (history back without stream): stay IDLE/opaque.
   * Real playback starts via `stremio-custom-stream-started` after loadfile path arrives.
   */
  function onPlayerEnter() {
    if (!hasLiveStream() && !pendingSession) {
      if (phase === Phase.VIDEO) endSession();
      else ensureOpaqueReconcile();
      return;
    }
    if (pendingSession || phase === Phase.IDLE) {
      beginSession();
      return;
    }
    if (phase === Phase.VIDEO) scheduleViewportPunch();
  }

  function sealOpaqueDocument() {
    const html = document.documentElement;
    html.classList.remove('stremio-custom-player-route');
    html.classList.remove(MPV_VISIBLE_CLASS);
    html.classList.remove(PUNCHED_CLASS);
    setWebViewBackgroundTransparent(false);
    try {
      window.__stremioCustomPlayerTransparencyEnsure?.();
    } catch (_) {}
  }

  function repunchMpvViewport() {
    if (phase !== Phase.VIDEO || !isPlayerRoute() || !hasLiveStream()) return;
    lastViewportMaintainAt = 0;
    punchMpvViewport(true);
  }

  function onPlayerLeave(options = {}) {
    const hadActiveSession = phase !== Phase.IDLE || pendingSession;
    // Idle navigations must not call put_DefaultBackgroundColor again — that white-flashes.
    if (!hadActiveSession) return;
    if (!options.silent) showAppLoadingMask(190, { contentOnly: true });
    sealOpaqueDocument();
    endSession();
    ensureOpaqueReconcile();
  }

  window.StremioCustomPlayerSplash = { cacheArtwork: mergeArtwork };

  window.__stremioCustomPlayerLoadingEnsure = () => {
    if (shouldEnterPlayerSession()) onPlayerEnter();
    else onPlayerLeave({ silent: true });
  };

  /**
   * Enter/leave player session on SPA navigations (HashRouter push/replace).
   */
  function onRouteChangeForSession() {
    if (!isPlayerRoute()) {
      onPlayerLeave();
      return;
    }
    onPlayerEnter();
    ensureOpaqueReconcile();
  }

  window.__stremioCustomRepunchMpvViewport = repunchMpvViewport;
  window.__stremioCustomSealPlayerLeave = () => {
    if (isPlayerRoute()) return;
    sealOpaqueDocument();
    if (phase !== Phase.IDLE) onPlayerLeave({ silent: true });
  };

  document.addEventListener('stremio-custom-route-change', onRouteChangeForSession);

  document.addEventListener('stremio-custom-bootstrap-ready', () => {
    if (shouldEnterPlayerSession()) onPlayerEnter();
  });
  document.addEventListener('stremio-custom-stream-started', onStreamStarted);
  document.addEventListener('stremio-custom-mpv-time', () => {
    if (phase === Phase.LOADING) checkReady();
  });
  document.addEventListener('stremio-custom-player-artwork', (e) => mergeArtwork(e?.detail));

  injectSessionStyles();
  ensureTopSeamFix();
  showBootLoadingMaskUntilReady();
  if (shouldEnterPlayerSession()) onPlayerEnter();

  (function selfCheckPickBufferingLogo() {
    const fb = 'images/stremio_symbol.png';
    const mixed = pickBufferingLogoSrc(
      ['https://cdn.example/title-logo.png', fb],
      null,
      false,
      fb
    );
    if (mixed.src !== fb || !mixed.lock) {
      console.error('[StremioCustom] buffering logo sync self-check failed', mixed);
    }
  })();

  console.info('[StremioCustom] Player session manager ready.');
})();
