/**
 * @name Detail Slogan
 * @description Shows the TMDB tagline on the detail page below the title/logo.
 * @version 1.1.0
 * @author allecsc / Stremio-Kai; adapted by MyStremio
 * @credit Tagline feature based on Stremio-Kai by allecsc (https://github.com/allecsc/Stremio-Kai)
 * @category Metadata
 * @license GPL-3.0-or-later (derived from Stremio-Kai, GPL-3.0); a separate plugin file, not covered by MyStremio's GPL-2.0-or-later
 */
// SPDX-License-Identifier: GPL-3.0-or-later

(function () {
  'use strict';

  if (window.__DetailSloganLoaded) return;
  window.__DetailSloganLoaded = true;

  const PLUGIN_ID = 'detail-slogan';
  const STYLE_ID = 'detail-slogan-css';
  const SLOGAN_CLASS = 'detail-slogan';
  const CACHE_SIZE = 64;

  /** @type {Map<string, string|null>} */
  const taglineCache = new Map();
  let generation = 0;
  let retryTimer = null;
  let debounceTimer = null;
  /** @type {MutationObserver|null} */
  let observer = null;

  /**
   * Escapes text for safe HTML textContent assignment is preferred;
   * this helper is used when building quoted display strings.
   * @param {unknown} text
   * @returns {string}
   */
  function normalizeTagline(text) {
    return String(text == null ? '' : text).trim();
  }

  /**
   * Wraps a tagline in double quotes when not already quoted.
   * @param {string} tagline
   * @returns {string}
   */
  function formatSlogan(tagline) {
    const raw = normalizeTagline(tagline);
    if (!raw) return '';
    if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith('\u201c') && raw.endsWith('\u201d'))) {
      return raw;
    }
    return `"${raw}"`;
  }

  /**
   * @returns {boolean}
   */
  function isDetailRoute() {
    const hash = String(location.hash || '');
    if (/#\/player\b/i.test(hash)) return false;
    return /#\/(?:detail|metadetails|meta)\b/i.test(hash);
  }

  /**
   * @returns {string|null}
   */
  function getImdbIdFromHash() {
    const match = String(location.hash || '').match(/tt\d+/i);
    return match ? match[0].toLowerCase() : null;
  }

  /**
   * Resolves TMDB API key from the shared vault, then plugin settings.
   * @returns {Promise<string|null>}
   */
  async function resolveTmdbApiKey() {
    try {
      const client = window.StremioCustomAPI || window.StremioEnhancedAPI;
      if (client?.getApiKey) {
        const shared = await client.getApiKey('tmdb');
        if (shared && String(shared).trim()) return String(shared).trim();
      }
      if (client?.getSetting) {
        for (const plugin of [PLUGIN_ID, 'data-enrichment', 'meta-hover-panel']) {
          const value = await client.getSetting(plugin, 'tmdbApiKey');
          if (value && String(value).trim()) return String(value).trim();
        }
      }
    } catch (_) {
      /* ignore */
    }
    return null;
  }

  /**
   * Fetches TMDB tagline for an IMDb id.
   * @param {string} imdbId
   * @param {string} apiKey
   * @returns {Promise<string|null>}
   */
  function fetchTagline(imdbId, apiKey) {
    // The page changes many times while a title loads: later checks wait for the running request.
    if (!inflight.has(imdbId)) {
      inflight.set(imdbId, loadTagline(imdbId, apiKey).finally(() => inflight.delete(imdbId)));
    }
    return inflight.get(imdbId);
  }

  const inflight = new Map();

  async function loadTagline(imdbId, apiKey) {
    if (taglineCache.has(imdbId)) return taglineCache.get(imdbId);

    try {
      const findUrl = `https://api.themoviedb.org/3/find/${imdbId}?api_key=${apiKey}&external_source=imdb_id`;
      const findResponse = await fetch(findUrl);
      if (!findResponse.ok) {
        taglineCache.set(imdbId, null);
        return null;
      }

      const findData = await findResponse.json();
      let tmdbId = null;
      let mediaType = 'movie';

      if (findData.movie_results?.[0]?.id) {
        tmdbId = findData.movie_results[0].id;
        mediaType = 'movie';
      } else if (findData.tv_results?.[0]?.id) {
        tmdbId = findData.tv_results[0].id;
        mediaType = 'tv';
      }

      if (!tmdbId) {
        taglineCache.set(imdbId, null);
        return null;
      }

      const detailUrl = `https://api.themoviedb.org/3/${mediaType}/${tmdbId}?api_key=${apiKey}`;
      const detailResponse = await fetch(detailUrl);
      if (!detailResponse.ok) {
        taglineCache.set(imdbId, null);
        return null;
      }

      const detail = await detailResponse.json();
      const tagline = normalizeTagline(detail?.tagline) || null;

      if (taglineCache.size >= CACHE_SIZE) {
        const oldest = taglineCache.keys().next().value;
        taglineCache.delete(oldest);
      }
      taglineCache.set(imdbId, tagline);
      return tagline;
    } catch (err) {
      console.warn('[DetailSlogan] Fetch error:', err);
      return null;
    }
  }

  /**
   * Stremio 5.2 Hero column (logo, facts, description). CSS modules emit "<local>-<hash>".
   * @returns {Element|null}
   */
  function findMetaInfoContainer() {
    const hero = document.querySelector('[class^="hero-"] > [class^="hero-"]');
    return hero?.isConnected ? hero : null;
  }

  /**
   * IMDb id from the live details tree (series overview often has no tt in the hash).
   * @returns {string|null}
   */
  function extractImdbIdFromVisibleRoot() {
    const root = findMetaInfoContainer();
    if (!root) return null;
    for (const el of root.querySelectorAll('a[href]')) {
      const match = String(el.getAttribute('href') || '').match(/tt\d{7,8}/i);
      if (match) return match[0].toLowerCase();
    }
    return null;
  }

  /**
   * @returns {string|null}
   */
  function resolveImdbId() {
    return getImdbIdFromHash() || extractImdbIdFromVisibleRoot();
  }

  /**
   * Removes all injected slogan nodes.
   */
  function removeSloganNodes() {
    document.querySelectorAll(`.${SLOGAN_CLASS}`).forEach((node) => node.remove());
  }

  /**
   * Injects the slogan element into the detail meta block.
   * @param {string} tagline
   * @param {string} imdbId
   * @returns {boolean} whether injection succeeded
   */
  function injectSlogan(tagline, imdbId) {
    const formatted = formatSlogan(tagline);
    if (!formatted) return false;

    const metaInfo = findMetaInfoContainer();
    if (!metaInfo) return false;

    document.querySelectorAll(`.${SLOGAN_CLASS}`).forEach((node) => {
      if (!metaInfo.contains(node)) node.remove();
    });

    const existing = metaInfo.querySelector(`.${SLOGAN_CLASS}`);
    if (existing) {
      if (existing.dataset.imdbId === imdbId && existing.textContent === formatted) {
        return true;
      }
      existing.remove();
    }

    const sloganEl = document.createElement('div');
    sloganEl.className = SLOGAN_CLASS;
    sloganEl.dataset.imdbId = imdbId;
    sloganEl.textContent = formatted;

    // Right under the logo, above the facts row.
    const logo = metaInfo.querySelector(':scope > [class^="logo-"]');
    metaInfo.insertBefore(sloganEl, logo ? logo.nextSibling : metaInfo.firstChild);

    return true;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${SLOGAN_CLASS} {
        color: rgba(255, 255, 255, 0.95);
        font-family: "PlusJakartaSans", Candara, Calibri, "Segoe UI", sans-serif;
        font-weight: 500;
        font-size: 1.2rem;
        line-height: 1.45;
        margin: 1.25rem 0 0;
        max-width: 36rem;
        text-shadow: 0 1px 8px rgba(0, 0, 0, 0.45);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  /**
   * Schedules a delayed detail check.
   * @param {number} [delayMs]
   */
  function scheduleCheck(delayMs = 80) {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      checkAndInject();
    }, delayMs);
  }

  async function checkAndInject() {
    const gen = ++generation;

    if (!isDetailRoute()) {
      removeSloganNodes();
      return;
    }

    const metaInfo = findMetaInfoContainer();
    if (!metaInfo) {
      scheduleCheck(120);
      return;
    }

    const imdbId = resolveImdbId();
    if (!imdbId) {
      removeSloganNodes();
      scheduleCheck(200);
      return;
    }

    const existing = metaInfo.querySelector(`.${SLOGAN_CLASS}`);
    if (existing?.dataset.imdbId === imdbId && metaInfo.contains(existing)) return;

    const apiKey = await resolveTmdbApiKey();
    if (gen !== generation) return;
    if (!apiKey) return;

    const tagline = await fetchTagline(imdbId, apiKey);
    if (gen !== generation) return;
    if (!tagline) {
      removeSloganNodes();
      return;
    }

    if (!injectSlogan(tagline, imdbId)) {
      scheduleCheck(150);
    }
  }

  function onRouteChange() {
    generation += 1;
    removeSloganNodes();
    if (isDetailRoute()) {
      bindSloganObserver();
      scheduleCheck(60);
    } else {
      try { observer?.disconnect(); } catch (_) {}
    }
  }

  function setupObserver() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (!isDetailRoute()) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        checkAndInject();
      }, 100);
    });
    if (isDetailRoute()) {
      observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      });
    }
  }

  function bindSloganObserver() {
    if (!isDetailRoute()) {
      try { observer?.disconnect(); } catch (_) {}
      return;
    }
    if (!observer) setupObserver();
    else {
      observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      });
    }
  }

  window.__stremioDetailSloganSuspend = function () {
    try {
      observer?.disconnect();
    } catch (_) {}
  };

  window.__stremioDetailSloganResume = function () {
    bindSloganObserver();
    if (isDetailRoute()) scheduleCheck(60);
  };

  function init() {
    ensureStyles();
    setupObserver();

    document.addEventListener('stremio-custom-route-change', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);

    const client = window.StremioCustomAPI || window.StremioEnhancedAPI;
    if (client?.onSettingsSaved) {
      client.onSettingsSaved(PLUGIN_ID, () => {
        taglineCache.clear();
        onRouteChange();
      });
      client.onSettingsSaved('data-enrichment', () => {
        taglineCache.clear();
        onRouteChange();
      });
    }

    scheduleCheck(100);
    if (window.stremioCustomSuspendBackground?.()) {
      window.__stremioDetailSloganSuspend?.();
    }
    console.log('[DetailSlogan] Plugin loaded v1.1.0 (based on Stremio-Kai / allecsc; adapted by MyStremio)');
  }

  window.__stremioDetailSloganUnload = function () {
    generation += 1;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    removeSloganNodes();
    document.getElementById(STYLE_ID)?.remove();
    document.removeEventListener('stremio-custom-route-change', onRouteChange);
    window.removeEventListener('hashchange', onRouteChange);
    try {
      delete window.__DetailSloganLoaded;
    } catch (_) {
      window.__DetailSloganLoaded = false;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
