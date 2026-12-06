// Downloads for watching without internet, phone and tablet: started from a stream's long-press menu on a
// title's page or from the player, kept and played in the app. The files and their state are kept by
// Downloads.kt (window.MyStremioDownloads); the layout is downloads.css. The TV interface never loads this file.
(function () {
  'use strict';
  var root = document.documentElement;
  var native = window.MyStremioDownloads;
  if (!native || !root.classList.contains('mystremio-phone') || window.__mdl) return;
  window.__mdl = true;

  var ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M15.4 4.6 14 3.2 5.2 12l8.8 8.8 1.4-1.4L8 12z"/></svg>';
  // Outline icons drawn like the web UI's own (512 grid, round 37-unit stroke), so they sit with search and profile.
  var ICON_DOWNLOAD = '<svg viewBox="0 0 512 512"><path style="fill:none;stroke:currentColor;stroke-width:37;stroke-linecap:round;stroke-linejoin:round" d="M256 64v280M160 252l96 96 96-96M112 440h288"/></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 512 512"><path style="fill:none;stroke:currentColor;stroke-width:37;stroke-linecap:round;stroke-linejoin:round" d="M104 272l104 104 200-232"/></svg>';
  var ICON_DELETE = '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z"/></svg>';
  var ICON_CHEVRON = '<svg viewBox="0 0 24 24"><path d="M8.6 19.4 10 20.8l8.8-8.8L10 3.2 8.6 4.6 16 12z"/></svg>';
  var ICON_OFFLINE = '<svg viewBox="0 0 24 24"><path d="M2.3 3.7 3.7 2.3l18 18-1.4 1.4-5.1-5.1a4 4 0 0 0-6.4 1.2L7 16a7 7 0 0 1 5.3-4L9.7 9.4A10 10 0 0 0 4.3 12.4L2.9 11A12 12 0 0 1 8.1 7.8L5.6 5.3a15 15 0 0 0-3.9 3L.3 6.9A17 17 0 0 1 4.2 3.9zM12 4c4.2 0 8.1 1.6 11 4.3l-1.4 1.4A13.6 13.6 0 0 0 11 6zm1.6 4.3c2.3.4 4.4 1.5 6 3.1l-1.4 1.4a9 9 0 0 0-2.8-1.8zM12 18a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>';

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function read() {
    try { return JSON.parse(native.list()); } catch (e) { return { items: [], used: 0, free: 0, wifiOnly: true, online: true }; }
  }
  function size(bytes) {
    if (!(bytes > 0)) return '0 MB';
    return bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1e6)) + ' MB';
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function percent(it) { return it.size > 0 ? Math.min(99, Math.floor(it.bytes / it.size * 100)) : 0; }
  function route() { var m = (location.hash || '#/').match(/^#\/([a-z-]*)/i); return (m && m[1]) || ''; }
  function core() { return window.core || (window.services && window.services.core && window.services.core.transport); }
  function ready(loadable) { return loadable && loadable.type === 'Ready' ? loadable.content : null; }
  function online() { return navigator.onLine !== false && read().online !== false; }

  // Season and episode of a download. Downloads made before these were kept carry them in "S3 E13 · Title".
  function episodeOf(it) {
    if (it.season != null && it.season !== '' && it.episode != null && it.episode !== '') {
      return { season: +it.season, episode: +it.episode, title: it.episodeTitle || '' };
    }
    var m = /^S(\d+) E(\d+)(?: · (.*))?$/.exec(it.detail || '');
    return m ? { season: +m[1], episode: +m[2], title: m[3] || '' } : null;
  }

  // ---------------- Starting a download ----------------

  // One file behind a plain http(s) address (Debrid, Usenet, direct links). Not: torrents (they need a
  // streaming server, there is none on the phone), YouTube and links to other apps or sites (no file), and
  // playlists of live or adaptive streams (many small files that expire).
  function blockReason(stream) {
    var url = stream && stream.url;
    if (stream && (stream.infoHash || /^magnet:/i.test(url || ''))) return 'Torrents can\'t be downloaded';
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return 'This stream is not a video file';
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(url)) return 'Torrents can\'t be downloaded';
    if (/\.(m3u8|mpd)([?#]|$)/i.test(url)) return 'Live streams can\'t be downloaded';
    return null;
  }

  function requestFor(stream, meta, videoId, playerRoute) {
    meta = meta || {};
    var hints = stream.behaviorHints || {};
    var video = (meta.videos || []).filter(function (v) { return v.id === videoId; })[0] || null;
    var season = video && video.season != null && video.episode != null ? video.season : null;
    var episode = season != null ? video.episode : null;
    var episodeTitle = video ? String(video.title || video.name || '').trim() : '';
    return {
      url: stream.url,
      headers: (hints.proxyHeaders && hints.proxyHeaders.request) || {},
      title: meta.name || hints.filename || 'Download',
      detail: season != null ? 'S' + season + ' E' + episode + (episodeTitle ? ' · ' + episodeTitle : '') : '',
      season: season,
      episode: episode,
      episodeTitle: episodeTitle,
      year: String(meta.releaseInfo || meta.year || '').trim(),
      stream: String(stream.name || '').replace(/\s+/g, ' ').trim(),
      size: hints.videoSize || 0,
      filename: hints.filename || '',
      poster: meta.poster || '',
      route: playerRoute,
      type: meta.type || '',
      metaId: meta.id || '',
      videoId: videoId || '',
      subtitles: (stream.subtitles || []).map(function (t) { return { url: t.url, lang: t.lang }; }),
    };
  }

  function entryFor(url) {
    return read().items.filter(function (it) { return it.url === url; })[0] || null;
  }

  function start(request) {
    native.start(JSON.stringify(request));
    refreshAll();
  }

  // A short note at the bottom of the screen, for actions without a page of their own (the player).
  var toastBox = null, toastTimer = 0;
  function toast(text) {
    if (!toastBox) { toastBox = el('div', 'mdl-toast'); document.body.appendChild(toastBox); }
    toastBox.textContent = text;
    toastBox.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastBox.classList.remove('on'); }, 2600);
  }

  // ---------------- Title page: "Download" in a stream's long-press menu ----------------

  // The player link of every stream of the open title -> stream, title and episode.
  function norm(link) { return '#' + String(link || '').replace(/^stremio:\/\/\//, '/').replace(/^#/, ''); }
  function key(link) {
    try { return decodeURIComponent(norm(link)); } catch (e) { return norm(link); }
  }
  function detailStream(href) {
    var c = core();
    if (!c) return Promise.resolve(null);
    return c.getState('meta_details').then(function (state) {
      var meta = ready(state && state.metaItem && state.metaItem.content);
      var videoId = state && state.selected && state.selected.streamPath && state.selected.streamPath.id;
      var found = null;
      ((state && state.streams) || []).forEach(function (group) {
        (ready(group.content) || []).forEach(function (stream) {
          if (!found && stream.deepLinks && stream.deepLinks.player && key(stream.deepLinks.player) === key(href)) found = stream;
        });
      });
      return found && { stream: found, meta: meta, videoId: videoId, route: norm(found.deepLinks.player) };
    }).catch(function () { return null; });
  }

  // The web UI opens the menu on a long press; which stream it belongs to is the row the finger was on.
  var pressed = null;
  document.addEventListener('pointerdown', function (e) {
    var row = e.target instanceof Element && e.target.closest('[class^="groups-"] a[class*="stream-"]');
    if (row) pressed = { href: row.getAttribute('href') || '', at: Date.now() };
  }, true);

  function menuState(found) {
    if (!found) return null;
    var reason = blockReason(found.stream);
    if (reason) return { label: reason, state: 'blocked' };
    var it = entryFor(found.stream.url);
    if (!it) return { label: 'Download' + (found.stream.behaviorHints && found.stream.behaviorHints.videoSize ? ' · ' + size(found.stream.behaviorHints.videoSize) : ''), state: 'new' };
    if (it.state === 'done') return { label: 'Downloaded · Show in Downloads', state: 'have' };
    if (it.state === 'failed') return { label: 'Download failed · Show in Downloads', state: 'have' };
    return { label: 'Downloading · ' + percent(it) + '% · Show in Downloads', state: 'have' };
  }

  function addMenuOption(menu) {
    if (!pressed || Date.now() - pressed.at > 4000 || menu.querySelector('.mdl-menu-option') || menu.__mdlAsked === pressed) return;
    menu.__mdlAsked = pressed;
    var template = menu.querySelector('[class^="menu-option-"]');
    if (!template) return;
    var href = pressed.href;
    // A stream that opens a website or another app has no player link and no file.
    var lookup = /^#\/player\//.test(href) ? detailStream(href) : Promise.resolve({ stream: {} });
    lookup.then(function (found) {
      var state = menuState(found);
      if (!state || !menu.isConnected || menu.querySelector('.mdl-menu-option')) return;
      var option = template.cloneNode(true);
      ['href', 'target', 'download', 'title', 'data-link'].forEach(function (a) { option.removeAttribute(a); });
      option.classList.add('mdl-menu-option');
      option.setAttribute('data-state', state.state);
      option.setAttribute('role', 'button');
      var icon = option.querySelector('[class^="menu-icon-"]');
      if (icon) {
        var svg = el('span', '', state.state === 'have' ? ICON_CHECK : ICON_DOWNLOAD).firstChild;
        svg.setAttribute('class', icon.getAttribute('class'));
        icon.replaceWith(svg);
      }
      var label = option.querySelector('[class^="menu-label-"]');
      if (label) label.textContent = state.label;
      option.__mdl = found;
      template.after(option);
    });
  }

  function closeMenu(node) {
    var layer = node.closest('[class*="portal-layer"]');
    if (layer) layer.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  document.addEventListener('click', function (e) {
    var option = e.target instanceof Element && e.target.closest('.mdl-menu-option');
    if (!option) return;
    e.preventDefault();
    e.stopPropagation();
    var found = option.__mdl, state = option.getAttribute('data-state');
    if (state === 'blocked') return;
    closeMenu(option);
    if (state === 'have') return show();
    start(requestFor(found.stream, found.meta, found.videoId, found.route));
  }, true);

  // The menu is drawn in a layer of its own, wherever the web UI puts it, and that layer can stay in the page
  // between menus; so after any change, every open stream menu without the entry gets it (watchMenus, at start).
  var menuPending = false;
  function watchMenus() {
    new MutationObserver(function () {
      if (menuPending || route() !== 'detail' || !pressed) return;
      menuPending = true;
      requestAnimationFrame(function () {
        menuPending = false;
        document.querySelectorAll('[class^="menu-"]:has(> [class^="menu-option-"]):not(:has(> .mdl-menu-option))').forEach(addMenuOption);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ---------------- Player: a download button ----------------

  function playerStream() {
    var c = core();
    if (!c || route() !== 'player') return Promise.resolve(null);
    return c.getState('player').then(function (state) {
      var selected = state && state.selected, stream = selected && selected.stream;
      if (!stream) return null;
      var videoId = selected.streamRequest && selected.streamRequest.path && selected.streamRequest.path.id;
      return { stream: stream, meta: ready(state.metaItem), videoId: videoId, route: location.hash };
    }).catch(function () { return null; });
  }

  function startFromPlayer() {
    playerStream().then(function (found) {
      if (!found) return;
      var reason = blockReason(found.stream);
      if (reason) return toast(reason);
      var it = entryFor(found.stream.url);
      if (it) return toast(it.state === 'done' ? 'Already downloaded' : it.state === 'failed' ? 'Download failed, see Downloads' : 'Downloading · ' + percent(it) + '%');
      start(requestFor(found.stream, found.meta, found.videoId, found.route));
      toast('Download started');
      updatePlayerButton();
    });
  }

  var playerButton = null;
  function updatePlayerButton() {
    if (route() !== 'player') return;
    var bar = document.querySelector('nav[class*="nav-bar-layer"]');
    if (!bar) return;
    if (!playerButton) {
      playerButton = el('button', 'mdl-player', ICON_DOWNLOAD + '<i></i>');
      playerButton.type = 'button';
      playerButton.onclick = startFromPlayer;
    }
    if (playerButton.parentNode !== bar) bar.appendChild(playerButton);
    playerStream().then(function (found) {
      var blocked = !found || !!blockReason(found.stream);
      playerButton.hidden = blocked;
      if (blocked) return;
      var it = entryFor(found.stream.url);
      var state = !it ? 'new' : it.state === 'done' ? 'done' : it.state === 'failed' ? 'failed' : 'running';
      playerButton.setAttribute('data-state', state);
      playerButton.setAttribute('aria-label', state === 'new' ? 'Download' : state === 'done' ? 'Downloaded' : 'Downloading');
      playerButton.style.setProperty('--mdl-progress', (it && state === 'running' ? percent(it) : 0) + '%');
      var icon = state === 'done' ? ICON_CHECK : ICON_DOWNLOAD;
      if (playerButton.getAttribute('data-icon') !== state) {
        playerButton.setAttribute('data-icon', state);
        playerButton.innerHTML = icon + '<i></i>';
      }
    });
  }

  // ---------------- The Downloads page ----------------

  // It lies over whatever page is open and is one step in the history, so Back closes it and coming back
  // from the player returns to it. It needs nothing from the network.
  var page, listBox, emptyBox, spaceLine, offlineLine, wifiSwitch, timer = 0;
  var openGroups = {};

  function shown() { return root.classList.contains('mdl-on'); }
  function setShown(on) {
    if (on === shown()) return;
    root.classList.toggle('mdl-on', on);
    clearInterval(timer);
    if (!on) return;
    render();
    timer = setInterval(function () { if (!document.hidden) render(); }, 1500);
  }
  function show() {
    if (shown()) return;
    history.pushState({ mdl: true }, '', location.href);
    setShown(true);
  }
  function hide() {
    // The web UI may have replaced the page's history step while it started; then there is nothing to go back to.
    if (history.state && history.state.mdl) history.back(); else setShown(false);
  }
  function onHistory() { setShown(!!(history.state && history.state.mdl)); }
  window.addEventListener('popstate', onHistory);
  window.addEventListener('hashchange', onHistory);

  // What a row says under its name.
  function stateText(it) {
    if (it.state === 'done') {
      var left = it.duration > 0 && it.position > 0 ? Math.ceil((it.duration - it.position) / 60) : 0;
      return size(it.size) + (left ? ' · ' + left + ' min left' : '');
    }
    if (it.state === 'failed') return it.note + ' · Tap to try again';
    if (it.state === 'running') return percent(it) + '% · ' + size(it.bytes) + (it.size > 0 ? ' of ' + size(it.size) : '');
    return it.note + (it.bytes > 0 ? ' · ' + size(it.bytes) : '');
  }
  // One bar: how much is downloaded, and once it is, how much is watched.
  function barPart(it) {
    if (it.state !== 'done' && it.state !== 'failed') return it.size > 0 ? it.bytes / it.size : 0;
    return it.state === 'done' && it.duration > 0 ? it.position / it.duration : 0;
  }

  // Downloads of the same title belong together: a film is one row, a series one row that opens to its
  // episodes, by season. The title downloaded last comes first.
  function groupsOf(items) {
    var groups = [], byKey = {};
    items.forEach(function (it) {
      var k = it.metaId || it.title;
      var g = byKey[k];
      if (!g) {
        g = byKey[k] = { key: k, title: it.title, year: it.year || '', poster: '', items: [], added: 0 };
        groups.push(g);
      }
      g.items.push(it);
      if (it.poster && !g.poster) g.poster = it.uid;
      g.added = Math.max(g.added, it.added || 0);
    });
    groups.forEach(function (g) {
      g.series = g.items.some(function (it) { return it.type === 'series' || !!episodeOf(it); });
      g.items.sort(function (a, b) {
        var x = episodeOf(a), y = episodeOf(b);
        if (x && y) return x.season - y.season || x.episode - y.episode;
        return (b.added || 0) - (a.added || 0);
      });
    });
    return groups;
  }

  function posterBox(uid) {
    var box = el('div', 'mdl-poster');
    if (uid) {
      var img = el('img');
      img.alt = '';
      img.src = '/__mystremio/downloads/' + uid;
      box.appendChild(img);
    }
    return box;
  }
  function deleteButton(uids, label) {
    var del = el('button', 'mdl-del', ICON_DELETE);
    del.type = 'button';
    del.setAttribute('aria-label', label);
    del.__uids = uids;
    return del;
  }
  function bar(part, hidden) {
    var b = el('div', 'mdl-bar', '<b></b>');
    b.hidden = hidden;
    b.firstChild.style.width = Math.round(Math.max(0, Math.min(1, part)) * 100) + '%';
    return b;
  }
  function text(cls, value) {
    var t = el('div', cls);
    t.textContent = value; // titles and stream names come from addons: text, never markup
    return t;
  }

  function movieRow(g) {
    var it = g.items[0];
    var row = el('div', 'mdl-item mdl-' + it.state);
    row.__item = it;
    row.appendChild(posterBox(g.poster));
    var body = el('div', 'mdl-text');
    body.appendChild(text('mdl-title', g.title));
    body.appendChild(text('mdl-detail', [g.year, it.stream].filter(Boolean).join(' · ')));
    body.appendChild(text('mdl-state', stateText(it)));
    var part = barPart(it);
    body.appendChild(bar(part, !(it.state !== 'done' && it.state !== 'failed') && !(part > 0)));
    row.appendChild(body);
    row.appendChild(deleteButton([it.uid], 'Delete download'));
    return row;
  }

  function seriesCard(g) {
    var card = el('div', 'mdl-group' + (openGroups[g.key] ? ' open' : ''));
    var head = el('div', 'mdl-item mdl-group-head');
    head.__group = g.key;
    head.appendChild(posterBox(g.poster));
    var body = el('div', 'mdl-text');
    body.appendChild(text('mdl-title', g.title));
    var done = g.items.filter(function (it) { return it.state === 'done'; });
    var loading = g.items.filter(function (it) { return it.state !== 'done' && it.state !== 'failed'; });
    var total = g.items.reduce(function (sum, it) { return sum + (it.state === 'done' ? it.size : 0); }, 0);
    body.appendChild(text('mdl-detail', plural(g.items.length, 'episode') + (total ? ' · ' + size(total) : '')));
    body.appendChild(text('mdl-state', loading.length ? 'Downloading ' + loading.length + ' of ' + g.items.length
      : done.length < g.items.length ? (g.items.length - done.length) + ' failed · open to try again' : 'Ready to watch'));
    head.appendChild(body);
    head.appendChild(el('span', 'mdl-chevron', ICON_CHEVRON));
    card.appendChild(head);
    var list = el('div', 'mdl-episodes');
    var season = null;
    g.items.forEach(function (it) {
      var ep = episodeOf(it);
      if (ep && ep.season !== season) {
        season = ep.season;
        list.appendChild(text('mdl-season', 'Season ' + season));
      }
      var row = el('div', 'mdl-item mdl-episode mdl-' + it.state);
      row.__item = it;
      row.appendChild(text('mdl-ep-no', ep ? String(ep.episode) : '·'));
      var b = el('div', 'mdl-text');
      b.appendChild(text('mdl-title', ep ? (ep.title || 'Episode ' + ep.episode) : (it.detail || it.title)));
      b.appendChild(text('mdl-state', stateText(it)));
      var part = barPart(it);
      b.appendChild(bar(part, !(it.state !== 'done' && it.state !== 'failed') && !(part > 0)));
      row.appendChild(b);
      row.appendChild(deleteButton([it.uid], 'Delete episode'));
      list.appendChild(row);
    });
    list.appendChild(deleteButton(g.items.map(function (it) { return it.uid; }), 'Delete all episodes'));
    list.lastChild.className = 'mdl-del mdl-del-all';
    list.lastChild.textContent = 'Delete all ' + plural(g.items.length, 'episode');
    card.appendChild(list);
    return card;
  }

  var lastSig = '';
  function render() {
    if (!page) return;
    var data = read();
    offlineLine.hidden = data.online && navigator.onLine !== false;
    spaceLine.textContent = size(data.used) + ' used · ' + size(data.free) + ' free on this device';
    wifiSwitch.setAttribute('aria-checked', String(!!data.wifiOnly));
    emptyBox.hidden = data.items.length > 0;
    spaceLine.hidden = !data.items.length;
    // Redrawn only when something shown changed, so a tap is never lost to a redraw.
    var sig = JSON.stringify([data.items.map(function (it) { return [it.uid, it.state, percent(it), it.note, Math.round(it.position || 0), it.poster]; }), openGroups, sure]);
    if (sig === lastSig) return;
    lastSig = sig;
    listBox.textContent = '';
    groupsOf(data.items).forEach(function (g) { listBox.appendChild(g.series ? seriesCard(g) : movieRow(g)); });
    if (sure) listBox.querySelectorAll('.mdl-del').forEach(function (b) { if (String(b.__uids) === sure) arm(b); });
  }

  // Gigabytes are gone with one tap, so the first tap on a bin only asks.
  var sure = '', sureTimer = 0;
  function arm(del) {
    del.classList.add('mdl-sure');
    if (!del.classList.contains('mdl-del-all')) del.textContent = 'Delete';
  }

  function play(it) {
    // custom_dead_player_nav.js sends a player address nobody tapped for back to the home screen.
    if (window.__stremioCustomMarkPlayIntent) window.__stremioCustomMarkPlayIntent();
    location.hash = it.route;
  }

  function build() {
    var open = el('button', 'mdl-open', ICON_DOWNLOAD + '<i></i>');
    open.type = 'button';
    open.setAttribute('aria-label', 'Downloads');
    open.onclick = show;
    document.body.appendChild(open);

    page = el('div', 'mdl-page');
    var head = el('div', 'mdl-head');
    var back = el('button', 'mp-icon-btn', ICON_BACK);
    back.type = 'button';
    back.setAttribute('aria-label', 'Back');
    back.onclick = hide;
    head.appendChild(back);
    head.appendChild(el('div', 'mp-page-title', 'Downloads'));
    var body = el('div', 'mdl-body');
    offlineLine = el('div', 'mdl-offline', ICON_OFFLINE + '<span><b>You\'re offline</b>Everything here plays without internet.</span>');
    listBox = el('div', 'mdl-list');
    emptyBox = el('div', 'mdl-empty', ICON_DOWNLOAD + '<b>No downloads yet</b><span>On a movie or episode, press and hold a stream and choose Download. In the player, tap the download button at the top.</span>');
    spaceLine = el('div', 'mdl-space');
    wifiSwitch = el('button', 'mdl-wifi', '<span>Download on Wi-Fi only</span><i></i>');
    wifiSwitch.type = 'button';
    wifiSwitch.setAttribute('role', 'switch');
    wifiSwitch.onclick = function () {
      native.setWifiOnly(wifiSwitch.getAttribute('aria-checked') !== 'true');
      render();
    };
    [offlineLine, listBox, emptyBox, spaceLine, wifiSwitch].forEach(function (part) { body.appendChild(part); });
    page.appendChild(head);
    page.appendChild(body);
    document.body.appendChild(page);

    listBox.addEventListener('click', function (e) {
      if (!(e.target instanceof Element)) return;
      var del = e.target.closest('.mdl-del');
      if (del) {
        var uids = String(del.__uids);
        if (sure !== uids) {
          sure = uids;
          lastSig = '';
          render();
          clearTimeout(sureTimer);
          sureTimer = setTimeout(function () { sure = ''; lastSig = ''; render(); }, 3000);
          return;
        }
        sure = '';
        del.__uids.forEach(function (uid) { native.remove(uid); });
        lastSig = '';
        render();
        refreshAll();
        return;
      }
      var row = e.target.closest('.mdl-item');
      if (!row) return;
      if (row.__group) {
        openGroups[row.__group] = !openGroups[row.__group];
        return render();
      }
      var it = row.__item;
      if (!it) return;
      if (it.state === 'done') play(it);
      else if (it.state === 'failed') { native.retry(it.uid); lastSig = ''; render(); }
    });

    // Started without a network: the catalogs stay empty, so open on what can be watched.
    var data = read();
    if (!data.online && data.items.some(function (it) { return it.state === 'done'; })) show();
  }

  // ---------------- Offline anywhere else: say so and point to the downloads ----------------

  var offlineBar = null;
  function updateOfflineBar() {
    if (!offlineBar) {
      offlineBar = el('button', 'mdl-offline-bar', ICON_OFFLINE + '<span>You\'re offline</span><b>Downloads</b>');
      offlineBar.type = 'button';
      offlineBar.onclick = show;
      document.body.appendChild(offlineBar);
    }
    var off = !online();
    root.classList.toggle('mdl-offline-now', off);
    offlineBar.hidden = !off;
  }

  // The round button on the home screen shows a dot while something is downloading.
  function updateOpenButton() {
    var busy = read().items.some(function (it) { return it.state !== 'done' && it.state !== 'failed'; });
    root.classList.toggle('mdl-busy', busy);
  }

  function refreshAll() {
    lastSig = '';
    if (shown()) render();
    updateOpenButton();
    updatePlayerButton();
  }

  function startAll() {
    build();
    watchMenus();
    updateOfflineBar();
    updateOpenButton();
    window.addEventListener('online', updateOfflineBar);
    window.addEventListener('offline', updateOfflineBar);
    window.addEventListener('hashchange', function () { setTimeout(updatePlayerButton, 300); });
    // Progress on the home button and in the player, and the network state DownloadManager knows.
    setInterval(function () {
      if (document.hidden) return;
      updateOpenButton();
      if (route() === 'player') updatePlayerButton();
    }, 3000);
    setInterval(function () { if (!document.hidden) updateOfflineBar(); }, 10000);
  }
  if (document.body) startAll(); else document.addEventListener('DOMContentLoaded', startAll);
})();
