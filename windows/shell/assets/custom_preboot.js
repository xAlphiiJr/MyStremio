(function () {
  'use strict';

  /**
   * Runs before bundled main.js. Desktop shell serves the UI locally; the PWA
   * service worker only causes stale main.js after updates.
   */
  // DocumentCreated scripts also run in child frames (YouTube trailer iframe): no seal there.
  if (window.self !== window.top || window.__stremioCustomPreboot) return;
  // Injected before <html> exists: leave it to the same script in index.html, which runs before main.js too.
  if (!document.documentElement) return;
  window.__stremioCustomPreboot = true;

  if (!document.getElementById('mystremio-critical-theme')) {
    const critical = document.createElement('style');
    critical.id = 'mystremio-critical-theme';
    critical.textContent =
      'html,body,#root,#app{background:rgb(var(--ms-bg-rgb, 20, 20, 20))!important;color:#fff!important;}' +
      'a,a:visited,a:hover,a:active{color:#fff!important;}' +
      ':root{--primary-accent-color:#fff!important;--primary-foreground-color:#fff!important;' +
      '--background:rgb(var(--ms-bg-rgb, 20, 20, 20))!important;}' +
      '[class*="settings-content"] [class*="section"]>[class*="label"]:has(#mystremio-quick-settings-reload){' +
      'display:flex!important;align-items:center!important;justify-content:space-between!important;' +
      'gap:1rem!important;width:100%!important;box-sizing:border-box!important;}' +
      '#mystremio-quick-settings-reload{flex:none!important;margin-left:auto!important;display:inline-flex!important;' +
      'align-items:center!important;justify-content:center!important;min-height:2.1rem!important;' +
      'padding:0.35rem 0.95rem!important;border-radius:999px!important;border:1px solid rgba(255,255,255,0.12)!important;' +
      'background:rgba(70,70,70,0.22)!important;color:#fff!important;font:inherit!important;font-weight:600!important;' +
      'font-size:0.9rem!important;line-height:1!important;cursor:pointer!important;}';
    (document.documentElement || document.head).appendChild(critical);
  }

  function disableServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const blocked = function () {
      console.info('[StremioCustom] Service worker registration blocked (desktop shell)');
      return Promise.resolve({
        unregister: () => Promise.resolve(true),
        update: () => Promise.resolve(),
        active: null,
        installing: null,
        waiting: null,
        addEventListener: () => {},
        removeEventListener: () => {},
      });
    };
    try {
      navigator.serviceWorker.register = blocked;
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => registration.unregister());
      }).catch(() => {});
    } catch (_) {}
    if (window.caches && typeof caches.keys === 'function') {
      caches.keys().then((keys) => keys.forEach((key) => caches.delete(key))).catch(() => {});
    }
  }

  /**
   * BAD cold-start path: WebView2 restores #/player → board paints under splash
   * (bottom banner strip) and plugin unload/reload races. Force `#/` (Board
   * route path:"/") before React/HashRouter boots — never `#/board` (NotFound).
   */
  function forceBoardHashBeforeReact() {
    try {
      const hash = location.hash || '';
      if (!/#\/player(?:\/|$|\?|#)/.test(hash)) return;
      const target =
        (location.pathname || '/index.html') + (location.search || '') + '#/';
      history.replaceState(null, '', target);
      console.info('[StremioCustom] Preboot: cleared stale #/player → #/');
    } catch (_) {}
  }

  /**
   * Full-viewport seal so board posters cannot paint through gaps in the native
   * splash (or before plugins finish). Once removed (splash safety / bootstrap
   * ready), never recreate — that caused permanent black screens after start #3.
   */
  function ensureBootSeal() {
    try {
      if (window.__stremioCustomBootSealRetired) return;
      document.documentElement.classList.add('mystremio-booting');
      let seal = document.getElementById('mystremio-boot-seal');
      if (!seal) {
        seal = document.createElement('div');
        seal.id = 'mystremio-boot-seal';
        seal.setAttribute('aria-hidden', 'true');
        seal.style.cssText =
          'position:fixed;inset:0;z-index:2147483647;background:rgb(var(--ms-bg-rgb, 20, 20, 20));' +
          'pointer-events:all;opacity:1;display:block;';
        (document.documentElement || document.body).appendChild(seal);
      }
      if (!document.getElementById('mystremio-boot-seal-style')) {
        const style = document.createElement('style');
        style.id = 'mystremio-boot-seal-style';
        style.textContent =
          'html.mystremio-booting #app,html.mystremio-booting #root{' +
          'visibility:hidden!important;}' +
          '#mystremio-boot-seal{position:fixed!important;inset:0!important;' +
          'z-index:2147483647!important;background:rgb(var(--ms-bg-rgb, 20, 20, 20))!important;' +
          'pointer-events:all!important;opacity:1!important;display:block!important;}';
        (document.head || document.documentElement).appendChild(style);
      }
      window.__stremioCustomBootSealActive = true;
    } catch (_) {}
  }

  window.__stremioCustomEnsureBootSeal = ensureBootSeal;
  // force: the shell's timeout and splash hide. Without the theme the app only looks wrong, a black screen is worse.
  window.__stremioCustomRemoveBootSeal = function (force) {
    try {
      if (!force && !document.getElementById('stremio-custom-active-theme')) return;
      window.__stremioCustomBootSealRetired = true;
      document.documentElement.classList.remove('mystremio-booting');
      document.getElementById('mystremio-boot-seal-style')?.remove();
      // Fade the app in instead of cutting from the dark seal to the board.
      const seal = document.getElementById('mystremio-boot-seal');
      if (seal) {
        seal.style.transition = 'opacity 300ms ease';
        seal.style.pointerEvents = 'none';
        void seal.offsetWidth;
        seal.style.opacity = '0';
        setTimeout(() => seal.remove(), 350);
      }
      window.__stremioCustomBootSealActive = false;
    } catch (_) {}
  };

  forceBoardHashBeforeReact();
  ensureBootSeal();
  disableServiceWorker();
})();
