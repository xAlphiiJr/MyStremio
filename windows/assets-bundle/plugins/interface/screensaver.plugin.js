/**
 * @name Screensaver
 * @description After a set idle time, shows a fullscreen slideshow of the Spotlight titles. Any input closes it.
 * @version 1.2.2
 * @author MyStremio
 * @category interface
 */
/* jshint esversion: 11, browser: true, devel: true */

(function () {
  'use strict';

  if (window.__stremioScreensaverReady) return;
  window.__stremioScreensaverReady = true;

  const PLUGIN_ID = 'screensaver';
  const PLUGIN_REF = 'interface/screensaver.plugin.js';
  const msT = (text, vars) => window.MyStremioI18n.t(text, vars);
  const ROOT_ID = 'mystremio-screensaver';
  const STYLE_ID = 'mystremio-screensaver-styles';
  const HERO_CACHE_KEY = 'mystremio_hero_titles_v1'; // written by the board Spotlight
  const SLIDE_MS = 8000; // same rotation as the Spotlight
  // Copy sits somewhere between these heights (% of the window from the bottom), at least MIN_JUMP away
  // from the last slide, so the logo and text never stay on the same pixels (OLED burn-in).
  const LOW = 6;
  const HIGH = 50;
  const MIN_JUMP = 18;
  const FADE_MS = 1800; // slow cross-fade between titles
  const INPUT_EVENTS = ['click', 'pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
  const SCROLL_EVENTS = ['wheel', 'touchstart'];

  let idleMs = 5 * 60000;
  let idleTimer = null;
  let slideTimer = null;
  let root = null;
  let shownAt = 0;
  let titles = [];
  let swallowClick = false;
  let index = 0;
  let listening = false;

  function api() {
    return window.StremioCustomAPI || window.StremioEnhancedAPI || null;
  }

  function isEnabled() {
    const helpers = window.StremioCustom?.helpers;
    return Boolean(helpers?.isPluginEnabled?.(PLUGIN_REF));
  }

  async function loadIdleTime() {
    try {
      const value = await api()?.getSetting?.(PLUGIN_ID, 'minutes');
      const minutes = Number(value);
      if (Number.isFinite(minutes) && minutes > 0) idleMs = minutes * 60000;
    } catch (_) {}
  }

  function readTitles() {
    try {
      const list = JSON.parse(localStorage.getItem(HERO_CACHE_KEY) || '[]');
      return Array.isArray(list) ? list.filter((t) => t && t.background) : [];
    } catch (_) {
      return [];
    }
  }

  function canStart() {
    if (!isEnabled() || document.hidden) return false;
    return !isPlaying();
  }

  function isPlaying() {
    // MPV renders natively, so the player route asks the playback API instead of <video>.
    if (/^#\/player(\/|$|\?)/.test(location.hash)) {
      return !window.StremioCustomPlayback?.getMpvSnapshot?.()?.paused;
    }
    return Array.from(document.querySelectorAll('video')).some((v) => !v.paused);
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 100000; background: rgb(var(--ms-bg-rgb, 20, 20, 20)); cursor: none; overflow: hidden; color: #fff; }
#${ROOT_ID} { animation: ss-in ${FADE_MS}ms ease both; }
#${ROOT_ID} .ss-slide { position: absolute; inset: 0; transition: opacity ${FADE_MS}ms ease-in-out; }
#${ROOT_ID} .ss-slide.ss-enter { opacity: 0; }
#${ROOT_ID} .ss-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 18%;
  animation: ss-drift ${SLIDE_MS + FADE_MS}ms linear both; }
#${ROOT_ID} .ss-copy { transition: opacity ${FADE_MS / 2}ms ease ${FADE_MS / 2}ms; }
#${ROOT_ID} .ss-enter .ss-copy { opacity: 0; transition: none; }
#${ROOT_ID} .ss-leaving .ss-copy { opacity: 0; transition: opacity ${FADE_MS / 2}ms ease; }
@keyframes ss-in { from { opacity: 0; } }
@keyframes ss-drift { from { transform: scale(1.06); } to { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { #${ROOT_ID} .ss-image { animation: none; } }
#${ROOT_ID} .ss-slide::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(to top, rgb(var(--ms-bg-rgb, 20, 20, 20)) 0%, rgba(var(--ms-bg-rgb, 20, 20, 20), .72) 14%, rgba(var(--ms-bg-rgb, 20, 20, 20), .26) 36%, rgba(var(--ms-bg-rgb, 20, 20, 20), 0) 68%),
              linear-gradient(to right, rgba(0,0,0,.62) 0%, rgba(0,0,0,.36) 22%, rgba(0,0,0,.1) 44%, rgba(0,0,0,0) 60%); }
#${ROOT_ID} .ss-copy { position: absolute; left: 4rem; bottom: 3rem; z-index: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 1rem; max-width: 34rem; }
#${ROOT_ID} .ss-logo { display: block; max-width: min(26rem, 60vw); max-height: min(7.5rem, 22vh); object-fit: contain; object-position: left bottom; filter: drop-shadow(0 2px 14px rgba(0,0,0,.4)); }
#${ROOT_ID} .ss-name { margin: 0; font-size: 2.5rem; font-weight: 500; line-height: 1.1; }
#${ROOT_ID} .ss-description { margin: 0; font-size: 1.125rem; line-height: 1.5; color: rgba(255,255,255,.92); text-shadow: 0 1px 12px rgba(0,0,0,.45);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
#${ROOT_ID} .ss-facts { display: flex; gap: 1.5rem; font-weight: 500; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.78); }
#${ROOT_ID} .ss-facts p { margin: 0; }
`;
    document.head.appendChild(style);
  }

  let lastHeight = null;
  function nextHeight() {
    let height;
    do height = LOW + Math.random() * (HIGH - LOW);
    while (lastHeight !== null && Math.abs(height - lastHeight) < MIN_JUMP);
    lastHeight = height;
    return Math.round(height);
  }

  function renderSlide(slide, title) {
    const details = [title.year];
    if (title.duration && title.duration !== 'Unknown') details.push(title.duration);
    if (title.seasons && title.seasons !== 'Unknown') details.push(title.seasons);
    // Movie or series, as the board hero and the TV app show it.
    if (title.type) details.push(msT(title.type.charAt(0).toUpperCase() + title.type.slice(1)));
    if (title.rating && title.rating !== 'na') details.push(`★ ${title.rating}/10`);

    const image = document.createElement('img');
    image.className = 'ss-image';
    image.src = title.background;
    image.alt = '';

    const overlay = document.createElement('div');
    overlay.className = 'ss-copy';
    overlay.style.bottom = `${nextHeight()}%`;
    if (title.logo) {
      const logo = document.createElement('img');
      logo.className = 'ss-logo';
      logo.src = title.logo;
      logo.alt = title.title || '';
      overlay.appendChild(logo);
    } else {
      const name = document.createElement('p');
      name.className = 'ss-name';
      name.textContent = title.title || '';
      overlay.appendChild(name);
    }
    const plot = document.createElement('p');
    plot.className = 'ss-description';
    plot.textContent = title.description || '';
    const info = document.createElement('div');
    info.className = 'ss-facts';
    details.filter(Boolean).forEach((text) => {
      const p = document.createElement('p');
      p.textContent = String(text);
      info.appendChild(p);
    });
    overlay.append(plot, info);
    slide.replaceChildren(image, overlay);
  }

  // The new slide fades in on top of the old one, then the old one is dropped.
  function nextSlide() {
    if (!root) return;
    if (isPlaying()) return stop(); // playback resumed without input, e.g. a media key or remote
    index = (index + 1) % titles.length;
    new Image().src = titles[(index + 1) % titles.length].background; // preload the one after
    const old = root.lastElementChild;
    old?.classList.add('ss-leaving'); // old text fades out first, so it never shows through the new image
    const slide = document.createElement('div');
    slide.className = 'ss-slide ss-enter';
    renderSlide(slide, titles[index]);
    root.appendChild(slide);
    void slide.offsetWidth; // commit the hidden state so the fade runs
    slide.classList.remove('ss-enter');
    setTimeout(() => { if (old && old !== slide) old.remove(); }, FADE_MS);
  }

  // Open popups and menus would otherwise still be open when the user comes back.
  // Upstream popups close on an outside pointerdown, context menus on resize, action menus on a click on their layer.
  // No Escape: it would also leave fullscreen.
  function closeMenus() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    ['pointerdown', 'mousedown'].forEach((type) => document.body.dispatchEvent(new MouseEvent(type, { bubbles: true })));
    window.dispatchEvent(new Event('resize'));
    document.querySelectorAll('[role="menu"]').forEach((menu) => {
      const layer = menu.parentElement;
      if (layer && layer !== document.body && layer.childElementCount === 1) layer.click();
    });
  }

  // Blocking listeners make every scroll wait for this script, so they are only used while the slideshow shows.
  function listen(passive) {
    INPUT_EVENTS.forEach((type) => {
      if (listening && !SCROLL_EVENTS.includes(type)) return;
      window.removeEventListener(type, onInput, { capture: true });
      window.addEventListener(type, onInput, { capture: true, passive: passive && SCROLL_EVENTS.includes(type) });
    });
    listening = true;
  }

  function start() {
    if (root || !canStart()) return;
    titles = readTitles();
    if (!titles.length) return;
    closeMenus();
    ensureStyles();
    index = Math.floor(Math.random() * titles.length);
    root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-hidden', 'true');
    lastHeight = null;
    const slide = document.createElement('div');
    slide.className = 'ss-slide';
    renderSlide(slide, titles[index]);
    root.appendChild(slide);
    document.body.appendChild(root);
    listen(false);
    shownAt = Date.now();
    if (titles.length > 1) slideTimer = setInterval(nextSlide, SLIDE_MS + FADE_MS);
  }

  function stop() {
    clearInterval(slideTimer);
    slideTimer = null;
    if (!root) return;
    root.remove();
    root = null;
    listen(true);
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(start, idleMs);
  }

  function onInput(event) {
    if (!event.isTrusted) return; // our own closeMenus() events
    if (event.type === 'click') {
      if (swallowClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      swallowClick = false;
      return;
    }
    if (root) {
      // Ignore the synthetic pointermove WebView fires when the overlay appears under the cursor.
      if (event.type === 'pointermove' && Date.now() - shownAt < 1000) return;
      // The input that wakes the app must not also click or type into the page below.
      if (event.type !== 'pointermove') {
        event.preventDefault();
        event.stopImmediatePropagation();
        swallowClick = event.type === 'pointerdown';
      }
      stop();
    }
    resetIdle();
  }

  function init() {
    listen(true);
    window.addEventListener('hashchange', () => { stop(); resetIdle(); });
    api()?.onSettingsSaved?.(PLUGIN_ID, () => loadIdleTime().then(resetIdle));
    loadIdleTime().then(resetIdle);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
