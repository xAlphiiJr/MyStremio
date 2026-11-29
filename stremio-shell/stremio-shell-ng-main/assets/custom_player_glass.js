(function () {
  'use strict';

  const STYLE_ID = 'stremio-custom-player-glass';

  const PLAYER_GLASS_BG = 'rgba(42, 42, 46, 0.88)';
  const PLAYER_GLASS_BORDER = 'rgba(255, 255, 255, 0.14)';
  const PLAYER_GLASS_SHADOW =
    '0 8px 32px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.18)';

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
      if (!isPlayerRoute()) {
        if (ticks > 3) clearInterval(timer);
        return;
      }
      ticks += 1;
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
  const PANEL_CSS = `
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
      border-radius: 20px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(42, 42, 46, 0.88);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.18);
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
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.88);
      font-size: 0.875rem;
      font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 150ms ease, border-color 150ms ease;
    }
    .mystremio-panel-chip:hover { background: rgba(255, 255, 255, 0.16); }
    .mystremio-panel-chip:is(.is-active, .active) {
      border-color: rgba(255, 255, 255, 0.4);
      background: rgba(255, 255, 255, 0.28);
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
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(255, 255, 255, 0.18);
      color: #fff;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 150ms ease;
    }
    .mystremio-panel-primary:hover:not(:disabled) { background: rgba(255, 255, 255, 0.28); }
    .mystremio-panel-primary:disabled {
      opacity: 0.55;
      cursor: default;
    }
    :is(.mystremio-player-panel, .tidb-skip-btn) :is(button, input):focus-visible,
    .tidb-skip-btn:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.9);
      outline-offset: -2px;
    }
  `;

  // Never at load: the shell runs this module before <html> exists.
  function ensurePanelStyles() {
    if (document.getElementById(PANEL_STYLE_ID)) return;
    const panelStyle = document.createElement('style');
    panelStyle.id = PANEL_STYLE_ID;
    panelStyle.textContent = PANEL_CSS;
    (document.head || document.documentElement).appendChild(panelStyle);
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
