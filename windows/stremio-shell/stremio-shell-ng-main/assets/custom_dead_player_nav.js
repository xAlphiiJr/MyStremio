(function () {
  'use strict';

  /**
   * History restores into a dead `#/player` bounce to board.
   * (Detail Back to the previous surface is native since stremio-web 5.2: useGoBack + route origin.)
   * Navigates via replaceState + PopStateEvent so HashRouter unmounts the player.
   * Never `#/board` — that hits path:"*" NotFound.
   */

  if (window.self !== window.top) return;
  if (window.__stremioCustomDeadPlayerNav) return;
  window.__stremioCustomDeadPlayerNav = true;

  const PLAYER_ROUTE = /#\/player(?:\/|$|\?|#)/;
  const DETAIL_ROUTE = /#\/(?:detail|metadetails)(?:\/|$|\?|#)/;
  const PLAYER_HREF = /(?:^|#|\/)player\//i;
  const PLAY_INTENT_MS = 2500;

  let lastHash = location.hash || '';
  let playIntentUntil = 0;
  let suppressSelfRedirect = false;

  function isPlayerHash(hash) {
    return PLAYER_ROUTE.test(hash || '');
  }

  function isDetailHash(hash) {
    return DETAIL_ROUTE.test(hash || '');
  }

  function isSearchLikeHash(hash) {
    return /#\/(?:search|discover|library)(?:\/|$|\?|#)/i.test(hash || '');
  }

  /**
   * Board route in Stremio HashRouter is `path: "/"` → `#/`.
   * @param {string} hash
   * @returns {boolean}
   */
  function isBoardHash(hash) {
    const h = hash || '';
    return h === '' || h === '#' || h === '#/' || /^#\/\?/.test(h);
  }

  function originUrl(hash) {
    const targetHash = hash && hash.startsWith('#') ? hash : `#/${String(hash || '').replace(/^#?\/?/, '')}`;
    return `${location.pathname || '/index.html'}${location.search || ''}${targetHash}`;
  }

  /**
   * HashRouter-compatible replace navigation.
   * @param {string} hash
   * @param {string} reason
   * @returns {boolean}
   */
  function goToHash(hash, reason) {
    const targetHash = hash || '#/';
    if ((location.hash || '') === targetHash) return false;

    const target = originUrl(targetHash);
    const prev = history.state;
    const idx = prev && typeof prev.idx === 'number' ? prev.idx : 0;
    const state = {
      usr: null,
      key: Math.random().toString(36).slice(2, 10),
      idx,
    };

    console.info(`[StremioCustom] ${reason} — replaceState+${targetHash} + popstate`);
    lastHash = targetHash;
    suppressSelfRedirect = true;
    history.replaceState(state, '', target);
    try {
      window.dispatchEvent(new PopStateEvent('popstate', { state }));
    } catch (_) {
      const ev = document.createEvent('Event');
      ev.initEvent('popstate', true, true);
      window.dispatchEvent(ev);
    }
    if (isSearchLikeHash(targetHash)) notifySuppressSearchSuggestions();
    return true;
  }

  function notifySuppressSearchSuggestions() {
    try {
      window.dispatchEvent(new CustomEvent('stremio-custom-suppress-search-suggestions'));
    } catch (_) {}
  }

  function hasPlayIntent() {
    return Date.now() < playIntentUntil;
  }

  function markPlayIntent() {
    playIntentUntil = Date.now() + PLAY_INTENT_MS;
  }

  // Watch Now sets the player hash long after the click, so the pointer
  // intent above has already expired and the route looks like a history restore.
  window.__stremioCustomMarkPlayIntent = markPlayIntent;

  function hasLiveStream() {
    try {
      return Boolean(window.StremioCustomPlayback?.getMpvSnapshot?.()?.hasStream);
    } catch (_) {
      return false;
    }
  }

  function goToBoard(reason) {
    if (isBoardHash(location.hash || '')) return false;
    return goToHash('#/', reason);
  }

  /**
   * @param {string} reason
   * @returns {boolean}
   */
  function redirectAwayFromDeadPlayer(reason) {
    return goToBoard(reason);
  }

  /**
   * @param {string} prev
   * @param {string} next
   * @param {string} source
   */
  function onRouteChange(prev, next, source) {
    if (isDetailHash(prev) && isSearchLikeHash(next)) {
      notifySuppressSearchSuggestions();
    }

    if (suppressSelfRedirect) {
      suppressSelfRedirect = false;
      lastHash = next;
      return;
    }

    lastHash = next;

    if (!isPlayerHash(next)) return;
    if (isPlayerHash(prev)) return;
    if (source === 'pushState' || hasPlayIntent()) return;
    if (hasLiveStream()) return;

    if (source === 'popstate' || source === 'replaceState' || source === 'hashchange') {
      window.setTimeout(() => {
        if (!isPlayerHash(location.hash || '')) return;
        if (hasPlayIntent() || hasLiveStream()) return;
        redirectAwayFromDeadPlayer('History restore to dead player route');
      }, 80);
    }
  }

  /**
   * @param {Event} event
   */
  function onPointerTowardPlayer(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[class*="back-button"]')) return;

    const withHref = target.closest('a[href], [href]');
    const href = withHref?.getAttribute?.('href') || '';
    if (PLAYER_HREF.test(href)) {
      markPlayIntent();
      return;
    }

    if (
      target.closest(
        '[class*="streams-list"], [class*="stream-container"], [class*="stream-"], [class*="streams-"]'
      )
    ) {
      markPlayIntent();
    }
  }

  document.addEventListener(
    'stremio-custom-route-change',
    (event) => {
      const prev = event?.detail?.prev ?? lastHash;
      const next = event?.detail?.next ?? location.hash ?? '';
      const source = event?.detail?.source || '';
      onRouteChange(prev, next, source);
    },
    true
  );

  document.addEventListener('pointerdown', onPointerTowardPlayer, true);
  document.addEventListener('click', onPointerTowardPlayer, true);

  document.addEventListener(
    'stremio-custom-stream-started',
    () => {
      playIntentUntil = 0;
    },
    { passive: true }
  );

  console.info('[StremioCustom] Dead-player nav guard ready (#/).');
})();
