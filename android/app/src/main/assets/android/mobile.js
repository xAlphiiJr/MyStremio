// Phone behaviour where the desktop UI relies on a mouse (hover) or a wide window.
// Loaded only for html.mystremio-phone; layout lives in mobile.css.
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('mystremio-phone') || window.__mpMobile) return;
  window.__mpMobile = true;

  // The streams list scrolls the last used stream into view when it loads, which pulled the detail page
  // down to the streams. A detail page stays where the user left it (the top when opened).
  var scrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function () {
    if (this.hasAttribute('data-last-used')) return;
    return scrollIntoView.apply(this, arguments);
  };

  // Our texts in the Stremio interface language (shim.js).
  function msT(text, vars) { return window.__mystremioAndroidT ? window.__mystremioAndroidT(text, vars) : text; }

  function onReady(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  var ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M15.4 4.6 14 3.2 5.2 12l8.8 8.8 1.4-1.4L8 12z"/></svg>';
  var ICON_SEARCH = '<svg viewBox="0 0 24 24"><path d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"/></svg>';
  var ICON_CLEAR = '<svg viewBox="0 0 24 24"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>';
  var ICON_HISTORY = '<svg viewBox="0 0 24 24"><path d="M12 4a8 8 0 1 1-7.7 10h2.1A6 6 0 1 0 6 8.5L8.5 11H2V4.5l2.6 2.6A8 8 0 0 1 12 4zm-1 4h2v4.2l3 1.8-1 1.7-4-2.4z"/></svg>';
  var ICON_CHEVRON = '<svg viewBox="0 0 24 24"><path d="M8.6 19.4 10 20.8l8.8-8.8L10 3.2 8.6 4.6 16 12z"/></svg>';

  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/([a-z-]*)/i);
    return (m && m[1]) || '';
  }
  function searchQuery() {
    var m = (location.hash || '').match(/[?&]search=([^&]*)/);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
  }

  // ---------------- Search: an Android search screen instead of the hover-expanding desktop bar ----------------

  var searchBar, searchInput, searchBack, searchClear, searchTimer, suggestBox, suggestSeq = 0;

  // The core can only clear the whole search history, so single entries the user removes are kept in a
  // list here and left out of the display. Searching for one again brings it back (applySearch).
  var HIDDEN_SEARCHES = 'mystremio-android-hidden-searches';
  function hiddenSearches() {
    try { return JSON.parse(localStorage.getItem(HIDDEN_SEARCHES)) || []; } catch (e) { return []; }
  }
  function saveHiddenSearches(list) {
    try { localStorage.setItem(HIDDEN_SEARCHES, JSON.stringify(list.slice(-200))); } catch (e) {}
  }

  // History when the field is empty, title suggestions while typing: the same two lists the desktop search bar shows.
  function showSuggestions() {
    // Same lookup as the shell scripts (custom_addon_manager.js).
    var core = window.core || (window.services && window.services.core && window.services.core.transport);
    if (!core || !suggestBox) return;
    var q = searchInput.value.trim();
    var seq = ++suggestSeq;
    var read = function (model, key) {
      return core.getState(model).then(function (state) {
        if (seq !== suggestSeq) return; // a newer keystroke owns the list
        var items = (state && state[key]) || [];
        suggestBox.textContent = '';
        var hidden = q ? [] : hiddenSearches();
        items.filter(function (item) { return item && item.query && hidden.indexOf(item.query) < 0; }).slice(0, 6).forEach(function (item) {
          var row = el('div', 'mp-suggest-row');
          var pick = el('button', 'mp-suggest-pick', q ? ICON_SEARCH : ICON_HISTORY);
          pick.type = 'button';
          pick.appendChild(el('span')).textContent = item.query;
          pick.onclick = function () {
            searchInput.value = item.query;
            clearTimeout(searchTimer);
            applySearch(item.query);
            searchInput.blur();
          };
          row.appendChild(pick);
          if (!q) {
            var remove = el('button', 'mp-suggest-remove', ICON_CLEAR);
            remove.type = 'button';
            remove.setAttribute('aria-label', msT('Remove {query} from search history', { query: item.query }));
            remove.onclick = function () {
              saveHiddenSearches(hiddenSearches().concat(item.query));
              showSuggestions();
            };
            row.appendChild(remove);
          }
          suggestBox.appendChild(row);
        });
      }).catch(function () {});
    };
    if (!q) return read('ctx', 'searchHistory');
    try { core.dispatch({ action: 'Search', args: { action: 'Search', args: { searchQuery: q, maxResults: 6 } } }); } catch (e) { return; }
    setTimeout(function () { read('local_search', 'items'); }, 120);
  }

  function buildSearch() {
    searchBar = el('div', 'mp-search-bar');
    var back = searchBack = el('button', 'mp-icon-btn', ICON_BACK);
    back.type = 'button';
    back.onclick = function () { history.back(); };
    var field = el('label', 'mp-search-field', ICON_SEARCH);
    searchInput = el('input');
    searchInput.type = 'search';
    searchInput.enterKeyHint = 'search';
    searchInput.autocomplete = 'off';
    var clear = searchClear = el('button', 'mp-icon-btn mp-search-clear', ICON_CLEAR);
    clear.type = 'button';
    clear.onclick = function () { searchInput.value = ''; searchInput.focus(); applySearch(''); };
    field.appendChild(searchInput);
    field.appendChild(clear);
    searchBar.appendChild(back);
    searchBar.appendChild(field);
    document.body.appendChild(searchBar);
    suggestBox = el('div', 'mp-search-suggest');
    // A row acts on a real tap (click), not when a finger merely lands on it or swipes across it.
    // The list is only shown while the field has focus, so pressing a row must not take the focus away.
    suggestBox.addEventListener('mousedown', function (e) { e.preventDefault(); });
    document.body.appendChild(suggestBox);
    searchInput.addEventListener('focus', showSuggestions);
    searchInput.addEventListener('input', showSuggestions);

    // Results update while typing, like the streaming apps; replace() keeps one history entry.
    searchInput.addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { applySearch(searchInput.value); }, 450);
    });
    searchInput.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      clearTimeout(searchTimer);
      applySearch(searchInput.value);
      searchInput.blur();
    });
  }

  function applySearch(q) {
    q = q.trim();
    var hidden = hiddenSearches();
    if (hidden.indexOf(q) >= 0) saveHiddenSearches(hidden.filter(function (h) { return h !== q; }));
    var next = q ? '#/search?search=' + encodeURIComponent(q) : '#/search';
    if (location.hash !== next) location.replace(next);
  }

  function openSearch() {
    if (route() !== 'search') location.hash = '#/search';
    setTimeout(function () { searchInput && searchInput.focus(); }, 60);
  }

  // The nav search icon opens the search screen. Discover and Library have their own
  // "Search Discover" / "Search Library" filter (#mystremio-page-search), as on Windows.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element)) return;
    var bar = t.closest('nav [class*="search-bar"], .mp-search-trigger');
    if (!bar || route() === 'search' || t.closest('#mystremio-page-search')) return;
    e.preventDefault();
    e.stopPropagation();
    openSearch();
  }, true);

  // ---------------- Settings: category list, then one category per screen ----------------

  var settingsNav, settingsHead, settingsTitle, settingsBack, sectionCount = 0;
  var SETTINGS_ICONS = {
    account: '<path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.2-8 5v2h16v-2c0-2.8-3.6-5-8-5z"/>',
    quick: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
    interface: '<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-6v2h3v2H7v-2h3v-2H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v9h14V6z"/>',
    player: '<path d="M8 5v14l11-7z"/>',
    streaming: '<path d="M12 3a9 9 0 0 1 9 9h-2a7 7 0 0 0-14 0H3a9 9 0 0 1 9-9zm0 4a5 5 0 0 1 5 5h-2a3 3 0 0 0-6 0H7a5 5 0 0 1 5-5zm0 4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/>',
    mystremio: '<path d="M12 2 22 12 12 22 2 12zm-2 6v8l6-4z"/>',
    shortcuts: '<path d="M3 6h18v12H3zm2 2v2h2V8zm4 0v2h2V8zm4 0v2h2V8zm4 0v2h2V8zM5 12v2h2v-2zm4 0v2h6v-2zm8 0v2h2v-2z"/>',
    integrations: '<path d="M10.6 13.4a1 1 0 0 1 0-1.4l3-3a3 3 0 1 1 4.2 4.2l-2 2-1.4-1.4 2-2a1 1 0 0 0-1.4-1.4l-3 3a1 1 0 0 1-1.4 0zm2.8-2.8a1 1 0 0 1 0 1.4l-3 3a3 3 0 1 1-4.2-4.2l2-2 1.4 1.4-2 2a1 1 0 0 0 1.4 1.4l3-3a1 1 0 0 1 1.4 0z"/>',
    about: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1 8v7h2v-7zm0-4v2h2V6z"/>',
  };

  function sectionsContainer() {
    return document.querySelector('[class*="settings-content"] [class*="sections-container"]');
  }
  // innerText is useless here: hidden sections report their text without line breaks.
  function firstText(node) {
    var w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), t;
    while ((t = w.nextNode())) {
      var s = t.textContent.trim();
      if (s) return s;
    }
    return '';
  }
  function sectionTitle(sec, i) {
    // Our own titles stay English here (iconFor reads them) and are translated where they are shown.
    if (i === 0) return 'Account';
    if (/info/.test(sec.className)) return 'About';
    var label = sec.querySelector(':scope > [class*="label-"]');
    if (label) return firstText(label);
    // The links section (support, Trakt, Discord) has no heading of its own.
    return 'Integrations & help';
  }
  function iconFor(title, i, sec) {
    var k = title.toLowerCase();
    if (i === 0) k = 'account';
    else if (/info/.test(sec.className)) k = 'about';
    else if (/quick/.test(k)) k = 'quick';
    else if (/integration/.test(k)) k = 'integrations';
    else if (/stream/.test(k)) k = 'streaming';
    else if (/mystremio/.test(k)) k = 'mystremio';
    else if (/shortcut|keyboard/.test(k)) k = 'shortcuts';
    else if (/player|playback/.test(k)) k = 'player';
    else if (/interface|general/.test(k)) k = 'interface';
    return '<svg viewBox="0 0 24 24">' + (SETTINGS_ICONS[k] || SETTINGS_ICONS.interface) + '</svg>';
  }

  function buildSettings() {
    settingsNav = el('div', 'mp-settings-nav');
    settingsHead = el('div', 'mp-page-head');
    var back = settingsBack = el('button', 'mp-icon-btn', ICON_BACK);
    back.type = 'button';
    back.onclick = function () { history.back(); };
    settingsTitle = el('div', 'mp-page-title');
    settingsHead.appendChild(back);
    settingsHead.appendChild(settingsTitle);
    document.body.appendChild(settingsNav);
    document.body.appendChild(settingsHead);
    // One rule per possible section: show only the chosen one (React owns the class names).
    var css = '';
    for (var i = 1; i <= 16; i++) {
      css += 'html.mp-settings-open[data-mp-section="' + i + '"] [class*="sections-container"] > :not(:nth-child(' + i + ')){display:none!important}';
    }
    document.head.appendChild(el('style', null, css));
  }

  function renderSettingsNav() {
    var sc = sectionsContainer();
    if (!sc) return;
    var secs = Array.prototype.filter.call(sc.children, function (c) { return /section/.test(c.className); });
    var sig = msT('Settings') + '|' + secs.map(function (s, i) { return sectionTitle(s, i); }).join('|');
    if (settingsNav.getAttribute('data-sig') === sig) return;
    settingsNav.setAttribute('data-sig', sig);
    sectionCount = secs.length;
    settingsNav.innerHTML = '<div class="mp-settings-heading">' + msT('Settings') + '</div>';
    var list = el('div', 'mp-settings-list');
    secs.forEach(function (sec, i) {
      var title = sectionTitle(sec, i);
      var sub = i === 0 ? firstText(sec) : '';
      var row = el('button', 'mp-settings-row',
        '<span class="mp-settings-icon">' + iconFor(title, i, sec) + '</span>' +
        '<span class="mp-settings-label"><span>' + msT(title) + '</span>' +
        (sub ? '<small>' + sub.replace(/</g, '&lt;') + '</small>' : '') + '</span>' +
        '<span class="mp-settings-chevron">' + ICON_CHEVRON + '</span>');
      row.type = 'button';
      row.onclick = function () { openSection(i + 1, title); };
      list.appendChild(row);
    });
    settingsNav.appendChild(list);
  }

  function openSection(n, title) {
    history.pushState({ mpSection: n, mpTitle: title }, '', location.href);
    applySettingsState();
  }

  function applySettingsState() {
    var st = history.state || {};
    var inSettings = route() === 'settings';
    var n = inSettings && st.mpSection;
    root.classList.toggle('mp-settings-open', !!n);
    root.classList.toggle('mp-settings-home', inSettings && !n);
    if (n) {
      root.setAttribute('data-mp-section', String(n));
      settingsTitle.textContent = msT(st.mpTitle || '');
      var sc = sectionsContainer();
      if (sc) sc.scrollTop = 0;
    } else {
      root.removeAttribute('data-mp-section');
    }
  }

  // ---------------- Discover: a tap opens the title's page ----------------

  // On narrow screens Stremio 5.2 opens a preview sheet for a tapped title instead of its page. Its
  // handler does that only for a poster that carries data-index; without the index for this one click
  // the poster's own handler opens the page, with the origin the page's Back returns to.
  window.addEventListener('click', function (e) {
    var link = e.target instanceof Element && e.target.closest('[class*="discover-container"] [class*="meta-items-container"] a[data-index]');
    if (!link) return;
    var index = link.getAttribute('data-index');
    link.removeAttribute('data-index');
    setTimeout(function () { if (!link.hasAttribute('data-index')) link.setAttribute('data-index', index); }, 0);
  }, true);

  // ---------------- Hero: swipe between titles ----------------

  var swipeX = null, swipeY = null;
  document.addEventListener('touchstart', function (e) {
    var hero = e.target instanceof Element && e.target.closest('.hero-container');
    if (!hero || e.touches.length !== 1) { swipeX = null; return; }
    swipeX = e.touches[0].clientX;
    swipeY = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (swipeX == null) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - swipeX, dy = t.clientY - swipeY;
    swipeX = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    var btns = document.querySelectorAll('.hero-container .hero-controls .hero-control-btn');
    // Desktop order: Pause, previous, next.
    var btn = btns[dx < 0 ? btns.length - 1 : btns.length - 2];
    if (btn) btn.click();
  }, { passive: true });

  // ---------------- Detail: genres like the official app ----------------

  // The web UI shows genres only when the addon sends them as links. Many addons send the plain
  // "genres" list instead, which the official mobile app shows and stremio-core drops. So when a detail
  // page has no genre chips (none from the addon, none from Data Enrichment), the list is read from the addon.
  var genreCache = {}, genreKey = '';
  function ensureGenres() {
    var box = document.querySelector('[class*="metadetails-content"] [class*="meta-info-container"]');
    var core = window.core || (window.services && window.services.core && window.services.core.transport);
    if (!box || !core) return;
    var own = box.querySelector('.mp-genres');
    if (box.querySelector('[class*="meta-links-container"] a[href*="genre="], .enhanced-genre-pill')) {
      if (own) own.remove();
      return;
    }
    var key = location.hash.split('/').slice(0, 4).join('/'); // #/detail/<type>/<id>
    if (own && own.getAttribute('data-key') === key) return;
    if (own) own.remove();
    var genres = genreCache[key];
    if (genres) {
      if (!genres.length) return;
      var type = key.split('/')[2];
      own = el('div', 'mp-genres', '<div class="mp-genres-label">' + msT('Genres') + '</div>');
      own.setAttribute('data-key', key);
      var list = el('div', 'mp-genres-list');
      genres.forEach(function (name) {
        var chip = el('a');
        chip.textContent = name;
        // Same target as the official apps: Discover, filtered by this genre.
        chip.href = '#/discover/' + encodeURIComponent('https://v3-cinemeta.strem.io/manifest.json') + '/' + type + '/top?genre=' + encodeURIComponent(name);
        list.appendChild(chip);
      });
      own.appendChild(list);
      var before = box.querySelector('[class*="description-container"]');
      box.insertBefore(own, before && before.parentNode === box ? before : null);
      return;
    }
    if (genreKey === key) return; // already asked
    genreKey = key;
    core.getState('meta_details').then(function (state) {
      var item = state && state.metaItem, path = state && state.selected && state.selected.metaPath;
      if (!item || !item.addon || !path) { genreKey = ''; return; } // meta still loading: the next page change asks again
      var url = item.addon.transportUrl.replace(/manifest\.json$/, '') + 'meta/' + path.type + '/' + encodeURIComponent(path.id) + '.json';
      return fetch(url).then(function (r) { return r.json(); }).then(function (data) {
        var g = data && data.meta && (data.meta.genres || data.meta.genre);
        genreCache[key] = Array.isArray(g) ? g.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 8) : [];
        ensureGenres();
      });
    }).catch(function () { genreCache[key] = []; });
  }

  // ---------------- Detail: one row of round action buttons ----------------

  // 3.0 shows trailer and share under the main button, but library, watched and rating float over the
  // stream list on narrow screens. The phone shows all of them in one row of equal round buttons under the
  // main button, as before 3.0. The row holds copies; a tap on a copy is a tap on the web UI's own button,
  // and a copy is redrawn whenever its original changes (on/off), so state stays the web UI's.
  function actionSources() {
    var page = document.querySelector('[class^="details-"]');
    var secondary = page && page.querySelector('div[class^="hero-"] [class^="actions-"] > [class*="secondary-"]');
    var buttons = secondary ? Array.prototype.filter.call(secondary.children, function (c) { return !/(^| )group-/.test(c.className); }) : [];
    var trailer = buttons.filter(function (c) { return !/round-/.test(c.className); });
    var share = buttons.filter(function (c) { return /round-/.test(c.className); });
    var toggles = page ? Array.prototype.slice.call(page.querySelectorAll(':scope > [class^="toolbar-"] [role="group"] > *')) : [];
    return trailer.concat(toggles, share);
  }
  function syncActionRow() {
    var actions = document.querySelector('[class^="details-"] div[class^="hero-"] [class^="actions-"]');
    if (!actions) return;
    var row = actions.querySelector(':scope > .mp-actions-row');
    if (!row) {
      row = el('div', 'mp-actions-row');
      actions.appendChild(row);
    }
    var sources = actionSources();
    row.hidden = !sources.length;
    sources.forEach(function (src, i) {
      var copy = row.children[i];
      var html = src.outerHTML;
      if (copy && copy.__mpSrc === src && copy.__mpHtml === html) return;
      var next = src.cloneNode(true);
      next.removeAttribute('href');
      next.removeAttribute('id');
      next.__mpSrc = src;
      next.__mpHtml = html;
      if (copy) row.replaceChild(next, copy); else row.appendChild(next);
    });
    while (row.children.length > sources.length) row.lastChild.remove();
  }
  document.addEventListener('click', function (e) {
    var copy = e.target instanceof Element && e.target.closest('.mp-actions-row > *');
    if (!copy) return;
    e.preventDefault();
    e.stopPropagation();
    if (copy.__mpSrc && copy.__mpSrc.isConnected) copy.__mpSrc.click();
  }, true);

  // ---------------- Board: the Spotlight is on by default ----------------

  // stremio-core starts every account with the Spotlight (3.0's hero) switched off. On the phone it is on
  // by default: switched on once per account, so an account that turns it off afterwards keeps it off.
  function spotlightDefault(tries) {
    var core = window.core;
    if (!core || typeof core.getState !== 'function') return tries > 0 && setTimeout(function () { spotlightDefault(tries - 1); }, 1000);
    core.getState('ctx').then(function (ctx) {
      var profile = ctx && ctx.profile, settings = profile && profile.settings;
      if (!settings || !settings.boardSpotlight) throw new Error('not ready');
      var user = (profile.auth && profile.auth.user && profile.auth.user._id) || 'guest';
      var key = 'mystremio-android-spotlight-default:' + user;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      if (settings.boardSpotlight.enabled === true) return;
      var next = Object.assign({}, settings, { boardSpotlight: Object.assign({}, settings.boardSpotlight, { enabled: true }) });
      core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: next } });
    }).catch(function () {
      if (tries > 0) setTimeout(function () { spotlightDefault(tries - 1); }, 1000);
    });
  }
  spotlightDefault(30);
  // A sign-in changes the account; its own first time gets the default too.
  window.addEventListener('hashchange', function () { if (route() !== 'player') spotlightDefault(3); });

  // ---------------- Board rows: swiping to the end loads more ----------------

  // The Horizontal Navigation plugin loads a row's next titles from its arrow button. A finger has no
  // arrow (they are hidden on the phone), so reaching the end of a row presses it.
  var rowLoadAt = 0;
  document.addEventListener('scroll', function (e) {
    var row = e.target;
    if (!(row instanceof Element) || !row.matches('[class*="board-container"] [class*="meta-items-container"]')) return;
    if (row.closest('[class*="continue-watching-row"]') || Date.now() - rowLoadAt < 1500) return;
    // Same "at the end" test as the plugin; earlier, its button would only scroll.
    if (row.scrollLeft + row.clientWidth < row.scrollWidth - 20) return;
    var wrap = row.closest('[class*="meta-row-container"]');
    var btn = wrap && wrap.querySelector('.mystremio-board-row-chevron-right');
    if (!btn) return;
    rowLoadAt = Date.now();
    btn.click();
  }, { capture: true, passive: true });

  // ---------------- Library: remove a title from the long-press menu ----------------

  function addLibraryRemove(card) {
    var menu = document.querySelector('#stremio-custom-library-folder-menu.open');
    var link = card.matches('a[href]') ? card : card.querySelector('a[href]');
    var m = link && (link.getAttribute('href') || '').match(/#\/detail\/[^/]+\/([^/?]+)/);
    var core = window.core || (window.services && window.services.core && window.services.core.transport);
    if (!menu || !m || !core || menu.querySelector('.mp-library-remove')) return;
    var btn = el('button', 'mp-library-remove');
    btn.type = 'button';
    btn.textContent = msT('Remove from Library');
    // The menu closes itself on any click.
    btn.addEventListener('click', function () {
      core.dispatch({ action: 'Ctx', args: { action: 'RemoveFromLibrary', args: decodeURIComponent(m[1]) } });
    });
    menu.appendChild(btn);
  }

  // Detail page: "More like this" and the collection row open and close on a tap on their title.
  document.addEventListener('click', function (e) {
    var header = e.target instanceof Element && e.target.closest('.enhanced-similar-section > .enhanced-section-header, .enhanced-collection-section > .enhanced-section-header');
    if (header) header.parentNode.classList.toggle('mp-open');
  });

  // ---------------- Player: touch instead of mouse ----------------

  function playerBox() {
    return document.querySelector('[class*="player-container"]');
  }

  // Seconds from the Double-Tap Seek plugin (it sets the value while it is enabled); 0 = plugin off.
  function doubleTapSeconds() {
    var helpers = window.StremioCustom && window.StremioCustom.helpers;
    if (!helpers || !helpers.isPluginEnabled || !helpers.isPluginEnabled('player/double-tap-seek.plugin.js')) return 0;
    return window.__mystremioDoubleTapSeconds || 10;
  }

  function seekBy(seconds) {
    var api = window.StremioCustomPlayback;
    if (!api || !api.seekRelative) return;
    api.seekRelative(seconds);
    var forward = seconds > 0;
    var flash = el('div', 'mp-seek-flash ' + (forward ? 'mp-seek-forward' : 'mp-seek-back'), forward ? ICON_CHEVRON + ICON_CHEVRON : ICON_BACK + ICON_BACK);
    document.body.appendChild(flash);
    setTimeout(function () { flash.remove(); }, 450);
  }

  // Taps in the player. The web UI would pause on a tap; here a tap on the picture shows the controls
  // (the tap's own mousemove does that) or hides them again, and a double tap seeks: left half back,
  // right half forward.
  // Hidden controls are only faded out and still take touches: a tap near the bottom edge would hit the
  // invisible seek bar and jump, or press an invisible button. A touch that starts while they are hidden
  // only brings them up. (Not solved with pointer-events in CSS: the web UI hides the controls for a
  // moment on every touch release, and the click that follows has to land on the button all the same.)
  var CONTROLS = '[class*="control-bar-layer"], [class*="nav-bar-layer"], [class*="side-drawer-button-layer"]';
  var controlsWereHidden = false, hideTimer = 0, lastTap = 0, lastTapForward = null;
  document.addEventListener('touchstart', function (e) {
    var box = route() === 'player' && playerBox();
    controlsWereHidden = !!box && /overlayHidden/.test(box.className);
    if (controlsWereHidden && e.target instanceof Element && e.target.closest(CONTROLS)) e.stopPropagation();
  }, { capture: true, passive: true });
  ['mousedown', 'mouseup', 'click', 'dblclick'].forEach(function (type) {
    document.addEventListener(type, function (e) {
      var t = e.target;
      if (route() !== 'player' || !(t instanceof Element)) return;
      if (controlsWereHidden && e.isTrusted && t.closest(CONTROLS)) {
        e.preventDefault();
        e.stopPropagation();
        // The tap's own mousemove may have been kept from the page (seek bar); bring the controls up by hand.
        if (type === 'click') playerBox().dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: e.clientX, clientY: e.clientY }));
        return;
      }
      if (type === 'mousedown' || type === 'mouseup' || !t.closest('[class*="video-container"]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (type !== 'click') return;
      clearTimeout(hideTimer);
      var forward = e.clientX > window.innerWidth / 2;
      var now = Date.now();
      var seconds = doubleTapSeconds();
      if (seconds && now - lastTap < 320 && forward === lastTapForward) {
        seekBy(forward ? seconds : -seconds);
      } else if (!controlsWereHidden) {
        // Leaving the player with the mouse is what hides the controls on the desktop. Delayed: a second tap seeks instead.
        hideTimer = setTimeout(function () {
          var box = playerBox();
          if (box) box.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null }));
        }, seconds ? 320 : 0);
      }
      lastTap = now;
      lastTapForward = forward;
    }, true);
  });

  // The web UI hides the controls when the mouse rests or leaves. A finger does neither: after a tap on a
  // button the "mouse" stays on it for good and the bar never went away. So a touch on the controls
  // starts the same countdown by hand; an open menu or a paused video keeps them up (the web UI's rule).
  var idleTimer = 0;
  document.addEventListener('touchend', function (e) {
    clearTimeout(idleTimer);
    if (route() !== 'player' || !(e.target instanceof Element) || !e.target.closest(CONTROLS)) return;
    idleTimer = setTimeout(function () {
      var box = route() === 'player' && playerBox();
      if (box) box.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: null }));
    }, 3500);
  }, { capture: true, passive: true });

  // Swipe up or down on the picture: brightness on the left half, volume on the right, as in other
  // Android players. The levels are the phone's own (MainActivity.playerLevel), not mpv's.
  var ICON_SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5"/><path d="M11 1h2v4h-2zm0 18h2v4h-2zM1 11h4v2H1zm18 0h4v2h-4zM4.2 5.6l1.4-1.4L8.4 7 7 8.4zM15.6 17l1.4-1.4 2.8 2.8-1.4 1.4zM4.2 18.4 7 15.6 8.4 17l-2.8 2.8zM15.6 7l2.8-2.8 1.4 1.4L17 8.4z"/></svg>';
  var ICON_VOLUME = '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
  var swipe = null, levelBadge = null, levelBar = null, levelKind = null, levelTimer = 0;
  function showLevel(kind, level) {
    if (!levelBadge) levelBadge = document.body.appendChild(el('div', 'mp-level'));
    if (levelKind !== kind || !levelBar) {
      levelKind = kind;
      levelBadge.innerHTML = (kind === 'volume' ? ICON_VOLUME : ICON_SUN) + '<i><b></b></i>';
      levelBar = levelBadge.querySelector('b');
    }
    levelBar.style.width = Math.round(level * 100) + '%';
    levelBadge.hidden = false;
    clearTimeout(levelTimer);
    levelTimer = setTimeout(function () { levelBadge.hidden = true; }, 700);
  }
  document.addEventListener('touchstart', function (e) {
    swipe = null;
    var t = e.target, p = e.touches[0], native = window.MyStremioNative;
    if (route() !== 'player' || e.touches.length !== 1 || !native || !native.playerLevel) return;
    if (!(t instanceof Element) || !t.closest('[class*="video-container"]')) return;
    // Swipes from the top and bottom edge belong to Android (status bar, home gesture).
    if (p.clientY < 48 || p.clientY > window.innerHeight - 48) return;
    swipe = { x: p.clientX, y: p.clientY, kind: p.clientX < window.innerWidth / 2 ? 'brightness' : 'volume', from: null, sent: -1 };
  }, { capture: true, passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!swipe) return;
    var p = e.touches[0], dx = p.clientX - swipe.x, dy = p.clientY - swipe.y;
    if (swipe.from === null) {
      // Sideways or a second finger: not this gesture.
      if (e.touches.length !== 1 || Math.abs(dx) > 16) { swipe = null; return; }
      if (Math.abs(dy) < 16) return;
      swipe.from = window.MyStremioNative.playerLevel(swipe.kind, -1);
      swipe.y = p.clientY;
      dy = 0;
    }
    // The full range over 60 % of the screen height, in 50 steps (each one is a call into Android).
    var step = Math.round(Math.max(0, Math.min(1, swipe.from - dy / (window.innerHeight * 0.6))) * 50);
    if (step === swipe.sent) return;
    swipe.sent = step;
    showLevel(swipe.kind, window.MyStremioNative.playerLevel(swipe.kind, step / 50));
  }, { capture: true, passive: true });

  // The seek bar handles a finger by itself. The Hover Timestamps and Seek Preview plugins do not: they
  // follow mousemove on the slider. So a drag is passed on to them as mouse movement (not bubbling: only
  // they should hear it). The mouse events the browser sends after a tap are kept away from them, or the
  // tooltip would stay open: touch never sends mouseleave.
  var SLIDER = '[class*="seek-bar-container"] [class*="slider-container"]';
  var hoverSlider = null, seekTime = null;
  // The web UI's own hover time (.seek-tooltip) is mouse-only: hidden on touch screens and while the bar
  // is dragged. A drag shows the same pill here (look and place as on Windows, player.patch).
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function showSeekTime(slider, clientX) {
    var api = window.StremioCustomPlayback;
    var duration = Number(api && api.getDuration && api.getDuration());
    // Batch both layout reads before DOM writes to prevent forced synchronous reflow on every touchmove.
    var rect = slider.getBoundingClientRect();
    if (!(duration > 0) || rect.width <= 0) return;
    var top = slider.parentElement.getBoundingClientRect().top;
    var x = Math.max(rect.left, Math.min(clientX, rect.right));
    var s = Math.floor(duration * (x - rect.left) / rect.width);
    if (!seekTime) seekTime = document.body.appendChild(el('div', 'mp-seek-time'));
    seekTime.textContent = pad2(Math.floor(s / 3600)) + ':' + pad2(Math.floor(s / 60) % 60) + ':' + pad2(s % 60);
    seekTime.style.left = x + 'px';
    seekTime.style.top = top + 'px';
  }
  ['touchstart', 'touchmove'].forEach(function (type) {
    document.addEventListener(type, function (e) {
      var slider = type === 'touchstart' ? e.target instanceof Element && e.target.closest(SLIDER) : hoverSlider;
      if (!slider || controlsWereHidden || e.touches.length !== 1) return;
      hoverSlider = slider;
      showSeekTime(slider, e.touches[0].clientX);
      slider.dispatchEvent(new MouseEvent('mousemove', { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY }));
    }, { capture: true, passive: true });
  });
  // A finger resting on the bar is a long press to Android, which buzzes the phone. The slider handles the
  // touch itself, so the browser gets no gestures from it. Not while the controls are hidden: that touch's
  // click brings them up. Only while the player is open (sync): a blocking touchstart on the document makes
  // every scroll wait for the page's main thread, and on the slider alone Android sends it uncancelable.
  function guardSlider(e) {
    if (!controlsWereHidden && e.target instanceof Element && e.target.closest(SLIDER)) e.preventDefault();
  }
  ['touchend', 'touchcancel'].forEach(function (type) {
    document.addEventListener(type, function () {
      if (hoverSlider) hoverSlider.dispatchEvent(new MouseEvent('mouseleave'));
      hoverSlider = null;
      if (seekTime) seekTime.remove();
      seekTime = null;
    }, { capture: true, passive: true });
  });
  ['mousemove', 'mouseenter', 'mouseover', 'pointerleave'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (e.isTrusted && e.target instanceof Element && e.target.closest(SLIDER)) e.stopPropagation();
    }, true);
  });

  // ---------------- Route sync ----------------

  // #/detail/<type>/<id>/<videoId> of anything but a movie: one episode.
  function episodeRoute() {
    var m = (location.hash || '').match(/^#\/detail\/([^/?]+)\/[^/?]+\/([^/?]+)/);
    return !!m && m[1] !== 'movie';
  }
  // The detail page keeps one scroll area across series -> episode, so an episode opened from far down
  // the episode list started there too. A newly opened episode starts at the top.
  var lastDetailPath = '';
  function resetEpisodeScroll() {
    var path = (location.hash || '').split('?')[0];
    var changed = path !== lastDetailPath;
    lastDetailPath = route() === 'detail' ? path : '';
    if (!changed || !episodeRoute()) return;
    var tries = 0;
    (function top() {
      var c = document.querySelector('[class^="details-"] > [class^="content-"]');
      if (c) c.scrollTop = 0;
      // The page renders over a few frames and the streams list can still move it.
      if (++tries < 20) requestAnimationFrame(top);
    })();
  }

  // Texts of the parts built once, again on every route change: the interface language may have changed.
  function texts() {
    searchBack.setAttribute('aria-label', msT('Back'));
    searchClear.setAttribute('aria-label', msT('Clear'));
    searchInput.placeholder = msT('Search movies & series');
    settingsBack.setAttribute('aria-label', msT('Back'));
  }

  function sync() {
    texts();
    var r = route();
    root.setAttribute('data-mp-route', r || 'board');
    // Adding an already added listener (or removing an absent one) does nothing.
    document[r === 'player' ? 'addEventListener' : 'removeEventListener']('touchstart', guardSlider, { capture: true, passive: false });
    root.classList.toggle('mp-episode', episodeRoute());
    resetEpisodeScroll();
    var isSearch = r === 'search';
    root.classList.toggle('mp-search-route', isSearch);
    if (isSearch && document.activeElement !== searchInput) {
      var q = searchQuery();
      if (searchInput.value !== q) searchInput.value = q;
    }
    if (r === 'settings') renderSettingsNav();
    applySettingsState();
  }

  onReady(function () {
    buildSearch();
    buildSettings();
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    // While a list or dialog is open, nothing under it may open the panel, wherever the finger lands.
    function sheetOpen() { return !!document.querySelector('div[class^="dropdown-"][class*=" open-"], [class*="modal-container"]'); }
    // Long-press on a poster = desktop hover: the Meta Hover Panel plugin follows mousemove, which touch never sends.
    // Every tap also sends a mousemove, which opened the panel under the finger (e.g. after removing a
    // Continue Watching title). Only the long-press below may open it.
    ['mousemove', 'mouseover'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        // The plugin finds the poster by position, so a tap in a sheet or dialog lying over a poster counts too.
        if (e.isTrusted && e.target instanceof Element && (sheetOpen() || e.target.closest('[class*="meta-item-container"], div[class^="dropdown-"], [class*="modal-container"]'))) e.stopPropagation();
      }, true);
    });
    // On window in the capture phase: the Library's own menu handler stops the event on its way down.
    window.addEventListener('contextmenu', function (e) {
      var t = e.target;
      var card = t instanceof Element && t.closest('[class*="meta-item-container"]');
      if (!card || sheetOpen()) return;
      e.preventDefault();
      // The Library has its own long-press menu (collections); it gets "Remove from Library" instead of the panel.
      if (route() === 'library') return setTimeout(function () { addLibraryRemove(card); }, 0);
      // Elsewhere the web UI would open its Details / Dismiss menu (a portal, so CSS on the card cannot hide it).
      e.stopPropagation();
      // mouseover is what the plugin watches on Continue Watching cards, mousemove everywhere else.
      t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: e.clientX, clientY: e.clientY }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: e.clientX, clientY: e.clientY }));
    }, true);
    // Player settings rows that only a keyboard can use; a phone has no arrow keys.
    function hideKeyboardOnlyRows() {
      document.querySelectorAll('[class*="row-"] [class*="label-"]').forEach(function (l) {
        if (l.children.length === 0 && /^Arrow keys seek time/.test(l.textContent.trim())) {
          var row = l.closest('[class*="row-"]');
          if (row && row.style.display !== 'none') row.style.display = 'none';
        }
      });
    }
    // Routes also change through history.replaceState (login, dead-player guard), which fires no event.
    ['pushState', 'replaceState'].forEach(function (k) {
      var orig = history[k];
      history[k] = function () { var r = orig.apply(this, arguments); setTimeout(sync, 0); return r; };
    });
    // Settings and detail content render after the route switch; on a detail page the action buttons
    // also change state (class), so attributes count there.
    var pending = false;
    new MutationObserver(function (records) {
      var r = route();
      if (pending || (r !== 'settings' && r !== 'detail')) return;
      if (records.every(function (m) { return m.target instanceof Element && m.target.closest('.mp-actions-row'); })) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        if (route() === 'detail') {
          ensureGenres();
          syncActionRow();
        } else {
          renderSettingsNav();
          hideKeyboardOnlyRows();
        }
      });
    }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-label', 'href'] });
  });
})();
