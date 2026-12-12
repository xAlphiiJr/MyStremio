// The loading screen of Watch now: the title's backdrop and logo while quick play looks for a stream, and a way out.
(function () {
  'use strict';

  var FADE_MS = 120; // as in loader.css
  var el = null, shown = false, cancel = null, before = null, hideTimer = 0;

  function part(cls) { return el.querySelector('.' + cls); }
  function build() {
    el = document.createElement('div');
    el.id = 'loader';
    el.hidden = true;
    el.innerHTML = '<img class="ld-bg" alt=""><div class="ld-mid"><img class="ld-logo" alt=""><h1 class="ld-name"></h1><p class="ld-status"></p><div class="ld-lines"></div></div><button class="ld-cancel"></button>';
    document.body.insertBefore(el, document.getElementById('toast')); // before the toast, so loader.css can lift the toast over the button
    // The plain name when the title has no logo or it does not load.
    part('ld-logo').onerror = function () { part('ld-logo').hidden = true; part('ld-name').hidden = false; };
    part('ld-bg').onerror = function () { part('ld-bg').hidden = true; };
    part('ld-cancel').addEventListener('click', cancelled);
  }
  function hide() {
    if (!shown) return;
    shown = false;
    cancel = null;
    el.classList.remove('on');
    hideTimer = setTimeout(function () { el.hidden = true; }, FADE_MS);
    // Only when the app has not put the focus somewhere itself meanwhile (a new page, the player).
    if (document.activeElement === part('ld-cancel') && before && before.isConnected) before.focus({ preventScroll: true });
    else if (document.activeElement === part('ld-cancel')) part('ld-cancel').blur();
    before = null;
  }
  function cancelled() {
    var fn = cancel;
    hide();
    if (fn) fn();
  }

  window.Loader = {
    /** title: { name, background, logo }. onCancel runs after Back or OK; the screen is already going away then. */
    show: function (title, onCancel) {
      if (!el) build();
      clearTimeout(hideTimer);
      if (!shown) before = document.activeElement;
      shown = true;
      cancel = onCancel;
      part('ld-name').textContent = title.name || '';
      part('ld-name').hidden = !!title.logo;
      part('ld-logo').hidden = !title.logo;
      part('ld-bg').hidden = !title.background;
      if (title.logo) part('ld-logo').src = title.logo;
      if (title.background) part('ld-bg').src = title.background;
      part('ld-cancel').textContent = msT('Cancel');
      window.Loader.status('', []);
      el.hidden = false;
      void el.offsetWidth; // commit the hidden state so the fade runs
      el.classList.add('on');
      part('ld-cancel').focus({ preventScroll: true });
    },
    /** text: what is happening ("Finding a stream"); lines: optional reasons under it. */
    status: function (text, lines) {
      if (!el) return;
      part('ld-status').textContent = text || '';
      part('ld-lines').textContent = '';
      (lines || []).forEach(function (line) { part('ld-lines').appendChild(document.createElement('p')).textContent = line; });
    },
    hide: hide,
    active: function () { return shown; },
    /** Remote keys while the screen is up: Back and OK cancel, nothing reaches what is underneath. false when it is not up. */
    key: function (name) {
      if (!shown) return false;
      if (name === 'Back' || name === 'Enter') cancelled();
      return true;
    },
  };
})();
