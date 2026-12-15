/**
 * @name Hide Poster Titles
 * @description Hides the titles under posters, so only the posters show.
 * @version 1.0.0
 * @author MyStremio
 * @category Interface
 */

(function () {
  'use strict';

  if (window.__HidePosterTitlesLoaded) return;
  window.__HidePosterTitlesLoaded = true;

  const PLUGIN_ID = 'hide-poster-titles';
  const STYLE_ID = 'hide-poster-titles-css';
  const ROOT_CLASS = 'ms-hide-poster-titles';
  // Setting key -> routes it covers (hash path without "#/").
  const PAGES = {
    board: /^(?:board)?$/,
    discover: /^discover\b/,
    library: /^(?:library|continuewatching)\b/,
    search: /^search\b/,
  };
  const enabled = { board: true, discover: true, library: true, search: true };

  function api() {
    return window.StremioEnhancedAPI || window.StremioCustomAPI || null;
  }

  async function loadSettings() {
    const a = api();
    if (!a?.getSetting) return;
    for (const key of Object.keys(enabled)) {
      try {
        const value = await a.getSetting(PLUGIN_ID, key);
        enabled[key] = value === null || value === undefined ? true : value !== false;
      } catch (_) {}
    }
  }

  function injectCSS() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    // Ids in :not() outrank the phone layout and theme rules for the same element.
    style.textContent = `
      html.${ROOT_CLASS}:not(#ms-hpt):not(#ms-hpt):not(#ms-hpt) [class*="meta-item-container"] [class*="title-bar-container"] {
        display: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function update() {
    const path = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    const hide = Object.keys(PAGES).some((key) => enabled[key] && PAGES[key].test(path));
    document.documentElement.classList.toggle(ROOT_CLASS, hide);
  }

  async function init() {
    injectCSS();
    await loadSettings();
    update();
    api()?.onSettingsSaved?.(PLUGIN_ID, async () => {
      await loadSettings();
      update();
    });
  }

  window.addEventListener('hashchange', update);
  document.addEventListener('stremio-custom-route-change', update);

  window.__stremioHidePosterTitlesUnload = function () {
    window.removeEventListener('hashchange', update);
    document.removeEventListener('stremio-custom-route-change', update);
    document.documentElement.classList.remove(ROOT_CLASS);
    document.getElementById(STYLE_ID)?.remove();
    window.__HidePosterTitlesLoaded = false;
  };

  init();
})();
