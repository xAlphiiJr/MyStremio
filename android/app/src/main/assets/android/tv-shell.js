// Android TV: connects the TV interface (the pages of MyStremio for webOS) to the Android app.
// Its player then plays through mpv, like on the phone, instead of the TV browser's own video element.
(function () {
  'use strict';
  // Android-only texts in the Stremio interface language; the app looks them up (I18n.kt, assets/android/i18n).
  function msT(text, vars) {
    var s = text;
    try { s = MyStremioNative.translate(text) || text; } catch (e) {}
    return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k]) : m; }) : s;
  }
  function syncLanguage() {
    if (!window.Core) return;
    window.Core.getState('ctx').then(function (ctx) {
      var code = ctx && ctx.profile && ctx.profile.settings && ctx.profile.settings.interfaceLanguage;
      if (code) { MyStremioNative.setLanguage(code); showUpdate(); }
    }).catch(function () {});
  }

  // A newer Android release: a button in the top bar (Updater.kt found it). It takes no focus and covers nothing.
  var updateButton = null, updateState = '';
  function showUpdate() {
    if (updateButton) updateButton.textContent = updateState === 'installing' ? msT('Installing update…') : updateState === 'error' ? msT('Update failed, try again') : msT('Update now');
  }
  function offerUpdate() {
    if (updateButton) return;
    updateButton = document.createElement('button');
    updateButton.className = 'btn main';
    // The bar has little room left in some languages: a long text ends in dots instead of pushing the icons out.
    updateButton.style.cssText = 'margin:0 8px 0 0;flex:0 1 auto;display:block;overflow:hidden;text-overflow:ellipsis';
    updateButton.onclick = function () {
      if (updateState === 'installing') return;
      updateState = 'installing';
      showUpdate();
      send('autoupdater-notif-clicked');
    };
    showUpdate();
    document.querySelector('#nav .gap').insertAdjacentElement('afterend', updateButton);
  }

  function send(event, args) {
    // The pages paint the player black (the webOS video sits inside the page); mpv draws behind the page, so
    // from the moment a video is asked for the page has to be see-through there (the style is added below).
    if (event === 'mpv-command' && args[0] === 'loadfile') { asked = true; document.documentElement.classList.add('mpv'); }
    // mpv only draws a box behind subtitles in this style; the colour ("#AARRGGBB") alone changes nothing.
    if (event === 'mpv-set-prop' && args[0] === 'sub-back-color') send('mpv-set-prop', ['sub-border-style', /^#00/.test(args[1]) ? 'outline-and-shadow' : 'background-box']);
    MyStremioNative.postMessage(JSON.stringify({ id: 1, args: [event, args] }));
    // The file's chapters for the Skip Intro chapter fallback (webOS reads them in its service). mpv keeps observing.
    // Also what the speed hint needs (player.js speedHint).
    if (event === 'mpv-command' && args[0] === 'loadfile' && !chaptersAsked) {
      chaptersAsked = true;
      send('mpv-observe-prop', 'chapter-list');
      send('mpv-observe-prop', 'cache-speed');
      send('mpv-observe-prop', 'file-size');
    }
  }
  var chaptersAsked = false;
  // The app plays torrents itself (Torrents.kt, from Android 9 on), so the pages offer them without a streaming server.
  window.__mystremioTorrents = +(/Android (\d+)/.exec(navigator.userAgent) || [])[1] >= 9;
  // Sound profiles (SoundEffects.kt): shown where this device has the effect they need.
  window.__mystremioSound = MyStremioNative.soundProfiles();
  // The speed hint without the webOS service: mpv's download rate vs file size / duration, in Mbit/s.
  window.__mystremioSpeed = function () {
    var size = seen['file-size'], duration = seen.duration;
    return { down: (seen['cache-speed'] || 0) * 8 / 1e6, need: size > 0 && duration > 0 ? size * 8 / duration / 1e6 : 0 };
  };

  // What the file says about a subtitle track (stremio-video's list leaves it out), for its kind (player.js fileSubtitles).
  window.__mystremioTrackFlags = function (id) {
    var t = (seen['track-list'] || []).filter(function (x) { return x.type === 'sub' && 'EMBEDDED_' + x.id === id; })[0];
    return t && { forced: t.forced, hearing: t['hearing-impaired'] };
  };

  // What mpv says about the file, for the Player Info plugin (player.js showInfo).
  window.__mystremioMedia = function () {
    var of = function (type) { return (seen['track-list'] || []).filter(function (t) { return t.type === type && t.selected && !t.albumart; })[0] || {}; };
    var v = of('video'), a = of('audio'), params = seen['video-params'] || {}, gamma = params.gamma;
    return {
      width: v['demux-w'] || params.w, height: v['demux-h'] || params.h, codec: v.codec, fps: v['demux-fps'], size: seen['file-size'],
      range: v['dolby-vision-profile'] != null ? 'Dolby Vision' : gamma === 'pq' ? 'HDR' : gamma === 'hlg' ? 'HLG' : gamma ? 'SDR' : '',
      audio: { lang: a.lang, codec: a.codec, profile: a['codec-profile'], channels: a['demux-channel-count'] },
    };
  };

  // What stremio-video's ShellVideo expects of a shell. It never removes a listener, so a new video replaces the old one's.
  var listeners = {}, seen = {}, errors = [], asked = false, answers = 0;
  window.__mystremioShell = { send: send, on: function (event, fn) { listeners[event] = fn; } };
  // Called from Kotlin with each message of the app.
  window.__mystremioShellDeliver = function (data) {
    var msg, args;
    try { msg = JSON.parse(data); } catch (e) { return; }
    if (msg.stremioCustom && replies[msg.id]) {
      var done = replies[msg.id];
      delete replies[msg.id];
      return done(msg.result);
    }
    args = msg.args;
    if (!args) return;
    if (args[0] === 'autoupdater-show-notif') offerUpdate();
    if (args[0] === 'mystremio-update-status') { updateState = args[1]; showUpdate(); }
    if (args[0] === 'mpv-prop-change') { seen[args[1].name] = args[1].data; answers++; }
    if (args[0] === 'mpv-prop-change' && args[1].name === 'chapter-list' && Array.isArray(args[1].data) && window.Player) {
      window.Player.chapters(args[1].data.map(function (c) { return { start: c.time * 1000, title: c.title }; }));
    }
    if (args[0] === 'mpv-log') { errors = errors.concat(args[1]).slice(-12); diagnose(); }
    if (listeners[args[0]]) listeners[args[0]](args[1]);
  };

  // A TV has no log to look at. If a video has not started after 15 s, the player says what mpv has and has
  // not delivered and shows mpv's last messages, so a photo of the screen is enough to find the cause.
  var waitTimer = 0, waited = false;
  function diagnose() {
    var box = document.getElementById('pdiag');
    if (!box) return;
    var started = seen.duration > 0 && seen['video-params'] && seen['paused-for-cache'] === false;
    if (!waited || started) { box.textContent = ''; return; }
    var yes = msT('yes'), no = msT('no');
    box.textContent = [msT('Still loading. Asked mpv to play: {asked} · answers from mpv: {answers} (version {version}) · file opened: {opened} · picture: {picture} · waiting for data: {waiting}', {
      asked: asked ? yes : no, answers: answers, version: seen['mpv-version'] || msT('none'), opened: seen.duration > 0 ? yes : no,
      picture: seen['video-params'] ? yes : no, waiting: seen['paused-for-cache'] === false ? no : yes,
    })].concat(errors).join('\n');
  }
  function playerOpened(open) {
    clearTimeout(waitTimer);
    waited = false;
    // Not cleared on opening: the video is created, and mpv starts answering, before the player is shown.
    if (!open) { seen = {}; errors = []; asked = false; answers = 0; document.documentElement.classList.remove('mpv'); }
    if (open) waitTimer = setTimeout(function () { waited = true; diagnose(); }, 15000);
    diagnose();
  }

  // Android's Back button is not a key the page sees, and its media keys arrive with other codes than on an LG
  // remote. The app (MainActivity) hands them over with the codes the pages listen for (nav.js); Escape is Back.
  window.__mystremioKey = function (code, repeat) {
    var e = new Event('keydown', { bubbles: true, cancelable: true });
    e.keyCode = code;
    e.repeat = !!repeat;
    (document.activeElement || document.body).dispatchEvent(e);
  };
  window.__mystremioBack = function () { window.__mystremioKey(27); };
  // Back on the start page: the pages ask the TV to leave the app.
  window.webOSSystem = { platformBack: function () { send('tv-leave'); } };

  // The webOS system calls of the pages (nav.js, data.js), answered by Android. Without them the pages take the
  // device for a desktop browser: no skip times from services that refuse browsers (IntroDB), no opening of
  // web pages, and an empty "This TV" in Settings > Help.
  var replies = {}, nextId = 0;
  function native(method, params, done) {
    replies[++nextId] = done;
    MyStremioNative.postMessage(JSON.stringify({ stremioCustom: true, id: nextId, method: method, params: params }));
  }
  window.PalmServiceBridge = function () {};
  window.PalmServiceBridge.prototype.cancel = function () { this.onservicecallback = null; };
  window.PalmServiceBridge.prototype.call = function (uri, json) {
    var bridge = this, params = JSON.parse(json);
    // "Mozilla/5.0 (Linux; Android 9; MiTV-MSSP3 Build/PI; wv) ..."
    var device = /Android ([^;)]+); ([^;)]+?)(?: Build\/|[;)])/.exec(navigator.userAgent) || [];
    var answer = function (result) {
      setTimeout(function () { if (bridge.onservicecallback) bridge.onservicecallback(JSON.stringify(result)); }, 0);
    };
    if (/systemproperty\/getSystemInfo$/.test(uri)) answer({ returnValue: true, modelName: device[2] || '', sdkVersion: device[1] ? 'Android ' + device[1] : '' });
    // The formats the TV decodes itself: mpv decodes DTS and TrueHD in software, so no stream is ranked down for them.
    else if (/config\/getConfigs$/.test(uri)) answer({ returnValue: true, configs: { 'tv.model.edidType': 'dts truehd' } });
    else if (/applicationManager\/launch$/.test(uri)) native('open-external-url', { url: params.params && params.params.target }, function (ok) { answer({ returnValue: ok === true }); });
    // The webOS app's own service (service/proxy.js); MainActivity.tvFetch does the same.
    else if (/mystremio\.service\/fetch$/.test(uri)) native('tv-fetch', params, answer);
    else answer({ returnValue: false, errorCode: -1, errorText: 'not on Android' });
  };

  // The stream names of the list in Android TV's "Watch next" row.
  var sentWatchNext = '', watchNextTimer = 0;
  function syncWatchNext() {
    if (!window.Core) return;
    window.Core.getState('continue_watching_preview').then(function (state) {
      var items = ((state && state.items) || []).map(function (item) {
        var links = item.deepLinks || {};
        return { id: item._id, name: item.name, type: item.type, poster: item.poster, progress: item.progress || 0,
          route: links.metaDetailsStreams || links.metaDetailsVideos || '' };
      });
      var json = JSON.stringify(items);
      // An empty list right after the start only means the library has not loaded yet.
      if (json === sentWatchNext || (!items.length && !sentWatchNext)) return;
      sentWatchNext = json;
      MyStremioNative.postMessage(JSON.stringify({ stremioCustom: true, id: 0, method: 'watch-next', params: { items: items } }));
    }).catch(function () {});
  }
  // The list changes when a video was watched, i.e. after leaving the player; the two timers cover the start.
  // The interface language is read at the same moments.
  window.addEventListener('hashchange', function () { clearTimeout(watchNextTimer); watchNextTimer = setTimeout(function () { syncWatchNext(); syncLanguage(); }, 3000); });
  setTimeout(function () { syncWatchNext(); syncLanguage(); }, 8000);
  setTimeout(syncWatchNext, 30000);

  document.addEventListener('DOMContentLoaded', function () {
    // stremio-core needs a WebView from 2021 or later; older ones stop with an error nobody can read on a TV.
    var chrome = /Chrome\/(\d+)/.exec(navigator.userAgent);
    if (chrome && +chrome[1] < 96) {
      document.body.innerHTML = '<p style="margin:200px;font-size:40px">' + msT('This TV\'s "Android System WebView" is too old (version {version}, needed: 96). Update it in the Play Store, or install a newer one from a USB stick, and start MyStremio again.', { version: chrome[1] }) + '</p>';
      return;
    }
    // The video is drawn behind the page: the app makes the page see-through while the player is open.
    // Dim: the TV interface darkens with a black veil over the video. On this kind of TV the page cannot
    // darken the video layer under it, so the veil is dropped and mpv darkens the picture (contrast -100..0).
    var pvideo = document.getElementById('pvideo'), dim = 0;
    document.head.insertAdjacentHTML('beforeend', '<style>#pvideo::after{display:none}html.mpv,html.mpv body,html.mpv #player{background:none}</style>');
    new MutationObserver(function () {
      var now = parseFloat(pvideo.style.getPropertyValue('--dim')) || 0;
      if (now !== dim) send('mpv-set-prop', ['contrast', String(Math.round(-(dim = now) * 100))]);
    }).observe(pvideo, { attributes: true, attributeFilter: ['style'] });
    var player = document.getElementById('player'), open = false;
    player.insertAdjacentHTML('beforeend', '<pre id="pdiag" style="position:absolute;top:40px;left:80px;right:80px;margin:0;white-space:pre-wrap;font:20px/1.3 inherit;color:#ddd;text-shadow:0 0 6px #000"></pre>');
    new MutationObserver(function () {
      if (open === !player.hidden) return;
      send('webview-set-background', { transparent: open = !player.hidden });
      playerOpened(open);
    }).observe(player, { attributes: true, attributeFilter: ['hidden'] });
    send('mystremio-ui-ready');
  });
})();
