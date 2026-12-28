(function () {
  'use strict';

  /**
   * Reliable SPA route-change bus for Stremio's HashRouter.
   *
   * React Router updates the hash via history.pushState/replaceState, which does
   * not fire the native `hashchange` event. Shell leave/enter cleanup must listen
   * to this custom event instead (or in addition) so player transparency and
   * playback state reset when leaving `#/player`.
   */

  if (window.self !== window.top) return;
  if (window.__stremioCustomRouteChange) return;
  window.__stremioCustomRouteChange = true;

  const EVENT_NAME = 'stremio-custom-route-change';

  let lastHash = location.hash || '';
  let notifyScheduled = false;
  /** Latest source wins when multiple history updates coalesce into one microtask. */
  let pendingSource = '';

  /**
   * @param {string} prev
   * @param {string} next
   * @param {string} source
   */
  function dispatchRouteChange(prev, next, source) {
    try {
      document.dispatchEvent(
        new CustomEvent(EVENT_NAME, {
          detail: { prev, next, source },
        })
      );
    } catch (err) {
      console.warn('[StremioCustom] route-change dispatch failed:', err);
    }
  }

  /**
   * Notify listeners when location.hash changed since the last check.
   * @param {string} source
   */
  function notifyIfHashChanged(source) {
    const next = location.hash || '';
    if (next === lastHash) return;
    const prev = lastHash;
    lastHash = next;
    dispatchRouteChange(prev, next, source);
  }

  /**
   * Coalesce bursty history updates into one microtask notification.
   * Always keeps the latest `source` (do not drop later replaceState/popstate).
   * @param {string} source
   */
  function scheduleNotify(source) {
    pendingSource = source || pendingSource || 'unknown';
    if (notifyScheduled) return;
    notifyScheduled = true;
    queueMicrotask(() => {
      notifyScheduled = false;
      const src = pendingSource || 'unknown';
      pendingSource = '';
      notifyIfHashChanged(src);
    });
  }

  const originalPushState = history.pushState.bind(history);
  const originalReplaceState = history.replaceState.bind(history);

  function sealIfLeavingPlayer() {
    if (/#\/player(?:\/|$|\?|#)/.test(location.hash || '')) return;
    try {
      window.__stremioCustomSealPlayerLeave?.();
    } catch (_) {}
  }

  history.pushState = function stremioCustomPushState(state, title, url) {
    const result = originalPushState(state, title, url);
    sealIfLeavingPlayer();
    scheduleNotify('pushState');
    return result;
  };

  history.replaceState = function stremioCustomReplaceState(state, title, url) {
    const result = originalReplaceState(state, title, url);
    sealIfLeavingPlayer();
    scheduleNotify('replaceState');
    return result;
  };

  // Synchronous popstate so leave/enter cleanup runs before paint.
  // This module's listeners are the first ones, so the addon manager can hold back a leave here
  // (__mystremioHistoryGuard stops the event and returns true).
  window.addEventListener('popstate', (event) => {
    if (window.__mystremioHistoryGuard?.(event)) return;
    pendingSource = '';
    notifyScheduled = false;
    sealIfLeavingPlayer();
    notifyIfHashChanged('popstate');
  });
  window.addEventListener('hashchange', (event) => {
    if (window.__mystremioHistoryGuard?.(event)) return;
    sealIfLeavingPlayer();
    scheduleNotify('hashchange');
  });

  console.info('[StremioCustom] Route-change bus ready.');
})();
