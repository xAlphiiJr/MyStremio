/**
 * Arrow-key navigation for every page except the player (there the arrows seek
 * and change the volume). Runs before Stremio's spatial navigation polyfill,
 * which only sees fully visible elements, scrolls targets under the menu bar
 * and gets stuck in rows and lists. Left/Right inside enhanced board rows stays
 * with custom_board_row_nav.js (it also loads more titles).
 */
(function () {
  'use strict';

  if (window.__mystremioKeyboardNav) return;
  window.__mystremioKeyboardNav = true;

  const DIRECTIONS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const FOCUSABLE = 'a[href], button, input, textarea, [tabindex]';
  const NAV = '[class*="horizontal-nav-bar"], [class*="vertical-nav-bar"], #mystremio-page-search';
  /** Buttons that only scroll a row; the arrow keys do that themselves. */
  const MOUSE_ONLY = '[class*="mystremio-board-row-chevron"], .enhanced-scroll-btn';
  /** What a page is about: the first press lands there, not on a filter above it. */
  const MAIN = '[class*="play-button"], [class*="meta-item-link"]';
  /** Open menus and dialogs keep the focus inside. */
  const LAYERS =
    '[data-focus-lock-disabled="false"], [role="menu"], [role="dialog"], [class*="dropdown"][class*=" open"], #stremio-custom-library-folder-menu';
  const CARET_INPUTS = ['text', 'search', 'password', 'url', 'email', 'tel', 'number'];
  const EDGE = 16;

  /** Last focused element per page, so Back continues where the user left. */
  const lastFocus = new Map();
  let keyboardMode = false;
  let wasKeyboardMode = false;
  let pointer = null;
  let hovered = null;

  const isPlayer = () => location.hash.startsWith('#/player');

  const isScroller = (el, axis) => {
    const style = getComputedStyle(el);
    return axis === 'y'
      ? el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(style.overflowY)
      : el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(style.overflowX);
  };

  function pane(el) {
    for (let p = el.parentElement; p; p = p.parentElement) if (isScroller(p, 'y')) return p;
    return null;
  }

  function isShown(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  }

  function isOnTop(el, rect = el.getBoundingClientRect()) {
    const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
    return Boolean(hit) && el.contains(hit);
  }

  function getScope() {
    const open = [...document.querySelectorAll(LAYERS)].filter((el) => isShown(el) && el.querySelector(FOCUSABLE));
    return open.pop() || document.body;
  }

  function getCandidates(scope) {
    return [...scope.querySelectorAll(FOCUSABLE)].filter(
      (el) =>
        // Stremio takes the menu bar and menu entries out of the tab order; arrow keys still need them.
        (el.tabIndex >= 0 || el.closest(NAV) || el.getAttribute('role') === 'menuitem') &&
        !el.disabled &&
        !el.matches(MOUSE_ONLY) &&
        !el.closest('[inert]') &&
        isShown(el)
    );
  }

  /**
   * Can the user get there from `origin`? Targets in the same scroll area may be
   * out of view (they are scrolled in), everything else must be visible now.
   */
  function isReachable(el, origin) {
    const full = el.getBoundingClientRect();
    const seen = { left: full.left, top: full.top, right: full.right, bottom: full.bottom };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
      if (origin && p.contains(origin) && (isScroller(p, 'y') || isScroller(p, 'x'))) return true;
      const clip = p.getBoundingClientRect();
      seen.left = Math.max(seen.left, clip.left);
      seen.top = Math.max(seen.top, clip.top);
      seen.right = Math.min(seen.right, clip.right);
      seen.bottom = Math.min(seen.bottom, clip.bottom);
      if (seen.right - seen.left < full.width / 2 || seen.bottom - seen.top < full.height / 2) return false;
    }
    return isOnTop(el, seen);
  }

  /** Lower is closer; null = not in that direction. */
  function score(from, to, dir, origin, el, originPane) {
    const vertical = dir === 'up' || dir === 'down';
    const forward = dir === 'down' || dir === 'right';
    const [start, end, crossStart, crossEnd] = vertical
      ? ['top', 'bottom', 'left', 'right']
      : ['left', 'right', 'top', 'bottom'];
    const gap = forward ? to[start] - from[end] : from[start] - to[end];
    const size = Math.min(from[end] - from[start], to[end] - to[start]);
    if (gap < -size / 2) return null;

    const offset = Math.max(0, to[crossStart] - from[crossEnd], from[crossStart] - to[crossEnd]);
    const aligned = to[crossStart] < from[crossEnd] && to[crossEnd] > from[crossStart];
    const inNav = Boolean(el.closest(NAV));
    const fromNav = Boolean(origin.closest(NAV));
    const samePane = pane(el) === originPane;

    if (!aligned && inNav && fromNav) return null;
    if (!vertical) {
      // Never jump to another row at the end of a row, only into a neighbouring area. On a page that does not
      // scroll (a title with few episodes) there are no areas to tell apart, so the closest one counts.
      if (inNav !== fromNav || (!aligned && samePane && originPane)) return null;
      const skew = Math.abs(to.top + to.bottom - from.top - from.bottom) / 2;
      return Math.max(0, gap) + (aligned ? skew / 2 : 1000 + offset * 2);
    }
    if (!aligned && !samePane && !inNav && !fromNav && originPane) {
      // Beside the scroll area (a sidebar) is not below or above it.
      const area = originPane.getBoundingClientRect();
      if (forward ? to.top < area.bottom - 1 : to.bottom > area.top + 1) return null;
    }
    // Inside a scroll area its own content comes first, the menu bar last.
    return Math.max(0, gap) + offset / 2 + (samePane || !originPane ? 0 : 10000) + (inNav && !fromNav ? 10000 : 0);
  }

  function findNext(origin, dir) {
    const from = origin.getBoundingClientRect();
    const originPane = pane(origin);
    const ranked = [];
    for (const el of getCandidates(getScope())) {
      if (el === origin || el.contains(origin) || origin.contains(el)) continue;
      const value = score(from, el.getBoundingClientRect(), dir, origin, el, originPane);
      if (value !== null) ranked.push([value, el]);
    }
    ranked.sort((a, b) => a[0] - b[0]);
    return ranked.find(([, el]) => isReachable(el, origin))?.[1] || null;
  }

  /** Where to begin when nothing is focused. */
  function findStart() {
    const visible = getCandidates(getScope()).filter((el) => isReachable(el, null));
    const last = lastFocus.get(location.hash);
    const known = last && getCandidates(getScope()).find((el) => el === last.el || (last.href && el.getAttribute('href') === last.href));
    if (known) return known;
    const content = visible.filter((el) => !el.closest(NAV));
    const position = (el) => {
      const rect = el.getBoundingClientRect();
      return Math.round(rect.top) * 10 + rect.left;
    };
    const sorted = (content.length ? content : visible).sort((a, b) => position(a) - position(b));
    return sorted.find((el) => el.matches(MAIN)) || sorted[0] || null;
  }

  function getOrigin() {
    const active = document.activeElement;
    const scope = getScope();
    if (active && active !== document.body && scope.contains(active) && isShown(active)) return active;
    if (wasKeyboardMode) return null;
    // Continue from the title under the mouse.
    return getCandidates(scope).filter((el) => el.contains(hovered)).pop() || null;
  }

  function reveal(el) {
    // The menu bar lies over the page. Pages kept in the background have one of size 0.
    const bars = el.closest(NAV) ? [] : [...document.querySelectorAll('[class*="horizontal-nav-bar"]')];
    const barBottom = Math.max(0, ...bars.map((bar) => bar.getBoundingClientRect().bottom));
    const row = el.closest('[class*="meta-row-container"]') || el;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (isScroller(p, 'y')) {
        const area = p.getBoundingClientRect();
        const top = Math.max(area.top, barBottom) + EDGE;
        const bottom = Math.min(area.bottom, window.innerHeight) - EDGE;
        const rowRect = row.getBoundingClientRect();
        const rect = p.contains(row) && rowRect.height <= bottom - top ? rowRect : el.getBoundingClientRect();
        const delta = rect.top < top ? rect.top - top : Math.min(Math.max(0, rect.bottom - bottom), rect.top - top);
        if (delta) p.scrollBy({ top: delta, behavior: 'instant' });
      }
      if (isScroller(p, 'x')) {
        const area = p.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        if (rect.width > area.width) continue;
        const delta =
          rect.left < area.left + EDGE ? rect.left - area.left - EDGE : Math.max(0, rect.right - area.right + EDGE);
        if (delta) p.scrollBy({ left: delta, behavior: 'instant' });
      }
    }
  }

  function moveTo(el) {
    el.focus({ preventScroll: true });
    reveal(el);
  }

  /** Scroll when there is only text (or not yet loaded rows) in that direction. */
  function scrollPage(origin, dir) {
    if (dir !== 'up' && dir !== 'down') return false;
    const area = origin ? pane(origin) : null;
    if (!area) return false;
    const before = area.scrollTop;
    area.scrollBy({ top: (dir === 'down' ? 0.6 : -0.6) * area.clientHeight, behavior: 'instant' });
    return Math.abs(area.scrollTop - before) > 1;
  }

  function keepsArrow(el, dir) {
    if (el.isContentEditable) return true;
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    const vertical = dir === 'up' || dir === 'down';
    if (el.type === 'range') return !vertical;
    if (el.tagName === 'INPUT' && (vertical || !CARET_INPUTS.includes(el.type))) return false;
    if (el.selectionStart === null) return !vertical; // number and email fields do not tell the caret position
    if (el.selectionStart !== el.selectionEnd) return true;
    const atEnd = dir === 'right' || dir === 'down';
    return el.selectionStart !== (atEnd ? el.value.length : 0);
  }

  /** Stremio's plain dropdowns have no Escape of their own. */
  function closeDropdown() {
    const label = [...document.querySelectorAll('[aria-haspopup="listbox"][aria-expanded="true"]')].find(isShown);
    if (!label) return false;
    label.click();
    label.focus({ preventScroll: true });
    return true;
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && !event.defaultPrevented && !isPlayer() && closeDropdown()) event.preventDefault();
    const dir = DIRECTIONS[event.key];
    if (!dir || event.defaultPrevented || event.spatialNavigationPrevented || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (isPlayer()) return;

    const origin = getOrigin();
    if (origin && keepsArrow(origin, dir)) {
      event.spatialNavigationPrevented = true;
      return;
    }
    event.preventDefault();

    const target = origin ? findNext(origin, dir) : findStart();
    const leavesPane = target && origin && pane(origin) && pane(target) !== pane(origin);
    if ((!target || (leavesPane && (dir === 'up' || dir === 'down'))) && scrollPage(origin, dir)) return;
    if (target) moveTo(target);
  }

  // Also counts the arrows custom_board_row_nav.js handles.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!DIRECTIONS[event.key] || isPlayer()) return;
      wasKeyboardMode = keyboardMode;
      keyboardMode = true;
      if (wasKeyboardMode) return;
      hovered = [...document.querySelectorAll(':hover')].pop() || null;
      if (hovered) for (const type of ['pointerout', 'mouseout']) sendHover(hovered, type);
    },
    true
  );
  document.addEventListener('keydown', onKeyDown);
  const remember = (el) => lastFocus.set(location.hash, { el, href: el.getAttribute('href') });
  document.addEventListener('focusin', ({ target }) => {
    if (!keyboardMode || target.closest(NAV) || getScope() !== document.body) return;
    remember(target);
  });
  // After a right-click menu the arrows go on from its title.
  document.addEventListener(
    'contextmenu',
    ({ target }) => {
      const el = target.closest('[class*="meta-item-link"]');
      if (el) remember(el);
    },
    true
  );

  // Only one title may be highlighted. While the arrow keys are in use, the one under the resting mouse
  // is not, also when scrolling slides another one there. Real mouse movement ends that.
  function sendHover(target, type, { screenX, screenY, clientX, clientY } = {}) {
    const Type = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    target.dispatchEvent(
      new Type(type, { bubbles: true, pointerType: 'mouse', screenX, screenY, clientX, clientY })
    );
  }
  function onPointer(event) {
    if (!event.isTrusted) return;
    const moved = !pointer || pointer.x !== event.screenX || pointer.y !== event.screenY;
    pointer = { x: event.screenX, y: event.screenY };
    if (!keyboardMode) return;
    if (moved) {
      keyboardMode = false;
      sendHover(event.target, 'pointerover', event);
      sendHover(event.target, 'mouseover', event);
      return;
    }
    event.stopImmediatePropagation();
    // React reads "entered the next one" from the out event, so pass on only the leaving.
    if (event.type.endsWith('out')) sendHover(event.target, event.type, event);
  }
  for (const type of ['pointerover', 'mouseover', 'pointerout', 'mouseout', 'pointermove', 'mousemove']) {
    window.addEventListener(type, onPointer, true);
  }
})();
