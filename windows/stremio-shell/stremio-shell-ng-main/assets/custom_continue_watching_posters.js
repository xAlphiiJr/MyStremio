(function () {
  'use strict';

  /**
   * Continue Watching posters: when Enhanced Covers is off, swap landscape/backdrop
   * posters to Metahub portrait. (Stale title labels are fixed at the source now:
   * MetaRow keys items by id since the 5.2 update.)
   */

  if (window.self !== window.top) return;
  if (window.__stremioCustomCwPosters) return;
  window.__stremioCustomCwPosters = true;

  const ATTR_GEN = 'data-mystremio-cw-poster-gen';
  const ATTR_FIXED = 'data-mystremio-cw-poster-fixed';
  const LANDSCAPE_RATIO = 1.2;
  let generation = 0;
  let scheduled = false;

  function isEnhancedCoversActive() {
    return Boolean(document.getElementById('enhanced-covers-styles'));
  }

  /**
   * @param {string} value
   * @returns {string|null}
   */
  function extractImdbId(value) {
    if (!value || typeof value !== 'string') return null;
    const match = value.match(/tt\d{7,8}/i);
    return match ? match[0].toLowerCase() : null;
  }

  /**
   * @param {string} src
   * @returns {boolean}
   */
  function isBackgroundUrl(src) {
    return /images\.metahub\.space\/background\//i.test(src || '');
  }

  /**
   * @param {string} imdbId
   * @returns {string}
   */
  function metahubPosterUrl(imdbId) {
    return `https://images.metahub.space/poster/medium/${imdbId}/img`;
  }

  /**
   * @param {Element} img
   * @returns {string|null}
   */
  function resolveImdbIdForImage(img) {
    const card =
      img.closest('[class*="meta-item"]') ||
      img.closest('[class*="lib-item"]') ||
      img.closest('a') ||
      img.parentElement;
    if (!card) return null;

    const href =
      card.getAttribute('href') ||
      card.querySelector?.('a[href]')?.getAttribute('href') ||
      '';
    return extractImdbId(href) || extractImdbId(card.getAttribute('data-imdb-id') || '');
  }

  /**
   * @param {HTMLImageElement} img
   * @param {number} gen
   */
  /**
   * Force cover crop after a Metahub portrait swap so leftover EC/layout CSS
   * cannot leave gray empty bands above/below the image.
   * @param {HTMLImageElement} img
   */
  function applyCoverFit(img) {
    if (!img) return;
    img.style.objectFit = 'cover';
    img.style.objectPosition = 'center';
    img.style.width = '100%';
    img.style.height = '100%';
  }

  function tryFixPoster(img, gen) {
    if (
      !img ||
      (img.getAttribute(ATTR_GEN) === String(gen) && img.hasAttribute(ATTR_FIXED))
    ) {
      return;
    }
    // Stay completely out of the way while Enhanced Covers owns layout CSS.
    if (isEnhancedCoversActive()) return;

    const currentSrc = img.currentSrc || img.src || '';
    const hrefImdb = resolveImdbIdForImage(img);
    // Already a portrait Metahub poster — only keep it when it matches this card.
    if (/images\.metahub\.space\/poster\//i.test(currentSrc)) {
      const srcImdb = extractImdbId(currentSrc);
      if (hrefImdb && srcImdb && srcImdb === hrefImdb) {
        img.setAttribute(ATTR_GEN, String(gen));
        return;
      }
    }
    if (!currentSrc) {
      img.setAttribute(ATTR_GEN, String(gen));
      return;
    }

    const imdbId = resolveImdbIdForImage(img);
    if (!imdbId) {
      img.setAttribute(ATTR_GEN, String(gen));
      return;
    }

    const applySwap = () => {
      if (generation !== gen || isEnhancedCoversActive()) return;
      const next = metahubPosterUrl(imdbId);
      if ((img.currentSrc || img.src) === next) {
        img.setAttribute(ATTR_FIXED, '1');
        img.setAttribute(ATTR_GEN, String(gen));
        applyCoverFit(img);
        return;
      }
      img.setAttribute(ATTR_FIXED, '1');
      img.setAttribute(ATTR_GEN, String(gen));
      img.src = next;
      applyCoverFit(img);
    };

    if (isBackgroundUrl(currentSrc)) {
      applySwap();
      return;
    }

    const checkRatio = () => {
      if (generation !== gen || isEnhancedCoversActive()) return;
      const w = img.naturalWidth || 0;
      const h = img.naturalHeight || 0;
      if (w > 0 && h > 0 && w / h > LANDSCAPE_RATIO) {
        applySwap();
      } else {
        img.setAttribute(ATTR_GEN, String(gen));
      }
    };

    if (img.complete && img.naturalWidth > 0) {
      checkRatio();
    } else {
      img.addEventListener('load', checkRatio, { once: true });
      img.setAttribute(ATTR_GEN, String(gen));
    }
  }

  function scan() {
    scheduled = false;
    bindObserver();

    if (isEnhancedCoversActive()) return;
    if (!/#\/(?:board)?\/?$|#\/$/.test(location.hash || '#/') && !document.querySelector('[class*="continue-watching"]')) {
      // Still scan if CW row exists on board-like views
    }

    const gen = ++generation;
    const root =
      document.querySelector('[class*="continue-watching-row"]') ||
      document.querySelector('[class*="continue-watching"]') ||
      document;
    const images = root.querySelectorAll('img[class*="poster-image"]');
    for (const img of images) {
      if (!(img instanceof HTMLImageElement)) continue;
      // Prefer images inside continue-watching when possible
      if (
        root !== document &&
        !img.closest('[class*="continue-watching"]') &&
        document.querySelector('[class*="continue-watching"]')
      ) {
        continue;
      }
      tryFixPoster(img, gen);
    }

    // Board CW row: also catch LibItem posters under continue-watching section
    for (const section of document.querySelectorAll('[class*="continue-watching"]')) {
      for (const img of section.querySelectorAll('img[class*="poster-image"], img[class*="poster"]')) {
        if (img instanceof HTMLImageElement) tryFixPoster(img, gen);
      }
    }
  }

  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scan();
    });
  }

  const observer = new MutationObserver(scheduleScan);
  /** @type {Element|null} */
  let observedRoot = null;

  /**
   * Prefer the Continue Watching row as observer root (avoids document-wide storms).
   * Falls back to document until the row mounts, then rebinds.
   */
  function isBoardRoute() {
    const h = String(window.location.hash || '');
    return !h || h === '#' || h === '#/' || h.startsWith('#/?');
  }

  function bindObserver() {
    if (!isBoardRoute()) {
      if (observedRoot) {
        try { observer.disconnect(); } catch (_) { /* ignore */ }
        observedRoot = null;
      }
      return;
    }
    const cwRoot =
      document.querySelector('[class*="continue-watching-row"]') ||
      document.querySelector('[class*="continue-watching"]');
    const nextRoot = cwRoot || document.querySelector('#app') || document.body;
    if (!nextRoot) return;
    if (observedRoot === nextRoot) return;
    try {
      observer.disconnect();
    } catch (_) {
      /* ignore */
    }
    observedRoot = nextRoot;
    observer.observe(nextRoot, {
      childList: true,
      subtree: true,
      attributes: Boolean(cwRoot),
      attributeFilter: cwRoot ? ['src', 'class', 'href'] : undefined,
    });
  }

  function onRouteOrBoot() {
    bindObserver();
    scheduleScan();
  }

  document.addEventListener('stremio-custom-route-change', onRouteOrBoot);
  window.addEventListener('hashchange', onRouteOrBoot);
  document.addEventListener('stremio-custom-bootstrap-ready', onRouteOrBoot);

  window.__stremioContinueWatchingPostersSuspend = function () {
    try {
      observer.disconnect();
      observedRoot = null;
    } catch (_) {}
  };
  window.__stremioContinueWatchingPostersResume = function () {
    onRouteOrBoot();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onRouteOrBoot, { once: true });
  } else {
    onRouteOrBoot();
  }
  if (window.stremioCustomSuspendBackground?.()) {
    window.__stremioContinueWatchingPostersSuspend();
  }

})();
