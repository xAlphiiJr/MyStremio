(function () {
  'use strict';

  /**
   * Board scroll on return. stremio-web 5.2 keeps the Board mounted under
   * Details/Player, so its scroll position survives those natively.
   * MyStremio rule on top: leaving the Board for another tab (Discover,
   * Library, Search, ...) and coming back starts at the top.
   */

  if (window.__stremioCustomScrollRestore) return;
  window.__stremioCustomScrollRestore = true;

  const RESET_WAIT_MS = 1500;

  let lastHash = location.hash;
  let leftViaNav = false;

  function isBoardHash(hash) {
    const h = hash || '';
    if (!h || h === '#/' || h === '#') return true;
    if (h.includes('/board')) return true;
    if (/^#\/?\?/.test(h)) return true;
    return false;
  }

  function isBoardRoute() {
    return isBoardHash(location.hash);
  }

  function getRoutePath(hash) {
    const raw = String(hash || '').replace(/^#/, '');
    const stripped = raw.startsWith('/') ? raw.slice(1) : raw;
    const pathOnly = stripped.split('?')[0];
    if (!pathOnly || pathOnly.includes('=')) return '';
    return pathOnly;
  }

  function isDetailOrPlayerHash(hash) {
    const path = getRoutePath(hash);
    return /^(?:meta)?detail(?:\/|$)|^player/.test(path);
  }

  function isOtherAppRoute(hash) {
    if (isBoardHash(hash) || isDetailOrPlayerHash(hash)) return false;
    const path = getRoutePath(hash);
    return path.length > 0;
  }

  function getBoardScrollEl() {
    const board = document.querySelector('[class*="board-container"]');
    if (!board) return null;

    const candidates = board.querySelectorAll('[class*="board-content"]');
    for (const el of candidates) {
      const overflowY = window.getComputedStyle(el).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') {
        return el;
      }
    }

    return board.querySelector('[class*="board-content-container"] [class*="board-content"]')
      || document.querySelector('[class*="board-content"]');
  }

  /** Wait until the Board is shown again (route transitions update the DOM late), then go to the top. */
  function scrollBoardToTopWhenShown() {
    const until = Date.now() + RESET_WAIT_MS;
    const tick = () => {
      if (!isBoardRoute()) return;
      const el = getBoardScrollEl();
      if (el && el.clientHeight > 0) {
        el.scrollTop = 0;
        return;
      }
      if (Date.now() < until) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function onRouteChange() {
    const prevHash = lastHash;
    const nextHash = location.hash;
    if (prevHash === nextHash) return;
    lastHash = nextHash;

    if (isBoardHash(prevHash) && isOtherAppRoute(nextHash)) {
      leftViaNav = true;
    }
    if (!isBoardHash(nextHash)) return;

    if (leftViaNav) {
      leftViaNav = false;
      scrollBoardToTopWhenShown();
    }
  }

  document.addEventListener('stremio-custom-route-change', onRouteChange);
  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('popstate', onRouteChange);

})();
