// Gives the web UI the WebView2 API the Windows shell provides (window.chrome.webview),
// backed by the Android JavascriptInterface. Everything above this speaks the same IPC.
(function () {
  // Android WebView has no Media Session API. The player calls it unguarded when it unmounts,
  // and that throw tears down the player before it ever sends loadfile.
  if (!navigator.mediaSession) {
    var noop = function () {};
    try {
      Object.defineProperty(navigator, 'mediaSession', {
        configurable: true,
        value: { metadata: null, playbackState: 'none', setActionHandler: noop, setPositionState: noop },
      });
    } catch (e) {}
  }
  if (typeof window.MediaMetadata !== 'function') {
    window.MediaMetadata = function (init) { Object.assign(this, init || {}); };
  }

  // Android-only texts (mobile.js, downloads.js) in the Stremio interface language: the English text is the key,
  // the app looks it up (I18n.kt, assets/android/i18n). Memoized per language to avoid repeated sync JNI crossings.
  var tCache = Object.create(null);
  window.__mystremioAndroidT = function (text, vars) {
    var s = tCache[text];
    if (s === undefined) {
      s = text;
      try { s = MyStremioNative.translate(text) || text; } catch (e) {}
      tCache[text] = s;
    }
    return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k]) : m; }) : s;
  };
  window.addEventListener('load', function () {
    var i18n = window.MyStremioI18n;
    if (!i18n) return;
    var tell = function () {
      tCache = Object.create(null);
      try { MyStremioNative.setLanguage(i18n.language()); } catch (e) {}
    };
    i18n.onChange(tell);
    tell();
  });

  // TMDB hands out two credentials. The plugins send whatever is stored as ?api_key=, which only works
  // for the short "API Key"; the long "API Read Access Token" (starts with eyJ) must go in a header.
  var plainFetch = window.fetch;
  window.fetch = function (input, init) {
    // The web UI's first word to the torrent server.
    var torrent = typeof input === 'string' && /^http:\/\/127\.0\.0\.1:11470\/([0-9a-f]{40})\/create$/i.exec(input);
    if (torrent) {
      return askTorrent(torrent[1]).then(function (ok) {
        if (!ok) throw new Error('Torrent not wanted');
        return plainFetch(input, init);
      });
    }
    var token = typeof input === 'string' && /^https:\/\/api\.themoviedb\.org\/.*[?&]api_key=(eyJ[^&]+)/.exec(input);
    if (!token) return plainFetch.apply(this, arguments);
    var headers = new Headers((init && init.headers) || {});
    headers.set('Authorization', 'Bearer ' + decodeURIComponent(token[1]));
    return plainFetch.call(this, input.replace(/([?&])api_key=[^&]+&?/, '$1'), Object.assign({}, init, { headers: headers }));
  };

  // Before a torrent is joined: it uploads while it plays, and others see the IP address. Asked once per torrent,
  // so the next episode of a season pack plays on. Resolves to false when the user would rather not.
  var TORRENT_NOTICE = 'mystremio-torrent-notice';
  var torrentOk = '';
  function askTorrent(hash) {
    hash = hash.toLowerCase();
    if (hash === torrentOk || localStorage.getItem(TORRENT_NOTICE) === 'off') return Promise.resolve(true);
    var msT = window.__mystremioAndroidT;
    return new Promise(function (resolve) {
      var dialog = document.createElement('dialog');
      dialog.className = 'mp-torrent-notice';
      dialog.setAttribute('aria-labelledby', 'mp-torrent-title');
      dialog.innerHTML = '<h2 id="mp-torrent-title"></h2><p></p><div><button type="button" class="primary"></button><button type="button"></button><button type="button"></button></div>';
      var buttons = dialog.querySelectorAll('button');
      dialog.querySelector('h2').textContent = msT('Play this torrent?');
      dialog.querySelector('p').textContent = msT('While it plays, your device also uploads parts of the video to others, and your IP address is visible to them.');
      buttons[0].textContent = msT('Play');
      buttons[1].textContent = msT('Don\'t ask again');
      buttons[2].textContent = msT('Cancel');
      var done = function (ok, leave) {
        window.removeEventListener('hashchange', gone);
        dialog.remove();
        if (ok) torrentOk = hash;
        else if (leave) history.back();
        resolve(ok);
      };
      // Android's Back leaves the player underneath, and the question with it.
      var gone = function () { done(false, false); };
      window.addEventListener('hashchange', gone);
      dialog.addEventListener('cancel', function (e) { e.preventDefault(); done(false, true); });
      buttons[0].onclick = function () { done(true); };
      buttons[1].onclick = function () { localStorage.setItem(TORRENT_NOTICE, 'off'); done(true); };
      buttons[2].onclick = function () { done(false, true); };
      document.body.appendChild(dialog);
      dialog.showModal();
    });
  }

  // Leaving the player must always end opaque, even when the stream died before the web UI
  // reached its own cleanup; otherwise the whole app stays see-through (black).
  var wasPlayer = /^#\/player/.test(location.hash);
  window.addEventListener('hashchange', function () {
    var isPlayer = /^#\/player/.test(location.hash);
    if (wasPlayer && !isPlayer) {
      setTimeout(function () {
        if (/^#\/player/.test(location.hash)) return;
        try { window.__stremioCustomSealPlayerLeave && window.__stremioCustomSealPlayerLeave(); } catch (e) {}
        try { MyStremioNative.postMessage(JSON.stringify({ id: 1, args: ['webview-set-background', { transparent: false }] })); } catch (e) {}
      }, 300);
    }
    wasPlayer = isPlayer;
  });

  // Sleep timer: "Do not disturb" needs a one-time permission. Ask when the option is picked,
  // not when the timer fires and nobody is looking.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element) || !t.closest('[data-sleep-actions] [data-value="shutdown"]')) return;
    try { MyStremioNative.postMessage(JSON.stringify({ stremioCustom: true, id: 0, method: 'power-action', params: { action: 'dnd-access' } })); } catch (err) {}
  }, true);

  // The update banner's button first downloads the APK, which takes a while. It says so at once and ignores
  // further taps; the shell's mystremio-update-status answer ("" = cancelled, error) gives it back.
  var updateButton = null;
  var updateText = null;
  var updateLabel = '';
  var setUpdateLabel = function (label, busy) {
    if (!updateText) return;
    updateText.nodeValue = window.MyStremioI18n ? window.MyStremioI18n.t(label) : label;
    updateButton.style.opacity = busy ? '0.6' : '';
  };
  document.addEventListener('click', function (e) {
    var b = e.target instanceof Element && e.target.closest('[class*="update-banner"] [class*="button"]:not([class*="close"])');
    if (!b) return;
    if (b === updateButton && b.style.opacity) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    // Change the text node, not the element: React keeps writing to that node.
    var text = document.createTreeWalker(b, NodeFilter.SHOW_TEXT).nextNode();
    if (b !== updateButton) updateLabel = text ? text.nodeValue : '';
    updateButton = b;
    updateText = text;
    setUpdateLabel('Installing update…', true);
  }, true);
  var onUpdateStatus = function (status) {
    if (status === 'error') setUpdateLabel('Update failed, try again', false);
    else if (status !== 'installing' && updateText) { updateText.nodeValue = updateLabel; updateButton.style.opacity = ''; }
  };

  if (window.chrome && window.chrome.webview) return;
  var listeners = [];
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    postMessage: function (message) {
      var text = typeof message === 'string' ? message : JSON.stringify(message);
      // A torrent without trackers is opened by mpv alone, without the "create" call.
      var torrent = text.indexOf('"loadfile"') >= 0 && /"http:\/\/127\.0\.0\.1:11470\/([0-9a-f]{40})\//i.exec(text);
      if (torrent) askTorrent(torrent[1]).then(function (ok) { if (ok) MyStremioNative.postMessage(text); });
      else MyStremioNative.postMessage(text);
    },
    addEventListener: function (type, fn) {
      if (type === 'message' && listeners.indexOf(fn) < 0) listeners.push(fn);
    },
    removeEventListener: function (type, fn) {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  // Called from Kotlin with each shell message, like WebView2's PostWebMessageAsString.
  window.__mystremioShellDeliver = function (data) {
    var ev = { type: 'message', data: data };
    if (data.indexOf('"mystremio-update-status"') >= 0) {
      try { onUpdateStatus(JSON.parse(data).args[1]); } catch (e) {}
    }
    listeners.slice().forEach(function (fn) {
      try { fn(ev); } catch (e) { console.error('[MyStremio] shell listener failed', e); }
    });
  };
})();
