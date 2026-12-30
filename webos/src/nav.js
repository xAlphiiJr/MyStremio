// The TV side of things: remote-control keys, moving the focus with the arrows, and webOS system calls.
(function () {
  'use strict';

  // webOS remote key codes (e.key is not reliable on older TVs). Escape is Back on a PC keyboard.
  var KEYS = { 13: 'Enter', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 461: 'Back', 27: 'Back', 415: 'Play', 19: 'Pause', 413: 'Stop', 412: 'Rewind', 417: 'Forward'  };
  // The number keys of the remote (and of a keyboard's top row and number pad): the profile PIN.
  for (var d = 0; d < 10; d++) KEYS[48 + d] = KEYS[96 + d] = String(d);
  // Text fields are not in this list: the focus lands on their holder, and OK on the holder starts typing.
  // A field that takes the focus by itself opens the TV's keyboard whether the user wants it or not.
  var FOCUSABLE = 'a[href], button:not([disabled]), [tabindex="0"]';

  // ---- webOS services ----

  // The same call LG's webOSTV.js offers; stremio-video's WebOsVideo uses it to switch audio and subtitle tracks.
  window.webOS = window.webOS || {};
  window.webOS.service = window.webOS.service || {
    request: function (uri, options) {
      options = options || {};
      var bridge = null;
      var done = function (result) {
        if (result.errorCode || result.returnValue === false) { if (options.onFailure) options.onFailure(result); }
        else if (options.onSuccess) options.onSuccess(result);
        if (options.onComplete) options.onComplete(result);
        if (!options.subscribe && bridge) bridge.cancel();
      };
      if (typeof window.PalmServiceBridge !== 'function') {
        setTimeout(function () { done({ returnValue: false, errorCode: -1, errorText: 'not a webOS device' }); }, 0);
        return { cancel: function () {} };
      }
      bridge = new window.PalmServiceBridge();
      bridge.onservicecallback = function (message) {
        var result;
        try { result = JSON.parse(message); } catch (e) { result = { returnValue: false, errorCode: -1, errorText: String(message) }; }
        done(result);
      };
      var parameters = options.parameters || {};
      if (options.subscribe) parameters.subscribe = true;
      bridge.call(uri.replace(/\/$/, '') + (options.method ? '/' + options.method : ''), JSON.stringify(parameters));
      return { cancel: function () { bridge.cancel(); } };
    },
  };

  // ---- focus ----

  // While one key press is worked out nothing moves, so each element is measured once (rects is set by move).
  var rects = null;
  function rect(el) {
    var r = rects && rects.get(el);
    if (!r) { r = el.getBoundingClientRect(); if (rects) rects.set(el, r); }
    return r;
  }
  function visible(el) {
    var r = rect(el);
    return r.width > 0 && r.height > 0;
  }
  /** The layer the remote currently drives: a dialog, an open menu, the player, or the page. */
  function scope() {
    // Topmost first; the full-screen layers (profile picker, Watch Now loader) exist only once their module made them.
    var top = ['profiles', 'loader', 'dialog', 'menu', 'player'].map(function (id) { return document.getElementById(id); })
      .filter(function (el) { return el && !el.hidden; })[0];
    return top || document.body;
  }
  function candidates(root) {
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), visible);
  }
  // 0 when the two ranges overlap, otherwise the gap between them.
  function gap(a1, a2, b1, b2) {
    return Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));
  }
  /**
   * The nearest focusable element in the pressed direction, wherever it is on the page. Inside a horizontal
   * group ([data-row]: a row of posters, a button bar) left/right stay in the group as long as it has
   * something in that direction, and up/down always leave it.
   */
  function next(cur, key, list) {
    var row = cur.closest('[data-row]'), sideways = key === 'Left' || key === 'Right';
    // Up / down stay in the scrolling pane the focus is in (an episode list, a settings page): another pane beside it
    // is reached with left / right, and the end of the list is a wall, not a jump into the pane next to it.
    // The panes of a split side panel (.split) are above each other.
    var inPane = !sideways && !cur.closest('.split') && cur.closest('.scroll');
    // Checked only for an element that would win: the board holds hundreds of posters, and checking every one
    // on each key press made the focus lag on slow TV chips.
    function reachable(el) {
      var pane = inPane && el.closest('.scroll');
      return !(pane && !pane.contains(cur)) && !cutOff(el, cur);
    }
    var to = !row ? nearest(cur, key, list, reachable) :
      (sideways && nearest(cur, key, list, function (el) { return row.contains(el) && reachable(el); })) ||
      nearest(cur, key, list, function (el) { return !row.contains(el) && reachable(el); });
    // Up into the top bar lands on the page's own tab, not on whichever tab happens to sit above.
    if (!sideways && to && to.closest('#nav') && !cur.closest('#nav')) return document.querySelector('#nav a.on') || to;
    return sideways ? to : recall(to && to.closest('[data-row]'), cur) || to;
  }
  // Rows and panes that scroll: what they cut off is not on screen, so it is only reached from inside them.
  var CLIPS = '.scroll, .strip, .chips, .btns, .facts';
  function cutOff(el, cur) {
    var r = rect(el);
    for (var box = el.parentElement && el.parentElement.closest(CLIPS); box && !box.contains(cur); box = box.parentElement && box.parentElement.closest(CLIPS)) {
      var b = rect(box);
      if (r.right <= b.left + 1 || r.left >= b.right - 1 || r.bottom <= b.top + 1 || r.top >= b.bottom - 1) return true;
    }
    return false;
  }
  // A row that scrolls sideways gives the focus back to the element it last had, as long as that is still on screen.
  var memory = new WeakMap();
  function remember(el) {
    var row = el && el.closest('.strip, .chips, .facts');
    if (row) memory.set(row, el);
  }
  function recall(row, cur) {
    var el = row && memory.get(row);
    return el && row.contains(el) && visible(el) && !cutOff(el, cur) ? el : null;
  }
  function nearest(cur, key, list, allowed) {
    var c = rect(cur);
    var best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === cur) return;
      var r = rect(el), ahead, aside;
      if (key === 'Down') { ahead = r.top - c.bottom; aside = gap(c.left, c.right, r.left, r.right); }
      else if (key === 'Up') { ahead = c.top - r.bottom; aside = gap(c.left, c.right, r.left, r.right); }
      else if (key === 'Right') { ahead = r.left - c.right; aside = gap(c.top, c.bottom, r.top, r.bottom); }
      else { ahead = c.left - r.right; aside = gap(c.top, c.bottom, r.top, r.bottom); }
      if (ahead < -4) return; // not in that direction
      var score = ahead + aside * 3; // straight ahead beats near but off to the side
      if (score < bestScore && allowed(el)) { bestScore = score; best = el; }
    });
    return best;
  }
  function focus(el) {
    if (!el) return false;
    el.focus({ preventScroll: true });
    return document.activeElement === el;
  }
  /** Focus the first element of a container (or of the current layer). */
  function first(root) {
    return focus(candidates(root || scope())[0]);
  }

  function move(key) {
    var root = scope(), cur = document.activeElement, to;
    rects = new Map();
    try {
      if (!cur || cur === document.body || !root.contains(cur) || !visible(cur)) to = candidates(root)[0];
      else {
        // Left / right in a row mostly stay in it: its own few elements are tried before every element of the page.
        var row = (key === 'Left' || key === 'Right') && cur.closest('[data-row]');
        to = (row && nearest(cur, key, candidates(row), function (el) { return !cutOff(el, cur); })) || next(cur, key, candidates(root));
      }
    } finally { rects = null; }
    return focus(to);
  }

  var handler = { key: function () { return false; } }, lastRepeat = 0;

  window.addEventListener('keydown', function (e) {
    var key = KEYS[e.keyCode];
    if (!key) return;
    // A held key repeats faster than a slow moment of the app can follow. The repeats that queued up meanwhile
    // are dropped, so the focus stops when the finger does instead of running on.
    if (e.repeat && !(document.activeElement && document.activeElement.tagName === 'INPUT') && (performance.now() - e.timeStamp > 150 || e.timeStamp - lastRepeat < 80)) { e.preventDefault(); return; }
    if (e.repeat) lastRepeat = e.timeStamp;
    var el = document.activeElement, typing = el && el.tagName === 'INPUT';
    if (typing) {
      if (key === 'Left' || key === 'Right' || key.length === 1) return; // moves the text cursor; digits are typed
      // OK, Back, up and down end typing: the focus goes back to the field's holder, up/down then move on.
      e.preventDefault();
      e.stopPropagation();
      el.blur();
      focus(el.closest('[tabindex="0"]'));
      if (key !== 'Back') move(key === 'Up' ? 'Up' : 'Down');
      return;
    }
    // The app (player, menus, Back) gets the key first.
    if (handler.key(key, e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (key === 'Enter') {
      // Links, buttons and inputs act on Enter by themselves.
      if (el && el.getAttribute('tabindex') === '0' && !el.matches('a[href], button')) { e.preventDefault(); el.click(); }
      return;
    }
    if (key !== 'Up' && key !== 'Down' && key !== 'Left' && key !== 'Right') return;
    e.preventDefault();
    move(key);
  }, true);

  // The Magic Remote's wheel: a notch is a step up or down, as the arrow keys. The board never scrolls (it slides
  // with the focus), so a plain scroll would do nothing there; on the other pages the focus step scrolls them too.
  var lastWheel = 0;
  window.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (!e.deltaY || e.timeStamp - lastWheel < 120) return; // one step per notch, however many events the notch sends
    lastWheel = e.timeStamp;
    var key = e.deltaY > 0 ? 'Down' : 'Up', el = document.activeElement;
    if (el && el.tagName === 'INPUT') return;
    if (!handler.key(key, e)) move(key);
  }, { passive: false });

  // Keep the focused element on screen: rows slide sideways, the page scrolls to the row.
  document.addEventListener('focusin', function (e) {
    var el = e.target, strip = el.closest('.strip'), chips = el.parentNode;
    if (strip) strip.scrollLeft = Math.max(0, el.offsetLeft - 88);
    // A row of chips moves only as far as it must to show the focused chip whole, with a bit of its neighbour.
    else if (chips && chips.classList && chips.classList.contains('chips')) {
      var left = el.offsetLeft - chips.firstElementChild.offsetLeft, right = left + el.offsetWidth;
      if (left < chips.scrollLeft) chips.scrollLeft = el.previousElementSibling ? left - 64 : 0;
      else if (right > chips.scrollLeft + chips.clientWidth) chips.scrollLeft = right - chips.clientWidth + 64; // the end of the row stops it (or its faded edge)
    }
    remember(el);
    var scroller = el.closest('.scroll');
    if (!scroller) return;
    var section = el.closest('section'), block = section || el;
    // Rectangles are in screen pixels, scroll positions in layout pixels; they differ when the app is scaled (fit).
    var zoom = scroller.getBoundingClientRect().width / scroller.offsetWidth || 1;
    var top = (block.getBoundingClientRect().top - scroller.getBoundingClientRect().top) / zoom;
    // Not into the scroller's bottom padding: a panel that runs to the screen edge keeps the focus inside the safe area.
    var room = scroller.clientHeight - (parseFloat(getComputedStyle(scroller).paddingBottom) || 0) - block.getBoundingClientRect().height / zoom;
    // A row of posters sits at the top of the scroller; anything else only moves when it would be cut off.
    if (section) scroller.scrollTop += top - 8;
    else if (top < 0 || top > room) scroller.scrollTop += top - Math.max(0, room / 2);
  });

  // The app is laid out for 1920x1080 and scales itself to the window it gets: a panel with another resolution,
  // or the simulator, whose window zoom changes when it loses the focus. On a 1920x1080 TV this does nothing.
  function fit() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    document.documentElement.style.transform = scale > 0 && Math.abs(scale - 1) > 0.001 ? 'scale(' + scale + ')' : '';
  }
  ['resize', 'focus', 'blur', 'pageshow'].forEach(function (name) { window.addEventListener(name, fit); });
  document.addEventListener('visibilitychange', fit);
  fit();

  // ---- what this TV is: model, webOS version, and the audio formats it decodes ----

  // Chrome's version tells the webOS version (79 = webOS 6 ... 120 = webOS 25, 132 = webOS 26); 0 when unknown.
  var tv = { chrome: Number((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1]) || 0, model: '', sdk: '', uhd: null, edidType: '' };
  window.webOS.service.request('luna://com.webos.service.tv.systemproperty', { method: 'getSystemInfo', parameters: { keys: ['modelName', 'sdkVersion', 'UHD'] },
    onSuccess: function (r) { tv.model = r.modelName || ''; tv.sdk = r.sdkVersion || ''; tv.uhd = r.UHD === undefined ? null : String(r.UHD) === 'true'; } });
  // Names the audio formats the TV decodes itself, such as "dts" and "truehd" (2025/2026 OLEDs have neither).
  window.webOS.service.request('luna://com.webos.service.config', { method: 'getConfigs', parameters: { configNames: ['tv.model.edidType'] },
    onSuccess: function (r) { tv.edidType = String((r.configs || {})['tv.model.edidType'] || ''); } });

  window.Nav = {
    tv: tv,
    scope: scope,
    /** fn(key, event) -> true when the app handled the key itself. */
    setKeyHandler: function (fn) { handler.key = fn; },
    focus: focus,
    first: first,
    move: move,
    /** The element a row that scrolls sideways last had the focus on, if it is still on screen. */
    recall: recall,
    /** Makes el the element its row gives the focus back to (for a row that was drawn again). */
    remember: remember,
    /** Is el cut off by a scrolling row or pane that cur is not in? */
    cutOff: cutOff,
    /** Opens a web page in the TV's browser; false where that is not possible. */
    openUrl: function (url) {
      if (typeof window.PalmServiceBridge !== 'function' || !/^https?:\/\//i.test(String(url))) return false;
      window.webOS.service.request('luna://com.webos.applicationManager', { method: 'launch', parameters: { id: 'com.webos.app.browser', params: { target: url } } });
      return true;
    },
    /** Leaves the app the way LG asks of TV apps (Back on the start page). */
    exit: function () {
      if (window.webOSSystem && window.webOSSystem.platformBack) window.webOSSystem.platformBack();
      else window.close();
    },
  };
})();
