(function () {
  'use strict';

  const STYLE_ID = 'stremio-custom-player-glass';

  // The design tokens (TOKENS_CSS below) are the one place these values live.
  const PLAYER_GLASS_BG = 'var(--ms-glass)';
  const PLAYER_GLASS_BORDER = 'var(--ms-glass-border)';
  const PLAYER_GLASS_SHADOW = 'var(--ms-glass-shadow)';

  const GLASS_CSS = `
    :root {
      --primary-accent-color: #ffffff !important;
      --primary-foreground-color: #ffffff !important;
      --overlay-color: rgba(255, 255, 255, 0.22) !important;
      --modal-background-color: rgba(70, 70, 70, 0.72) !important;
      --backdrop-filter: blur(20px) saturate(180%) !important;
      --stremio-player-glass-bg: ${PLAYER_GLASS_BG};
      --stremio-player-glass-border: ${PLAYER_GLASS_BORDER};
    }

    html body [class*="player-container"] [class*="control-bar-layer"]::before,
    html body [class*="player-container"] [class*="nav-bar-layer"]::before {
      display: none !important;
    }

    html body [class*="player-container"] [class*="control-bar-container"] {
      overflow: visible !important;
    }

    html body [class*="player-container"] [class*="control-bar-container"] [class*="control-bar-buttons-container"] {
      align-items: center !important;
      display: flex !important;
      flex-direction: row !important;
      gap: 0.25rem !important;
      background: ${PLAYER_GLASS_BG} !important;
      background-color: ${PLAYER_GLASS_BG} !important;
      border-radius: 20px !important;
      box-shadow: ${PLAYER_GLASS_SHADOW} !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border: 1px solid ${PLAYER_GLASS_BORDER} !important;
      margin-bottom: 10px !important;
      min-height: 52px !important;
      padding: 0 0.4rem !important;
      overflow: visible !important;
    }

    html body [class*="player-container"] [class*="control-bar-buttons-container"]:hover,
    html body [class*="player-container"] [class*="control-bar-buttons-container"]:active,
    html body [class*="player-container"] [class*="control-bar-buttons-container"]:focus-within {
      background: ${PLAYER_GLASS_BG} !important;
      background-color: ${PLAYER_GLASS_BG} !important;
    }

    html body [class*="player-container"] [class*="control-bar-buttons-menu-container"],
    html body [class*="player-container"] [class*="control-bar-buttons-menu-container"]:hover,
    html body [class*="player-container"] [class*="control-bar-buttons-menu-container"]:active,
    html body [class*="player-container"] [class*="control-bar-buttons-menu-container"]:focus-within {
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
    }

    html body [class*="player-container"] [class*="control-bar-button-"]:hover:not(.disabled) {
      background: rgba(255, 255, 255, 0.12) !important;
    }

    html body [class*="player-container"] [class*="slider-container"] [class*="track"] {
      background-color: rgba(255, 255, 255, 0.28) !important;
      background-image: none !important;
      opacity: 1 !important;
      border-radius: 999px !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }

    html body [class*="player-container"] [class*="seek-bar-container"] [class*="slider-container"] [class*="track"]:not([class*="track-before"]):not([class*="track-after"]) {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }

    html body [class*="player-container"] [class*="slider-container"] [class*="track-after"],
    html body [class*="player-container"] [class*="slider-container"] [class*="thumb"] {
      background-color: #ffffff !important;
      background-image: none !important;
    }

    html body [class*="player-container"] [class*="slider-container"] [class*="track-before"] {
      background-color: rgba(255, 255, 255, 0.45) !important;
      opacity: 1 !important;
    }

    html body [class*="player-container"] [class*="menu-layer"],
    html body [class*="player-container"] [class*="side-drawer-button-layer"],
    html body [class*="player-container"] [class*="nav-menu-container"],
    html body [class*="player-container"] [class*="menu-container"][class*="menu-direction"] {
      background: var(--stremio-player-glass-bg, ${PLAYER_GLASS_BG}) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border: 1px solid var(--stremio-player-glass-border, ${PLAYER_GLASS_BORDER}) !important;
      box-shadow: ${PLAYER_GLASS_SHADOW} !important;
    }

    html body [class*="player-container"] [class*="menu-layer"],
    html body [class*="player-container"] [class*="side-drawer-button-layer"] {
      border-radius: 20px !important;
    }

    html body [class*="player-container"] [class*="nav-menu-container"] {
      border-radius: 16px !important;
    }

    html.stremio-custom-player-route .context-menu-portal [class*="nav-menu-container"],
    html.stremio-custom-player-route .context-menu-portal [class*="menu-container"][class*="menu-direction"] {
      background: var(--stremio-player-glass-bg, ${PLAYER_GLASS_BG}) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border: 1px solid var(--stremio-player-glass-border, ${PLAYER_GLASS_BORDER}) !important;
      box-shadow: ${PLAYER_GLASS_SHADOW} !important;
    }
  `;

  function isPlayerRoute() {
    return /#\/player/.test(location.hash || '');
  }

  function hasTheme() {
    try {
      const theme = localStorage.getItem('currentTheme') || '';
      if (theme && theme !== 'Default') return true;
    } catch (_) {}
    return Boolean(document.getElementById('stremio-custom-active-theme'));
  }

  function ensurePlayerGlassStyles() {
    if (!isPlayerRoute() || !hasTheme()) {
      document.getElementById(STYLE_ID)?.remove();
      return;
    }
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = GLASS_CSS;
    if (typeof window.__stremioCustomPlayerTransparencyEnsure === 'function') {
      window.__stremioCustomPlayerTransparencyEnsure();
    }
  }

  document.getElementById('mystremio-player-window-chrome')?.remove();

  window.__stremioCustomPlayerGlassEnsure = ensurePlayerGlassStyles;
  window.__stremioCustomPlayerGlassCss = GLASS_CSS;

  if (!window.__stremioCustomPlayerGlassBootstrapped) {
    window.__stremioCustomPlayerGlassBootstrapped = true;
    ensurePlayerGlassStyles();
    document.addEventListener('stremio-custom-route-change', () => {
      ensurePlayerGlassStyles();
      setTimeout(ensurePlayerGlassStyles, 300);
      setTimeout(ensurePlayerGlassStyles, 1500);
    });
    document.addEventListener('stremio-custom-bootstrap-ready', ensurePlayerGlassStyles);
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      if (!isPlayerRoute()) {
        if (ticks > 3) clearInterval(timer);
        return;
      }
      ensurePlayerGlassStyles();
      if (ticks >= 45) clearInterval(timer);
    }, 2000);
  }

  const LEFT_BUTTON_IDS = ['mystremio-brightness-btn', 'stremio-seek-buttons-group'];
  const RIGHT_BUTTON_IDS = [
    'tidb-contribute-btn',
    'mystremio-cast-overlay-btn',
    'mystremio-anime4k-btn',
    'mystremio-sleep-timer-btn',
    'mystremio-pip-btn',
  ];

  const PANEL_STYLE_ID = 'stremio-custom-player-panels';
  const PLUGIN_BUTTONS = [
    '#mystremio-brightness-btn',
    '.stremio-seek-btn',
    ...RIGHT_BUTTON_IDS.map((id) => `#${id}`),
  ].join(', ');

  // One look for every player plugin panel and control-bar button. Needed with and without a theme:
  // the web UI resets every element to 1rem, no outline and overflow hidden.
  // Design tokens for every panel, button and menu, Windows and Android (mobile.css reads them too).
  // The rules behind them: .agents/design-rules.md. Change a value here and it changes everywhere.
  const TOKENS_CSS = `
    :root {
      --ms-glass: rgba(42, 42, 46, 0.88);
      --ms-glass-border: rgba(255, 255, 255, 0.14);
      --ms-glass-shadow: 0 8px 32px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.18);
      --ms-panel-radius: 20px;
      --ms-sheet-bg: rgb(28, 28, 28);
      --ms-sheet-line: rgba(255, 255, 255, 0.12);
      --ms-sheet-radius: 24px;
      --ms-btn: rgba(255, 255, 255, 0.08);
      --ms-btn-border: rgba(255, 255, 255, 0.14);
      --ms-btn-hover: rgba(255, 255, 255, 0.16);
      --ms-btn-primary: rgba(255, 255, 255, 0.18);
      --ms-btn-primary-border: rgba(255, 255, 255, 0.2);
      --ms-btn-active: rgba(255, 255, 255, 0.28);
      --ms-btn-active-border: rgba(255, 255, 255, 0.4);
      --ms-text: #fff;
      --ms-text-2: rgba(255, 255, 255, 0.72);
      --ms-text-btn: rgba(255, 255, 255, 0.88);
      --ms-focus: 2px solid rgba(255, 255, 255, 0.9);
      --ms-ease: cubic-bezier(0.2, 0.7, 0.2, 1);
      --ms-dur-fast: 150ms;
      --ms-dur: 250ms;
    }
  `;

  const PANEL_CSS = TOKENS_CSS + `
    :is(${PLUGIN_BUTTONS}) {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: none !important;
      margin: 0 !important;
      padding: 0 !important;
      pointer-events: auto !important;
    }
    :is(${PLUGIN_BUTTONS}) > svg {
      flex: none !important;
      fill: none !important;
      stroke: currentColor !important;
      pointer-events: none !important;
    }
    :is(${PLUGIN_BUTTONS}):is(.active, .is-armed, [aria-pressed="true"]) {
      background: rgba(255, 255, 255, 0.12) !important;
    }

    .mystremio-player-panel {
      position: fixed;
      z-index: 2147483000;
      width: 24rem;
      max-width: calc(var(--dynamic-viewport-width, 100vw) - 2rem);
      max-height: calc(var(--dynamic-viewport-height, 100vh) - 13rem);
      padding: 1.25rem;
      border-radius: var(--ms-panel-radius);
      border: 1px solid var(--ms-glass-border);
      background: var(--ms-glass);
      box-shadow: var(--ms-glass-shadow);
      color: #fff;
      line-height: 1.4;
      overflow-y: auto;
      display: none;
      pointer-events: auto;
    }
    .mystremio-player-panel.open { display: block; }
    .mystremio-panel-header {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      height: 2rem;
      margin: 0 -0.5rem 0.75rem 0;
    }
    .mystremio-panel-title {
      flex: 1;
      font-size: 1rem;
      font-weight: 600;
    }
    .mystremio-panel-icon-btn {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2rem;
      height: 2rem;
      border-radius: 999px;
      color: rgba(255, 255, 255, 0.72);
      cursor: pointer;
      transition: background-color 150ms ease, color 150ms ease;
    }
    .mystremio-panel-icon-btn:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
    }
    :is(.mystremio-player-panel, .tidb-skip-btn) svg {
      flex: none;
      width: 1.125rem;
      height: 1.125rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
      pointer-events: none;
    }
    .mystremio-panel-label {
      display: block;
      margin: 1rem 0 0.5rem;
      font-size: 0.875rem;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.72);
    }
    .mystremio-panel-header + .mystremio-panel-label, .mystremio-panel-header + div > .mystremio-panel-label, .mystremio-panel-header + [hidden] + .mystremio-panel-label { margin-top: 0; }
    .mystremio-panel-row {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(max-content, 1fr);
      gap: 0.5rem;
    }
    .mystremio-panel-chip {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 2.25rem;
      padding: 0 0.5rem;
      border-radius: 999px;
      border: 1px solid var(--ms-btn-border);
      background: var(--ms-btn);
      color: var(--ms-text-btn);
      font-size: 0.875rem;
      font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 150ms ease, border-color 150ms ease;
    }
    .mystremio-panel-chip:hover { background: var(--ms-btn-hover); }
    .mystremio-panel-chip:is(.is-active, .active) {
      border-color: var(--ms-btn-active-border);
      background: var(--ms-btn-active);
      color: #fff;
    }
    .mystremio-panel-chip:is(.is-active, .active):hover { background: rgba(255, 255, 255, 0.34); }
    .mystremio-panel-chip:disabled {
      opacity: 0.4;
      pointer-events: none;
    }
    .mystremio-panel-chip.is-active:disabled { opacity: 0.8; }
    .mystremio-panel-stepper {
      display: grid;
      grid-template-columns: 2.25rem minmax(0, 1fr) 2.25rem;
      align-items: center;
      gap: 0.5rem;
    }
    .mystremio-panel-primary {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 2.5rem;
      margin-top: 1.25rem;
      border-radius: 999px;
      border: 1px solid var(--ms-btn-primary-border);
      background: var(--ms-btn-primary);
      color: #fff;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 150ms ease;
    }
    .mystremio-panel-primary:hover:not(:disabled) { background: var(--ms-btn-active); }
    .mystremio-panel-primary:disabled {
      opacity: 0.55;
      cursor: default;
    }
    :is(.mystremio-player-panel, .tidb-skip-btn) :is(button, input):focus-visible,
    .tidb-skip-btn:focus-visible {
      outline: var(--ms-focus);
      outline-offset: -2px;
    }

    /* Next episode: same glass and pills as the panels above, also without a theme (no Stremio purple). */
    html body [class*="player-container"] [class*="next-video-popup-container"] {
      border: 1px solid var(--ms-glass-border) !important;
      border-radius: var(--ms-panel-radius) !important;
      background: var(--ms-glass) !important;
      box-shadow: var(--ms-glass-shadow) !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
      overflow: hidden !important;
    }
    html body [class*="next-video-popup-container"] [class*="details-container"] :is([class*="name-"], [class*="name-"] [class*="label-"]) {
      color: var(--ms-text-2) !important;
      font-weight: 500 !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] {
      gap: 0.5rem !important;
      padding: 0 2rem 1.5rem !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="button-container"] {
      height: 2.5rem !important;
      padding: 0 1rem !important;
      gap: 0.5rem !important;
      border: 1px solid var(--ms-btn-border) !important;
      border-radius: 999px !important;
      background: var(--ms-btn) !important;
      outline: none !important;
      opacity: 1 !important;
      transition: background-color 150ms ease !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="play-button"] {
      border-color: var(--ms-btn-primary-border) !important;
      background: var(--ms-btn-primary) !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="button-container"]:is(:hover, :active) {
      background: var(--ms-btn-active) !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="button-container"]:focus-visible {
      outline: var(--ms-focus) !important;
      outline-offset: -2px !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="icon-"] {
      width: 1.125rem !important;
      height: 1.125rem !important;
      color: var(--ms-text) !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="label-"] {
      font-size: 0.875rem !important;
      font-weight: 500 !important;
      color: var(--ms-text-btn) !important;
    }
    html body [class*="next-video-popup-container"] [class*="buttons-container"] [class*="play-button"] [class*="label-"] {
      color: var(--ms-text) !important;
      font-weight: 600 !important;
    }

    /* Stremio's news/promo popup (EventModal, e.g. seasonal addon offers): floating panel glass,
       readable text and our pills. Our white accent made its button white on white. */
    html body [class*="event-modal"] [class*="modal-dialog-container"] {
      border: 1px solid var(--ms-glass-border) !important;
      border-radius: var(--ms-panel-radius) !important;
      background: var(--ms-glass) !important;
      box-shadow: var(--ms-glass-shadow) !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    html body [class*="event-modal"] [class*="title-container"] > [class^="title-"] {
      color: var(--ms-text) !important;
      font-weight: 600 !important;
    }
    html body [class*="event-modal"] [class*="title-container"] > [class^="label-"] {
      color: var(--ms-text-2) !important;
      font-weight: 400 !important;
      opacity: 1 !important;
    }
    html body [class*="event-modal"] [class*="addon-container"] {
      flex-direction: row !important;
      height: 2.25rem !important;
      padding: 0 1rem !important;
      gap: 0.5rem !important;
      border: 1px solid var(--ms-btn-border) !important;
      border-radius: 999px !important;
      background: var(--ms-btn) !important;
      box-shadow: none !important;
    }
    html body [class*="event-modal"] [class*="addon-container"] [class^="icon-"] {
      width: 1.125rem !important;
      height: 1.125rem !important;
      color: var(--ms-text-2) !important;
    }
    html body [class*="event-modal"] [class*="addon-container"] [class^="name-"] {
      font-size: 0.875rem !important;
      font-weight: 500 !important;
      color: var(--ms-text-btn) !important;
      white-space: nowrap !important;
    }
    html body [class*="event-modal"] [class*="action-button"] {
      display: flex !important;
      align-items: center !important;
      height: 2.5rem !important;
      padding: 0 1.25rem !important;
      border: 1px solid var(--ms-btn-primary-border) !important;
      border-radius: 999px !important;
      background: var(--ms-btn-primary) !important;
      outline: none !important;
      transition: background-color 150ms cubic-bezier(0.2, 0.7, 0.2, 1), scale 150ms cubic-bezier(0.2, 0.7, 0.2, 1) !important;
    }
    @media (hover: hover) {
      html body [class*="event-modal"] [class*="action-button"]:hover { background: var(--ms-btn-active) !important; }
    }
    html body [class*="event-modal"] [class*="action-button"]:active {
      background: var(--ms-btn-active) !important;
      scale: 0.97;
    }
    html body [class*="event-modal"] [class*="action-button"]:focus-visible {
      outline: var(--ms-focus) !important;
      outline-offset: -2px !important;
    }
    html body [class*="event-modal"] [class*="button-label"] {
      font-size: 0.875rem !important;
      font-weight: 600 !important;
      color: var(--ms-text) !important;
      white-space: nowrap !important;
    }

    /* Stremio's newer promo prompt (RemoteNotification: card on desktop, bottom sheet on phones).
       Its primary button is the accent colour with white text, so white on white for us.
       Its image fade ended on --modal-background-color, not on our surface: a hard edge. Mask it instead. */
    html body [class*="prompt-"] > [class*="card-"]:has(h2) {
      border: 1px solid var(--ms-glass-border) !important;
      border-radius: var(--ms-panel-radius) !important;
      background: var(--ms-glass) !important;
      box-shadow: var(--ms-glass-shadow) !important;
      overflow: hidden !important;
    }
    html body [class*="media-"]:has(+ [class*="content-"] > h2) [class*="image-"] {
      -webkit-mask-image: linear-gradient(to bottom, #000 55%, rgba(0,0,0,.738) 63.6%, rgba(0,0,0,.541) 70.3%, rgba(0,0,0,.382) 76.2%, rgba(0,0,0,.194) 84.3%, rgba(0,0,0,.075) 91%, rgba(0,0,0,.021) 96%, transparent 100%);
      mask-image: linear-gradient(to bottom, #000 55%, rgba(0,0,0,.738) 63.6%, rgba(0,0,0,.541) 70.3%, rgba(0,0,0,.382) 76.2%, rgba(0,0,0,.194) 84.3%, rgba(0,0,0,.075) 91%, rgba(0,0,0,.021) 96%, transparent 100%);
    }
    html body [class*="media-"]:has(+ [class*="content-"] > h2) [class*="image-"]::after { display: none !important; }
    html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"] {
      border: 1px solid var(--ms-btn-border) !important;
      background: var(--ms-btn) !important;
      color: var(--ms-text-btn) !important;
      filter: none !important;
    }
    html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"][class*="primary-"] {
      border-color: var(--ms-btn-primary-border) !important;
      background: var(--ms-btn-primary) !important;
      color: var(--ms-text) !important;
    }
    @media (hover: hover) {
      html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"]:hover { background: var(--ms-btn-hover) !important; }
      html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"][class*="primary-"]:hover { background: var(--ms-btn-active) !important; }
    }
    html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"]:active { background: var(--ms-btn-active) !important; }
    html body [class*="content-"]:has(> h2) > [class*="actions-"] > [class*="action-"]:focus-visible {
      outline: var(--ms-focus) !important;
      outline-offset: -2px !important;
    }
  `;

  // Never at load: the shell runs this module before <html> exists.
  function ensurePanelStyles() {
    ensureOnLightText();
    if (document.getElementById(PANEL_STYLE_ID)) return;
    const panelStyle = document.createElement('style');
    panelStyle.id = PANEL_STYLE_ID;
    panelStyle.textContent = PANEL_CSS;
    (document.head || document.documentElement).appendChild(panelStyle);
  }

  // Our accent is white, but Stremio fills buttons and badges with the accent (or white) and puts
  // light text on them: white on white. Any element that a stylesheet (Stremio's, a theme's, loaded
  // now or later) gives such a fill is checked where it renders: if its background really is light,
  // it gets dark text. Themes or our own styles that repaint the fill dark keep their text.
  const ON_LIGHT_STYLE_ID = 'mystremio-on-light-text';
  const ON_LIGHT_ATTR = 'data-ms-on-light';
  const LIGHT_FILL = /^(var\(--primary-(accent|foreground)-color\)|white|#fff(fff)?|rgb\(255, 255, 255\))$/i;
  const STATE = /:(hover|focus-visible|focus|active)\b/g;
  const ON_LIGHT_CSS = `
    :where([${ON_LIGHT_ATTR}]), :where([${ON_LIGHT_ATTR}]) * { color: #141414 !important; }
  `;

  function splitSelectors(text) {
    const out = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        out.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    out.push(text.slice(start).trim());
    return out;
  }

  function collectStyleRules(rules, out) {
    for (const rule of rules) {
      if (rule.selectorText && rule.style) out.push(rule);
      else if (rule.cssRules) collectStyleRules(rule.cssRules, out);
    }
  }

  // Selectors of every rule with a light fill, hover/focus states stripped so the element matches at rest.
  let lightFillSelector = '';
  const scannedSheets = new WeakSet();
  function scanLightFills() {
    const found = new Set(lightFillSelector ? splitSelectors(lightFillSelector) : []);
    for (const sheet of document.styleSheets) {
      if (scannedSheets.has(sheet) || sheet.ownerNode?.id === ON_LIGHT_STYLE_ID) continue;
      scannedSheets.add(sheet);
      const rules = [];
      try { collectStyleRules(sheet.cssRules, rules); } catch (_) { continue; /* cross-origin sheet */ }
      for (const rule of rules) {
        const bg = (rule.style.getPropertyValue('background-color') || rule.style.getPropertyValue('background')).trim();
        if (!LIGHT_FILL.test(bg)) continue;
        for (const selector of splitSelectors(rule.selectorText)) {
          if (/::|:(before|after)\b/.test(selector)) continue;
          const base = selector.replace(STATE, '');
          try { document.querySelector(base); found.add(base); } catch (_) { /* selector this engine rejects */ }
        }
      }
    }
    lightFillSelector = [...found].join(',');
  }

  function isLight(color) {
    const m = color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
    if (!m) return false;
    const alpha = m[4] === undefined ? 1 : Number(m[4]);
    return alpha >= 0.6 && 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] >= 180;
  }

  function markOnLight(el) {
    const light = Boolean(el.textContent.trim() || el.querySelector('svg')) && isLight(getComputedStyle(el).backgroundColor);
    if (light !== el.hasAttribute(ON_LIGHT_ATTR)) el.toggleAttribute(ON_LIGHT_ATTR, light);
  }

  function checkOnLight() {
    if (!document.body) return;
    if (!document.getElementById(ON_LIGHT_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = ON_LIGHT_STYLE_ID;
      style.textContent = ON_LIGHT_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    scanLightFills();
    if (!lightFillSelector) return;
    // Batch all style reads before attribute writes to prevent interleaved layout thrashing.
    const matches = Array.from(document.querySelectorAll(lightFillSelector));
    const updates = [];
    for (const el of matches) {
      const light = Boolean(el.textContent.trim() || el.querySelector('svg')) && isLight(getComputedStyle(el).backgroundColor);
      if (light !== el.hasAttribute(ON_LIGHT_ATTR)) updates.push([el, light]);
    }
    const stale = [];
    document.querySelectorAll(`[${ON_LIGHT_ATTR}]`).forEach((el) => {
      if (!el.matches(lightFillSelector)) stale.push(el);
    });
    for (const [el, light] of updates) el.toggleAttribute(ON_LIGHT_ATTR, light);
    for (const el of stale) el.removeAttribute(ON_LIGHT_ATTR);
  }

  let onLightTimer = 0;
  function scheduleOnLight(delay = 250) {
    if (onLightTimer) return;
    onLightTimer = setTimeout(() => { onLightTimer = 0; checkOnLight(); }, delay);
  }

  let onLightWatching = false;
  function ensureOnLightText() {
    scheduleOnLight(0);
    if (onLightWatching || !document.body) return;
    onLightWatching = true;
    new MutationObserver(() => {
      if (isPlayerRoute()) {
        const pc = document.querySelector('[class*="player-container"]');
        if (pc && Array.from(pc.classList).some((c) => c.includes('overlayHidden'))) return;
      }
      scheduleOnLight(250);
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    // Fills that change on hover/focus (e.g. white on hover, transparent on hover): check once the transition is done.
    const recheckTimers = new WeakMap();
    const recheck = (event) => {
      const el = lightFillSelector && event.target instanceof Element ? event.target.closest(lightFillSelector) : null;
      if (!el) return;
      const prev = recheckTimers.get(el);
      if (prev) clearTimeout(prev);
      recheckTimers.set(el, setTimeout(() => {
        recheckTimers.delete(el);
        markOnLight(el);
      }, 250));
    };
    for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) document.addEventListener(type, recheck, true);
  }

  let layingOutPlayerButtons = false;

  function volumeAnchor() {
    const controlBar = document.querySelector(
      '[class*="player-container"] [class*="control-bar-container"]'
    );
    if (!controlBar) return null;
    return (
      controlBar.querySelector('[class*="control-bar-volume"]') ||
      controlBar.querySelector('[class*="volume-change-indicator"]')?.closest('[class*="control-bar"]') ||
      controlBar.querySelector('[class*="volume-slider"]')?.closest('[class*="volume"]') ||
      controlBar.querySelector('[class*="volume-slider"]')?.parentElement ||
      null
    );
  }

  function placeAfter(node, after) {
    if (!node || !after?.parentNode || node === after) return;
    if (node.parentNode === after.parentNode && node.previousElementSibling === after) return;
    after.parentNode.insertBefore(node, after.nextSibling);
  }

  function layoutPlayerButtons() {
    ensurePanelStyles();
    if (layingOutPlayerButtons) return;
    layingOutPlayerButtons = true;
    try {
      const volume = volumeAnchor();
      if (volume?.parentNode) {
        let after = volume;
        for (const id of LEFT_BUTTON_IDS) {
          const node = document.getElementById(id);
          if (!node) continue;
          placeAfter(node, after);
          after = node;
        }
      }

      const container = document.querySelector(
        '[class*="player-container"] [class*="control-bar-buttons-container"]'
      );
      if (!container) return;
      const nodes = RIGHT_BUTTON_IDS.map((id) => document.getElementById(id)).filter(Boolean);
      const menu = container.querySelector('[class*="control-bar-buttons-menu-button"]');
      if (menu && container.contains(menu)) {
        let next = menu;
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
          const node = nodes[i];
          if (node.parentNode === container && node.nextElementSibling === next) {
            next = node;
            continue;
          }
          container.insertBefore(node, next);
          next = node;
        }
      } else {
        let previous = null;
        for (const node of nodes) {
          if (!previous) {
            if (node.parentNode !== container) container.appendChild(node);
            previous = node;
            continue;
          }
          placeAfter(node, previous);
          previous = node;
        }
      }
    } finally {
      layingOutPlayerButtons = false;
    }
  }

  window.__stremioCustomLayoutPlayerButtons = layoutPlayerButtons;
  document.addEventListener('stremio-custom-bootstrap-ready', ensurePanelStyles);
  document.addEventListener('stremio-custom-route-change', ensurePanelStyles);

  console.info('[StremioCustom] Player glass module ready.');
})();
