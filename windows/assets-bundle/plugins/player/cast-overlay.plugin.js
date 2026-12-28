/**
 * @name Cast Overlay
 * @description Player cast bubble (audio-menu style) with photos from TMDB
 * @version 1.0.6
 * @author MyStremio
 * @category player
 */
/* jshint esversion: 11, browser: true, devel: true */

(function () {
  'use strict';

  const PLUGIN_VERSION = '1.0.6';
  const PLUGIN_REF = 'player/cast-overlay.plugin.js';
  const PLUGIN_ID = 'cast-overlay';
  const BTN_ID = 'mystremio-cast-overlay-btn';
  const OVERLAY_ID = 'mystremio-cast-overlay';
  const STYLE_ID = 'mystremio-cast-overlay-styles';
  const CONTRIBUTE_BTN_ID = 'tidb-contribute-btn';
  const OVERLAY_LOCK_CLASS = 'mystremio-cast-overlay-lock';
  /** Series Cast on TMDB uses aggregate_credits; keep a generous list for the bubble. */
  const MAX_CAST = 40;
  const msT = (text, vars) => window.MyStremioI18n.t(text, vars);
  const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w185';

  let overlayOpen = false;
  let outsideHandler = null;
  let keyHandler = null;
  let wheelHandler = null;
  let ensureTimer = null;
  let layoutObserver = null;
  let uiWatcher = null;
  let chromeIdleWatcher = null;

  /**
   * @returns {boolean}
   */
  function isOverlayHidden() {
    const el = document.querySelector('[class*="player-container"]');
    if (!el) return false;
    for (const className of el.classList) {
      if (String(className).includes('overlayHidden')) return true;
    }
    return false;
  }
  let overlayTimer = null;
  let overlayObserver = null;
  let dismissGuardUntil = 0;
  let fetchGeneration = 0;
  const castCache = new Map();

  /**
   * @returns {boolean}
   */
  function isCastOverlayEnabled() {
    const helpers = window.StremioCustom?.helpers;
    if (!helpers?.isPluginEnabled) return false;
    return helpers.isPluginEnabled(PLUGIN_REF);
  }

  /**
   * @returns {object|null}
   */
  function getSettingsApi() {
    return window.StremioCustomAPI || window.StremioEnhancedAPI || null;
  }

  /**
   * @returns {boolean}
   */
  function isPlayerRoute() {
    return /#\/player/.test(location.hash || '');
  }

  /**
   * Extracts an IMDb id from the current player route hash.
   * @returns {string|null}
   */
  /**
   * The player route with its ids readable: stremio-web encodes them ("tmdb%3A39340%3A2%3A5").
   * @returns {string}
   */
  function routeText() {
    const route = location.hash || location.href || '';
    try {
      return decodeURIComponent(route);
    } catch (_) {
      return route;
    }
  }

  function extractImdbFromRoute() {
    const route = routeText();
    const match = route.match(/tt\d{7,8}/i);
    if (match) return match[0].toLowerCase();
    // Addons with TMDB ids (route "tmdb:39340:2:5") carry no IMDb id; the TMDB id is used as it is.
    const tmdb = route.match(/tmdb:\d+/i);
    return tmdb ? tmdb[0].toLowerCase() : null;
  }

  /**
   * Resolves the TMDB API key from this plugin's own settings only.
   * @returns {Promise<string|null>}
   */
  async function getTmdbApiKey() {
    const api = getSettingsApi();
    if (!api?.getSetting) return null;

    try {
      const ownKey = await api.getSetting(PLUGIN_ID, 'tmdbApiKey');
      if (ownKey && String(ownKey).trim()) return String(ownKey).trim();
    } catch (_) {}

    return null;
  }

  /**
   * @param {string} text
   * @returns {string}
   */
  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Parses season/episode from a player hash (`tt:S:E`, `tmdb:id:S:E`, `kitsu:id:ep`).
   * @returns {{season:number, episode:number}|null}
   */
  function parseEpisodeFromRoute() {
    const hash = routeText();
    const tmdb = hash.match(/tmdb:(\d+):(\d{1,3}):(\d{1,4})(?:\b|$)/i);
    if (tmdb) {
      const season = Number(tmdb[2]);
      const episode = Number(tmdb[3]);
      if (season >= 1 && episode >= 1) return { season, episode };
    }
    const kitsu = hash.match(/kitsu:(\d+):(\d{1,4})(?:\b|$)/i);
    if (kitsu) {
      const episode = Number(kitsu[2]);
      if (episode >= 1) return { season: 1, episode };
    }
    const tt = hash.match(/tt\d{7,8}:(\d+):(\d+)/i);
    if (!tt) return null;
    const season = Number(tt[1]);
    const episode = Number(tt[2]);
    if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 1 || episode < 1) {
      return null;
    }
    return { season, episode };
  }

  /**
   * @param {object} tvDetail
   * @returns {number[]}
   */
  function tmdbSeasonLengths(tvDetail) {
    const seasons = Array.isArray(tvDetail?.seasons) ? tvDetail.seasons : [];
    const counts = new Map();
    let maxSeason = 0;
    for (const entry of seasons) {
      const number = Number(entry?.season_number);
      if (!Number.isInteger(number) || number < 1) continue;
      counts.set(number, Number(entry?.episode_count) || 0);
      maxSeason = Math.max(maxSeason, number);
    }
    if (!maxSeason) return [];
    const lengths = [];
    for (let season = 1; season <= maxSeason; season++) {
      lengths.push(counts.get(season) || 0);
    }
    return lengths;
  }

  /**
   * @param {number[]} lengths
   * @param {number} season
   * @param {number} episode
   * @returns {number}
   */
  function mapTmdbSeason(lengths, season, episode) {
    if (season < 1) return season;
    const length = lengths[season - 1] || 0;
    if (length > 0 && episode > length) {
      let remaining = episode;
      for (let i = 0; i < lengths.length; i++) {
        const count = lengths[i] || 0;
        if (remaining <= count) return i + 1;
        remaining -= count;
      }
    }
    return season;
  }

  /**
   * @param {Array} people
   * @returns {Array}
   */
  function sortSeasonCast(people) {
    return [...people].sort(
      (a, b) =>
        Number(b.total_episode_count || b.roles?.[0]?.episode_count || 0) -
        Number(a.total_episode_count || a.roles?.[0]?.episode_count || 0)
    );
  }

  /**
   * @param {string} path
   * @returns {Promise<object|null>}
   */
  async function fetchTmdbJson(path) {
    const response = await fetch(path);
    if (!response.ok) return null;
    try {
      return await response.json();
    } catch (_) {
      return null;
    }
  }

  /**
   * Maps a TMDB credits person to overlay rows.
   * @param {Array} people
   * @returns {Array<{name:string, character:string, photo:string|null, order:number}>}
   */
  function mapTmdbCastPeople(people) {
    return (Array.isArray(people) ? people : [])
      .map((actor) => {
        const character =
          actor.character ||
          actor.roles?.[0]?.character ||
          (Array.isArray(actor.roles)
            ? actor.roles.map((role) => role.character).filter(Boolean).join(' / ')
            : '') ||
          '';
        return {
          name: actor.name || '',
          character,
          photo: actor.profile_path ? `${TMDB_IMAGE_BASE}${actor.profile_path}` : null,
          order: Number.isFinite(Number(actor.order)) ? Number(actor.order) : 9999,
        };
      })
      .filter((actor) => actor.name);
  }

  /**
   * Fetches cast via TMDB. Movies use /credits. Series use aggregate_credits;
   * a hashed S/E maps to season aggregate_credits (same as detail Data Enrichment).
   * @param {string} imdbId
   * @param {string} apiKey
   * @returns {Promise<Array<{name:string, character:string, photo:string|null}>>}
   */
  async function fetchCastFromTmdb(imdbId, apiKey) {
    const episode = parseEpisodeFromRoute();
    const cacheKey = episode
      ? `${imdbId}:s${episode.season}e${episode.episode}:${apiKey.slice(0, 6)}`
      : `${imdbId}:${apiKey.slice(0, 6)}`;
    if (castCache.has(cacheKey)) return castCache.get(cacheKey);

    const routeTmdbId = imdbId.startsWith('tmdb:') ? Number(imdbId.slice(5)) : null;
    let findData = {};
    if (!routeTmdbId) {
      const findResponse = await fetch(
        `https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`
      );
      if (!findResponse.ok) throw new Error('TMDB find request failed');
      findData = await findResponse.json();
    }
    let tmdbId = null;
    let mediaType = 'movie';
    const prefersSeries =
      Boolean(episode) ||
      /tt\d{7,8}:\d+:\d+/i.test(routeText()) ||
      /tmdb:\d+:\d+:\d+/i.test(routeText()) ||
      /kitsu:\d+:\d+/i.test(routeText());

    if (routeTmdbId) {
      tmdbId = routeTmdbId;
      mediaType = prefersSeries ? 'tv' : 'movie';
    } else if (prefersSeries && findData.tv_results?.[0]) {
      tmdbId = findData.tv_results[0].id;
      mediaType = 'tv';
    } else if (findData.movie_results?.[0]) {
      tmdbId = findData.movie_results[0].id;
      mediaType = 'movie';
    } else if (findData.tv_results?.[0]) {
      tmdbId = findData.tv_results[0].id;
      mediaType = 'tv';
    }

    if (!tmdbId) throw new Error('No TMDB match for this title');

    let people = [];
    let sortByOrder = mediaType === 'movie';
    if (mediaType === 'movie') {
      const credits = await fetchTmdbJson(
        `https://api.themoviedb.org/3/movie/${tmdbId}/credits?api_key=${encodeURIComponent(apiKey)}`
      );
      if (!credits) throw new Error('TMDB credits request failed');
      people = Array.isArray(credits.cast) ? [...credits.cast] : [];
    } else {
      let seasonCredits = null;
      if (episode) {
        const tvDetail = await fetchTmdbJson(
          `https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${encodeURIComponent(apiKey)}`
        );
        const mappedSeason = mapTmdbSeason(
          tmdbSeasonLengths(tvDetail),
          episode.season,
          episode.episode
        );
        if (mappedSeason >= 1) {
          seasonCredits = await fetchTmdbJson(
            `https://api.themoviedb.org/3/tv/${tmdbId}/season/${mappedSeason}/aggregate_credits?api_key=${encodeURIComponent(apiKey)}`
          );
        }
      }
      const seasonCast = Array.isArray(seasonCredits?.cast) ? seasonCredits.cast : [];
      if (seasonCast.length) {
        people = sortSeasonCast(seasonCast);
      } else {
        const seriesCredits = await fetchTmdbJson(
          `https://api.themoviedb.org/3/tv/${tmdbId}/aggregate_credits?api_key=${encodeURIComponent(apiKey)}`
        );
        if (!seriesCredits) throw new Error('TMDB credits request failed');
        people = sortSeasonCast(Array.isArray(seriesCredits.cast) ? seriesCredits.cast : []);
      }
    }

    const mapped = mapTmdbCastPeople(people);
    if (sortByOrder) mapped.sort((a, b) => a.order - b.order);
    const cast = mapped.slice(0, MAX_CAST).map(({ name, character, photo }) => ({
      name,
      character,
      photo,
    }));

    castCache.set(cacheKey, cast);
    return cast;
  }

  /**
   * @param {Event} event
   */
  function stopEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  /**
   * @returns {Element|null}
   */
  function getButtonTemplate() {
    const container = document.querySelector(
      '[class*="player-container"] [class*="control-bar-buttons-container"]'
    );
    if (!container) return null;
    return container.querySelector('[class*="control-bar-button"]:not([class*="menu"])');
  }

  /**
   * @param {string} [className]
   * @returns {SVGSVGElement}
   */
  function buildCastIconSvg(className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-1 -1 26 26');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.625');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.13a4 4 0 0 1 0 7.75M22 21v-2a4 4 0 0 0-3-3.87M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'
    );
    svg.appendChild(path);
    return svg;
  }

  /**
   * @param {Element} button
   */
  function replaceButtonIcon(button) {
    const svg = buildCastIconSvg(button.querySelector('svg')?.getAttribute('class') || '');
    const icon = button.querySelector('svg');
    if (icon) icon.replaceWith(svg);
    else button.appendChild(svg);
  }

  /**
   * @param {Element|null} button
   * @returns {boolean}
   */
  function isStaleButton(button) {
    if (!button) return true;
    return !button.className.includes('control-bar-button');
  }

  function injectStyles() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }

    const css = `
      #${OVERLAY_ID} {
        padding: 1.25rem 0.75rem 0.75rem;
        overflow: hidden;
      }
      #${OVERLAY_ID}.open {
        display: flex;
        flex-direction: column;
      }
      #${OVERLAY_ID} .mystremio-panel-header {
        flex: none;
        margin: 0 0 0.75rem;
        padding-left: 0.5rem;
      }
      #${OVERLAY_ID} .mystremio-cast-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
      }
      #${OVERLAY_ID} .mystremio-cast-status {
        padding: 1rem 0.5rem 1.5rem;
        color: rgba(255, 255, 255, 0.72);
        font-size: 0.875rem;
      }
      #${OVERLAY_ID} .mystremio-cast-status.error {
        color: #fca5a5;
      }
      #${OVERLAY_ID} .mystremio-cast-card {
        display: grid;
        grid-template-columns: 3rem minmax(0, 1fr);
        gap: 0.75rem;
        align-items: center;
        padding: 0.5rem;
        border-radius: 12px;
      }
      #${OVERLAY_ID} .mystremio-cast-photo-wrap {
        width: 3rem;
        height: 3rem;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.08);
      }
      #${OVERLAY_ID} .mystremio-cast-photo {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center 20%;
        display: block;
      }
      #${OVERLAY_ID} .mystremio-cast-photo-placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: rgba(255, 255, 255, 0.5);
      }
      #${OVERLAY_ID} .mystremio-cast-name {
        font-size: 0.875rem;
        font-weight: 600;
      }
      #${OVERLAY_ID} .mystremio-cast-character {
        font-size: 0.875rem;
        color: rgba(255, 255, 255, 0.72);
      }
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] {
        cursor: default !important;
      }
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="nav-bar-layer"],
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="control-bar-layer"],
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="menu-layer"],
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="side-drawer-button-layer"],
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="seek-bar-container"] {
        opacity: 1 !important;
        visibility: visible !important;
        pointer-events: auto !important;
      }
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] > [class*="layer-"]:not([class*="control"]):not([class*="nav-bar"]):not([class*="menu"]):not([class*="side-drawer"]):not([class*="background"]):not([class*="buffering"]),
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="video-container"],
      html.${OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="seek-bar-container"] [class*="slider-container"] {
        pointer-events: none !important;
      }
    `;
    if (style.textContent !== css) style.textContent = css;
  }

  /**
   * Native player menus use `.menu-layer { right: 4rem }` (2.5rem in narrow portrait).
   * @returns {string} CSS length for `right`
   */
  function getNativeMenuRightInsetCss() {
    const narrowPortrait =
      window.matchMedia('(orientation: portrait) and (max-width: 640px)').matches;
    return narrowPortrait ? '2.5rem' : '4rem';
  }

  /**
   * Anchors the cast bubble above the seek bar and right-aligns it like native menus.
   */
  function positionCastBubble() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay || !overlayOpen) return;

    const margin = 12;
    const seekBar = document.querySelector('[class*="player-container"] [class*="seek-bar-container"]');
    let bottom = 120;
    if (seekBar) {
      const seekRect = seekBar.getBoundingClientRect();
      bottom = Math.max(margin, window.innerHeight - seekRect.top + 10);
    }

    const topReserve = 4.5 * 16; // keep clear of top chrome
    const maxHeight = Math.max(180, window.innerHeight - bottom - topReserve);

    overlay.style.right = getNativeMenuRightInsetCss();
    overlay.style.left = 'auto';
    overlay.style.top = 'auto';
    overlay.style.bottom = `${bottom}px`;
    overlay.style.maxHeight = `${maxHeight}px`;
  }

  function lockPlayerOverlay() {
    document.documentElement.classList.add(OVERLAY_LOCK_CLASS);
    const playerContainer = document.querySelector('[class*="player-container"]');
    if (playerContainer) {
      playerContainer.classList.forEach((className) => {
        if (className.includes('overlayHidden')) {
          playerContainer.classList.remove(className);
        }
      });
    }
  }

  function unlockPlayerOverlay() {
    document.documentElement.classList.remove(OVERLAY_LOCK_CLASS);
    stopOverlayKeepAlive();
  }

  /**
   * Keeps cast overlay visible without a 350ms poll while the panel is open.
   */
  function stopOverlayKeepAlive() {
    if (overlayTimer) {
      window.clearInterval(overlayTimer);
      overlayTimer = null;
    }
    if (overlayObserver) {
      overlayObserver.disconnect();
      overlayObserver = null;
    }
  }

  function startOverlayKeepAlive() {
    stopOverlayKeepAlive();
    if (!overlayOpen) return;
    lockPlayerOverlay();
    positionCastBubble();
    const playerContainer = document.querySelector('[class*="player-container"]');
    if (!playerContainer) return;
    overlayObserver = new MutationObserver(() => {
      if (!overlayOpen) {
        stopOverlayKeepAlive();
        return;
      }
      lockPlayerOverlay();
      positionCastBubble();
    });
    overlayObserver.observe(playerContainer, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  function armDismissGuard() {
    dismissGuardUntil = Date.now() + 500;
  }

  function isDismissGuardActive() {
    return Date.now() < dismissGuardUntil;
  }

  /**
   * @param {Array<{name:string, character:string, photo:string|null}>} cast
   * @returns {string}
   */
  function renderCastGridHtml(cast) {
    if (!cast.length) {
      return `<div class="mystremio-cast-status">${msT('No cast information found')}</div>`;
    }

    const cards = cast
      .map((member) => {
        const photoHtml = member.photo
          ? `<img class="mystremio-cast-photo" src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)}" loading="lazy" />`
          : '<div class="mystremio-cast-photo-placeholder"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path><path d="M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"></path></svg></div>';

        return `
          <article class="mystremio-cast-card">
            <div class="mystremio-cast-photo-wrap">${photoHtml}</div>
            <div class="mystremio-cast-meta">
              <div class="mystremio-cast-name">${escapeHtml(member.name)}</div>
              ${member.character ? `<div class="mystremio-cast-character">${escapeHtml(member.character)}</div>` : ''}
            </div>
          </article>
        `;
      })
      .join('');

    return cards;
  }

  /**
   * Ensures the overlay root exists in the DOM.
   * @returns {HTMLElement}
   */
  function ensureOverlayRoot() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'mystremio-player-panel';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', msT('Cast'));
    overlay.innerHTML = `
      <div class="mystremio-panel-header">
        <span class="mystremio-panel-title">${msT('Cast')}</span>
        <button type="button" class="mystremio-panel-icon-btn" data-mystremio-cast-close aria-label="${msT('Close')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg></button>
      </div>
      <div class="mystremio-cast-body" data-mystremio-cast-body>
        <div class="mystremio-cast-status">${msT('Loading cast…')}</div>
      </div>
    `;

    overlay.querySelector('[data-mystremio-cast-close]')?.addEventListener('click', (event) => {
      stopEvent(event);
      closeOverlay();
    });

    document.body.appendChild(overlay);
    return overlay;
  }

  /**
   * @param {string} html
   */
  function setOverlayBodyHtml(html) {
    const body = document.querySelector(`#${OVERLAY_ID} [data-mystremio-cast-body]`);
    if (body) body.innerHTML = html;
  }

  /**
   * Loads cast data and renders the overlay content.
   * @returns {Promise<void>}
   */
  async function loadOverlayContent() {
    const generation = ++fetchGeneration;
    setOverlayBodyHtml(`<div class="mystremio-cast-status">${msT('Loading cast…')}</div>`);

    const imdbId = extractImdbFromRoute();
    if (!imdbId) {
      setOverlayBodyHtml(
        `<div class="mystremio-cast-status error">${msT('Could not find an IMDb id in the player route.')}</div>`
      );
      return;
    }

    const apiKey = await getTmdbApiKey();
    if (!apiKey) {
      setOverlayBodyHtml(
        `<div class="mystremio-cast-status error">${msT('Add a TMDB API key in Settings → MyStremio → Plugins')}</div>`
      );
      return;
    }

    try {
      const cast = await fetchCastFromTmdb(imdbId, apiKey);
      if (generation !== fetchGeneration || !overlayOpen) return;
      setOverlayBodyHtml(renderCastGridHtml(cast));
    } catch (error) {
      if (generation !== fetchGeneration || !overlayOpen) return;
      setOverlayBodyHtml(
        `<div class="mystremio-cast-status error">${escapeHtml(error.message ? msT(error.message) : msT('Failed to load cast.'))}</div>`
      );
    }
  }

  function bindOverlayHandlers() {
    if (outsideHandler) return;

    outsideHandler = (event) => {
      if (!overlayOpen) return;
      const overlay = document.getElementById(OVERLAY_ID);
      const button = document.getElementById(BTN_ID);
      const target = event.target;
      if (!(target instanceof Node) || !overlay) return;
      if (button && button.contains(target)) {
        dismissGuardUntil = 0;
        return;
      }
      if (overlay.contains(target)) return;
      if (isDismissGuardActive()) {
        stopEvent(event);
        return;
      }

      // Block play/pause on the video surface; only close the cast bubble.
      armDismissGuard();
      stopEvent(event);
      closeOverlay();
    };

    keyHandler = (event) => {
      if (!overlayOpen) return;
      if (event.key === 'Escape') {
        stopEvent(event);
        closeOverlay();
      }
    };

    document.addEventListener('pointerdown', outsideHandler, true);
    document.addEventListener('mousedown', outsideHandler, true);
    document.addEventListener('click', outsideHandler, true);
    document.addEventListener('keydown', keyHandler, true);

    wheelHandler = (event) => {
      if (!overlayOpen) return;
      const overlay = document.getElementById(OVERLAY_ID);
      const target = event.target;
      if (!(target instanceof Node) || !overlay) return;
      if (!overlay.contains(target)) return;
      event.stopPropagation();
      const scroller = overlay.querySelector('[data-mystremio-cast-body]');
      if (!scroller) return;
      const delta = Number(event.deltaY) || 0;
      const atTop = scroller.scrollTop <= 0 && delta < 0;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 && delta > 0;
      if (atTop || atBottom) event.preventDefault();
    };
    document.addEventListener('wheel', wheelHandler, { capture: true, passive: false });
  }

  function unbindOverlayHandlers() {
    if (outsideHandler) {
      document.removeEventListener('pointerdown', outsideHandler, true);
      document.removeEventListener('mousedown', outsideHandler, true);
      document.removeEventListener('click', outsideHandler, true);
      outsideHandler = null;
    }
    if (keyHandler) {
      document.removeEventListener('keydown', keyHandler, true);
      keyHandler = null;
    }
    if (wheelHandler) {
      document.removeEventListener('wheel', wheelHandler, true);
      wheelHandler = null;
    }
  }

  function openOverlay() {
    if (!isCastOverlayEnabled()) return;

    injectStyles();
    ensureOverlayRoot();
    overlayOpen = true;
    fetchGeneration += 1;

    const overlay = document.getElementById(OVERLAY_ID);
    overlay?.classList.add('open');
    document.getElementById(BTN_ID)?.classList.add('active');
    lockPlayerOverlay();
    startOverlayKeepAlive();
    positionCastBubble();
    requestAnimationFrame(() => {
      if (overlayOpen) positionCastBubble();
    });
    bindOverlayHandlers();
    loadOverlayContent()
      .catch(() => {})
      .finally(() => {
        if (overlayOpen) positionCastBubble();
      });
  }

  function closeOverlay() {
    overlayOpen = false;
    fetchGeneration += 1;
    document.getElementById(OVERLAY_ID)?.classList.remove('open');
    document.getElementById(BTN_ID)?.classList.remove('active');
    unlockPlayerOverlay();
    unbindOverlayHandlers();
  }

  /**
   * @param {Element} button
   */
  function bindButtonHandler(button) {
    if (!button || button.dataset.mystremioCastOverlayBound === '1') return;
    button.dataset.mystremioCastOverlayBound = '1';

    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (overlayOpen) closeOverlay();
      else openOverlay();
    });
  }

  function removeUi() {
    closeOverlay();
    document.getElementById(BTN_ID)?.remove();
    document.getElementById(OVERLAY_ID)?.remove();
  }

  /**
   * Places the Cast button in a stable slot: after Contribute (if present), else before menu.
   * @param {Element} button
   * @param {Element} container
   */
  function placeCastButton(button, container) {
    if (button && container && !container.contains(button)) container.appendChild(button);
    window.__stremioCustomLayoutPlayerButtons?.();
  }

  /**
   * @param {Element|null} button
   * @param {Element} container
   * @returns {boolean}
   */
  function isCastButtonPlaced(button, container) {
    if (!button || !container || !container.contains(button)) return false;
    const menuButton = container.querySelector('[class*="control-bar-buttons-menu-button"]');
    const contribute = document.getElementById(CONTRIBUTE_BTN_ID);
    if (contribute && container.contains(contribute)) {
      return button.previousElementSibling === contribute;
    }
    if (menuButton && container.contains(menuButton)) {
      return button.nextElementSibling === menuButton;
    }
    return true;
  }

  function ensureButton() {
    if (!isCastOverlayEnabled()) {
      removeUi();
      return;
    }

    if (!isPlayerRoute()) {
      removeUi();
      return;
    }

    injectStyles();

    const container = document.querySelector(
      '[class*="player-container"] [class*="control-bar-buttons-container"]'
    );
    if (!container) return;

    let button = document.getElementById(BTN_ID);
    if (button && isStaleButton(button)) {
      button.remove();
      button = null;
    }

    if (!button) {
      const template = getButtonTemplate();
      if (template) {
        button = template.cloneNode(true);
        button.classList.remove('disabled');
        button.removeAttribute('tabindex');
        button.querySelectorAll('[class*="button-container"]').forEach((el) => el.remove());
      } else {
        button = document.createElement('button');
        button.type = 'button';
      }

      button.id = BTN_ID;
      button.title = msT('Cast');
      button.setAttribute('aria-label', msT('Cast'));
      replaceButtonIcon(button);
      placeCastButton(button, container);
    } else if (!isCastButtonPlaced(button, container)) {
      placeCastButton(button, container);
    }

    bindButtonHandler(button);
  }

  function ensureAll() {
    if (!isCastOverlayEnabled()) {
      removeUi();
      return;
    }
    ensureButton();
  }

  function scheduleEnsure() {
    if (ensureTimer) window.clearTimeout(ensureTimer);
    ensureTimer = window.setTimeout(() => {
      ensureTimer = null;
      ensureAll();
    }, 150);
  }

  function bindLayoutObserver() {
    if (layoutObserver || isOverlayHidden()) return;
    const target =
      document.querySelector('[class*="player-container"]') || document.documentElement;
    layoutObserver = new MutationObserver(() => {
      if (isOverlayHidden()) return;
      scheduleEnsure();
    });
    layoutObserver.observe(target, { childList: true, subtree: true });
  }

  function stopLayoutObserver() {
    if (layoutObserver) {
      layoutObserver.disconnect();
      layoutObserver = null;
    }
    if (ensureTimer) {
      window.clearTimeout(ensureTimer);
      ensureTimer = null;
    }
  }

  function syncLayoutWorkToChrome() {
    if (!isPlayerRoute() || !isCastOverlayEnabled()) {
      stopLayoutObserver();
      stopUiWatcher();
      return;
    }
    if (isOverlayHidden()) {
      stopLayoutObserver();
      return;
    }
    bindLayoutObserver();
    startUiWatcher();
    scheduleEnsure();
  }

  function bindChromeIdleWatcher() {
    if (chromeIdleWatcher || typeof MutationObserver === 'undefined') return;
    const target = document.querySelector('[class*="player-container"]');
    if (!target) return;
    chromeIdleWatcher = new MutationObserver(() => syncLayoutWorkToChrome());
    chromeIdleWatcher.observe(target, { attributes: true, attributeFilter: ['class'] });
  }

  function stopChromeIdleWatcher() {
    if (chromeIdleWatcher) {
      chromeIdleWatcher.disconnect();
      chromeIdleWatcher = null;
    }
  }

  function startUiWatcher() {
    if (uiWatcher || isOverlayHidden()) return;
    uiWatcher = window.setInterval(() => {
      if (!isCastOverlayEnabled()) {
        teardown();
        return;
      }
      if (!isPlayerRoute()) {
        stopUiWatcher();
        return;
      }
      if (isOverlayHidden()) return;
      ensureButton();
    }, 2500);
  }

  function stopUiWatcher() {
    if (!uiWatcher) return;
    window.clearInterval(uiWatcher);
    uiWatcher = null;
  }

  /**
   * Soft leave: stop watchers/UI without destroying bootstrap listeners.
   */
  function suspendRuntime() {
    closeOverlay();
    removeUi();
    unlockPlayerOverlay();
    stopUiWatcher();
    stopLayoutObserver();
    stopChromeIdleWatcher();
  }

  function teardown() {
    suspendRuntime();
    document.getElementById(STYLE_ID)?.remove();
    window.__stremioCastOverlayReady = false;
  }

  window.__stremioCastOverlayUnload = teardown;

  if (!isCastOverlayEnabled()) {
    teardown();
    return;
  }

  if (window.__stremioCastOverlayReady === PLUGIN_VERSION) return;
  window.__stremioCastOverlayReady = PLUGIN_VERSION;

  if (!window.__stremioCastOverlayBootstrapped) {
    window.__stremioCastOverlayBootstrapped = true;
    ensureAll();
    window.addEventListener('resize', () => {
      if (overlayOpen) positionCastBubble();
    });
    document.addEventListener('stremio-custom-playback-route', scheduleEnsure);
    document.addEventListener('stremio-custom-bootstrap-ready', scheduleEnsure);
    document.addEventListener('stremio-custom-route-change', () => {
      if (!isPlayerRoute()) {
        suspendRuntime();
        return;
      }
      if (overlayOpen) closeOverlay();
      bindChromeIdleWatcher();
      syncLayoutWorkToChrome();
      window.setTimeout(ensureAll, 300);
    });
    document.addEventListener('stremio-custom-playback-stopped', () => {
      suspendRuntime();
    });
    document.addEventListener('stremio-custom-stream-started', () => {
      bindChromeIdleWatcher();
      syncLayoutWorkToChrome();
    });
    bindChromeIdleWatcher();
    syncLayoutWorkToChrome();
  }

  console.info('[StremioCustom] Cast overlay plugin ready.');
})();
