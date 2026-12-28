// Screensaver: after a set idle time, a slow slideshow of the hero titles. The copy moves with every slide,
// so nothing bright stays on the same pixels of an OLED panel. Any input closes it and goes no further.
(function (root) {
  'use strict';

  var HERO_CACHE_KEY = 'mystremio_hero_titles_v1'; // written by the board hero, same format as the Windows app
  var SLIDE_MS = 8000, FADE_MS = 1800; // the same values are in screensaver.css
  // The copy sits between these heights (% of the screen from the bottom), at least MIN_JUMP away from the last one.
  var LOW = 6, HIGH = 50, MIN_JUMP = 18;
  // Its left edge moves inside the left third: from the safe area (96) to 640.
  var LEFT = 96, SHIFT = 544;

  /** Where the copy of the next slide goes: { bottom: %, left: px }. prev is the last answer (null at the start), rnd a Math.random. */
  function position(prev, rnd) {
    // The heights that are far enough from the last one: a part below it and a part above it.
    var below = prev ? Math.max(0, prev.bottom - MIN_JUMP - LOW) : HIGH - LOW;
    var above = prev ? Math.max(0, HIGH - prev.bottom - MIN_JUMP) : 0;
    var x = rnd() * (below + above);
    return { bottom: Math.round(x < below ? LOW + x : prev.bottom + MIN_JUMP + x - below), left: LEFT + Math.round(rnd() * SHIFT) };
  }

  /** The titles that can be shown (they need a backdrop), from the app's hero items or the Windows cache format. */
  function slides(list) {
    return (Array.isArray(list) ? list : []).filter(function (t) { return t && t.background && typeof t.background === 'string'; }).map(function (t) {
      return {
        name: String(t.name || t.title || ''), background: t.background, logo: typeof t.logo === 'string' ? t.logo : '', description: String(t.description || ''),
        facts: [t.releaseInfo || t.year, t.runtime || t.duration].filter(function (f) { return f && f !== 'Unknown'; }).map(String),
      };
    });
  }

  if (typeof module === 'object' && module.exports) { module.exports = { position: position, slides: slides, LOW: LOW, HIGH: HIGH, MIN_JUMP: MIN_JUMP, LEFT: LEFT, SHIFT: SHIFT }; return; }

  var opts = null, el = null, layers = null, front = 0, list = [], index = 0, last = null, timer = 0;
  var lastInput = Date.now(), focused = null, swallowed = false, swallowClick = false, mouseX = null, mouseY = null;

  function preload(src, done) {
    var img = new Image();
    img.onload = function () { done(true); };
    img.onerror = function () { done(false); };
    img.src = src;
  }
  function add(parent, tag, cls, text) {
    var node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return parent.appendChild(node);
  }

  /** Loads the pictures of the slide at `index`, then shows it. A backdrop that does not load drops its slide. */
  function load() {
    var mine = el, slide = list[index];
    if (!slide) return show(null);
    preload(slide.background, function (ok) {
      if (el !== mine) return; // closed meanwhile
      if (!ok) { list.splice(index, 1); if (index >= list.length) index = 0; return load(); }
      if (!slide.logo) return show(slide);
      preload(slide.logo, function (ok) { if (!ok) slide.logo = ''; if (el === mine) show(slide); });
    });
  }
  /** The hidden layer gets the slide and fades in over the other one. Without a slide: only the app's logo, moving. */
  function show(slide) {
    var old = layers[front], layer = layers[front = 1 - front], copy;
    last = position(last, Math.random);
    layer.className = 'ss-layer top';
    layer.textContent = '';
    if (slide) add(layer, 'img', 'ss-bg').src = slide.background;
    copy = add(layer, 'div', 'ss-copy');
    copy.style.left = last.left + 'px';
    copy.style.bottom = last.bottom + '%';
    if (!slide) add(copy, 'img', 'ss-logo ss-mark').src = 'stremio_symbol.png';
    else {
      if (slide.logo) add(copy, 'img', 'ss-logo').src = slide.logo; else add(copy, 'p', 'ss-name', slide.name);
      add(copy, 'p', 'ss-desc', slide.description);
      var facts = add(copy, 'p', 'ss-facts');
      slide.facts.forEach(function (f) { add(facts, 'span', '', f); });
    }
    old.className = 'ss-layer on out'; // its text goes first, so it never shows through the new picture
    void layer.offsetWidth; // commit the hidden state so the fade runs
    layer.className = 'ss-layer top on';
    timer = setTimeout(function () { index = list.length ? (index + 1) % list.length : 0; load(); }, SLIDE_MS + FADE_MS);
  }

  function start() {
    list = slides(opts.slides());
    if (!list.length) { try { list = slides(JSON.parse(localStorage.getItem(HERO_CACHE_KEY))); } catch (e) { list = []; } }
    focused = document.activeElement;
    el = document.createElement('div');
    el.id = 'screensaver';
    el.innerHTML = '<div class="ss-layer"></div><div class="ss-layer"></div>';
    document.body.appendChild(el);
    layers = el.children;
    front = 0;
    last = null;
    index = Math.floor(Math.random() * list.length);
    load();
  }
  function stop() {
    if (!el) return false;
    clearTimeout(timer);
    document.body.removeChild(el);
    el = null;
    lastInput = Date.now();
    if (focused && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    focused = null;
    return true;
  }

  function kill(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function onInput(e) {
    if (e.type === 'click') {
      if (swallowClick) kill(e);
      swallowClick = false;
      return;
    }
    if (e.type === 'mousemove') {
      // The browser also sends a move when the page changes under a pointer at rest; only a new position is input.
      var moved = mouseX !== null && (e.screenX !== mouseX || e.screenY !== mouseY);
      mouseX = e.screenX;
      mouseY = e.screenY;
      if (!moved) return;
    } else if (el) {
      // The input that wakes the app must not also press what is underneath.
      kill(e);
      swallowClick = e.type === 'mousedown';
      if (e.type === 'keydown') { swallowed = true; setTimeout(function () { swallowed = false; }, 0); }
    } else if (e.type !== 'mousemove') swallowClick = false; // the press that woke the app may never have become a click
    stop();
    lastInput = Date.now();
  }
  function tick() {
    var minutes = Number(opts.minutes());
    // Time in which it may not run (playing video, typing, app in the background) is not idle time.
    if (document.hidden || !opts.canStart()) { stop(); lastInput = Date.now(); return; }
    if (!el && minutes > 0 && Date.now() - lastInput >= minutes * 60000) start();
  }

  root.Screensaver = {
    /** o: { minutes(): number, 0 = off; slides(): hero items; canStart(): false while it must not come up }. */
    init: function (o) {
      opts = o;
      ['keydown', 'mousedown', 'click'].forEach(function (type) { window.addEventListener(type, onInput, { capture: true, passive: false }); });
      ['mousemove', 'wheel'].forEach(function (type) { window.addEventListener(type, onInput, { capture: true, passive: true }); });
      setInterval(tick, 5000);
    },
    active: function () { return !!el; },
    /** For the app's key handler: true = the key closed the screensaver (here or in the listener above) and is used up. */
    key: function () { return stop() || swallowed; },
    stop: stop,
  };
})(typeof self !== 'undefined' ? self : this);
