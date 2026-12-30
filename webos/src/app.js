// The TV app: routes, pages and what the remote does on them. State comes from stremio-core (transport.js);
// the routes are the core's own deep links (#/detail/..., #/player/..., #/discover/...), so Back is history.
//
// One system for the whole app:
//   - the top bar switches pages,
//   - a page shows content and at most a few buttons,
//   - every choice (a filter, a setting, what to do with an addon) opens the side panel (openMenu),
//   - every text entry happens in a dialog (openDialog), where OK on a field starts typing.
(function () {
  'use strict';
  var L = window.Logic, C = window.Core, N = window.Nav, P = window.Player, D = window.Data, Profiles = window.Profiles, Screensaver = window.Screensaver, Loader = window.Loader;
  var $ = function (id) { return document.getElementById(id); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ESC[c]; }); }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  // What Stremio translates itself, with its own texts (msS): types, its official catalogs, genres, filter names.
  function typeName(type) { return msS('TYPE_' + type, cap(type)); }
  function catalogName(c, addon) {
    var id = addon && addon.manifest && addon.manifest.id;
    return id ? msS('CATALOG_' + id.split('.').join('_') + '_' + c.id, c.name || c.id) : (c.name || c.id);
  }
  function genreName(name) { return msS(name, name); }
  // Line icons, one set at one size and stroke (see .ico), in place of characters like ▶ or ⚙.
  var ICONS = {
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.5"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
    // The settings pages, beside their names in the menu (as on Windows).
    sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    puzzle: '<path d="M10 4a2 2 0 0 1 4 0v2h4v4h-2a2 2 0 0 0 0 4h2v4h-4v-2a2 2 0 0 0-4 0v2H6v-4h2a2 2 0 0 0 0-4H6V6h4z"/>',
    sparkle: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
    film: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5v.01"/>'
  };
  function ico(name, cls) { return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }

  // The toggle buttons of Stremio's title page (Library, Watched, Like, Love), with the official Stremio icons (512 grid).
  var GLYPHS = {
    "library-outline": "<path d=\"M419.17 176.21H92.87a28.92 28.92 0 0 0-28.9 28.9v198.3a28.9 28.9 0 0 0 8.47 20.43 28.87 28.87 0 0 0 20.43 8.48h326.3c7.66 0 15.01-3.05 20.43-8.48a28.9 28.9 0 0 0 8.47-20.43v-198.3c.01-3.8-.73-7.56-2.19-11.07a28.8 28.8 0 0 0-6.26-9.38 29.1 29.1 0 0 0-9.38-6.26c-3.51-1.44-7.26-2.2-11.07-2.19Z\" stroke=\"currentColor\" stroke-linejoin=\"round\" stroke-width=\"32\" fill=\"none\"/><path d=\"M144.06 80.21h224.02M112.07 128.21h288\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-miterlimit=\"10\" stroke-width=\"32\" fill=\"none\"/>",
    "library": "<path d=\"M368.08 90.1h-224a15.993 15.993 0 0 1-16-16 15.993 15.993 0 0 1 16-16h224c4.23 0 8.31 1.69 11.31 4.69s4.69 7.07 4.69 11.31-1.69 8.31-4.69 11.31-7.08 4.69-11.31 4.69M400.07 138.1h-288c-4.24 0-8.3-1.68-11.3-4.69-3-3-4.7-7.07-4.7-11.31s1.7-8.31 4.7-11.31 7.06-4.69 11.3-4.69h288c4.25 0 8.32 1.69 11.32 4.69s4.69 7.07 4.69 11.31-1.69 8.31-4.69 11.31c-3 3.01-7.07 4.69-11.32 4.69M419.18 442.1H92.87a45.06 45.06 0 0 1-31.7-13.2 45.1 45.1 0 0 1-13.2-31.7V198.9c.04-11.88 4.8-23.29 13.2-31.69a45.02 45.02 0 0 1 31.7-13.2h326.31c5.89-.02 11.73 1.14 17.17 3.41a44.4 44.4 0 0 1 14.53 9.79 45.3 45.3 0 0 1 13.2 31.69v198.3a45.04 45.04 0 0 1-13.2 31.7 45.08 45.08 0 0 1-31.7 13.2\" fill=\"currentColor\"/>",
    "add": "<path d=\"M256.1 112v288M400.1 256h-288\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"50\" fill=\"none\"/>",
    "eye": "<path d=\"M256.1 320c14.7 0 29.2-5.13 40.6-14.52 11.4-9.4 19.3-22.47 22.2-36.99 2.9-14.53.7-29.61-6.3-42.67-7.1-13.06-18.3-23.3-32-28.97s-28.9-6.42-43.2-2.12c-14 4.29-26.4 13.37-34.5 25.69-8.2 12.31-11.9 27.1-10.5 41.84 1.5 14.74 8 28.51 18.4 38.99 5.9 5.95 13 10.66 20.8 13.88 7.7 3.22 16 4.87 24.5 4.87\" fill=\"currentColor\"/><path d=\"M490.8 238.6c-26.4-40.9-60.8-75.7-99.3-100.5C349 110.6 301.9 96 255.7 96c-42.6 0-84.3 12.09-124.3 36.1-40.8 24.39-77.6 60.1-109.7 106.1a32.06 32.06 0 0 0-5.7 17.71c-.1 6.34 1.7 12.56 5.1 17.89 26.4 41.3 60.4 76.09 98.2 100.7 42.8 27.6 88.5 41.6 136.4 41.6 46.6 0 93.8-14.4 136.1-41.71 38.5-24.79 72.8-59.69 99.1-100.89 3.4-5.24 5.1-11.3 5.1-17.46 0-6.19-1.8-12.23-5.2-17.44M256.1 352c-14.3.02-28.2-3.13-41.2-9.19a98.2 98.2 0 0 1-33.2-25.87c-8.9-10.98-15.4-23.81-18.8-37.59-3.6-13.77-3.9-28.15-1.1-42.08 2.8-13.94 8.6-27.08 17-38.49 8.4-11.4 19.4-20.79 31.9-27.5 12.6-6.69 26.4-10.52 40.6-11.2 14.2-.69 28.3 1.77 41.5 7.22 17.4 7.34 32.5 19.64 43 35.4 9.7 14.46 15.3 31.25 16.1 48.6.8 17.36-3 34.6-11.3 49.93-8.2 15.32-20.3 28.13-35.3 37.08-14.8 8.93-31.9 13.67-49.2 13.69\" fill=\"currentColor\"/>",
    "checkmark": "<path d=\"M421 128 197 384l-96-96\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"60\" fill=\"none\"/>",
    "thumbs-up-outline": "<path d=\"M319.49 102.03a372.6 372.6 0 0 0-26.39 83.67c-.51 4.6 3.04 11.56 7.67 11.56l115.54 9.36-.17.52a32.84 32.84 0 0 1 28.58 32.59v.21c-.04 8.13-3.3 15.9-9.07 21.64a30.77 30.77 0 0 1-21.71 8.96l-19.25-.48-.11.29 30.76 1.14c8.16 0 15.99 3.24 21.75 9.01a30.74 30.74 0 0 1 9.01 21.75c0 8.15-3.24 15.96-9.01 21.74-5.76 5.76-13.59 9-21.75 9l-41.49-.85h-1.73l24.51.87a30.743 30.743 0 0 1 30.76 30.74c0 8.16-3.24 15.97-9.01 21.74-5.77 5.76-13.59 9-21.75 9l-12.62-.24-29.29-1.26 11.17 1.5a30.8 30.8 0 0 1 21.07 9.4c5.54 5.73 8.63 13.4 8.61 21.37a30.77 30.77 0 0 1-8.68 21.36 30.77 30.77 0 0 1-21.1 9.32l-57.31-2.65c-15.6 1.95-31.31 2.83-47.03 2.65-33.42.96-66.1-9.91-92.27-30.72h-61.57a61.65 61.65 0 0 1-43.5-18.04 61.54 61.54 0 0 1-18.01-43.5v-46.09c0-16.3 6.48-31.95 18.01-43.48a61.57 61.57 0 0 1 43.5-18.04h28.88c5.28-.04 10.47-1.41 15.06-3.99 4.61-2.59 7.01-7.65 9.79-12.14 0 0 9.77-16.73 34.76-59.98 24.98-43.25 73.1-108.38 80.77-123.77 5.7-.62 11.46.29 16.69 2.65a32.15 32.15 0 0 1 13.06 10.72 32.3 32.3 0 0 1 5.85 15.84c.5 5.71-.52 11.44-2.98 16.63\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"40\" fill=\"none\"/>",
    "thumbs-up": "<path d=\"M284.69 35.26c9.08-.99 18.29.47 26.69 4.25h-.01c8.39 3.77 15.74 9.77 21.23 17.48a53.8 53.8 0 0 1 9.65 25.55l.09.89v.04c.83 9.5-.84 19.02-4.84 27.6a350.5 350.5 0 0 0-22.23 66.27l102.48 8.31c2.25.18 4.43.77 6.46 1.7 9.92 2.44 19.06 7.78 26.2 15.54l.82.91.02.03c8.57 9.79 13.43 22.53 13.42 35.9v.32a52.64 52.64 0 0 1-5.67 23.49c.46.42.93.84 1.37 1.28l.45.44.02.03c9.61 9.62 15.22 22.88 15.22 36.95 0 14.08-5.6 27.34-15.22 36.96v.01a53 53 0 0 1-6.94 5.8 52.7 52.7 0 0 1 3.45 18.74c0 14.07-5.61 27.35-15.24 36.98-5.25 5.23-11.46 9.18-18.17 11.66 1.04 4.17 1.58 8.5 1.57 12.91-.01 13.34-5.07 25.96-13.8 35.42l-.87.9-.01.01c-8.95 9.23-20.88 14.59-33.34 15.29l-1.21.05c-.25.01-.49.01-.74.01l-.74-.02-55.73-2.57c-15.79 1.9-31.69 2.77-47.59 2.59-35.41.94-70.17-9.84-98.92-30.73h-55.07c-21.01-.01-41.33-8.22-56.61-23.14l-.73-.71c-15.39-15.39-24.22-36.5-24.22-58.71V317.6c0-22.23 8.84-43.32 24.22-58.71l.01-.02.73-.72c15.28-14.89 35.59-23.1 56.59-23.13h28.83c1.65-.01 3.27-.37 4.73-1.02.27-.4.63-.97 1.16-1.84.31-.52.59-.99.98-1.64.3-.52.65-1.11 1.03-1.72.01-.01.01-.03.02-.04.08-.13.19-.33.35-.6.31-.54.8-1.35 1.45-2.47 1.29-2.23 3.29-5.67 6.07-10.46 5.56-9.57 14.24-24.55 26.73-46.17l1.23-2.11c12.89-22.04 30.95-48.79 46.48-71.57 8.13-11.89 15.54-22.68 21.44-31.51 6.2-9.28 9.81-15.04 11-17.43l.3-.58c3.19-5.94 8.93-9.89 15.41-10.6m16.5 140.97c-.06 0-.12 0-.18-.01h-.35z\" fill=\"currentColor\"/>",
    "heart-outline": "<path d=\"M356.96 56c-67.62 0-100.95 72.75-100.95 72.75S222.67 56 155.04 56c-26.44.47-51.66 12.27-70.19 32.86-18.54 20.6-28.89 48.32-28.85 77.17-1.14 124.37 90.35 212.61 190.62 286.83 2.77 2.05 6.03 3.15 9.37 3.15 3.35 0 6.61-1.1 9.38-3.15 100.27-74.22 191.75-162.65 190.61-286.83.05-28.85-10.31-56.56-28.85-77.16C408.61 68.28 383.4 56.48 356.96 56\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"40\" fill=\"none\"/>",
    "heart": "<path d=\"M357.31 34.95c31.48.58 61.33 14.44 83.38 38.34l1.04 1.14h.01l1.03 1.17c21.42 24.39 33.28 56.72 33.29 90.23l.01 1.58c.44 135.21-99.51 228.9-199.13 302.63-6.12 4.53-13.43 6.99-20.94 6.99-7.56 0-14.85-2.47-20.96-7-100-74.01-200.35-167.96-199.1-304.2 0-34.05 12.24-66.88 34.32-91.41 22.15-24.62 52.47-38.89 84.44-39.47h.35c41.21 0 71.32 22.27 90.25 42.79 4.01 4.33 7.57 8.64 10.71 12.77 3.14-4.13 6.7-8.44 10.69-12.77 18.94-20.52 49.04-42.79 90.26-42.79z\" fill=\"currentColor\"/>"
  };
  function glyph(name, cls) { return '<svg class="' + cls + '" viewBox="0 0 512 512" aria-hidden="true">' + GLYPHS[name] + '</svg>'; }
  var TOGGLES = { library: ['library-outline', 'library', 'add'], watched: ['eye', null, 'checkmark'] };
  /**
   * A round icon button that shows a state, as on Windows: the icon alone; with the focus it shrinks and a ring shows
   * what OK does (+ or a check); once on, a yellow disc with a check (Library also fills its icon). Like and Love fill.
   */
  function toggleClass(variant, on) { return 'btn round tog' + (TOGGLES[variant] ? ' marks' : '') + (on ? ' on' : ''); }
  function toggleArt(variant, on) {
    var t = TOGGLES[variant];
    var art = t ? glyph(t[0], 'base') + (t[1] ? glyph(t[1], 'full') : '') : glyph(variant + (on ? '' : '-outline'), 'base');
    return '<span class="glyph"><span class="art">' + art + '</span>' +
      (t ? '<span class="tg-ring">' + glyph(t[2], '') + '</span><span class="tg-disc">' + glyph('checkmark', '') + '</span>' : '') + '</span>';
  }
  function toggle(variant, act, k, v, on, label) {
    return '<button class="' + toggleClass(variant, on) + '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + on + '" data-act="' + act + '"' +
      (v ? ' data-v="' + v + '"' : '') + ' data-k="' + k + '">' + toggleArt(variant, on) + '</button>';
  }

  var S = {};            // latest core state per model
  var route = L.parseRoute(location.hash), view = null;
  var memo = {};         // hash -> data-k of the element that had the focus when that page was left
  var items = {};        // data-k -> title shown on a card, for the hero
  var want = { board: 5, search: 5 }; // how many catalog rows are loaded so far
  var asked = {};        // catalog rows already requested from the core
  var paged = {};        // guards "load next page" requests
  var homeLoaded = false, detailSeason = null, detailRangeAt = null, autoPlay = null, autoWatch = null; // detailRangeAt: an episode id of the range a long season shows
  var featured = [], featuredSig = '', featuredAt = 0, searchQuery = '', searchTimer = 0, settingsCat = 'quick', addonPending = false;
  var lastKeyAt = 0, lastContent = null; // when the remote was last used; the page element that last had the focus

  // ---------------- what the user set up on this TV ----------------

  var PREFS = {
    posters: 'm', favAudio: [], favSubs: [],
    subsOrder: {}, // audio language -> the kinds of subtitles to show with it, best first (Logic.SUB_KINDS; 'off' at the end: else none)
    // Quick play, as on the desktop: resolutions and release qualities the user ticked (ids of Logic.RESOLUTIONS / QUALITIES).
    qpResolution: ['1080p'], qpQuality: [],
    autoskip: { intro: false, recap: false, credits: false, preview: false },
    keys: {}, // API keys: tmdb, mdblist, theintrodb, introdb
    // The plugins of the other platforms, as far as a TV has a use for them.
    metaPanel: true, covers: true, skipIntro: true, seekButtons: true, picture: true, castOverlay: true, playerInfo: true, streamUi: true, posterTitles: false,
    // What the plugins' own settings say (Settings > Plugins): skip sources, credits-to-end, stream grouping, Debrid Search merge, pages without poster titles.
    options: { introdb: true, theintrodb: true, aniskip: true, skipdb: true, chapters: true, creditsToEnd: false, groupByAddon: true, mergeDebrid: true, titlesBoard: true, titlesDiscover: true, titlesLibrary: true, titlesSearch: true },
    autoskipDelay: 10, // seconds AutoSkip counts down before it skips; 0 = at once
    dim: 0, // Dim: how much the player darkens the picture, in percent
    subsOpacity: 100, // how opaque the subtitles are, in percent (the player's Subtitles menu)
    torrentOk: false, // "Don't ask again" in the notice before a torrent plays
    screensaver: 5, // minutes without input until the screensaver starts; 0 = off
    sound: 'original', // the sound profile (LG and Android TV)
    oled: false, // OLED black: the page colour is pure black
  };
  // Kept per profile: the admin and an account without profiles use 'mystremio.tv', a member 'mystremio.tv.<profileId>'.
  var prefCacheKey = null, prefCacheRaw = null, prefCacheObj = null;
  function readPrefsObj() {
    var k = Profiles.prefsKey();
    var raw = localStorage.getItem(k);
    if (k === prefCacheKey && raw === prefCacheRaw && prefCacheObj) return prefCacheObj;
    prefCacheKey = k;
    prefCacheRaw = raw;
    try { prefCacheObj = JSON.parse(raw) || {}; } catch (e) { prefCacheObj = {}; }
    return prefCacheObj;
  }
  function pref(key) {
    var saved = readPrefsObj();
    return key in saved ? saved[key] : PREFS[key];
  }
  function setPref(key, value) {
    var saved = Object.assign({}, readPrefsObj());
    saved[key] = value;
    var k = Profiles.prefsKey(), raw = JSON.stringify(saved);
    localStorage.setItem(k, raw);
    prefCacheKey = k; prefCacheRaw = raw; prefCacheObj = saved;
    applyPrefs();
    pageHtml = null;
    schedule();
  }
  function applyPrefs() {
    document.body.className = 'posters-' + pref('posters');
    $('home').classList.toggle('nohero', !heroOn());
    $('home').classList.toggle('nopanel', !pref('metaPanel'));
    document.documentElement.classList.toggle('oled', pref('oled'));
    // Android TV: the app's own colour behind the page.
    if (window.__mystremioShell) window.__mystremioShell.send('win-set-oled', { enabled: pref('oled') });
    applyTitles();
  }
  // Hide Poster Titles plugin: no names under the posters on the pages ticked in its settings.
  var TITLE_PAGES = { home: 'titlesBoard', discover: 'titlesDiscover', library: 'titlesLibrary', search: 'titlesSearch' };
  function applyTitles() {
    var opt = TITLE_PAGES[route.name];
    document.body.classList.toggle('notitles', !!(opt && pref('posterTitles') && pref('options')[opt] !== false));
  }

  // What Settings > Content arranged (order and hidden catalogs / stream addons), in the format and under the key of Windows.
  var contentSaved = null;
  function content() { return contentSaved || (contentSaved = L.contentPrefs(localStorage.getItem('mystremio-content-v1'))); }
  function saveContent(prefs) {
    if (prefs === contentSaved) return;
    contentSaved = prefs;
    localStorage.setItem('mystremio-content-v1', JSON.stringify(prefs));
    pageHtml = null;
    schedule();
  }
  /** The Content key of a board, search or Discover catalog; its addon's address is only in the Discover link (Windows catalogKeyOf). */
  function catalogKeyOf(c) {
    var p = c.deepLinks.discover.split('?')[0].split('/').slice(2).map(decodeURIComponent);
    return L.catalogKey(p[0] || '', p[1] || c.type, p[2] || c.id);
  }
  /** What quick play has to know about this TV: audio it cannot decode, and how old its browser engine is. */
  function tvCaps() { return { undecodable: L.audioCaps(N.tv.edidType).undecodable, chrome: N.tv.chrome }; }

  function settings() { return (S.ctx && S.ctx.profile.settings) || {}; }
  // The Spotlight hero is an account setting (Settings > Interface), as on Windows.
  function heroOn() { return !!(settings().boardSpotlight || {}).enabled; }
  function updateSpotlight(change) { homeLoaded = false; updateSettings({ boardSpotlight: Object.assign({}, settings().boardSpotlight, change) }); }
  /**
   * The core delivers Spotlight titles only when the setting is on, and a new account starts with it off. The TV
   * switches it on once per account, unless the hero was switched off on this TV before it became an account setting.
   */
  function askSpotlight() {
    // The core resets the settings whenever the user changes, so only an "off" chosen on this TV (pref hero) keeps it off.
    if (S.ctx && settings().boardSpotlight && pref('hero') !== false && !heroOn()) updateSpotlight({ enabled: true });
  }
  function auth() { return S.ctx && S.ctx.profile.auth; }
  function hasServer() { var s = S.streaming_server; return !!(s && s.settings && s.settings.type === 'Ready'); }
  /**
   * Whether this device plays torrents itself: a TV from webOS 5 on (the app's torrent service, player.js startTorrent),
   * or Android TV, whose tv-shell.js sets the flag. A server on another device, set up in Settings, goes first.
   */
  function ownTorrents() {
    var s = S.streaming_server, at = s && s.selected && s.selected.transportUrl;
    if (hasServer() && !/^https?:\/\/(127\.0\.0\.1|localhost)[:\/]/i.test(at || '')) return false;
    return window.__mystremioTorrents === true || (/Web0S/i.test(navigator.userAgent) && /SmartTV/i.test(navigator.userAgent) && N.tv.chrome >= 68);
  }
  /** Says once (or until "Don't ask again") what playing a torrent means, before it starts: done(whether to play). */
  function askTorrent(done) {
    if (pref('torrentOk')) return done(true);
    var yes = false;
    openDialog('<h3>' + esc(msT('Play this torrent?')) + '</h3><p class="dim">' + esc(msT('While it plays, your device also uploads parts of the video to others, and your IP address is visible to them.')) + '</p>' +
      '<div class="btns" data-row><button class="btn main" data-act="play">' + esc(msT('Play')) + '</button><button class="btn" data-act="always">' + esc(msT('Don\'t ask again')) + '</button><button class="btn" data-act="cancel">' + esc(msT('Cancel')) + '</button></div>', function (name) {
      yes = name !== 'cancel';
      if (name === 'always') setPref('torrentOk', true);
      closeDialog();
    }, function () { done(yes); });
  }

  // ---------------- layers: toast, side panel, dialog ----------------

  var toastTimer;
  function toast(text, ms) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').hidden = true; }, ms || 4500);
  }

  var menuItems = [], menuPick = null, menuBack = null, menuClosed = null;
  /**
   * The side panel: a list to pick from. items: [{ label, value, on, tick }] or { heading }; tick (true / false) makes
   * the entry a switch with a check mark. pick(value) returns true
   * to keep it open. focusValue: the entry that gets the focus (default: the current choice, else the first).
   * { row: [items] } puts several entries side by side. { column: true } starts a new column: the panel grows wide and
   * each column scrolls on its own (left / right move between them). closed() runs when the panel goes away.
   */
  function openMenu(title, list, pick, focusValue, closed) {
    if ($('menu').hidden) menuBack = document.activeElement;
    $('menu').classList.remove('info');
    // One flat list; an entry of a row keeps its row's number for the layout.
    menuItems = [];
    list.forEach(function (it, n) { (it.row || [it]).forEach(function (x) { menuItems.push(it.row ? Object.assign({ inRow: n }, x) : x); }); });
    menuPick = pick;
    menuClosed = closed || null;
    var button = function (it, i) {
      if (it.slider) return '<button data-i="' + i + '" class="mslider" role="slider" aria-label="' + esc(it.label) + '" aria-valuemin="' + it.slider.min + '" aria-valuemax="' + it.slider.max + '" aria-valuenow="' + it.slider.value + '">' + sliderInner(it) + '</button>';
      var p = it.person;
      if (p) return '<button data-i="' + i + '" class="person"><i>' + esc(Facts.initials(p.name)) + (p.photo ? '<img alt="" src="' + esc(p.photo) + '" onerror="this.remove()">' : '') +
        '</i><span><b>' + esc(p.name) + '</b>' + (p.role ? '<small>' + esc(p.role) + '</small>' : '') + '</span></button>';
      return '<button data-i="' + i + '"' + (it.on ? ' class="on"' : '') + (it.open === undefined ? '' : ' aria-expanded="' + it.open + '"') + '>' + (it.tick === undefined ? '' : '<i class="tick">' + (it.tick ? ico('check') : '') + '</i>') + '<span>' + esc(it.label) + '</span>' + (it.note ? '<em>' + esc(it.note) + '</em>' : '') + (it.open === undefined ? '' : ico('down', 'end')) + '</button>';
    };
    var cols = menuItems.some(function (it) { return it.column; }), foot = menuItems.some(function (it) { return it.foot; });
    $('menu').classList.toggle('cols', cols);
    $('menu').classList.toggle('split', foot);
    $('menu').innerHTML = '<h3>' + esc(title) + '</h3>' + (cols ? '<div class="mcols"><div class="mcol scroll">' : foot ? '<div class="mtop scroll">' : '') + menuItems.map(function (it, i) {
      var before = menuItems[i - 1], after = menuItems[i + 1];
      if (it.column) return '</div><div class="mcol scroll">';
      if (it.foot) return '</div><div class="mfoot scroll">';
      if (it.inRow === undefined) return it.heading ? '<p class="dim">' + esc(it.heading) + '</p>' : button(it, i);
      return (before && before.inRow === it.inRow ? '' : '<div class="mrow" data-row>') + button(it, i) + (after && after.inRow === it.inRow ? '' : '</div>');
    }).join('') + (cols ? '</div></div>' : foot ? '</div>' : '');
    $('menu').hidden = false;
    var at = menuItems.map(function (it) { return it.value; }).indexOf(focusValue);
    if (!(focusValue !== undefined && N.focus($('menu').querySelector('[data-i="' + at + '"]'))) && !N.focus($('menu').querySelector('button.on'))) N.first($('menu'));
  }
  /** A slider in the side panel: { label, slider: { value, min, max, step, text(value), pick } }; its own pick, else the panel's, gets each new value. */
  function sliderInner(it) {
    var s = it.slider, pct = (s.value - s.min) / (s.max - s.min) * 100;
    return '<span>' + esc(it.label) + '</span><em>' + esc(s.text(s.value)) + '</em><i><b style="width:' + pct + '%"></b></i>';
  }
  function setSlider(el, value) {
    var it = menuItems[el.getAttribute('data-i')], s = it.slider;
    value = Math.max(s.min, Math.min(s.max, Math.round(value / s.step) * s.step));
    if (value === s.value) return;
    s.value = value;
    el.innerHTML = sliderInner(it);
    el.setAttribute('aria-valuenow', value);
    (s.pick || menuPick)(value);
  }
  /** Left/right and the Magic Remote's wheel move a focused slider one step; true when the key was used. */
  function sliderKey(key, e) {
    var el = document.activeElement, wheel = e && e.type === 'wheel';
    if (!el || !el.classList.contains('mslider') || $('menu').hidden) return false;
    var dir = key === 'Right' || (wheel && key === 'Up') ? 1 : key === 'Left' || (wheel && key === 'Down') ? -1 : 0;
    if (!dir) return false;
    setSlider(el, menuItems[el.getAttribute('data-i')].slider.value + dir * menuItems[el.getAttribute('data-i')].slider.step);
    return true;
  }
  function closeMenu() {
    if ($('menu').hidden) return false;
    $('menu').hidden = true;
    focusBack(menuBack);
    if (menuClosed) { var closed = menuClosed; menuClosed = null; closed(); }
    return true;
  }
  /** Back to the element a panel or dialog was opened from; the page may have been redrawn meanwhile. */
  function focusBack(el) {
    var k = el && el.getAttribute && el.getAttribute('data-k');
    if (!N.focus(el && el.isConnected ? el : null) && !(k && N.focus(byKey(document, k)))) ensureFocus();
  }
  $('menu').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    // A slider: a pointer click sets the value where it hit the track; OK closes the panel.
    if (b && b.classList.contains('mslider') && e.detail) {
      var it = menuItems[b.getAttribute('data-i')].slider, r = b.querySelector('i').getBoundingClientRect();
      return setSlider(b, it.min + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (it.max - it.min));
    }
    if (b && b.classList.contains('mslider')) return closeMenu();
    if (b && !menuPick(menuItems[b.getAttribute('data-i')].value)) closeMenu();
  });
  // A pointer click outside an open panel or dialog closes it and does nothing else, as a mouse click on Windows.
  document.addEventListener('click', function (e) {
    if (!e.detail) return; // OK on the focus, not the pointer
    var dialog = !$('dialog').hidden && !e.target.closest('#dialog .box'), menu = !$('menu').hidden && !e.target.closest('#menu');
    if (!(dialog ? closeDialog(true) : menu && closeMenu())) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  var dialogAct = null, dialogClosed = null, dialogBack = null;
  /** A dialog for text entry. act(name) gets the data-act of a pressed button; closed(byUser) runs when it goes away,
   *  byUser true when Back, OK or a click outside closed it (not a page change or a login). */
  function openDialog(html, act, closed) {
    closeMenu();
    if ($('dialog').hidden) dialogBack = document.activeElement;
    dialogAct = act;
    dialogClosed = closed;
    $('dialog').innerHTML = '<div class="box">' + html + '</div>';
    $('dialog').hidden = false;
    N.first($('dialog'));
  }
  function closeDialog(byUser) {
    if ($('dialog').hidden) return false;
    $('dialog').hidden = true;
    $('dialog').innerHTML = '';
    if (dialogClosed) dialogClosed(byUser === true);
    dialogClosed = null;
    focusBack(dialogBack);
    return true;
  }
  /** A text field: the holder takes the focus, OK on it starts typing (nav.js ends it). */
  function field(k, label, value, type) {
    return '<div class="field" tabindex="0"><small>' + esc(label) + '</small><input tabindex="-1" data-k="' + k + '" type="' + (type || 'text') + '" value="' + esc(value || '') + '"></div>';
  }
  function fieldValue(k) { var i = byKey($('dialog'), k); return i ? i.value.trim() : ''; }
  $('dialog').addEventListener('click', function (e) {
    var holder = e.target.closest('.field'), b = e.target.closest('[data-act]');
    if (holder) holder.querySelector('input').focus();
    else if (b && dialogAct) dialogAct(b.getAttribute('data-act'));
  });

  function byKey(root, k) {
    var all = root.querySelectorAll('[data-k]');
    for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-k') === k) return all[i];
    return null;
  }
  function hashKey() { return location.hash.replace(/^#?\/?$/, '#/'); }
  /**
   * Something must always have the focus, or the remote does nothing. While a page is still loading the
   * focus waits on the top bar ("parked") and moves into the page once there is something to focus.
   */
  var parked = false, enteredAt = 0, fromTitle = false;
  function ensureFocus() {
    var a = document.activeElement;
    if (!$('dialog').hidden || !$('menu').hidden || Profiles.isOpen() || Loader.active()) return;
    // The loader's button keeps the focus while that screen fades out; it counts as no focus.
    if (a && a !== document.body && a.getClientRects().length && !parked && !a.closest('#loader')) return;
    var root = P.active() ? $('player') : route.name === 'home' ? $('home') : $('page');
    var k = memo[hashKey()];
    // Coming back to a page, the focus returns to where it was; that element gets a moment to load.
    var waitForIt = k && !byKey(root, k) && Date.now() - enteredAt < 2000;
    // A title page starts on its main button, not on the first genre.
    if ((k && N.focus(byKey(root, k))) || (!waitForIt && (N.focus(byKey(root, 'watch')) || N.first(root)))) parked = false;
    else parked = N.first($('nav'));
  }

  // ---------------- account ----------------

  function loginWithPhone() {
    var timer = 0, shown = false, sent = false;
    C.dispatch({ action: 'Load', args: { model: 'Link' } }, 'auth_link');
    openDialog('<h3>' + msT('Log in with your phone') + '</h3><div id="link"><p class="dim">' + msT('Getting a code…') + '</p></div><div class="btns" data-row><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>',
      closeDialog, function () { clearInterval(timer); C.dispatch({ action: 'Unload' }, 'auth_link'); });
    // The core creates a code at link.stremio.com; once the account is confirmed there, it hands out the login.
    timer = setInterval(function () {
      C.getState('auth_link').then(function (st) {
        var box = $('link');
        if (!box || !st || !st.code) return;
        if (st.code.type === 'Err') { box.innerHTML = '<p class="dim">' + msT('No code could be created. Check the network, or log in with e-mail.') + '</p>'; return; }
        if (st.code.type !== 'Ready') return;
        var c = st.code.content;
        if (!shown) {
          shown = true;
          box.innerHTML = (/^(https?:|data:image)/.test(c.qrcode) ? '<img class="qr" alt="" src="' + esc(c.qrcode) + '" onerror="this.remove()">' : '') +
            '<p>' + msT('Scan the code, or open {site} on a phone or computer and enter this code', { site: '<b>' + esc(String(c.link).replace(/^https?:\/\//, '').replace(/[/?].*$/, '')) + '</b>' }) + '</p><p class="code">' + esc(c.code) + '</p><p class="dim">' + msT('This TV logs in by itself as soon as you have confirmed.') + '</p>';
        }
        if (st.data && st.data.type === 'Ready' && st.data.content.authKey && !sent) {
          sent = true;
          C.dispatch({ action: 'Ctx', args: { action: 'Authenticate', args: { type: 'LoginWithToken', token: st.data.content.authKey } } });
        } else if (!sent) C.dispatch({ action: 'Link', args: { action: 'ReadData' } }, 'auth_link');
      });
    }, 3000);
  }
  function loginWithEmail() {
    openDialog('<h3>' + msT('Log in with e-mail') + '</h3>' + field('email', msT('E-mail'), '', 'email') + field('password', msT('Password'), '', 'password') +
      '<div class="btns" data-row><button class="btn main" data-act="login">' + msT('Log in') + '</button><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>', function (act) {
      if (act === 'cancel') return closeDialog();
      if (!fieldValue('email') || !byKey($('dialog'), 'password').value) return toast(msT('Enter e-mail and password'));
      C.dispatch({ action: 'Ctx', args: { action: 'Authenticate', args: { type: 'Login', email: fieldValue('email'), password: byKey($('dialog'), 'password').value, facebook: false } } });
      toast(msT('Logging in…'));
    });
  }
  function accountMenu() {
    var a = auth(), many = Profiles.list(a).length > 1;
    openMenu(a ? (many ? Profiles.current().name : a.user.email) : msT('Stremio account'), a
      ? [{ heading: msT('Addons, library and watch progress are synced with this account.') }].concat(many ? [{ label: msT('Switch profile'), value: 'switch' }] : [], [{ label: msT('Log out'), value: 'logout' }])
      : [{ heading: msT('Log in to bring your addons, library and watch progress to this TV.') }, { label: msT('Log in with your phone'), value: 'phone' }, { label: msT('Log in with e-mail and password'), value: 'email' }],
      function (v) {
        if (v === 'logout') Profiles.logout();
        // After the panel has closed, so the next layer returns the focus to the account button.
        else setTimeout(v === 'switch' ? switchProfile : v === 'phone' ? loginWithPhone : loginWithEmail, 0);
      });
  }
  $('account').addEventListener('click', accountMenu);

  // ---------------- profiles (profiles.js): who is watching ----------------

  function switchProfile() { Profiles.open({ dismissable: true, auth: auth() }); }

  // ---------------- manage profiles (Settings > Account), as Windows' Settings > Manage Profiles ----------------

  /** Sends one change to the account; the settings are drawn again from the list read back. false when it failed. */
  function saveProfile(change) {
    return change(auth().key).then(function () {
      $('nav').querySelector('a[href="#/addons"]').hidden = addonsLocked();
      schedule();
      return true;
    }, function (e) { toast(msT('Could not save profile: {error}', { error: e.message })); return false; });
  }
  function pinFields() {
    return field('pin', msT('PIN'), '', 'password') + field('repeat', msT('Repeat PIN'), '', 'password');
  }
  /** The PIN pair of the open dialog, or undefined (and a toast) when it is not usable. */
  function pinTyped() {
    var pin = fieldValue('pin'), problem = Profiles.pinProblem(pin, fieldValue('repeat'));
    if (problem) return void toast(problem);
    return pin;
  }
  function addProfile() {
    var clone = true;
    openDialog('<h3>' + msT('Add profile') + '</h3><p class="dim">' + msT('The PIN is optional: 4 digits that lock the profile.') + '</p>' + field('name', msT('Name'), '') + pinFields() +
      '<div class="btns" data-row><button class="btn" data-act="clone">' + msT('Copy my addons: On') + '</button></div>' +
      '<div class="btns" data-row><button class="btn main" data-act="add">' + msT('Add profile') + '</button><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>', function (act) {
      if (act === 'cancel') return closeDialog();
      if (act === 'clone') { clone = !clone; $('dialog').querySelector('[data-act="clone"]').textContent = clone ? msT('Copy my addons: On') : msT('Copy my addons: Off'); return; }
      var name = fieldValue('name'), pin = pinTyped();
      if (!name) return toast(msT('Enter a name'));
      if (pin === undefined) return;
      var fields = { name: name.slice(0, 40), cloneAddons: clone, canManageAddons: true };
      if (pin) fields.pin = pin;
      saveProfile(function (key) { return Profiles.createProfile(fields, key); }).then(function (ok) { if (ok) { closeDialog(); toast(msT('Added {name}', { name: fields.name })); } });
    });
  }
  /** The side panel of one profile: what Windows' profile form offers. */
  function profileMenu(id, focusValue) {
    var p = Profiles.list().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var update = function (fields, done) { return saveProfile(function (key) { return Profiles.updateProfile(id, fields, key); }).then(function (ok) { if (ok && done) done(); }); };
    var list = [{ label: msT('Name: {name}', { name: p.name }), value: 'name' }, { label: msT('Avatar'), value: 'avatar' }, { label: p.hasPin ? msT('Change the PIN') : msT('Set a PIN'), value: 'pin' }]
      .concat(p.hasPin ? [{ label: msT('Remove PIN'), value: 'pin-off' }] : [])
      .concat(p.isAdmin ? [] : [{ label: msT('Allow profile to manage addons'), value: 'addons', tick: p.canManageAddons }, { label: msT('Delete profile'), value: 'delete' }]);
    openMenu(p.name, list, function (v) {
      if (v === 'addons') { update({ canManageAddons: !p.canManageAddons }, function () { if (!$('menu').hidden) profileMenu(id, 'addons'); }); return true; }
      if (v === 'pin-off') return void update({ pin: '' }, function () { toast(msT('PIN removed')); });
      // After the panel has closed, so the dialog returns the focus to the profile's row.
      setTimeout(function () {
        if (v === 'name') {
          openDialog('<h3>' + msT('Name') + '</h3>' + field('name', msT('Name'), p.name) + '<div class="btns" data-row><button class="btn main" data-act="save">' + msT('Save') + '</button><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>', function (act) {
            var name = fieldValue('name');
            if (act === 'cancel') return closeDialog();
            if (!name) return toast(msT('Enter a name'));
            update({ name: name.slice(0, 40) }, closeDialog);
          });
        } else if (v === 'pin') {
          openDialog('<h3>' + (p.hasPin ? msT('Change the PIN') : msT('Set a PIN')) + '</h3><p class="dim">' + msT('4 digits that lock {name}.', { name: esc(p.name) }) + '</p>' + pinFields() +
            '<div class="btns" data-row><button class="btn main" data-act="save">' + msT('Save PIN') + '</button><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>', function (act) {
            if (act === 'cancel') return closeDialog();
            var pin = pinTyped();
            if (pin === '') return toast(msT('Enter 4 digits'));
            if (pin !== undefined) update({ pin: pin }, function () { closeDialog(); toast(msT('PIN saved')); });
          });
        } else if (v === 'avatar') {
          var tiles = '';
          for (var i = 0; i < Profiles.AVATAR_COUNT; i++) {
            var url = Profiles.avatarUrl({ avatar: i });
            tiles += (i % 6 ? '' : (i ? '</div>' : '') + '<div class="avatars" data-row>') +
              '<button class="av' + (url === p.avatarUrl ? ' on' : '') + '" data-act="av' + i + '" aria-label="' + msT('Avatar {n}', { n: i + 1 }) + '"><img alt="" src="' + url + '"></button>';
          }
          openDialog('<h3>' + msT('Avatar of {name}', { name: esc(p.name) }) + '</h3>' + tiles + '</div><div class="btns" data-row><button class="btn" data-act="cancel">' + msT('Cancel') + '</button></div>', function (act) {
            if (act === 'cancel') return closeDialog();
            var fields = { avatar: Number(act.slice(2)) };
            // A Gravatar set in the official app would otherwise keep winning over the picked avatar.
            if (p.avatarUrl && p.avatarUrl.indexOf('stremio.com/images/avatars/') < 0) fields.gravatarHash = '';
            update(fields, closeDialog);
          });
          N.focus($('dialog').querySelector('.av.on'));
        } else if (v === 'delete') {
          if (p.selected) return toast(msT('Switch to another profile before deleting this one'));
          openMenu(msT('Delete {name}?', { name: p.name }), [{ heading: msT('{name}\'s addons and preferences are removed, and its library and history can no longer be reached.', { name: p.name }) },
            { label: msT('Delete profile'), value: 'yes' }, { label: msT('Cancel'), value: 'no' }], function (yes) {
            if (yes === 'yes') saveProfile(function (key) { return Profiles.deleteProfile(id, key); }).then(function (ok) { if (ok) toast(msT('Deleted {name}', { name: p.name })); });
          }, 'no');
        }
      }, 0);
    }, focusValue);
  }
  /** "Who's watching?" when the lock asks for it: at the start, and after the time set under Settings > Account. */
  function askWho() {
    if (!P.active() && !Loader.active() && !Profiles.isOpen() && !(document.activeElement && document.activeElement.tagName === 'INPUT') && Profiles.shouldAsk(Date.now())) Profiles.open({ auth: auth() });
  }
  /** A profile that may not manage addons has no Addons tab. */
  function addonsLocked() { var me = Profiles.current(auth()); return !!me && me.canManageAddons === false; }
  /** The account's profiles have arrived (start, login): what depends on them is drawn again. */
  function profilesLoaded() {
    $('nav').querySelector('a[href="#/addons"]').hidden = addonsLocked();
    askWho();
    schedule();
  }

  // ---------------- cards and rows ----------------

  function link(item) {
    var d = item.deepLinks || {};
    return d.metaDetailsStreams || d.metaDetailsVideos || '#/';
  }
  /** cover: the Enhanced Covers look, a wide backdrop with the title logo (Metahub has them for IMDb ids; else the poster, cropped). */
  /** A poster at card size; when the smaller picture is missing, the original. */
  function posterImg(url) {
    var small = L.cardArt(url);
    return '<img loading="lazy" alt="" src="' + esc(small) + '"' + (small !== url ? ' data-full="' + esc(url) + '" onerror="this.onerror=function(){this.remove()};this.src=this.getAttribute(\'data-full\')"' : ' onerror="this.remove()"') + '>';
  }
  function card(item, k, href, progress, cover) {
    var imdb = cover && /tt\d{7,8}/.exec(item._id + ' ' + href), art = 'https://images.metahub.space/';
    items[k] = item;
    return '<a class="card ' + (cover ? 'cover' : esc(item.posterShape || 'poster')) + '" href="' + esc(href) + '" data-k="' + esc(k) + '"><div class="img">' +
      (imdb ? '<img loading="lazy" alt="" src="' + art + 'background/small/' + imdb[0] + '/img" data-poster="' + esc(L.cardArt(item.poster)) + '" onerror="this.onerror=function(){this.remove()};this.src=this.getAttribute(\'data-poster\')">' +
        '<img class="logo" loading="lazy" alt="" src="' + art + 'logo/medium/' + imdb[0] + '/img" onerror="this.remove()">'
        : item.poster ? posterImg(item.poster) : '') +
      (progress ? '<i><u style="width:' + Math.round(progress) + '%"></u></i>' : '') +
      (/^cw:/.test(k) ? '<b class="x" title="' + msT('Remove from Continue watching') + '">' + ico('close') + '</b>' : '') + '</div><span>' + esc(item.name) + '</span></a>';
  }
  function metaLine(m, withoutGenres, withoutRating) {
    var links = m.links || [], parts = [];
    var imdb = links.filter(function (l) { return l.category === 'imdb'; })[0];
    var genres = links.filter(function (l) { return l.category === 'Genres'; }).slice(0, 3).map(function (l) { return esc(genreName(l.name)); });
    if (m.releaseInfo) parts.push(esc(m.releaseInfo));
    if (m.runtime) parts.push(esc(m.runtime));
    if (m.type) parts.push(esc(typeName(m.type)));
    if (genres.length && !withoutGenres) parts.push(genres.join(', '));
    var score = imdb && L.imdbScore(imdb.name);
    if (score && !withoutRating) parts.push('<b>IMDb</b> ' + esc(score));
    return parts.map(function (p) { return '<span>' + p + '</span>'; }).join('');
  }
  /** The rows of the board or the search as Settings > Content arranged them; i stays the core's index of the row. */
  function shownRows(model) {
    return L.arrange((S[model] && S[model].catalogs) || [], catalogKeyOf, content()[model])
      .filter(function (r) { return !r.hidden; }).map(function (r) { return { c: r.item, i: r.index }; });
  }
  /** Once: rows hidden or moved under the old "Board > Rows" setting go over to Settings > Content. */
  function migrateRows() {
    var hidden = pref('hiddenRows'), order = pref('rowOrder'), list = S.board && S.board.catalogs;
    if ((!hidden && !order) || !list || !list.length) return;
    saveContent(L.migrateBoardRows(content(), list.map(function (c) { return { oldKey: c.addon.manifest.id + '/' + c.type + '/' + c.id, key: catalogKeyOf(c) }; }), hidden, order));
    setPref('hiddenRows', undefined);
    setPref('rowOrder', undefined);
  }
  /** Asks the core for the first rows that are shown; it loads each row once. */
  function loadRows(model) {
    shownRows(model).slice(0, want[model]).forEach(function (r) {
      if (r.c.content || asked[model + r.i]) return;
      asked[model + r.i] = true;
      C.dispatch({ action: 'CatalogsWithExtra', args: { action: 'LoadRange', args: { start: r.i, end: r.i } } }, model);
    });
  }
  function catalogRows(model) {
    var out = [], rows = shownRows(model).slice(0, want[model]);
    rows.forEach(function (r, position) {
      var c = r.c;
      if (!c.content) return;
      var title = '<h2>' + esc(catalogName(c, c.addon)) + ' <span class="dim">' + esc(typeName(c.type)) + '</span></h2>';
      if (c.content.type === 'Loading') out.push({ order: position, html: title + '<div class="note">' + msT('Loading…') + '</div>' });
      else if (c.content.type === 'Ready' && c.content.content.length) {
        out.push({ order: position, html: title + '<div class="strip" data-row>' + c.content.content.map(function (it) {
          return card(it, model + ':' + r.i + ':' + it.id, link(it));
        }).join('') + '<a class="card all ' + esc(c.content.content[0].posterShape || 'poster') + '" href="' + esc(c.deepLinks.discover) + '" data-k="all:' + r.i + '"><div class="img">' + msT('See All') + ico('right', 'end') + '</div></a></div>' });
      }
    });
    if (!out.length && rows.some(function (r) { return r.c.content && r.c.content.type === 'Err'; })) {
      out.push({ order: 0, html: '<div class="note">' + msT('The catalogs could not be loaded. Check the TV\'s network connection.') + '</div>' });
    }
    return out;
  }
  /** Updates only the rows that changed, so the focus and the scroll position of the others stay. */
  function renderRows(container, rows) {
    var keep = {};
    rows.forEach(function (row) {
      keep[row.order] = true;
      var el = container.querySelector('section[data-order="' + row.order + '"]');
      if (!el) {
        el = document.createElement('section');
        el.setAttribute('data-order', row.order);
        var after = Array.prototype.filter.call(container.children, function (c) { return Number(c.getAttribute('data-order')) > row.order; })[0];
        container.insertBefore(el, after || null);
      }
      if (el._html === row.html) return;
      var k = el.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
      // A row drawn again (more titles came in) keeps where it was scrolled to and the title it gives the focus back to.
      var old = el.querySelector('.strip'), left = old ? old.scrollLeft : 0, last = old && N.recall(old, document.body);
      el._html = row.html;
      el.innerHTML = row.html;
      var strip = el.querySelector('.strip');
      if (strip) { strip.scrollLeft = left; if (last) N.remember(byKey(strip, last.getAttribute('data-k'))); }
      if (k) N.focus(byKey(el, k));
    });
    Array.prototype.slice.call(container.children).forEach(function (el) {
      if (!keep[el.getAttribute('data-order')]) container.removeChild(el);
    });
    ensureFocus();
  }
  /** Focus near the end of what is loaded fetches more: more rows downwards, more titles to the right. */
  function loadMore(k) {
    var m = /^(board|search):(\d+):/.exec(k || '');
    if (!m) return;
    var model = m[1], i = Number(m[2]), el = document.activeElement, strip = el.parentNode;
    var position = shownRows(model).map(function (r) { return r.i; }).indexOf(i);
    if (position >= want[model] - 2) { want[model] += 4; loadRows(model); schedule(); }
    var count = strip.children.length;
    if (Array.prototype.indexOf.call(strip.children, el) >= count - 6 && paged[model + i] !== count) {
      paged[model + i] = count;
      C.dispatch({ action: 'CatalogsWithExtra', args: { action: 'LoadNextPage', args: i } }, model);
    }
  }

  // ---------------- board hero ----------------
  // Focus in the hero: featured titles rotate, with Watch Now and More Info, as on the other platforms.
  // Focus in the rows: the board slides up to the focused row and the Meta Hover Panel shows the focused title.

  var heroTimer, panelTimer, heroItem = null, panelItem = null, homeInputs = null;
  function names(item, category) {
    return linksOf(item, category).map(function (l) { return l.name; });
  }
  /** Links of one kind. Meta addons spell the kinds differently ("Genres", "genre", "Genre"). */
  function linksOf(item, category) {
    var kind = function (c) { return String(c || '').toLowerCase().replace(/s$/, ''); };
    return (item.links || []).filter(function (l) { return kind(l.category) === kind(category); });
  }
  /** Rating badges: the IMDb score every catalog carries, plus what the user's MDBList / TMDB key adds. */
  function badgesHtml(item, badges) {
    var imdb = L.imdbScore(names(item, 'imdb')[0]);
    var all = imdb && !badges.some(function (b) { return b.key === 'imdb'; }) ? [{ key: 'imdb', label: 'IMDb', value: imdb }].concat(badges) : badges;
    return all.slice(0, 5).map(badgeHtml).join('');
  }
  function badgeHtml(b) { return '<span class="badge ' + b.key + '"><b>' + esc(b.label) + '</b> ' + esc(b.value) + '</span>'; }
  // id -> plot, cast, genres, backdrop of a title: what its title page loads. Catalog rows carry a short
  // version of it and Continue watching only name and poster.
  var facts = {}, panelBadges = [];
  var FACTS = ['description', 'releaseInfo', 'runtime', 'background', 'logo', 'links'];
  function withFacts(item) {
    var full = facts[item.id || item._id], shown = Object.assign({}, item);
    if (full) FACTS.forEach(function (k) { if (k !== 'links' && full[k] && !shown[k]) shown[k] = full[k]; });
    // The loaded title's links, plus the kinds only the row had: a meta addon without genres must not empty the tags.
    if (full && full.links.length) {
      var kinds = full.links.map(function (l) { return l.category; });
      shown.links = full.links.concat((item.links || []).filter(function (l) { return kinds.indexOf(l.category) < 0; }));
    }
    return shown;
  }
  /** The facts above the focused row: logo (or name), year, runtime and ratings, two lines of plot, genres and cast. */
  function drawPanel() { $('hpanel').innerHTML = panelHtml(withFacts(panelItem), panelBadges); }
  function panelHtml(item, badges) {
    var tags = names(item, 'Genres').slice(0, 3).map(genreName), cast = names(item, 'Cast').slice(0, 3);
    return (item.logo ? '<img class="logo" alt="" src="' + esc(L.screenArt(item.logo, true)) + '" onerror="this.nextSibling.hidden=false;this.remove()"><h2 hidden>' : '<h2>') + esc(item.name) + '</h2>' +
      '<p class="facts">' + [item.releaseInfo, item.runtime, typeName(item.type)].filter(Boolean).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + badgesHtml(item, badges) + '</p>' +
      '<p class="desc">' + esc(item.description || '') + '</p>' +
      '<p class="pills">' + tags.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + (cast.length ? '<small>' + cast.map(esc).join(' · ') + '</small>' : '') + '</p>';
  }
  /**
   * The Meta Hover Panel of the desktop, for the remote: the facts of the title under the focus. They fade out
   * while the focus moves and come back when it rests on a poster, with what the row carries. Then the core loads
   * the title the way the title page does (any catalog, any meta addon) and the ratings come in. Quick play is the
   * Play key on a poster. Switched off (Settings > Plugins), the board shows the rows only.
   */
  function showPanel(item) {
    var id = item.id || item._id;
    if (!pref('metaPanel')) return;
    panelItem = item;
    panelBadges = [];
    $('hpanel').classList.remove('show');
    showBackdrop(withFacts(item));
    clearTimeout(panelTimer);
    panelTimer = setTimeout(function () {
      drawPanel();
      $('hpanel').classList.add('show');
      if (!facts[id]) C.dispatch({ action: 'Load', args: { model: 'MetaDetails', args: { metaPath: { resource: 'meta', type: item.type, id: id, extra: [] }, streamPath: null, guessStream: false } } }, 'meta_details');
      D.ratings(id, item.type, pref('keys')).then(function (list) { if (panelItem === item && list.length) { panelBadges = list; drawPanel(); } });
    }, 400);
  }
  /** The core has loaded a title for the panel: keep its facts and show them if the focus is still there. */
  function panelLoaded() {
    var md = S.meta_details, ready = md && md.selected && md.metaItem && md.metaItem.content.type === 'Ready', id = ready && md.selected.metaPath.id;
    if (!ready || facts[id]) return;
    var m = md.metaItem.content.content;
    facts[id] = {};
    FACTS.forEach(function (k) { facts[id][k] = m[k] || (k === 'links' ? [] : ''); });
    drawInfo();
    if (heroItem && heroItem.id === id) heroScore();
    if (!panelItem || (panelItem.id || panelItem._id) !== id) return;
    drawPanel();
    if (!panelItem.background) showBackdrop(withFacts(panelItem));
  }
  function showBackdrop(item) {
    clearTimeout(heroTimer);
    // The picture follows a moment later: skimming along a row must not load every backdrop.
    heroTimer = setTimeout(function () {
      var art = $('hart'), src = L.screenArt(item.background), top = art.lastElementChild;
      if (top && top.getAttribute('src') === src) return;
      // A new layer over the old one: it fades in once loaded, then the layers under it go (Windows' Spotlight).
      var fadeOld = function () {
        Array.prototype.forEach.call(art.children, function (old) {
          if (old === img || !old.classList.contains('on')) return;
          old.classList.remove('on');
          setTimeout(function () { if (old.parentNode && !old.classList.contains('on')) old.remove(); }, 1000);
        });
      };
      var img = document.createElement('img');
      img.alt = '';
      img.onload = function () { if (img.parentNode) { img.classList.add('on'); fadeOld(); } };
      img.onerror = function () { img.remove(); fadeOld(); };
      // Layers that never finished loading are dropped; at most the shown picture and the new one stay.
      Array.prototype.forEach.call(art.querySelectorAll('img:not(.on)'), function (old) { old.remove(); });
      if (!src) return fadeOld();
      art.appendChild(img);
      img.src = src;
    }, 300);
  }
  /**
   * The hero's facts line. Spotlight and catalog rows often carry "N/A" for a title IMDb has rated, so the score is
   * the title's own (as its title page loads it) or the one the user's MDBList key finds; with neither, no score.
   */
  var heroRated = { id: null, imdb: null };
  function heroMeta(item) {
    var m = withFacts(item), score = L.imdbScore(names(m, 'imdb')[0]) || (heroRated.id === item.id ? heroRated.imdb : null);
    return metaLine(m, false, true) + (score ? '<span><b>IMDb</b> ' + esc(score) + '</span>' : '');
  }
  function heroScore() {
    var item = heroItem, id = item.id, line = $('hslides').querySelector('.slide:not(.out) .meta');
    if (line) line.innerHTML = heroMeta(item);
    if (L.imdbScore(names(withFacts(item), 'imdb')[0]) || heroRated.id === id) return;
    heroRated = { id: id, imdb: null };
    if (!facts[id]) C.dispatch({ action: 'Load', args: { model: 'MetaDetails', args: { metaPath: { resource: 'meta', type: item.type, id: id, extra: [] }, streamPath: null, guessStream: false } } }, 'meta_details');
    D.ratings(id, item.type, pref('keys')).then(function (list) {
      var b = list.filter(function (x) { return x.key === 'imdb'; })[0];
      if (b && heroRated.id === id) { heroRated.imdb = b.value; if (heroItem === item) heroScore(); }
    });
  }
  function showHero(item) {
    if (!item) return;
    var box = $('hslides'), old = box.querySelector('.slide:not(.out)'), changed = !heroItem || heroItem.id !== item.id;
    heroItem = item;
    if (changed || !old) {
      // In Windows' order: the title's logo (the plain name when there is none or it does not load), facts, plot.
      var slide = document.createElement('div');
      slide.className = 'slide' + (old ? ' enter' : '');
      slide.innerHTML = (item.logo ? '<img class="logo" alt="" src="' + esc(L.screenArt(item.logo, true)) + '" onerror="this.nextElementSibling.hidden=false;this.remove()"><h1 hidden>' : '<h1>') +
        esc(item.name || '') + '</h1><p class="meta">' + heroMeta(item) + '</p><p class="desc">' + esc(item.description || '') + '</p>';
      Array.prototype.forEach.call(box.querySelectorAll('.out'), function (el) { el.remove(); });
      if (old) {
        old.classList.add('out');
        setTimeout(function () { old.remove(); }, 700);
      }
      box.appendChild(slide);
      if (old) { void slide.offsetWidth; slide.classList.remove('enter'); }
    }
    if (changed) heroScore();
    $('hlib').className = toggleClass('library', item.inLibrary);
    $('hlib').innerHTML = toggleArt('library', item.inLibrary);
    $('hlib').title = item.inLibrary ? msT('Remove from library') : msT('Add to library');
    $('hlib').setAttribute('aria-label', $('hlib').title);
    showBackdrop(item);
  }
  function browsing() { return $('home').classList.contains('browse') || !heroOn(); }
  function heroState(on) {
    if (on === !$('home').classList.contains('browse')) return;
    $('home').classList.toggle('browse', !on);
    $('nav').classList.toggle('away', !on);
    if (on) showFeatured(0);
  }
  /**
   * The board slides (transform only, the TV never scrolls it) so the focused row stands on one line: under the
   * facts of the Meta Hover Panel, or at the top of the safe area without it. The rows above it fade out; with
   * the focus in the hero or the top bar the board is at its start.
   */
  function placeBoard(el) {
    var section = el && $('rows').contains(el) ? el.closest('section') : null;
    // Read layout geometry BEFORE mutating .past classes to avoid forced synchronous reflow.
    var targetY = section ? ((pref('metaPanel') ? 560 : 56) - section.offsetTop) : null;
    var past = !!section; // the rows stand in DOM order: no layout read per row
    Array.prototype.forEach.call($('rows').children, function (s) { if (s === section) past = false; s.classList.toggle('past', past); });
    $('board').style.transform = section ? 'translateY(' + targetY + 'px)' : '';
  }
  function showFeatured(step) {
    if (!featured.length) return;
    featuredAt = (featuredAt + step + featured.length) % featured.length;
    showHero(featured[featuredAt]);
    $('hdots').innerHTML = featured.map(function (f, i) { return '<i' + (i === featuredAt ? ' class="on"' : '') + '><u></u></i>'; }).join('');
    heroCountdown();
  }
  /**
   * The 8 seconds of the shown title start (over): its dot fills while they run, then the next title comes. Every
   * key press but left and right starts them over, so "Watch Now" starts the title the user is looking at.
   */
  var heroNext = 0;
  function heroCountdown() {
    var fill = $('hdots').querySelector('.on u');
    clearTimeout(heroNext);
    if (fill) { fill.className = ''; void fill.offsetWidth; fill.className = 'run'; }
    heroNext = setTimeout(function () {
      if (route.name === 'home' && !browsing() && !document.hidden && N.scope() === document.body) showFeatured(1); else heroCountdown();
    }, 8000);
  }
  /** The Spotlight titles of the core; until it has them, the first titles of the first two rows, taking turns. */
  function updateFeatured() {
    var list = L.readyContent(S.board && S.board.spotlight) || [];
    if (!list.length) {
      var ready = shownRows('board').filter(function (r) { return r.c.content && r.c.content.type === 'Ready' && r.c.content.content.length; }).slice(0, 2);
      for (var n = 0; n < 5; n++) ready.forEach(function (r) { if (r.c.content.content[n]) list.push(r.c.content.content[n]); });
    }
    var sig = list.map(function (m) { return m.id + (m.inLibrary ? '+' : ''); }).join();
    if (sig === featuredSig) return;
    var at = heroItem ? list.map(function (m) { return m.id; }).indexOf(heroItem.id) : -1;
    featuredSig = sig;
    featured = list;
    featuredAt = Math.max(0, at);
    // The screensaver shows the same titles and reads them from here, in the format of Windows.
    try {
      localStorage.setItem('mystremio_hero_titles_v1', JSON.stringify(list.map(function (m) {
        var year = m.released ? new Date(m.released).getFullYear() : NaN;
        return { id: m.id, type: m.type, title: m.name, background: L.screenArt(m.background), logo: L.screenArt(m.logo, true), description: m.description, year: m.releaseInfo || (isNaN(year) ? null : String(year)), duration: m.runtime };
      })));
    } catch (e) {}
    if (!browsing()) showFeatured(0);
  }
  /** Quick play: opens the title and starts the best stream. A title in Continue watching resumes its stream. */
  var retries = 0; // fresh streams the player may still ask for when a resumed title's saved link is dead (replay)
  /**
   * Resumes a Continue watching title. The player goes straight on top of where it was started (the board), so
   * one Back leaves it; the title page and its other streams stay one step further (open the title for them).
   */
  function resume(item) {
    retries = 2;
    location.hash = item.deepLinks.player;
  }
  $('rows').addEventListener('click', function (e) {
    var a = e.target.closest('a[data-k^="cw:"]'), item = a && items[a.getAttribute('data-k')];
    if (!item) return;
    if (e.target.closest('.x')) { e.preventDefault(); return dismissCw(a); } // the pointer's ×
    if (!(item.deepLinks || {}).player) return;
    e.preventDefault();
    resume(item);
  });
  function isCw(el) { return !!(el && el.getAttribute && /^cw:/.test(el.getAttribute('data-k') || '')); }
  /**
   * Removes a title from Continue watching as Stremio (and the Windows app) does: its progress is rewound, so a title
   * that is not in the library leaves it altogether, and its new-episode notice is dismissed. The focus moves on first.
   */
  function dismissCw(a) {
    var id = items[a.getAttribute('data-k')]._id;
    if (!N.focus(a.nextElementSibling || a.previousElementSibling)) { N.move('Down'); if (document.activeElement === a) N.move('Up'); }
    C.dispatch({ action: 'Ctx', args: { action: 'RewindLibraryItem', args: id } });
    C.dispatch({ action: 'Ctx', args: { action: 'DismissNotificationItem', args: id } });
  }
  /** The options of a Continue watching title (OK held on it). */
  function cwMenu(a) {
    var item = items[a.getAttribute('data-k')];
    openMenu(item.name, [{ label: msT('Remove from Continue watching'), value: 'dismiss' }, { label: msT('Open title'), value: 'open' }], function (v) {
      closeMenu();
      if (v === 'dismiss') dismissCw(a);
      else location.hash = link(item);
      return true;
    });
  }
  /**
   * OK held on a title in Search, Discover or Library: the Meta Hover Panel's facts in the side panel, loaded the
   * same way (the core's meta_details, then the ratings).
   */
  var infoItem = null, infoBadges = [];
  function isInfoCard(el) {
    return ['search', 'discover', 'library'].indexOf(route.name) >= 0 && !!el && !!el.classList && el.classList.contains('card') && !!items[el.getAttribute('data-k')];
  }
  function infoMenu(a) {
    var item = infoItem = items[a.getAttribute('data-k')], id = item.id || item._id;
    infoBadges = [];
    openMenu(item.name, [{ label: msT('Open title'), value: 'open' }], function () { closeMenu(); a.click(); return true; }, undefined, function () { infoItem = null; });
    $('menu').classList.add('info');
    $('menu').querySelector('h3').outerHTML = '<div class="info"></div>';
    drawInfo();
    if (!facts[id]) C.dispatch({ action: 'Load', args: { model: 'MetaDetails', args: { metaPath: { resource: 'meta', type: item.type, id: id, extra: [] }, streamPath: null, guessStream: false } } }, 'meta_details');
    D.ratings(id, item.type, pref('keys')).then(function (list) { if (infoItem === item && list.length) { infoBadges = list; drawInfo(); } });
  }
  function drawInfo() {
    var box = infoItem && !$('menu').hidden && $('menu').querySelector('.info');
    if (box) box.innerHTML = panelHtml(withFacts(infoItem), infoBadges);
  }
  // OK on a Continue watching title acts on its release: held for half a second it opens the options instead.
  // The TV repeats a held key; a gap in the repeats makes a new press, so a lost keyup cannot block the next one.
  var okHold = null;
  function holdOk(a, e) {
    if (okHold && (e.repeat || e.timeStamp - okHold.last < 250)) { okHold.last = e.timeStamp; return true; } // still held: the options' buttons must not get the repeats
    if (okHold) clearTimeout(okHold.timer);
    okHold = null;
    if (!isCw(a) && !isInfoCard(a)) return false;
    var h = okHold = { el: a, last: e.timeStamp, timer: setTimeout(function () { h.timer = 0; if (isCw(a)) cwMenu(a); else infoMenu(a); }, 500) };
    return true;
  }
  window.addEventListener('keyup', function (e) {
    if (e.keyCode !== 13 || !okHold) return;
    var h = okHold;
    okHold = null;
    if (h.timer) { clearTimeout(h.timer); h.el.click(); }
  }, true);
  // In pointer mode OK clicks by itself: no second click on release, no options.
  document.addEventListener('click', function (e) { if (okHold && e.isTrusted) { clearTimeout(okHold.timer); okHold = null; } }, true);
  // Quick play shows the loader (loader.js) from the press of Watch Now until the player has the stream.
  var quickFrom = null, quickTimer = 0; // the address quick play was started on; the wait before its result is acted on
  /** item: { name, background, logo } of the title. Cancel leads back to where quick play was started. */
  function quickStart(item) {
    var a = document.activeElement;
    clearTimeout(quickTimer);
    quickFrom = location.hash;
    memo[hashKey()] = a && a.getAttribute ? a.getAttribute('data-k') : null; // the loader takes the focus before the page is left
    Loader.show({ name: item.name, background: L.screenArt(item.background), logo: L.screenArt(item.logo, true) }, function () {
      clearTimeout(quickTimer);
      autoWatch = null;
      autoPlay = null;
      if (location.hash !== quickFrom) {
        if (L.parseRoute(quickFrom).name === 'detail') replaceHash(quickFrom);
        else history.back(); // started on the board: its title page was only passed through
      }
      schedule();
    });
    Loader.status(msT('Finding a stream'));
  }
  /** The result stays on the loader for a moment (longer when there is something to read, longest when nothing plays); then() goes on, without it the loader goes. */
  function quickEnd(text, lines, then) {
    Loader.status(text, lines);
    clearTimeout(quickTimer);
    quickTimer = setTimeout(function () {
      if (!Loader.active()) return;
      if (then) return then();
      Loader.hide();
      schedule();
    }, !then ? 4000 : lines.length ? 2500 : 600);
  }
  function watchTitle(item) {
    if ((item.deepLinks || {}).player) return resume(item);
    quickStart(item);
    autoWatch = item.id || item._id;
    location.hash = link(item);
  }
  $('hbtns').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b || !heroItem) return;
    var act = b.getAttribute('data-act');
    if (act === 'hero-watch') watchTitle(heroItem);
    else if (act === 'hero-library') C.dispatch({ action: 'Ctx', args: heroItem.inLibrary ? { action: 'RemoveFromLibrary', args: heroItem.id } : { action: 'AddToLibrary', args: heroItem } });
    else location.hash = link(heroItem);
  });

  // ---------------- pages ----------------

  // nav.js brings the focused entry itself into view. On the first entry of a list the page also shows what stands
  // above it (its title), on the last one what stands under it (a hint, a note): nothing readable stays cut off.
  document.addEventListener('focusin', function (e) {
    var box = e.target.closest('.scroll');
    if (!box || e.target.closest('section')) return; // rows of posters keep their own place (nav.js)
    var all = box.querySelectorAll('a[href], button, [tabindex="0"]');
    if (e.target === all[0]) box.scrollTop = 0;
    else if (e.target === all[all.length - 1]) box.scrollTop = box.scrollHeight;
  });
  // A stream name too long for its line scrolls slowly while that row has the focus (app.css .long); the others end in "…".
  document.addEventListener('focusin', function (e) {
    var b = e.target.classList && e.target.classList.contains('stream') && e.target.querySelector('b');
    if (!b) return;
    var over = b.scrollWidth - b.clientWidth;
    b.classList.toggle('long', over > 0);
    if (over > 0) { b.style.setProperty('--mq', -over + 'px'); b.style.setProperty('--mq-t', Math.max(3, over / 48).toFixed(1) + 's'); }
  });

  var pageHtml = null;
  function setPage(html) {
    if (html === pageHtml) return ensureFocus();
    var page = $('page'), a = document.activeElement;
    var k = page.contains(a) ? a.getAttribute('data-k') : null, left = k && a.closest('.detail .left');
    pageHtml = html;
    page.innerHTML = html;
    showPlot(plotOpen);
    // A button on the left of a title page that is gone for a moment: its main button, not the episode list.
    if (k && !N.focus(byKey(page, k)) && left) N.focus(byKey(page, 'watch'));
    ensureFocus();
  }
  function grid(list, prefix, empty) {
    return list.length ? '<div class="grid">' + list.map(function (it) { return card(it, prefix + (it.id || it._id), link(it), it.progress); }).join('') + '</div>'
      : empty;
  }
  /** What a page shows when there is nothing to list: a title and a line, in the middle of the space under the filters. */
  function emptyState(title, text, button) {
    return '<div class="empty"><h2>' + esc(title) + '</h2>' + (text ? '<p>' + esc(text) + '</p>' : '') + (button || '') + '</div>';
  }
  /** A filter of a page: a pill that names the current choice and opens the side panel with the others. */
  var filters = {};
  function filter(name, label, options, optionLabel, target) {
    filters[name] = { label: label, options: options, optionLabel: optionLabel, target: target };
    var current = options.filter(function (o) { return o.selected; })[0];
    return '<button class="chip" data-act="filter" data-v="' + name + '" data-k="filter:' + name + '"><span class="dim">' + esc(label) + '</span> ' + esc(current ? optionLabel(current) : '—') + ico('down', 'end') + '</button>';
  }
  function openFilter(name) {
    var f = filters[name];
    openMenu(f.label, f.options.map(function (o) { return { label: f.optionLabel(o), value: f.target(o), on: o.selected }; }), function (href) {
      // Changing a filter replaces the page, so Back leaves the page instead of stepping through filters.
      replaceHash(href);
      memo[hashKey()] = 'filter:' + name; // the new page starts on the filter it was opened from

    });
  }

  var VIEWS = {};

  VIEWS.home = {
    models: ['board', 'continue_watching_preview', 'meta_details'],
    enter: function () {
      if (homeLoaded) return;
      homeLoaded = true;
      homeInputs = null;
      asked = {};
      C.dispatch({ action: 'Load', args: { model: 'CatalogsWithExtra', args: { extra: [] } } }, 'board');
    },
    render: function () {
      var noHero = $('home').classList.contains('nohero');
      $('home').classList.toggle('nohero', !heroOn());
      // The Spotlight came on before the remote was touched (first start): the board opens on its hero.
      if (noHero && heroOn() && !lastKeyAt) N.first($('hbtns'));
      panelLoaded();
      // The rows are rebuilt only when what they show changed. Every title the focus rests on loads its facts
      // (meta_details), and each answer of an addon used to rebuild the HTML of the whole board: on the TV's chip
      // that queued up to seconds of work in front of the remote's keys.
      var inputs = [S.board, S.continue_watching_preview, want.board, content(), pref('covers'), pref('posters')];
      if (homeInputs && inputs.every(function (v, i) { return v === homeInputs[i]; })) return;
      homeInputs = inputs;
      migrateRows();
      loadRows('board');
      var rows = catalogRows('board'), cw = (S.continue_watching_preview || {}).items || [];
      if (cw.length) {
        rows.unshift({ order: -1, html: '<h2>' + msT('Continue watching') + '</h2><div class="strip" data-row>' + cw.map(function (it) {
          return card(it, 'cw:' + it._id, (it.deepLinks || {}).player || link(it), it.progress, pref('covers'));
        }).join('') + '</div>' });
      }
      if (!rows.length) rows.push({ order: 0, html: '<div class="note">' + msT('Loading…') + '</div>' });
      updateFeatured();
      renderRows($('rows'), rows);
      placeBoard(document.activeElement); // rows above the focus that loaded or changed move it
    },
    // The top bar comes back for the other pages; returning, the focus sets the state again.
    leave: function () { $('home').classList.remove('browse'); $('nav').classList.remove('away'); },
    act: function () {},
  };

  // ---- search: one field, the recent searches under it, results as you type (as on Windows) ----

  function setQuery(q) {
    searchQuery = q;
    if ($('q').value !== q) $('q').value = q; // typing in the field itself keeps its cursor
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 600);
  }
  function runSearch() {
    var q = searchQuery.trim();
    want.search = 5;
    Object.keys(asked).forEach(function (k) { if (/^search/.test(k)) delete asked[k]; });
    S.search = null;
    if (q) C.dispatch({ action: 'Load', args: { model: 'CatalogsWithExtra', args: { extra: [['search', q]] } } }, 'search');
    else C.dispatch({ action: 'Unload' }, 'search');
    schedule();
  }
  /** Recent searches of the account. The core notes every search as it is typed, so one that only starts another is left out. */
  function recentSearches() {
    var all = ((S.ctx && S.ctx.searchHistory) || []).map(function (h) { return h.query; });
    // shortcut: "star" is hidden while "star wars" is in the list; the core would have to tell typed from finished searches.
    return all.filter(function (q) { return !all.some(function (o) { return o !== q && o.indexOf(q) === 0; }); }).slice(0, 8);
  }
  VIEWS.search = {
    models: ['search'],
    enter: function (r) {
      var query = new URLSearchParams(r.query).get('search');
      if (query) searchQuery = query;
      pageHtml = null;
      memo[hashKey()] = memo[hashKey()] || 'q'; // the page opens on the field
      setPage('<div class="search"><div class="qfield" tabindex="0" data-k="q"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>' +
        '<input id="q" tabindex="-1" placeholder="' + esc(msT('Search movies and series')) + '" autocomplete="off" spellcheck="false"></div>' +
        '<div id="recent" class="chips" data-row hidden></div><div id="results"></div></div>');
      $('q').value = searchQuery;
      // OK (or a pointer click) on the field types into a real input: the TV's keyboard and the LG ThinQ app's phone keyboard.
      $('q').closest('.qfield').addEventListener('click', function () { $('q').focus(); });
      $('q').addEventListener('input', function () { setQuery($('q').value); });
      if (query) runSearch();
    },
    render: function () {
      if (!$('results')) return;
      var box = $('recent'), recent = recentSearches(), html = recent.map(function (q, i) {
        return '<button class="chip" data-act="recent" data-v="' + esc(q) + '" data-k="recent:' + i + '">' + esc(q) + '</button>';
      }).join('') + (recent.length ? '<button class="chip quiet" data-act="clear-recent" data-k="recent:clear">' + esc(msT('Clear recent')) + '</button>' : '');
      if (box._html !== html) {
        var k = box.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
        box._html = box.innerHTML = html;
        box.hidden = !html;
        if (k && !N.focus(byKey(box, k))) N.focus(byKey($('page'), 'q'));
      }
      loadRows('search');
      var rows = catalogRows('search'), loading = !S.search || shownRows('search').slice(0, want.search).some(function (r) { return !r.c.content; });
      if (!rows.length) rows.push({ order: 0, html: '<div class="note">' + (!searchQuery.trim() ? msT('Press OK on the field to type, with the remote or the LG ThinQ app on your phone') : loading ? msT('Searching…') : msT('Nothing found')) + '</div>' });
      renderRows($('results'), rows);
    },
    act: function (act, el) {
      var v = el.getAttribute('data-v');
      if (act === 'clear-recent') return void C.dispatch({ action: 'Ctx', args: { action: 'ClearSearchHistory' } });
      if (act === 'recent') { setQuery(v); clearTimeout(searchTimer); return runSearch(); }
    },
  };
  // A real keyboard (simulator, USB or Bluetooth keyboard) types into the search as well.
  document.addEventListener('keydown', function (e) {
    var a = document.activeElement;
    if (route.name !== 'search' || (a && a.tagName === 'INPUT') || !$('menu').hidden || !$('dialog').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') setQuery(searchQuery.slice(0, -1));
    else if (e.key && e.key.length === 1 && /[\w .'-]/.test(e.key)) setQuery(searchQuery + e.key.toLowerCase());
  });

  VIEWS.discover = {
    models: ['discover'],
    enter: function (r) {
      var extra = [];
      new URLSearchParams(r.query).forEach(function (value, key) { extra.push([key, value]); });
      // Without a catalog in the address: the first one Settings > Content shows, from an addon that is on.
      var request = r.seg.length === 3 ? { base: r.seg[0], path: { resource: 'catalog', type: r.seg[1], id: r.seg[2], extra: extra } }
        : L.firstDiscoverRequest(S.ctx.profile.addons.filter(function (a) { return C.disabledAddons().indexOf(a.transportUrl) < 0; }), content());
      C.dispatch({ action: 'Load', args: { model: 'CatalogWithFilters', args: request ? { request: request } : null } }, 'discover');
    },
    render: function () {
      var d = S.discover;
      if (!d || !d.selectable) return setPage('<div class="note">' + esc(msT('Loading…')) + '</div>');
      var sel = d.selectable, shown = (d.catalog && d.catalog.content) || { type: 'Loading' };
      var href = function (o) { return o.deepLinks.discover; };
      // Catalogs in the order of Settings > Content, without the hidden ones (the open one stays in the list).
      var catalogs = L.arrange(sel.catalogs, catalogKeyOf, content().discover).filter(function (r) { return !r.hidden || r.item.selected; }).map(function (r) { return r.item; });
      var html = '<div class="chips" data-row>' + filter('type', msT('Type'), sel.types, function (o) { return typeName(o.type); }, href) +
        filter('catalog', msT('Catalog'), catalogs, function (o) { return catalogName(o, o.addon); }, href) +
        sel.extra.map(function (x, i) { return filter('extra' + i, msS(x.name.toUpperCase(), cap(x.name)), x.options, function (o) { return o.value ? msS(o.value, o.value) : msT('All'); }, href); }).join('') + '</div>';
      html += shown.type === 'Ready' ? grid(shown.content, 'more:d:', emptyState(msT('Nothing here'), msT('This catalog has no titles for these filters.')))
        : shown.type === 'Loading' ? '<div class="note">' + esc(msT('Loading…')) + '</div>' : emptyState(msT('This catalog could not be loaded'), msT('Check the TV\'s network connection, or pick another catalog.'));
      setPage(html);
    },
    act: function (act, el) { openFilter(el.getAttribute('data-v')); },
    more: function () {
      if (S.discover.selectable.nextPage) C.dispatch({ action: 'CatalogWithFilters', args: { action: 'LoadNextPage' } }, 'discover');
    },
  };

  var SORTS = { lastwatched: msK('Last watched'), name: msK('A-Z'), namereverse: msK('Z-A'), timeswatched: msK('Most watched'), watched: msK('Watched'), notwatched: msK('Not watched') };
  VIEWS.library = {
    models: ['library'],
    enter: function (r) {
      var sort = new URLSearchParams(r.query).get('sort');
      var request = { type: r.seg[0] || null };
      if (sort) request.sort = sort;
      C.dispatch({ action: 'Load', args: { model: 'LibraryWithFilters', args: { request: request } } }, 'library');
    },
    render: function () {
      var l = S.library;
      if (!l || !l.selectable) return setPage('<div class="note">' + esc(msT('Loading…')) + '</div>');
      var href = function (o) { return o.deepLinks.library; };
      setPage('<div class="chips" data-row>' + filter('type', msT('Type'), l.selectable.types, function (o) { return o.type ? typeName(o.type) : msT('All'); }, href) +
        filter('sort', msT('Sort'), l.selectable.sorts, function (o) { return SORTS[o.sort] ? msT(SORTS[o.sort]) : cap(o.sort); }, href) + '</div>' +
        grid(l.catalog, 'more:l:', auth() ? emptyState(msT('Your library is empty'), msT('Add titles from their page and they show up here.'))
          : emptyState(msT('Your library is empty'), msT('Log in to bring your Stremio library to this TV.'), '<div class="btns" data-row><button class="btn main" data-act="login" data-k="login">' + esc(msT('Log in')) + '</button></div>')));
    },
    act: function (act, el) { if (act === 'login') accountMenu(); else openFilter(el.getAttribute('data-v')); },
    more: function () {
      if (S.library.selectable.nextPage) C.dispatch({ action: 'LibraryWithFilters', args: { action: 'LoadNextPage' } }, 'library');
    },
  };

  // ---- title page: a title, its episodes, its streams ----

  function loadDetail(type, id, videoId) {
    C.dispatch({ action: 'Load', args: { model: 'MetaDetails', args: {
      metaPath: { resource: 'meta', type: type, id: id, extra: [] },
      streamPath: videoId ? { resource: 'stream', type: type, id: videoId, extra: [] } : null,
      guessStream: true,
    } } }, 'meta_details');
  }
  /** The stream addons that answered or still load, in the order of Settings > Content; the ones hidden there or switched off on this TV left out. */
  function shownStreams(md) {
    var off = C.disabledAddons();
    return L.arrange(md.streams, function (g) { return g.addon.transportUrl; }, content().streams)
      .filter(function (r) { return !r.hidden && off.indexOf(r.key) < 0; });
  }
  function readyStreams(md) {
    var out = [];
    shownStreams(md).forEach(function (r) { if (r.item.content.type === 'Ready') out = out.concat(r.item.content.content); });
    return out;
  }
  // Which addon groups are open, by addon name, under the key and in the format of Windows.
  function groupsOpen() {
    try { return JSON.parse(localStorage.getItem('mystremio_stream_groups_open_v1')) || {}; } catch (e) { return {}; }
  }
  /** One group per addon that OK opens and closes (a long list is no fun with a remote); open by itself: the only group, or the one with the stream used last. */
  function streamsHtml(md) {
    var server = hasServer() || ownTorrents(), saved = groupsOpen(), shown = shownStreams(md);
    var groups = shown.filter(function (r) { return r.item.content.type === 'Ready' && r.item.content.content.length; });
    // An addon that failed is named, so missing streams are not a riddle. One that answered "no streams" did not fail.
    var failed = shown.filter(function (r) { var c = r.item.content; return c.type === 'Err' && !(c.content && c.content.type === 'EmptyContent'); })
      .map(function (r) { return r.item.addon.manifest.name; });
    // Stream UI's "Group streams by addon": one folding group per addon (Debrid Search ones merged if set); off, every stream under its addon's name.
    var folds = pref('streamUi') && pref('options').groupByAddon !== false;
    var list = L.streamGroups(groups.map(function (r) { return { name: r.item.addon.manifest.name, key: r.key, list: r.item.content.content, r: r }; }), folds && pref('options').mergeDebrid !== false);
    var html = list.map(function (g) {
      var open = !folds || L.groupOpen(saved, g.name, list.length, g.items.some(function (x) { return x.stream.lastUsed === true; }));
      // shortcut: the first 80 streams per group are listed; more than that nobody reads with a remote.
      return (folds ? '<button class="fold' + (open ? ' open' : '') + '" data-act="group" data-v="' + esc(g.name) + '" data-k="g:' + esc(g.key) + '"><b>' + esc(g.name) + '</b><em>' + g.items.length + '</em>' + ico('right', 'end') + '</button>'
        : '<h4 class="addon">' + esc(g.name) + '</h4>') +
        (open ? g.items.slice(0, 80).map(function (it) {
          var x = it.stream, i = it.i, r = it.row.r;
          var kind = L.streamKind(x, server), tags = L.streamTags(x), mute = L.streamSilent(x, tvCaps().undecodable);
          return '<a class="stream' + (kind === 'server' ? ' off' : '') + (x.lastUsed === true ? ' last' : '') + '" href="' + esc(x.deepLinks.player) + '" data-k="s:' + r.index + ':' + i + '" data-kind="' + kind + '"' +
            (kind === 'external' ? ' data-url="' + esc(x.externalUrl) + '"' : '') + '><span><b><span>' + esc(String(x.name || '').split('\n').join(' · ')) + '</span></b><small>' +
            breakable(kind === 'server' ? msT('Torrent: needs a streaming server (Settings)') : kind === 'external' ? msT('Opens in the TV browser') : x.description || x.title || '') + '</small>' +
            (tags.length ? '<span class="tags">' + tags.map(function (t) { return '<em>' + esc(t) + '</em>'; }).join('') +
              (mute ? '<em class="mute">' + esc(msT('Only audio this TV cannot play')) + '</em>' : '') + '</span>' : '') + '</span><i class="disc">' + ico('play') + '</i></a>';
        }).join('') : '');
    }).join('');
    if (shown.some(function (r) { return r.item.content.type === 'Loading'; })) html += '<p class="dim">' + esc(msT('Loading…')) + '</p>';
    return (html || '<p class="dim">' + esc(msT('No addon has streams for this title')) + '</p>') + (failed.length ? '<p class="dim">' + msT('No answer from: {addons}', { addons: esc(failed.join(', ')) }) + '</p>' : '');
  }
  /** Escaped text of a stream; a long run without spaces (a file name) may break after . _ - instead of mid-word. */
  function breakable(text) {
    return esc(text).replace(/\S{25,}/g, function (run) { return run.replace(/([._-])(?=[^._-])/g, '$1<wbr>'); });
  }
  function watchNow() {
    var md = S.meta_details, m = md.metaItem.content.content, videoId = md.selected.streamPath && md.selected.streamPath.id;
    if (videoId) return autoPlayAt(videoId);
    // A series: the episode last watched, else the first one not watched yet.
    var last = md.libraryItem && md.libraryItem.state.video_id;
    var videos = m.videos.filter(function (v) { return v.season > 0 && !v.upcoming; });
    var v = videos.filter(function (x) { return x.id === last; })[0] || videos.filter(function (x) { return !x.watched; })[0] || videos[0];
    if (!v) { Loader.hide(); schedule(); return toast(msT('No episode to play')); }
    // Replaced in place so one history entry serves the whole visit to this series.
    replaceHash(v.deepLinks.metaDetailsStreams);
    autoPlayAt(v.id);
  }
  function autoPlayAt(videoId) {
    autoPlay = { videoId: videoId, until: Date.now() + 8000 };
    schedule();
    tryAutoPlay();
  }
  /**
   * The saved link of a resumed title is dead (addons let their links expire): its streams are asked for anew. First
   * the release watched last, whose link may be the same and work again; if that fails too, the best other one.
   */
  function replay(dead) {
    var type = route.seg[3], id = route.seg[4], videoId = route.seg[5] || id, again = retries === 2, left = retries - 1;
    var title = L.readyContent(S.player && S.player.metaItem) || {};
    replaceHash('#/detail/' + [type, id, videoId].map(encodeURIComponent).join('/'));
    quickStart(title);
    autoPlay = { videoId: videoId, until: Date.now() + 8000, dead: dead, again: again, retries: left };
    setTimeout(tryAutoPlay, 400);
  }
  /**
   * Quick play ("Watch Now"): starts the stream that fits the quick play settings (audio language, resolution,
   * quality), or the next better one. It waits until every addon has answered, at most 8 s, and not at all
   * once a stream is there that nothing could beat.
   */
  function tryAutoPlay() {
    var md = S.meta_details;
    if (!autoPlay) return;
    var res = pref('qpResolution'), qual = pref('qpQuality');
    var langs = [settings().audioLanguage].concat(pref('favAudio')).filter(Boolean).map(L.lang).filter(function (c, i, all) { return all.indexOf(c) === i; });
    var mine = md && md.selected && md.selected.streamPath && md.selected.streamPath.id === autoPlay.videoId;
    var streams = mine ? readyStreams(md) : [], left = autoPlay.retries || 0;
    var same = autoPlay.again && streams.filter(function (x) { return x.lastUsed === true && L.streamKind(x, hasServer()) === 'play'; })[0];
    if (autoPlay.dead) streams = streams.filter(function (x) { return x.url !== autoPlay.dead; });
    var picked = same ? { stream: same } : L.pickStream(streams, langs, res, qual, hasServer(), tvCaps());
    var loading = !mine || !md.streams.length || md.streams.some(function (g) { return g.content.type === 'Loading'; });
    if (loading && !same && (autoPlay.again || !L.isPerfect(picked, res, qual)) && Date.now() < autoPlay.until) return void setTimeout(tryAutoPlay, 400);
    autoPlay = null;
    // Nothing to play: the loader says so and then gives way to the title page with its stream list.
    if (!picked) return quickEnd(streams.length ? msT('No stream fits the quick play settings') : msT('No playable stream found'), []);
    var why = same ? [] : L.explain(picked, langs, res, qual);
    var from = md.streams.filter(function (g) { return g.content.type === 'Ready' && g.content.content.indexOf(picked.stream) >= 0; })[0];
    quickEnd(why.length ? msT('Playing the closest match') : msT('Playing via {addon}', { addon: from ? from.addon.manifest.name : msT('addon') }), why, function () {
      retries = left;
      replaceHash(picked.stream.deepLinks.player);
    });
  }
  var Facts = window.Detail;
  /** Genres as on Windows: a pill with the genre's line icon in a circle. OK opens the genre in Discover, as on the desktop. */
  function genresHtml(links) {
    return links.length ? '<h3 class="label">' + esc(msT('Genres')) + '</h3><div class="facts" data-row>' + links.map(function (l, i) {
      var href = /^stremio:\/\/\//.test(l.url || '') ? '#/' + l.url.slice(11) : '#/search?search=' + encodeURIComponent(l.name);
      return '<a class="person" href="' + esc(href) + '" data-k="genre:' + i + '"><i><svg viewBox="0 0 24 24" aria-hidden="true">' + Facts.GENRE_ICONS[Facts.genreIcon(l.name)] +
        '</svg></i><span><b>' + esc(genreName(l.name)) + '</b></span></a>';
    }).join('') + '</div>' : '';
  }
  /** Cast and crew: a round photo (the initials until it loads, or when there is none), name and role. OK searches the person. */
  function peopleHtml(title, list, prefix) {
    return list.length ? '<h3 class="label">' + esc(title) + '</h3><div class="facts" data-row>' + list.map(function (p, i) {
      return '<a class="person" href="#/search?search=' + esc(encodeURIComponent(p.name)) + '" data-k="' + prefix + ':' + i + '"><i>' + esc(Facts.initials(p.name)) +
        (p.photo ? '<img alt="" src="' + esc(p.photo) + '" onerror="this.remove()">' : '') + '</i><span><b>' + esc(p.name) + '</b>' +
        (p.role ? '<small>' + esc(p.role) + '</small>' : '') + '</span></a>';
    }).join('') + '</div>' : '';
  }

  /** More like this, as on Windows: TMDB's recommendations as posters. OK finds the title's IMDb id and opens it. */
  function similarHtml(list) {
    return list.length ? '<h3 class="label">' + esc(msT('More like this')) + '</h3><div class="facts posters" data-row>' + list.map(function (t, i) {
      return '<a class="card" tabindex="0" data-act="similar" data-v="' + esc(t.tmdb) + '" data-type="' + esc(t.type) + '" data-k="sim:' + i + '"><div class="img">' +
        (t.poster ? posterImg(t.poster) : '') + '</div><span>' + esc(t.name) + '</span></a>';
    }).join('') + '</div>' : '';
  }

  // A row of pills moves only as far as it must to show the focused pill whole, with a bit of the next one beside it.
  document.addEventListener('focusin', function (e) {
    var el = e.target, row = el.parentNode;
    if (!row || !row.classList || !row.classList.contains('facts')) return;
    var left = el.offsetLeft, right = left + el.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = el.previousElementSibling ? left - 64 : 0;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth + (el.nextElementSibling ? 64 : 0);
  });
  /** Up / Down on the left of the title page: to the row above or below, onto its pill nearest the focused one. */
  var plotOpen = false; // the title page shows its whole plot
  /** The plot of a title page, whole or cut to a few lines. Only a plot that is cut can take the focus; OK opens it. */
  function showPlot(open) {
    var box = $('page').querySelector('.plot');
    if (!box) return;
    var was = plotOpen;
    box.classList.remove('open');
    var p = box.firstElementChild, cut = p.scrollHeight > p.clientHeight + 1;
    plotOpen = open && cut;
    if (!cut) return;
    box.classList.toggle('open', plotOpen);
    box.tabIndex = 0;
    box.setAttribute('role', 'button');
    box.setAttribute('aria-expanded', plotOpen);
    if (was && !plotOpen) box.closest('.scroll').scrollTop = 0;
  }
  /** A key on the focused plot: up and down first scroll one that is longer than the screen. */
  function plotKey(a, key, e) {
    if (key === 'Enter') return e.repeat; // a held OK must not open and close it in turns
    if (!plotOpen || (key !== 'Up' && key !== 'Down')) return false;
    var box = a.closest('.scroll'), r = a.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (key === 'Down' ? r.bottom <= b.bottom : r.top >= b.top) return false;
    box.scrollTop += key === 'Down' ? 240 : -240;
    return true;
  }
  // Leaving the plot cuts it again, before nav.js works out how far to scroll.
  document.addEventListener('focusin', function (e) { if (plotOpen && $('page').contains(e.target) && !e.target.matches('.plot')) showPlot(false); }, true);
  function detailRowStep(a, key) {
    var rows = Array.prototype.slice.call($('page').querySelectorAll('.detail .left [data-row]'));
    var to = rows[rows.indexOf(a.closest('[data-row]')) + (key === 'Down' ? 1 : -1)];
    if (!to) return true;
    // Back to where the row was left; else its pill on screen nearest the focused one.
    var r = a.getBoundingClientRect(), x = a.matches('.plot') ? r.left : r.left + r.width / 2, best = N.recall(to, a), bestGap = best ? -1 : Infinity;
    Array.prototype.forEach.call(to.children, function (el) {
      if (N.cutOff(el, a)) return;
      var b = el.getBoundingClientRect(), d = Math.abs(b.left + b.width / 2 - x);
      if (d < bestGap) { bestGap = d; best = el; }
    });
    return N.focus(best) || true;
  }

  var rated = { id: null, badges: [] }; // rating badges of the title page, from the user's API keys
  var epRated = { id: null, badges: [] }; // rating badges of the episode an episode page shows
  var credited = { id: null, people: null }; // cast and directors with photos, from the user's TMDB key
  var sideFocus = { left: null, panel: null }; // where the focus was on each side of the title page, for Left / Right
  /** Like and Love as on the official title page: only once the core has the user's rating (not logged in: none). OK again takes it back. */
  // The rating last shown, by title: while the core sends a new one (Loading), the buttons stay, so the focus stays on them.
  var rating = { id: null, status: null };
  function rateHtml(info, id) {
    if (info && info.type === 'Ready') rating = { id: id, status: info.content && info.content.status };
    else if (rating.id !== id || !info || info.type !== 'Loading') return '';
    var status = rating.status;
    var one = function (kind, done, todo) {
      var on = status === kind;
      return toggle(kind === 'liked' ? 'thumbs-up' : 'heart', 'rate', 'rate:' + kind, kind, on, on ? done : todo);
    };
    return one('liked', msT('Liked'), msT('Like')) + one('loved', msT('Loved'), msT('Love'));
  }
  VIEWS.detail = {
    models: ['meta_details'],
    enter: function (r) {
      if (!S.meta_details || !S.meta_details.selected || S.meta_details.selected.metaPath.id !== r.seg[1]) { detailSeason = detailRangeAt = null; sideFocus = { left: null, panel: null }; }
      S.meta_details = null;
      plotOpen = false;
      loadDetail(r.seg[0], r.seg[1], r.seg[2]);
    },
    leave: function () { C.dispatch({ action: 'Unload' }, 'meta_details'); },
    render: function () {
      var md = S.meta_details, type = route.seg[0], id = route.seg[1];
      if (!md || !md.selected || md.selected.metaPath.id !== id || !md.metaItem || md.metaItem.content.type === 'Loading') {
        var unknown = md && md.selected && md.selected.metaPath.id === id && !md.metaItem;
        // Quick play ends here too: no addon will answer for this title.
        if (unknown && autoWatch === id) { autoWatch = null; quickEnd(msT('No addon knows this title'), []); }
        return setPage('<div class="note">' + (unknown ? msT('No addon knows this title') : msT('Loading…')) + '</div>');
      }
      if (md.metaItem.content.type !== 'Ready') {
        if (autoWatch === id) { autoWatch = null; quickEnd(msT('This title could not be loaded'), []); }
        return setPage('<div class="note">' + esc(msT('This title could not be loaded')) + '</div>');
      }
      var m = md.metaItem.content.content, videos = m.videos || [];
      var videoId = route.seg[2] || (m.behaviorHints || {}).defaultVideoId || (videos.length === 1 ? videos[0].id : type === 'movie' || !videos.length ? id : null);
      // A film has one video, and so has a title without episodes (a TV channel, a sports event): its streams are loaded right away.
      if (videoId && !md.selected.streamPath) { loadDetail(type, id, videoId); return; }
      // "Watch Now" on the board hero: opened this page to start playing.
      if (autoWatch === id) { autoWatch = null; setTimeout(watchNow, 0); }
      var video = videos.filter(function (v) { return v.id === videoId; })[0];
      var episode = type !== 'movie' && video; // an episode page: its Watched button and title are the episode's
      var resume = md.libraryItem && md.libraryItem.state.timeOffset > 0 && (!videoId || md.libraryItem.state.video_id === videoId);
      if (rated.id !== id) {
        rated = { id: id, badges: [] };
        D.ratings(id, type, pref('keys')).then(function (list) { if (rated.id === id && list.length) { rated.badges = list; schedule(); } });
      }
      if (episode && epRated.id !== videoId) {
        epRated = { id: videoId, badges: [] };
        D.episodeRatings(id, episode, pref('keys')).then(function (list) { if (epRated.id === videoId && list.length) { epRated.badges = list; schedule(); } });
      }
      if (credited.id !== id) {
        credited = { id: id, people: null };
        D.credits(id, type, pref('keys')).then(function (json) { if (credited.id === id && json) { credited.people = Facts.credits(json, type === 'series'); schedule(); } });
      }
      // As Windows' Data Enrichment: TMDB's genres, directors (a series' creators), cast and writers with their photos
      // and roles, and similar titles. Without a TMDB key, or where TMDB has none, the names the addon gives, with initials.
      var tm = credited.people;
      var named = function (category, role) { return linksOf(m, category).map(function (l) { return { name: l.name, role: role, photo: '' }; }); };
      var people = function (fromTmdb, category, role) { return fromTmdb && fromTmdb.length ? fromTmdb : named(category, role); };
      var genres = linksOf(m, 'Genres');
      if (!genres.length && tm) genres = tm.genres.map(function (g) { return { name: g }; });
      // The series page shows the series' scores, an episode page only the episode's own, under their label.
      var badges = !episode ? badgesHtml(m, rated.badges) : epRated.id === videoId && epRated.badges.length ? '<small>' + esc(msT('Episode')) + '</small>' + epRated.badges.map(badgeHtml).join('') : '';

      var logoUrl = L.screenArt(m.logo, true);
      var left = (logoUrl ? '<img class="logo" alt="" src="' + esc(logoUrl) + '" onerror="this.hidden=true;this.nextElementSibling.hidden=false">' : '') +
        '<h1' + (logoUrl ? ' hidden' : '') + '>' + esc(m.name) + '</h1>' +
        '<p class="meta">' + metaLine(m, true, badges || episode) + '</p>' + (badges ? '<p class="badges">' + badges + '</p>' : '') + (m.description ? '<div data-row><div class="plot" data-act="plot" data-k="plot"><p class="desc">' + esc(m.description.trim()) + '</p></div></div>' : '');
      // A chip that shows a state: a check mark and what is, or an icon and what OK does.
      var state = function (cls, act, k, on, done, todo, icon) { return '<button class="' + cls + '" data-act="' + act + '" data-k="' + k + '">' + ico(on ? 'check' : icon) + (on ? done : todo) + '</button>'; };
      var actions = '<div class="actions btns" data-row>' +
        '<button class="btn main" data-act="watch" data-k="watch">' + ico('play') + (resume ? msT('Resume') : msT('Watch Now')) + '</button>' +
        toggle('library', 'library', 'library', null, m.inLibrary, m.inLibrary ? msT('Remove from library') : msT('Add to library')) +
        (episode ? toggle('watched', 'episode-watched', 'epw', null, episode.watched, episode.watched ? msT('Mark episode unwatched') : msT('Mark episode watched'))
          : toggle('watched', 'watched', 'watched', null, m.watched, m.watched ? msT('Mark unwatched') : msT('Mark watched'))) + rateHtml(md.ratingInfo, id) + '</div>' +
        genresHtml(genres.slice(0, 8)) + peopleHtml(msT('Directors'), people(tm && tm.directors, 'Directors', msT('Director')).slice(0, 12), 'dir') +
        peopleHtml(msT('Cast'), people(tm && tm.cast, 'Cast', '').slice(0, 20), 'cast') + peopleHtml(msT('Writers'), people(tm && tm.writers, 'Writers', msT('Writer')).slice(0, 12), 'wri') +
        similarHtml(tm ? tm.similar : []);

      var right;
      if (videoId) {
        // An episode: an arrow left of its name leads to the season's episode list (as on Windows).
        right = (episode ? '<div class="eph"><button class="chip back" data-act="episodes" data-k="episodes" aria-label="' + esc(video.season ? msT('Season {n}', { n: video.season }) : msT('Specials')) + '">' + ico('back') + '</button>' +
          '<h2>' + esc(video.season ? msT('S{season} E{episode}', { season: video.season, episode: video.episode }) + ' · ' : '') + esc(video.title) + '</h2></div>' : '') + streamsHtml(md);
      } else {
        var seasons = videos.map(function (v) { return v.season || 0; }).filter(function (s, i, a) { return a.indexOf(s) === i; }).sort(function (a, b) { return (a || 1e9) - (b || 1e9); });
        if (detailSeason === null || seasons.indexOf(detailSeason) < 0) {
          var lastId = md.libraryItem && md.libraryItem.state.video_id;
          var lastVideo = videos.filter(function (v) { return v.id === lastId; })[0];
          detailSeason = lastVideo ? lastVideo.season || 0 : seasons[0];
        }
        var episodes = videos.filter(function (v) { return (v.season || 0) === detailSeason; }).sort(function (a, b) { return (a.episode || 0) - (b.episode || 0); });
        // A long season (anime with hundreds of episodes) shows its episodes in ranges of 50, picked in a row of chips:
        // the range of the episode just left or last watched, else the first.
        var ranges = '', seasonWatched = episodes.every(function (v) { return v.watched; });
        if (episodes.length > 50) {
          var at = episodes.map(function (v) { return v.id; }).indexOf(detailRangeAt);
          if (at < 0) at = Math.max(0, episodes.map(function (v) { return v.id; }).indexOf(md.libraryItem && md.libraryItem.state.video_id));
          var start = at - at % 50, num = function (i) { return episodes[i].episode || i + 1; };
          for (var i = 0, rangeChips = []; i < episodes.length; i += 50) {
            rangeChips.push('<button class="chip' + (i === start ? ' on' : '') + '" data-act="range" data-v="' + esc(episodes[i].id) + '" data-k="range:' + i + '">' +
              num(i) + '–' + num(Math.min(i + 50, episodes.length) - 1) + '</button>');
          }
          ranges = '<div class="chips" data-row>' + rangeChips.join('') + '</div>';
          episodes = episodes.slice(start, start + 50);
        }
        var thumbs = episodes.some(function (v) { return v.thumbnail; });
        right = '<div class="chips" data-row>' + seasons.map(function (s) {
          return '<button class="chip' + (s === detailSeason ? ' on' : '') + '" data-act="season" data-v="' + s + '" data-k="season:' + s + '">' + (s ? msT('Season {n}', { n: s }) : msT('Specials')) + '</button>';
        }).join('') + '</div>' + ranges + '<div class="btns" data-row>' +
          state('chip', 'season-watched', 'seasonw', seasonWatched, msT('Season watched'), msT('Mark season watched'), 'eye') + '</div>' +
          episodes.map(function (v) {
            // A still of the episode left of its name, when the addon has them; the slot stays for one without, so the names keep one line.
            var still = thumbs ? '<i class="still">' + (v.thumbnail ? posterImg(v.thumbnail) : '') + '</i>' : '';
            return '<a class="ep' + (v.watched ? ' watched' : '') + '" href="' + esc(v.deepLinks.metaDetailsStreams) + '" data-k="e:' + esc(v.id) + '">' + still + '<span><b>' +
              esc((v.episode ? v.episode + '. ' : '') + (v.title || msT('Episode {n}', { n: v.episode }))) + '</b><small>' + esc(v.upcoming ? msT('Not released yet') : (v.released || '').slice(0, 10)) + '</small></span>' +
              (v.watched ? ico('check', 'end') : v.progress ? '<em>' + Math.round(v.progress) + '%</em>' : '') + '</a>';
          }).join('');
        if (!videos.length) right = '<p class="dim">' + esc(msT('No episodes')) + '</p>';
      }
      var bgUrl = L.screenArt(m.background);
      setPage((bgUrl ? '<img class="bg" alt="" src="' + esc(bgUrl) + '" onerror="this.remove()">' : '') + '<div class="bgshade"></div>' +
        '<div class="detail"><div class="left scroll">' + left + actions + '</div><div class="panel scroll">' + right + '</div></div>');
    },
    act: function (act, el) {
      if (act === 'similar') {
        var simType = el.getAttribute('data-type');
        D.imdbOf(Number(el.getAttribute('data-v')), simType, pref('keys')).then(function (imdb) {
          if (!imdb) return toast(msT('Stremio does not know this title'));
          var target = '#/detail/' + simType + '/' + imdb + (simType === 'movie' ? '/' + imdb : '');
          if (imdb === route.seg[1]) replaceHash(target); else location.hash = target;
        });
        return;
      }
      if (act === 'plot') return showPlot(!plotOpen);
      if (act === 'episodes') return leaveEpisode();
      if (act === 'group') {
        var open = groupsOpen();
        open[el.getAttribute('data-v')] = !el.classList.contains('open');
        localStorage.setItem('mystremio_stream_groups_open_v1', JSON.stringify(open));
        return schedule();
      }
      var md = S.meta_details, m = md.metaItem.content.content;
      if (act === 'watch') { quickStart(m); watchNow(); }
      else if (act === 'library') C.dispatch({ action: 'Ctx', args: m.inLibrary ? { action: 'RemoveFromLibrary', args: m.id } : { action: 'AddToLibrary', args: m } });
      else if (act === 'watched') C.dispatch({ action: 'MetaDetails', args: { action: 'MarkAsWatched', args: !m.watched } }, 'meta_details');
      else if (act === 'rate') {
        var kind = el.getAttribute('data-v'), now = md.ratingInfo && md.ratingInfo.content && md.ratingInfo.content.status;
        C.dispatch({ action: 'MetaDetails', args: { action: 'Rate', args: now === kind ? null : kind } }, 'meta_details');
      }
      else if (act === 'season') { detailSeason = Number(el.getAttribute('data-v')); detailRangeAt = null; schedule(); }
      else if (act === 'range') { detailRangeAt = el.getAttribute('data-v'); schedule(); }
      else if (act === 'season-watched') {
        var all = m.videos.filter(function (x) { return (x.season || 0) === detailSeason; }).every(function (x) { return x.watched; });
        C.dispatch({ action: 'MetaDetails', args: { action: 'MarkSeasonAsWatched', args: [detailSeason, !all] } }, 'meta_details');
      }
      else if (act === 'episode-watched') {
        var v = m.videos.filter(function (x) { return x.id === md.selected.streamPath.id; })[0];
        C.dispatch({ action: 'MetaDetails', args: { action: 'MarkVideoAsWatched', args: [v, !v.watched] } }, 'meta_details');
      }
    },
  };

  // ---- addons ----

  /** A row of a list: one thing to focus, its current state on the right. */
  function line(act, k, label, hint, value, extra) {
    return '<button class="line" data-act="' + act + '" data-k="' + esc(k) + '"' + (extra || '') + '><span>' + label + (hint ? '<small>' + esc(/\. /.test(hint) ? hint : hint.replace(/\.$/, '')) + '</small>' : '') + '</span>' +
      (value === true || value === false ? '<i class="toggle' + (value ? ' on' : '') + '"></i>' : value ? '<em>' + esc(value) + '</em>' : '') + '</button>';
  }
  /** A row that only tells something. */
  function info(label, value) { return '<div class="line"><span>' + esc(label) + '</span><em>' + esc(value) + '</em></div>'; }
  /** Rows that belong together: one card, with its title above it. */
  function group(title, rows) { return (title ? '<h3>' + title + '</h3>' : '') + '<div class="group">' + rows + '</div>'; }
  VIEWS.addons = {
    models: ['installed_addons', 'addon_details'],
    enter: function () {
      addonPending = false;
      S.addon_details = null;
      C.dispatch({ action: 'Load', args: { model: 'InstalledAddonsWithFilters', args: { request: { type: null } } } }, 'installed_addons');
    },
    leave: function () { C.dispatch({ action: 'Unload' }, 'addon_details'); },
    render: function () {
      if (addonsLocked()) return void replaceHash('#/');
      var list = (S.installed_addons && S.installed_addons.catalog) || [], off = C.disabledAddons();
      var remote = S.addon_details && S.addon_details.remoteAddon;
      // The address typed into "Add an addon" has been looked up.
      if (addonPending && remote && remote.content.type !== 'Loading') {
        addonPending = false;
        if (remote.content.type === 'Ready') { C.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: remote.content.content } }); closeDialog(); }
        else toast(msT('No addon found at this address'));
      }
      setPage('<div class="btns" data-row><button class="btn main" data-act="add" data-k="add">' + ico('plus') + esc(msT('Add an addon')) + '</button></div>' + list.map(function (a, i) {
        var logo = /^https?:\/\//.test(a.manifest.logo || '') ? '<img class="alogo" alt="" src="' + esc(a.manifest.logo) + '" onerror="this.remove()">' : '<b class="alogo">' + esc(String(a.manifest.name || '?').charAt(0)) + '</b>';
        return line('addon', 'a:' + a.transportUrl, logo + esc(a.manifest.name) + ' <span class="dim">' + esc(a.manifest.version) + '</span>', a.manifest.description, off.indexOf(a.transportUrl) >= 0 ? msT('Off') : msT('On'), ' data-i="' + i + '"');
      }).join(''));
    },
    act: function (act, el) {
      if (act === 'add') {
        return openDialog('<h3>' + esc(msT('Add an addon')) + '</h3><p class="dim">' + esc(msT('The address of the addon\'s manifest. Addons installed on another device arrive by themselves once you are logged in.')) + '</p>' +
          field('url', msT('Address'), 'https://') + '<div class="btns" data-row><button class="btn main" data-act="install">' + esc(msT('Install')) + '</button><button class="btn" data-act="cancel">' + esc(msT('Cancel')) + '</button></div>', function (name) {
          var url = fieldValue('url').replace(/^stremio:\/\//, 'https://');
          if (name === 'cancel') return closeDialog();
          if (!/^https?:\/\/.+\..+/.test(url)) return toast(msT('Enter the address of the addon'));
          addonPending = true;
          C.dispatch({ action: 'Load', args: { model: 'AddonDetails', args: { transportUrl: url } } }, 'addon_details');
          toast(msT('Looking for the addon…'));
        });
      }
      var a = S.installed_addons.catalog[el.getAttribute('data-i')], off = C.disabledAddons().indexOf(a.transportUrl) >= 0;
      var list = [{ heading: a.manifest.description || '' }, { label: off ? msT('Switch on') : msT('Switch off on this TV'), value: 'toggle' }];
      var descriptor = { manifest: a.manifest, transportUrl: a.transportUrl, flags: a.flags }, removable = !(a.flags && a.flags.protected);
      // The admin of an account with more profiles can pass the change on to all of them.
      var everyone = Profiles.isAdmin(auth()) && Profiles.list().length > 1;
      var told = function (done) { return function (r) { toast(r.failed ? (r.failed === 1 ? msT('Not changed on {n} profile', { n: r.failed }) : msT('Not changed on {n} profiles', { n: r.failed })) : done); }; };
      if (removable) list.push({ label: msT('Remove from the account'), value: 'remove' });
      if (everyone) list.push({ label: msT('Install on all profiles'), value: 'add-all' });
      if (everyone && removable) list.push({ label: msT('Remove on all profiles'), value: 'remove-all' });
      openMenu(a.manifest.name, list, function (v) {
        if (v === 'add-all') return void Profiles.applyToAll('add', descriptor).then(told(msT('Installed on all profiles')));
        if (v === 'remove-all') Profiles.applyToAll('remove', a.transportUrl).then(told(msT('Removed on all profiles')));
        if (v === 'remove' || v === 'remove-all') return void C.dispatch({ action: 'Ctx', args: { action: 'UninstallAddon', args: descriptor } });
        // Off = installed but silent on this TV (the addon on/off switch of the Windows app).
        C.setAddonDisabled(a.transportUrl, !off);
        homeLoaded = false;
        pageHtml = null;
        schedule();
      });
    },
  };

  // ---- settings: categories on the left, the options of one category on the right ----

  function updateSettings(change) {
    C.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: Object.assign({}, settings(), change) } });
  }
  /** One language for audio or subtitles; the favourites come first. */
  function pickLanguage(title, key, withOff, favourites) {
    var current = settings()[key], rest = Object.keys(L.LANG_NAMES).filter(function (c) { return favourites.indexOf(c) < 0; });
    var entry = function (code) { return { label: L.langName(code), value: code, on: code === current }; };
    var list = withOff ? [{ label: msT('Off'), value: null, on: !current }] : [];
    if (favourites.length) list = list.concat([{ heading: msT('Favourites') }], favourites.map(entry), [{ heading: msT('All languages') }]);
    openMenu(title, list.concat(rest.map(entry)), function (value) { var c = {}; c[key] = value; updateSettings(c); });
  }
  /**
   * The side panel as a list of switches: OK ticks and unticks, the panel stays open, Back closes it.
   * options: [[value, label]]. The pref is a list of the ticked values (at most max of them), or an object { value: true }.
   */
  function pickMany(title, options, key, focusValue, max) {
    var chosen = pref(key), isList = Array.isArray(chosen);
    var has = function (v) { return isList ? chosen.indexOf(v) >= 0 : !!chosen[v]; };
    openMenu(title, options.map(function (o) { return { label: o[1], value: o[0], tick: has(o[0]) }; }), function (v) {
      var next = isList ? (has(v) ? chosen.filter(function (c) { return c !== v; }) : chosen.concat(v)) : Object.assign({}, chosen);
      if (max && !has(v) && chosen.length >= max) { toast(msT('Up to {n}. Untick one first.', { n: max })); return true; }
      if (!isList) next[v] = !has(v);
      setPref(key, next);
      pickMany(title, options, key, v, max);
      return true;
    }, focusValue);
  }
  var SUB_ORDER = [['full', msK('Full')], ['sdh', msK('CC / SDH')], ['signs', msK('Signs and songs')], ['forced', msK('Forced')], ['off', msK('Off')]];
  /** The audio languages an order of subtitle kinds can be set for: the chosen one, the favourites, those that have one. */
  function subsOrderLanguages() {
    return [settings().audioLanguage].concat(pref('favAudio'), Object.keys(pref('subsOrder'))).filter(Boolean).map(L.lang)
      .filter(function (c, i, all) { return all.indexOf(c) === i; });
  }
  /** The kinds of subtitles for one audio language: OK ticks them in the order wanted; Off stays last. */
  function pickSubsOrder(code, focusValue) {
    var all = pref('subsOrder'), chosen = all[code] || [];
    openMenu(L.langName(code), SUB_ORDER.map(function (o) {
      var at = chosen.indexOf(o[0]);
      return { label: msT(o[1]), value: o[0], tick: at >= 0, note: at >= 0 ? String(at + 1) : '' };
    }), function (v) {
      var next = chosen.indexOf(v) >= 0 ? chosen.filter(function (c) { return c !== v; }) : chosen.concat(v);
      next = next.filter(function (c) { return c !== 'off'; }).concat(next.indexOf('off') >= 0 ? 'off' : []);
      var saved = Object.assign({}, all);
      if (next.length) saved[code] = next; else delete saved[code];
      setPref('subsOrder', saved);
      pickSubsOrder(code, v);
      return true;
    }, focusValue);
  }
  /** What is ticked, in the order of the options; none = the word for that. */
  function ticked(options, key, none) {
    var chosen = pref(key);
    var labels = options.filter(function (o) { return Array.isArray(chosen) ? chosen.indexOf(o[0]) >= 0 : chosen[o[0]]; }).map(function (o) { return o[1]; });
    return labels.length ? labels.join(', ') : none;
  }
  /** A copy of [value, label] options with the labels (marked with msK; a third entry fills their placeholders) in the language of the UI. */
  function translated(options) { return options.map(function (o) { return [o[0], msT(o[1], o[2])]; }); }
  function pick(title, options, current, set) {
    openMenu(title, options.map(function (o) { return { label: o[1], value: o[0], on: o[0] === current }; }), set);
  }
  // ---- Settings > Content: per page (and for the stream addons) what is shown and in which order ----

  var CONTENT_TABS = [['board', msK('Board')], ['discover', msK('Discover')], ['search', msK('Search')], ['streams', msK('Streams')]], contentTab = 'board';
  var CONTENT_EMPTY = { board: msK('None of your addons has catalogs for the Board'), discover: msK('None of your addons has catalogs for Discover'),
    search: msK('None of your addons supports search'), streams: msK('None of your addons provides streams') };
  /** What a tab lists, from the installed addons, as arranged: [{ item: { key, label, hint }, key, hidden }]. */
  function contentEntries(tab) {
    var list = [];
    ((S.ctx && S.ctx.profile.addons) || []).forEach(function (a) {
      if (tab === 'streams') {
        if ((a.manifest.resources || []).some(function (r) { return (r && r.name || r) === 'stream'; })) list.push({ key: a.transportUrl, label: a.manifest.name });
        return;
      }
      (a.manifest.catalogs || []).filter(function (c) { return L.showsOn(tab, c); }).forEach(function (c) {
        list.push({ key: L.catalogKey(a.transportUrl, c.type, c.id), label: catalogName(c, a) + ' · ' + typeName(c.type), hint: a.manifest.name });
      });
    });
    return L.arrange(list, function (e) { return e.key; }, content()[tab]);
  }
  /** OK on an entry: show or hide it, move it up or down. The panel stays open; Back closes it. */
  function contentMenu(key, focusValue) {
    var rows = contentEntries(contentTab), keys = rows.map(function (r) { return r.key; }), row = rows[keys.indexOf(key)];
    openMenu(row.item.label, [{ label: row.hidden ? msT('Show') : msT('Hide'), value: 'toggle' }, { label: msT('Move up'), value: -1 }, { label: msT('Move down'), value: 1 }], function (v) {
      saveContent(v === 'toggle' ? L.toggleContent(content(), contentTab, key) : L.moveContent(content(), contentTab, keys, key, v));
      contentMenu(key, v);
      return true;
    }, focusValue);
  }

  // ---- Settings > Interface: the catalogs the Spotlight takes its titles from ----

  var spotlightShown = null, spotlightFocus; // the ticks the open panel was drawn with (null: closed); its focused entry
  function spotlightPicks() {
    return ((S.board_catalogs && S.board_catalogs.catalogs) || []).filter(function (c) { return c.selected !== null; }).sort(function (a, b) { return a.selected - b.selected; });
  }
  function spotlightTicks() { return ((S.board_catalogs && S.board_catalogs.catalogs) || []).map(function (c) { return c.selected; }).join(); }
  /** Tick up to 3, at least 1; the core answers with the new ticks, and the panel is drawn again with them (see the settings page). */
  function spotlightMenu() {
    var all = (S.board_catalogs && S.board_catalogs.catalogs) || [], picks = spotlightPicks();
    var requests = function (list) { return list.map(function (c) { return c.request; }); };
    if (!all.length) return toast(msT('The catalogs are still loading'));
    spotlightShown = spotlightTicks();
    openMenu(msT('Spotlight catalogs'), [{ heading: msT('Tick up to 3 catalogs.') }].concat(all.map(function (c, i) {
      return { label: catalogName(c, c.addon) + ' · ' + typeName(c.type) + ' · ' + c.addon.manifest.name, value: i, tick: c.selected !== null };
    }), [{ label: msT('Reset to default'), value: 'reset' }]), function (v) {
      var c = all[v];
      spotlightFocus = v;
      if (v === 'reset') updateSpotlight({ catalogs: [] });
      else if (c.selected === null && picks.length < 3) updateSpotlight({ catalogs: requests(picks.concat(c)) });
      else if (c.selected !== null && picks.length > 1) updateSpotlight({ catalogs: requests(picks.filter(function (p) { return p !== c; })) });
      else toast(c.selected === null ? msT('Up to 3 catalogs. Untick one first.') : msT('At least one catalog stays ticked'));
      return true;
    }, spotlightFocus, function () { spotlightShown = null; spotlightFocus = undefined; });
  }

  // The groups and order of the desktop settings; a string starts a group.
  var CATEGORIES = ['MyStremio', ['quick', msK('Quick Settings'), 'sliders'], ['content', msK('Content'), 'list'], ['plugins', msK('Plugins'), 'puzzle'], ['extras', msK('Extras'), 'sparkle'],
    msK('Preferences'), ['interface', msK('Interface'), 'layout'], ['player', msK('Player'), 'film'],
    msK('This device'), ['server', msK('Streaming server'), 'server'], msK('Account and help'), ['account', msK('Account'), 'user'], ['help', msK('Help'), 'help']];
  var SIZES = [['s', msK('Small')], ['m', msK('Medium')], ['l', msK('Large')]];
  // Sound profiles: on Android TV the app plays the sound itself (SoundEffects.kt), on webOS its service changes the
  // passing Dolby frames (service/sound.js). [id, name, what it does, gains of the equalizer's five bands in dB, as on Windows (audioProfile.ts)].
  var SOUNDS = [['original', msK('Original'), msK('Sound as it is in the stream')], ['night', msK('Night'), msK('Loud scenes quieter, voices louder')],
    ['voices', msK('Clear voices'), msK('Voices louder than music and effects')], ['steady', msK('Steady volume'), msK('Evens out quiet and loud parts')],
    ['bass', msK('More bass'), msK('Equalizer'), [7, 4, 0, 0, 0]], ['less-bass', msK('Less bass'), msK('Equalizer'), [-9, -5, 0, 0, 0]],
    ['treble', msK('More treble'), msK('Equalizer'), [0, 0, 0, 4, 7]], ['small', msK('Small speakers'), msK('Equalizer'), [-12, 4, 1, 3, 2]]];
  /** Whether this TV can change the sound. The service's codec needs Node 16.4: webOS 24 (Chrome 108) and later. */
  function hasSound() { return !!window.__mystremioSound || (/Web0S/i.test(navigator.userAgent) && /SmartTV/i.test(navigator.userAgent) && N.tv.chrome >= 108); }
  function soundItems(current) {
    var items = SOUNDS.map(function (x) { return { label: msT(x[1]), value: x[0], on: x[0] === current }; });
    items.splice(SOUNDS.findIndex(function (x) { return x[3]; }), 0, { heading: msT('Equalizer') });
    return items;
  }
  var SAVER = [[0, msK('Off')], [2, '2 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']];
  // When "Who's watching?" comes back (Profiles.LOCK_TIMEOUTS: 0 = once per start, null = never, else milliseconds without input).
  var LOCKS = Profiles.LOCK_TIMEOUTS.map(function (t) {
    var min = t / 60000;
    return [t, t === null ? msK('Never') : !t ? msK('Every start') : min < 60 ? msK('After {n} minutes') : min === 60 ? msK('After 1 hour') : msK('After 1 day'), { n: min }];
  });
  // Only colours the TV's own subtitle renderer (tracks of the file) can draw too: it has no cyan.
  var COLOURS = [['#FFFFFFFF', msK('White')], ['#FFFF00FF', msK('Yellow')], ['#00FF00FF', msK('Green')]];
  var SEGMENTS = [['intro', msK('Intro')], ['recap', msK('Recap')], ['credits', msK('Credits')], ['preview', msK('Preview')]];
  // [pref, name as on the other platforms, what it does on the TV]
  var PLUGINS = [
    ['metaPanel', msK('Meta Hover Panel'), msK('Rating, tags, plot and cast of the title under the focus on the board.')],
    ['covers', msK('Enhanced Covers'), msK('Continue watching as wide backdrops with the title logo.')],
    ['skipIntro', msK('Skip Intro'), msK('Skip intro, recap, credits and preview (IntroDB, TheIntroDB, AniSkip, SkipDB); Submit timestamp in the player.'), [['introdb', msK('Use IntroDB')], ['theintrodb', msK('Use TheIntroDB')], ['aniskip', msK('Use AniSkip')], ['skipdb', msK('Use SkipDB')], ['chapters', msK('Use chapters of the file')], ['creditsToEnd', msK('Skip credits to episode end'), false]]],
    ['seekButtons', msK('Seek Buttons'), msK('Jump back and forward buttons in the player bar.'), []],
    ['picture', msK('Dim'), msK('Darken the picture from the player bar.')],
    ['castOverlay', msK('Cast Overlay'), msK('Who plays whom, with photos from TMDB, from the player bar (needs the TMDB key).')],
    ['playerInfo', msK('Player Info'), msK('Shows the title and the video, audio and subtitle details while paused.')],
    ['streamUi', msK('Stream UI'), msK('How the title page lists streams; off: one plain list under addon names.'), [['groupByAddon', msK('Group streams by addon')], ['mergeDebrid', msK('Merge Debrid Search addons')]]],
    ['posterTitles', msK('Hide Poster Titles'), msK('Hides the titles under posters, so only the posters show.'), [['titlesBoard', msK('Board')], ['titlesDiscover', msK('Discover')], ['titlesLibrary', msK('Library')], ['titlesSearch', msK('Search')]]],
  ];
  /** A plugin's own settings (the gear beside it): the side panel with its switches. */
  function pluginMenu(p, focusValue) {
    var o = pref('options'), on = function (x) { return x[0] in o ? !!o[x[0]] : x[2] !== false; };
    var delays = [0, 3, 5, 10, 15], delay = pref('autoskipDelay');
    var list = p[3].map(function (x) { return { label: msT(x[1]), value: x[0], tick: on(x) }; });
    if (p[0] === 'skipIntro') list.push({ label: msT('AutoSkip delay: {delay}  (OK changes)', { delay: delay ? delay + ' s' : msT('none') }), value: 'delay' });
    openMenu(msT(p[1]), list, function (v) {
      var next = Object.assign({}, o), item = p[3].filter(function (x) { return x[0] === v; })[0];
      if (item) next[v] = !on(item);
      if (v === 'delay') setPref('autoskipDelay', delays[(delays.indexOf(delay) + 1) % delays.length]); else setPref('options', next);
      pluginMenu(p, v);
      return true;
    }, focusValue);
  }
  var LANGUAGES = Object.keys(L.LANG_NAMES).map(function (code) { return [code, L.NATIVE_NAMES[code]]; });
  var RESOLUTIONS = L.RESOLUTIONS.map(function (r) { return [r.id, r.label]; }), QUALITIES = L.QUALITIES.map(function (q) { return [q.id, q.label]; });
  // [service, name, what the key is used for on the TV, where to get it]
  var API_KEYS = [
    ['tmdb', 'TMDB', msK('Photos of cast and crew, TMDB genres and More like this on the title page (as on Windows), the TMDB score; lets TheIntroDB take timestamps for titles it does not know yet.'), msK('themoviedb.org > Settings > API: the short "API Key".')],
    ['mdblist', 'MDBList', msK('Ratings from IMDb, Rotten Tomatoes, Metacritic, Trakt and Letterboxd.'), msK('mdblist.com > Preferences > API Access.')],
    ['theintrodb', 'TheIntroDB', msK('Submit timestamps to TheIntroDB from the player.'), msK('theintrodb.org > Docs/API: the full key (theintrodb:user_…:…).')],
    ['introdb', 'IntroDB', msK('Submit timestamps to IntroDB from the player.'), msK('introdb.app > Account: the key starting with idb_.')],
  ];
  VIEWS.settings = {
    models: ['board_catalogs'],
    enter: function () { C.dispatch({ action: 'Load', args: { model: 'BoardCatalogs', args: { all: true } } }, 'board_catalogs'); },
    leave: function () { C.dispatch({ action: 'Unload' }, 'board_catalogs'); },
    render: function () {
      var s = settings(), a = auth(), keys = pref('keys'), right;
      var label = function (options, value) { var o = options.filter(function (x) { return x[0] === value; })[0]; return o ? o[1] : '—'; };
      var languages = function (codes) { return codes.length ? codes.map(L.langName).join(', ') : msT('None'); };
      if (settingsCat === 'quick') {
        right = group(msT('Languages'), line('audio-language', 'audio-language', msT('Audio'), msT('Chosen by itself when a stream has it.'), L.langName(s.audioLanguage)) +
          line('subtitles-language', 'subtitles-language', msT('Subtitles'), msT('Switched on by themselves; Off for none.'), s.subtitlesLanguage ? L.langName(s.subtitlesLanguage) : msT('Off')) +
          line('fav-audio', 'fav-audio', msT('Favourite audio languages'), msT('Up to 6. Offered first above; used when a stream lacks the chosen one.'), languages(pref('favAudio'))) +
          line('fav-subs', 'fav-subs', msT('Favourite subtitle languages'), msT('Up to 6'), languages(pref('favSubs')))) +
          group(msT('Subtitle types by audio language'), subsOrderLanguages().map(function (code) {
            var order = pref('subsOrder')[code] || [];
            return line('subs-order', 'subs-order:' + code, L.langName(code), '', order.length ? order.map(function (k) { return label(translated(SUB_ORDER), k); }).join(', ') : msT('Automatic'), ' data-v="' + esc(code) + '"');
          }).join('')) + '<p class="hint">' + msT('For subtitles in the language of the audio. Tick the types in the order you want them. With Off, no subtitles are shown when none of them exists.') + '</p>' +
          group(msT('Quick play'), line('qp-resolution', 'qp-resolution', msT('Resolution'), msT('Watch Now takes a stream in one of these; none ticked: the highest there is.'), ticked(RESOLUTIONS, 'qpResolution', msT('Any'))) +
          line('qp-quality', 'qp-quality', msT('Quality'), msT('The release quality Watch Now prefers; none ticked: any.'), ticked(QUALITIES, 'qpQuality', msT('Any')))) +
          group(msT('Autoskip'), line('autoskip', 'autoskip', msT('Autoskip'), pref('skipIntro') ? msT('What the player skips without asking.') : msT('Needs the Skip Intro plugin.'), ticked(translated(SEGMENTS), 'autoskip', msT('Off'))));
      } else if (settingsCat === 'content') {
        var entries = contentEntries(contentTab);
        right = '<div class="chips" data-row>' + CONTENT_TABS.map(function (t) {
          return '<button class="chip' + (t[0] === contentTab ? ' on' : '') + '" data-act="content-tab" data-v="' + t[0] + '" data-k="tab:' + t[0] + '">' + msT(t[1]) + '</button>';
        }).join('') + '</div>' + (entries.length ? group('', entries.map(function (r) {
          return line('content', 'content:' + r.key, esc(r.item.label), r.item.hint, r.hidden ? msT('Hidden') : '', ' data-v="' + esc(r.key) + '"' + (r.hidden ? ' data-off' : ''));
        }).join('')) + '<p class="hint">' + esc(msT('OK on an entry shows or hides it, or moves it up or down.')) + '</p>' : '<p class="hint">' + msT(CONTENT_EMPTY[contentTab]) + '</p>');
      } else if (settingsCat === 'plugins') {
        right = group(msT('API keys'), API_KEYS.map(function (k) {
          return line('key', 'key:' + k[0], k[1], msT(k[2]), keys[k[0]] ? '•••• ' + keys[k[0]].slice(-4) : msT('Not set'), ' data-v="' + k[0] + '"');
        }).join('')) + '<p class="hint">' + esc(msT('The keys stay on this TV. A USB or Bluetooth keyboard makes typing them easier.')) + '</p>' +
          group(msT('Plugins'), PLUGINS.map(function (p) {
            var row = line('plugin', 'plugin:' + p[0], msT(p[1]), msT(p[2]), !!pref(p[0]), ' data-v="' + p[0] + '"');
            // OK on the line switches the plugin; the gear beside it opens the plugin's own settings.
            return p[3] ? '<div class="withgear" data-row>' + row + '<button class="gear" data-act="plugin-settings" data-v="' + p[0] + '" data-k="gear:' + p[0] + '" aria-label="' + msT('Settings of {name}', { name: msT(p[1]) }) + '">' + ico('gear') + '</button></div>' : row;
          }).join(''));
      } else if (settingsCat === 'extras') {
        right = group('', line('screensaver', 'screensaver', msT('Screensaver'), msT('Titles from the board, after this time without input.'), label(translated(SAVER), pref('screensaver')))) +
          '<p class="hint">' + esc(msT('It also starts while a video is paused, so a still picture does not stay on the screen.')) + '</p>';
      } else if (settingsCat === 'interface') {
        var spot = s.boardSpotlight || {}, picks = spotlightPicks();
        right = group(msT('Languages'), line('ui-language', 'ui-language', msS('SETTINGS_UI_LANGUAGE', msT('Interface language')), msT('Also changes Stremio on your other devices.'), label(MsI18n.languages(), MsI18n.code(s.interfaceLanguage)))) +
          group(msT('Board'), line('spotlight', 'spotlight', msT('Show Spotlight'), msT('Featured titles on top of the board, with Watch Now, More Info and Library.'), !!spot.enabled) +
          line('spotlight-catalogs', 'spotlight-catalogs', msT('Spotlight catalogs'), msT('Up to 3 catalogs the Spotlight takes its titles from.'),
            (spot.catalogs || []).length && picks.length ? picks.map(function (c) { return catalogName(c, c.addon) + ' · ' + typeName(c.type); }).join(', ') : msT('Default')) +
          line('spotlight-rows', 'spotlight-rows', msT('Show catalog rows'), msT('Keep the rows of the Spotlight catalogs on the board.'), spot.showCatalogRows !== false)) +
          group(msT('Posters'), line('posters', 'posters', msT('Poster size'), '', label(translated(SIZES), pref('posters')))) +
          group('', line('oled', 'oled', msT('OLED black'), msT('Pure black app background for OLED screens'), !!pref('oled')));
        // The core has answered a tick in the open catalog panel: draw it again with the new ticks.
        if (spotlightShown !== null && spotlightShown !== spotlightTicks()) spotlightMenu();
      } else if (settingsCat === 'player') {
        right = group(msT('Subtitles'), line('subtitles-size', 'subtitles-size', msT('Size'), '', (s.subtitlesSize || 100) + ' %') +
          line('subtitles-colour', 'subtitles-colour', msT('Colour'), '', label(translated(COLOURS), String(s.subtitlesTextColor).toUpperCase())) +
          line('subtitles-background', 'subtitles-background', msT('Background'), msT('A dark box behind the text.'), !/00$/.test(String(s.subtitlesBackgroundColor))) +
          line('subtitles-bold', 'subtitles-bold', msT('Bold subtitles'), msT('Subtitles from addons only.'), !!s.subtitlesBold)) +
          group(msT('Playback'), line('seek', 'seek', msT('Seek step'), msT('How far left and right jump in the player.'), (s.seekTimeDuration || 10000) / 1000 + ' s') +
          line('binge', 'binge', msT('Next episode'), msT('Play the next episode when one ends.'), !!s.bingeWatching));
        if (hasSound()) {
          var sound = SOUNDS.filter(function (x) { return x[0] === pref('sound'); })[0];
          right += group(msT('Audio'), line('sound', 'sound', msT('Sound profile'), msT(sound[2]), msT(sound[1])));
        }
      } else if (settingsCat === 'server') {
        right = group('', line('server', 'server', msT('Address'), ownTorrents() ? msT('This TV plays torrents itself. With the address of a PC running MyStremio here, the PC does it instead.') : msT('Torrent streams need a Stremio streaming server, for example a PC running MyStremio.'), s.streamingServerUrl) +
          info(msT('Status'), hasServer() ? msT('Connected') : msT('Not connected')));
      } else if (settingsCat === 'account') {
        right = group('', a ? line('logout', 'logout', esc(a.user.email), msT('Addons, library and watch progress are synced with this account.'), msT('Log out'))
          : line('phone', 'phone', msT('Log in with your phone'), msT('Scan a code or enter it at link.stremio.com. No typing on the TV.')) +
            line('email', 'email', msT('Log in with e-mail and password')));
        var me = Profiles.current(a), all = Profiles.list(), many = all.length > 1, most = Profiles.max();
        if (me) {
          var rows = (many ? line('switch-profile', 'switch-profile', msT('Switch profile'), '', me.name) : '') +
            (me.isAdmin && (many || me.hasPin) ? line('profile-lock', 'profile-lock', msT('Profile lock'), msT('When this TV asks who\'s watching.'), label(translated(LOCKS), Profiles.lockTimeout())) : '');
          // Manage profiles, as on Windows for the admin only: a row per profile (OK opens its settings), then Add profile while there is room.
          var manage = all.map(function (p) {
            return line('profile', 'profile:' + p.id, esc(p.name), [p.isAdmin && msT('Admin'), p.hasPin && msT('PIN'), p.selected && msT('Watching now')].filter(Boolean).join(' · '), msT('Edit'), ' data-v="' + esc(p.id) + '"');
          }).join('') + (all.length < most ? line('profile-add', 'profile-add', msT('Add profile'), msT('Up to {n} profiles on this account.', { n: most })) : '');
          right += (rows ? group(msT('Profiles'), rows) : '') + (!me.isAdmin ? '' : group(msT('Manage profiles'), manage) +
            (all.length < most ? '' : '<p class="hint">' + (most === 1 ? msT('You have reached your limit of {n} profile.', { n: most }) : msT('You have reached your limit of {n} profiles. Delete one to add another.', { n: most })) + '</p>'));
        }
      } else {
        var tv = N.tv, silent = L.audioCaps(tv.edidType).undecodable;
        msK('MyStremio for Android TV {version}'); msK('System'); // what the Android TV build puts in place of the webOS lines below
        right = group(msT('About'), info(msT('Version'), msT('MyStremio for webOS {version}', { version: C.version })) + info(msT('MyStremio on GitHub'), 'github.com/xAlphiiJr/MyStremio')) +
          '<p class="hint">' + esc(msT('An independent community project, not affiliated with Stremio.')) + '</p>' +
          group(msT('This TV'), info(msT('Model'), tv.model || msT('Unknown')) + info('webOS SDK', tv.sdk || msT('Unknown')) + info(msT('Browser engine'), tv.chrome ? 'Chrome ' + tv.chrome : msT('Unknown')) +
            info('UHD', tv.uhd === null ? msT('Unknown') : tv.uhd ? msT('Yes') : msT('No')) +
            info(msT('Audio this TV cannot decode'), !tv.edidType ? msT('Unknown') : silent.length ? silent.join(', ').toUpperCase() : msT('None')));
      }
      var title = msT(CATEGORIES.filter(function (c) { return c[0] === settingsCat; })[0][1]);
      setPage('<div class="panes"><div class="cats scroll">' + CATEGORIES.map(function (c) {
        return typeof c === 'string' ? '<p>' + msT(c) + '</p>'
          : '<button class="chip' + (c[0] === settingsCat ? ' on' : '') + '" data-act="cat" data-v="' + c[0] + '" data-k="cat:' + c[0] + '">' + ico(c[2]) + msT(c[1]) + '</button>';
      }).join('') + '</div><div class="options scroll"><h1>' + title + '</h1>' + right + '</div></div>');
    },
    act: function (act, el) {
      var s = settings(), v = el.getAttribute('data-v');
      if (act === 'phone') loginWithPhone();
      else if (act === 'email') loginWithEmail();
      else if (act === 'logout') Profiles.logout();
      else if (act === 'switch-profile') switchProfile();
      else if (act === 'profile') profileMenu(v);
      else if (act === 'profile-add') addProfile();
      else if (act === 'profile-lock') pick(msT('Profile lock'), translated(LOCKS), Profiles.lockTimeout(), function (t) { Profiles.setTimeoutChoice(t); schedule(); });
      else if (act === 'screensaver') pick(msT('Screensaver'), translated(SAVER), pref('screensaver'), function (x) { setPref('screensaver', x); });
      else if (act === 'plugin') setPref(v, !pref(v));
      else if (act === 'plugin-settings' && v === 'seekButtons') pick(msT('Seek Buttons: jump'), [5, 10, 15, 30].map(function (n) { return [n * 1000, n + ' s']; }), s.seekTimeDuration, function (n) { updateSettings({ seekTimeDuration: n }); });
      else if (act === 'plugin-settings') pluginMenu(PLUGINS.filter(function (p) { return p[0] === v; })[0]);
      else if (act === 'autoskip') pickMany(msT('Autoskip'), translated(SEGMENTS), 'autoskip');
      else if (act === 'qp-resolution') pickMany(msT('Quick play resolution'), RESOLUTIONS, 'qpResolution');
      else if (act === 'qp-quality') pickMany(msT('Quick play quality'), QUALITIES, 'qpQuality');
      else if (act === 'key') {
        var info = API_KEYS.filter(function (k) { return k[0] === v; })[0], saved = pref('keys');
        openDialog('<h3>' + msT('{service} key', { service: info[1] }) + '</h3><p class="dim">' + esc(msT(info[2])) + '<br>' + esc(msT(info[3])) + '</p>' + field('key', msT('Key'), saved[v]) +
          '<div class="btns" data-row><button class="btn main" data-act="save">' + esc(msT('Save')) + '</button>' + (saved[v] ? '<button class="btn" data-act="remove">' + esc(msT('Remove')) + '</button>' : '') + '<button class="btn" data-act="cancel">' + esc(msT('Cancel')) + '</button></div>', function (name) {
          var value = fieldValue('key').replace(/\s+/g, ''), next = Object.assign({}, saved);
          if (name === 'save' && !value) return toast(msT('Enter the key'));
          if (name === 'save') next[v] = value; else if (name === 'remove') delete next[v];
          if (name !== 'cancel') setPref('keys', next);
          closeDialog();
        });
      }
      else if (act === 'content-tab') { contentTab = v; schedule(); }
      else if (act === 'content') contentMenu(v);
      else if (act === 'ui-language') pick(msS('SETTINGS_UI_LANGUAGE', msT('Interface language')), MsI18n.languages(), MsI18n.code(settings().interfaceLanguage), function (v) { updateSettings({ interfaceLanguage: v }); });
      else if (act === 'spotlight') { var on = !heroOn(); setPref('hero', on); updateSpotlight({ enabled: on }); }
      else if (act === 'spotlight-catalogs') spotlightMenu();
      else if (act === 'spotlight-rows') updateSpotlight({ showCatalogRows: (s.boardSpotlight || {}).showCatalogRows === false });
      else if (act === 'subtitles-bold') updateSettings({ subtitlesBold: !s.subtitlesBold });
      else if (act === 'sound') openMenu(msT('Sound profile'), soundItems(pref('sound')), function (x) { setPref('sound', x); });
      else if (act === 'oled') setPref('oled', !pref('oled'));
      else if (act === 'posters') pick(msT('Poster size'), translated(SIZES), pref('posters'), function (x) { setPref('posters', x); });
      else if (act === 'audio-language') pickLanguage(msT('Audio'), 'audioLanguage', false, pref('favAudio'));
      else if (act === 'subtitles-language') pickLanguage(msT('Subtitles'), 'subtitlesLanguage', true, pref('favSubs'));
      else if (act === 'fav-audio') pickMany(msT('Favourite audio languages'), LANGUAGES, 'favAudio', undefined, 6);
      else if (act === 'fav-subs') pickMany(msT('Favourite subtitle languages'), LANGUAGES, 'favSubs', undefined, 6);
      else if (act === 'subs-order') pickSubsOrder(el.getAttribute('data-v'));
      else if (act === 'subtitles-size') pick(msT('Subtitles size'), [50, 75, 100, 125, 150, 175, 200].map(function (n) { return [n, n + ' %']; }), s.subtitlesSize, function (n) { updateSettings({ subtitlesSize: n }); });
      else if (act === 'subtitles-colour') pick(msT('Subtitles colour'), translated(COLOURS), String(s.subtitlesTextColor).toUpperCase(), function (c) { updateSettings({ subtitlesTextColor: c }); });
      else if (act === 'subtitles-background') updateSettings({ subtitlesBackgroundColor: /00$/.test(String(s.subtitlesBackgroundColor)) ? '#000000B3' : '#00000000' });
      else if (act === 'seek') pick(msT('Seek step'), [5, 10, 15, 30].map(function (n) { return [n * 1000, n + ' s']; }), s.seekTimeDuration, function (n) { updateSettings({ seekTimeDuration: n }); });
      else if (act === 'binge') updateSettings({ bingeWatching: !s.bingeWatching });
      else if (act === 'server') {
        openDialog('<h3>' + esc(msT('Streaming server')) + '</h3>' + field('server', msT('Address'), s.streamingServerUrl) +
          '<div class="btns" data-row><button class="btn main" data-act="save">' + esc(msT('Save')) + '</button><button class="btn" data-act="cancel">' + esc(msT('Cancel')) + '</button></div>', function (name) {
          var url = fieldValue('server');
          if (name === 'cancel') return closeDialog();
          if (!/^https?:\/\/.+/.test(url)) return toast(msT('The address must start with http:// or https://'));
          updateSettings({ streamingServerUrl: url.replace(/\/?$/, '/') });
          closeDialog();
        });
      }
    },
  };

  VIEWS.player = {
    models: ['player'],
    enter: function (r) {
      S.player = null;
      P.open(r, { state: S, settings: settings, updateSettings: updateSettings, colours: COLOURS, sounds: SOUNDS, soundItems: soundItems, hasSound: hasSound, pref: pref, setPref: setPref, hasServer: hasServer, ownTorrents: ownTorrents, askTorrent: askTorrent, toast: toast, openMenu: openMenu, closeMenu: closeMenu, leave: leavePlayer, replaceHash: replaceHash, replay: retries > 0 && r.seg[4] ? replay : null, autoPlayAt: function (videoId) {
        // Next episode: the player has already put that episode's page in its own place.
        quickStart(L.readyContent(S.player && S.player.metaItem) || {});
        autoPlay = { videoId: videoId, until: Date.now() + 8000 };
        setTimeout(tryAutoPlay, 400);
      } });
      Loader.hide(); // quick play ends here; its screen fades over the player's black
    },
    leave: function () { P.close(); retries = 0; Profiles.touch(Date.now()); }, // watching counts as using the TV (profile lock)
    render: function () { P.update(S.player); },
  };

  // ---------------- routing and rendering ----------------

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      if (view) view.render();
    });
  }
  // One read of a state at a time: changes that come in meanwhile are read once after it. Each addon's answer
  // changes the board, and reading the whole board (up to 1 MB) for each of them queued up seconds of work on
  // the TV while the remote scrolled.
  var reading = {};
  function fetchState(model) {
    if (reading[model]) { reading[model] = 'again'; return; }
    reading[model] = 'once';
    var done = function () { var again = reading[model] === 'again'; reading[model] = null; if (again) fetchState(model); };
    C.getState(model).then(function (state) {
      S[model] = state; if (model === 'ctx') { askSpotlight(); MsI18n.use(settings().interfaceLanguage); } if (model === 'meta_details') panelLoaded(); schedule();
    }).then(done, done);
  }

  // Every history entry remembers the address under it (history.state.below), so Back can tell whether the
  // page it should lead to is already there (step back) or has to be put in place (replace).
  var below = null, entryHash = null, replacing = false;
  function replaceHash(hash) {
    if (hash !== location.hash) replacing = true; // the same address fires no hashchange
    location.replace(hash);
  }
  function stampEntry() {
    var st = history.state;
    if (!st || !('below' in st)) { st = { below: replacing ? below : entryHash }; history.replaceState(st, ''); }
    replacing = false;
    below = st.below;
    entryHash = location.hash;
  }
  /** Is hash the title page of id, showing videoId ('' = the series page with its episodes)? */
  function isTitlePage(hash, id, videoId) {
    var r = L.parseRoute(hash);
    return r.name === 'detail' && r.seg[1] === id && ((r.seg[2] || '') === videoId || (!r.seg[2] && videoId === id));
  }
  /** Leaving the player leads to the title page of what played: the episode's (or the film's), not wherever playback was started. */
  function leavePlayer() {
    var type = route.seg[3], id = route.seg[4], videoId = route.seg[5] || id;
    if (isTitlePage(below, id, videoId)) history.back();
    else replaceHash('#/detail/' + [type, id, videoId].map(encodeURIComponent).join('/'));
  }
  var fromEpisode = false;
  /** The arrow on an episode page leads to its series page, with the focus on that episode. */
  function leaveEpisode() {
    var id = route.seg[1], videoId = route.seg[2], v = (L.readyContent(S.meta_details && S.meta_details.metaItem) || { videos: [] }).videos.filter(function (x) { return x.id === videoId; })[0];
    var parsed = L.mediaIds(id, videoId);
    if (v) detailSeason = v.season || 0;
    else if (parsed.season > 0) detailSeason = parsed.season;
    detailRangeAt = videoId;
    fromEpisode = true;
    if (isTitlePage(below, id, '')) { memo[below] = 'e:' + videoId; return history.back(); }
    var series = '#/detail/' + encodeURIComponent(route.seg[0]) + '/' + encodeURIComponent(id);
    memo[series] = 'e:' + videoId;
    replaceHash(series);
  }

  var lastHash = hashKey(), shownHash = null;
  function go() {
    stampEntry();
    var a = document.activeElement;
    if (view && location.hash === shownHash) return; // two steps at once (resume): only the last one is shown
    shownHash = location.hash;
    if (a && a.getAttribute && !parked && !a.closest('#loader')) memo[lastHash] = a.getAttribute('data-k');
    lastHash = hashKey();
    enteredAt = Date.now();
    closeMenu();
    closeDialog();
    Screensaver.stop();
    if (view && view.leave) view.leave();
    var before = route.name;
    route = L.parseRoute(location.hash);
    if (!(route.name === 'detail' && !route.seg[2])) fromEpisode = false;
    if (route.name !== 'detail' && route.name !== 'player') Loader.hide(); // only a title page can finish quick play
    // A genre or a person opened from a title page: Back returns to that title instead of the board.
    fromTitle = before === 'detail' && TABS.indexOf(route.name) >= 0;
    view = VIEWS[route.name] || VIEWS.home;
    if (view === VIEWS.home) route.name = 'home';
    applyTitles();
    $('home').hidden = route.name !== 'home';
    $('page').hidden = route.name === 'home' || route.name === 'player';
    // A title page has no menu, as on the desktop and the phone: Back leaves it.
    $('nav').hidden = route.name === 'player' || route.name === 'detail';
    $('page').classList.toggle('bare', route.name === 'detail');
    $('player').hidden = route.name !== 'player';
    if (autoPlay && !(route.name === 'detail' && route.seg[2] === autoPlay.videoId)) autoPlay = null;
    Array.prototype.forEach.call($('nav').querySelectorAll('a'), function (tab) {
      tab.classList.toggle('on', L.parseRoute(tab.getAttribute('href')).name === route.name);
    });
    if (route.name !== 'home' && route.name !== 'player') {
      pageHtml = null;
      $('page').innerHTML = '';
      $('page').scrollTop = 0;
    }
    if (a && a !== document.body && !a.getClientRects().length) a.blur();
    paged = {};
    lastContent = null;
    view.enter(route);
    view.models.forEach(fetchState);
    schedule();
  }

  // Buttons, episode links and stream links of the pages. Moving within one title (series <-> episode <-> player)
  // replaces its history entry, so leaving after multiple episodes takes only episode -> series -> where it opened from.
  $('page').addEventListener('click', function (e) {
    var el = e.target.closest('[data-act], .stream, .ep');
    if (!el) return;
    if (el.classList.contains('ep')) {
      e.preventDefault();
      return replaceHash(el.getAttribute('href'));
    }
    if (el.classList.contains('stream')) {
      var kind = el.getAttribute('data-kind');
      e.preventDefault();
      if (kind === 'play') return replaceHash(el.getAttribute('href'));
      if (kind === 'server') toast(msT('Torrent streams need a streaming server. Set one up under Settings.'));
      else if (!N.openUrl(el.getAttribute('data-url'))) toast(msT('This stream opens a web page; that needs the TV browser'));
      return;
    }
    view.act(el.getAttribute('data-act'), el);
  });

  document.addEventListener('focusin', function (e) {
    var el = e.target, k = el.getAttribute && el.getAttribute('data-k');
    if ($('home').contains(el) || $('page').contains(el)) lastContent = el;
    if (route.name === 'home' && $('home').contains(el)) {
      heroState(!$('rows').contains(el));
      placeBoard(el);
      if (items[k] && $('rows').contains(el)) showPanel(items[k]);
    } else if (route.name === 'home' && $('nav').contains(el)) { heroState(true); placeBoard(null); } // no hero: Up from the first row reaches the bar
    if (!k) return;
    // Settings: the category under the focus is the one shown.
    if (/^cat:/.test(k) && k.slice(4) !== settingsCat) { settingsCat = k.slice(4); schedule(); }
    loadMore(k);
    // Grids: the last rows of what is loaded fetch the next page.
    if (/^more:/.test(k) && view.more) {
      var cards = el.parentNode.children;
      if (Array.prototype.indexOf.call(cards, el) >= cards.length - 18 && paged.grid !== cards.length) {
        paged.grid = cards.length;
        view.more();
      }
    }
  });

  // The tabs of the top bar replace each other in the history: Back from a tab goes to the board, not through
  // every tab visited before.
  var TABS = ['discover', 'library', 'addons', 'settings', 'search'];
  $('nav').addEventListener('click', function (e) {
    var tab = e.target.closest('a');
    if (!tab) return;
    e.preventDefault();
    replaceHash(tab.getAttribute('href'));
  });

  N.setKeyHandler(function (key, e) {
    var a = document.activeElement;
    if (Screensaver.key()) return true; // the key that wakes the TV does nothing else
    // OK still held from the press that opened a layer must not press what is in it (here the loader's Cancel, a PIN digit).
    if (key === 'Enter' && e.repeat && (Profiles.isOpen() || Loader.active())) return true;
    if (Profiles.isOpen()) {
      Profiles.key(key);
      if (!Profiles.isOpen()) ensureFocus(); // closed without a switch: opened at the start, it has no focus to return to
      return true;
    }
    Profiles.touch(Date.now());
    if (Loader.key(key)) return true;
    parked = false; // from here on the focus is where the user put it
    lastKeyAt = Date.now();
    // Left and right only move between the buttons (or switch the title, which starts its own 8 seconds): the timer runs on.
    if (route.name === 'home' && !browsing() && key !== 'Left' && key !== 'Right') heroCountdown();
    if (key === 'Back') {
      if (closeDialog(true) || closeMenu()) return true;
      if (P.active()) return P.key(key, e);
      if (route.name === 'detail' && plotOpen) { showPlot(false); return true; }
      // Back climbs one level: rows -> hero -> out of the app; a tab -> the board; anything deeper -> where it was opened from.
      if (route.name === 'home' && heroOn() && a && $('rows').contains(a)) { heroState(true); N.first($('hbtns')); }
      else if (route.name === 'home') N.exit();
      else if (TABS.indexOf(route.name) >= 0 && !fromTitle) replaceHash('#/');
      // In an episode list Back first climbs to the chip of the shown season (or range) from any episode —
      // except right after backing out of an episode, where the next Back leaves the series straight away.
      else if (route.name === 'detail' && !fromEpisode && a && a.matches('.panel .ep') && N.focus([].slice.call($('page').querySelectorAll('.panel .chips .on')).pop())) return true;
      // Back on an episode page skips its series page and leaves the title (the arrow above the streams leads to the episodes).
      else if (below && !(route.name === 'detail' && route.seg[2] && isTitlePage(below, route.seg[1], ''))) history.back();
      else replaceHash('#/');
      return true;
    }
    fromEpisode = false;
    if (key === 'Enter' && holdOk(a, e)) return true;
    // A panel or dialog is open: it gets the arrows and OK; the media keys still reach the player behind it.
    if (sliderKey(key, e)) return true;
    // The same for a dialog (the torrent notice) and the side panel.
    if (key === 'Enter' && e.repeat && (!$('dialog').hidden || !$('menu').hidden)) return true;
    if (!$('dialog').hidden || !$('menu').hidden) return P.active() && /^(Play|Pause|Rewind|Forward)$/.test(key) ? P.key(key, e) : false;
    if (P.active()) return P.key(key, e);
    // Episode list: Right jumps to the last episode (on the last one back to the first), Down on the last wraps to the first
    // (a fresh press only: a held key or the wheel stops at the end). Up on the first stays free for the season chips above.
    if ((key === 'Right' || key === 'Down') && e.type === 'keydown' && !e.repeat && a && a.matches('.panel .ep')) {
      var eps = a.parentNode.querySelectorAll('.ep'), last = eps[eps.length - 1];
      if (eps.length > 1 && (key === 'Right' || a === last)) return N.focus(a === last ? eps[0] : last) || true;
    }
    // The Play key is quick play: on a poster for that title, on the hero for the featured one.
    if (key === 'Play' && a && items[a.getAttribute('data-k')]) { watchTitle(items[a.getAttribute('data-k')]); return true; }
    if (key === 'Play' && a && $('hbtns').contains(a) && heroItem) { watchTitle(heroItem); return true; }
    // Down from the top bar goes back to where the focus was on the page, not to whatever is below the tab.
    if (key === 'Down' && a && $('nav').contains(a) && lastContent && lastContent.isConnected && !$('nav').contains(lastContent) && N.focus(lastContent)) return true;
    // Settings: down from the top bar lands on the menu, not on whatever row of the page is below the tab.
    if (route.name === 'settings' && key === 'Down' && a && $('nav').contains(a)) return N.focus($('page').querySelector('.cats .on')) || true;
    // Settings: left from the options goes back to their category and right from a category to its first option,
    // not to whatever happens to be level with the row.
    if (route.name === 'settings' && key === 'Left' && a && a.closest('.options') && !(a.closest('[data-row]') && a.previousElementSibling)) { N.focus($('page').querySelector('.cats .on')); return true; }
    if (route.name === 'settings' && key === 'Right' && a && a.closest('.cats')) { N.first($('page').querySelector('.options')); return true; }
    // Title page: right from the end of any row on the left goes to the list beside it, left from the list goes back.
    // Each side gets the focus back where it last was; the first time, the top of the list and the main button.
    if (route.name === 'detail' && key === 'Right' && a && a.closest('.detail .left') && !a.nextElementSibling) {
      sideFocus.left = a.getAttribute('data-k');
      return N.focus(byKey($('page'), sideFocus.panel)) || N.focus($('page').querySelector('.panel .fold, .panel .stream')) || N.first($('page').querySelector('.panel')) || true;
    }
    if (route.name === 'detail' && a && a.matches('.plot') && plotKey(a, key, e)) return true;
    if (route.name === 'detail' && (key === 'Up' || key === 'Down') && a && a.closest('.detail .left [data-row]')) return detailRowStep(a, key);
    if (route.name === 'detail' && key === 'Left' && a && a.closest('.panel') && !(a.closest('[data-row]') && a.previousElementSibling)) {
      sideFocus.panel = a.getAttribute('data-k');
      return N.focus(byKey($('page'), sideFocus.left)) || N.focus(byKey($('page'), 'watch')) || true;
    }
    // The last card of a row ("See All", or the last title of Continue watching): right stays there instead of jumping to another row.
    if (key === 'Right' && a && a.matches('.strip > :last-child')) return true;
    if (route.name === 'home' && a) {
      // Board: left and right on the hero switch between the featured titles; up from the first row goes back to the hero.
      if ($('hbtns').contains(a) && ((key === 'Left' && !a.previousElementSibling) || (key === 'Right' && !a.nextElementSibling))) { showFeatured(key === 'Left' ? -1 : 1); return true; }
      if (key === 'Up' && heroOn() && $('rows').contains(a) && a.closest('section') === $('rows').firstElementChild) { heroState(true); N.first($('hbtns')); return true; }
    }
    return false;
  });

  /** Brings addons, library and progress of the Stremio account up to date. */
  function pull() {
    if (!auth()) return;
    ['PullAddonsFromAPI', 'SyncLibraryWithAPI', 'PullNotifications'].forEach(function (action) { C.dispatch({ action: 'Ctx', args: { action: action } }); });
    C.dispatch({ action: 'Ctx', args: { action: 'PullUserFromAPI', args: {} } });
  }

  C.onState(function (models) {
    models.forEach(function (m) {
      if (m === 'ctx' && view === VIEWS.settings) fetchState('board_catalogs'); // its ticks follow the account's settings
      if (m === 'ctx' || m === 'streaming_server' || m === 'continue_watching_preview' || (view && view.models.indexOf(m) >= 0) || (m === 'meta_details' && infoItem)) fetchState(m);
    });
  });
  C.onEvent(function (ev) {
    var a = ev.args || {};
    if (ev.event === 'Error') {
      if (Profiles.onError(ev)) return; // a refused profile switch: the picker says why
      var err = a.error || {};
      toast(err.message || msT('{what} failed', { what: (a.source && a.source.event) || msT('Something') }));
    } else if (ev.event === 'UserAuthenticated') {
      closeDialog();
      homeLoaded = false;
      C.getState('ctx').then(function (ctx) {
        S.ctx = ctx;
        var switched = Profiles.onAuthenticated(ctx);
        toast(switched ? msT('Switched to {name}', { name: Profiles.current().name }) : msT('Logged in'));
        if (switched) {
          // Another profile: its TV prefs, its addons, and the board as the start (as on Windows).
          applyPrefs();
          if (route.name === 'home') view.enter(route); else replaceHash('#/');
          profilesLoaded();
        } else if (auth()) Profiles.refresh(auth().key).then(profilesLoaded);
        pull();
        schedule();
      });
    } else if (ev.event === 'UserLoggedOut') { Profiles.onLoggedOut(); toast(msT('Logged out')); homeLoaded = false; applyPrefs(); profilesLoaded(); } // a member's prefs and missing Addons tab end with its session
    else if (ev.event === 'AddonInstalled') { toast(msT('Addon installed')); homeLoaded = false; }
    else if (ev.event === 'AddonUninstalled') { toast(msT('Addon removed')); homeLoaded = false; }
  });
  // Back from the TV's home screen or another app: bring the account's data up to date.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { pull(); askWho(); } });
  // The profile lock: using the pointer counts like a key, and the time without either is checked now and then.
  document.addEventListener('click', function () { fromEpisode = false; if (!Profiles.isOpen()) Profiles.touch(Date.now()); }, true); // a click on the locked picker is not use of a profile
  setInterval(askWho, 30000);

  Screensaver.init({
    minutes: function () { return pref('screensaver'); },
    slides: function () { return featured.map(function (m) { return Object.assign({}, m, { background: L.screenArt(m.background), logo: L.screenArt(m.logo, true) }); }); },
    // Not while typing, not while the phone login shows its code (the user is on the phone), not over a playing video.
    // It does start over "Who's watching?" and its PIN pad: a locked TV left alone is a still picture too, and the key
    // that closes the screensaver is used up, so it types no digit.
    canStart: function () {
      var a = document.activeElement;
      return !(a && a.tagName === 'INPUT') && !$('link') && (P.active() ? P.paused() : true);
    },
  });

  // A newer webOS release: one notice, closed with OK or Back, and not shown again for that version.
  // It waits until nothing else is open (profile picker, player, a panel).
  var update = null;
  function offerUpdate() {
    if (!update || !$('dialog').hidden || !$('menu').hidden || P.active() || Profiles.isOpen() || Loader.active()) return;
    var v = update;
    update = null;
    openDialog('<h3>' + msT('MyStremio webOS {version} available', { version: esc(v) }) + '</h3><p class="dim">' + esc(msT('Install it with the Homebrew Channel or ares-install.')) + '</p>' +
      '<div class="btns" data-row><button class="btn main" data-act="ok">' + esc(msT('OK')) + '</button></div>', function () { closeDialog(true); }, function (byUser) {
      // Closed by the start of the app (the first page replaces it) or a login: offer it again, not seen yet.
      if (byUser) Update.seen(v); else { update = v; setTimeout(offerUpdate, 1000); }
    });
  }
  setInterval(offerUpdate, 30000);
  Update.check(C.version, function (v) { update = v; offerUpdate(); });

  // Another interface language: every page is built again in it.
  MsI18n.onChange(function () { pageHtml = null; homeInputs = null; schedule(); });
  applyPrefs();
  C.init().then(function () {
    return C.getState('ctx');
  }).then(function (ctx) {
    S.ctx = ctx;
    askSpotlight();
    MsI18n.use(settings().interfaceLanguage);
    // From what the last start kept, before the network answers; then again with the account's current profiles.
    askWho();
    if (auth()) Profiles.refresh(auth().key).then(profilesLoaded);
    ['streaming_server', 'continue_watching_preview'].forEach(fetchState);
    pull();
    window.addEventListener('hashchange', go);
    go();
  }).catch(function (error) {
    $('rows').innerHTML = '<div class="note">' + msT('MyStremio could not start: {error}', { error: esc(error && error.message || error) }) + '</div>';
  });
})();
