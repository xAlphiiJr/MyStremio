/**
 * @name StreamUI
 * @description Stream-list panels: AfterCredits, WatchHub, ratings, language flags.
 * @version 3.0.1
 * @category interface
 * @author MyStremio
 */
/* global StremioEnhancedAPI */

(function () {
  'use strict';

  if (window.__stremioStreamUiReady) return;
  window.__stremioStreamUiReady = true;

  const STYLE_ID = 'stream-ui-styles-v4';
  const SETTING_RATINGS = 'enable_ratings_aggregator';
  const SETTING_IMDB = 'enable_imdb_ratings';
  const SETTING_WATCHHUB = 'enable_watchhub';
  const SETTING_AFTERCREDITS = 'enable_aftercredits';
  const SETTING_TORRENT = 'enable_torrent_accordions';
  const SETTING_USENET = 'enable_usenet_accordions';
  const SETTING_MERGE_DEBRID = 'enable_merge_debrid_search';
  const PLUGIN_ID = 'stream-ui';
  const msT = (text, vars) => window.MyStremioI18n.t(text, vars);
  function getSetting(key) {
    const a = api();
    return a ? a.getSetting(PLUGIN_ID, key) : Promise.resolve(null);
  }

  const state = {
    ratings: true,
    imdb: true,
    watchhub: true,
    aftercredits: true,
    torrent: true,
    usenet: true,
    mergeDebridSearch: true,
    contentKey: '',
    lastBox: null,
    ready: false,
  };

  // Stremio 5.2 Details streams panel. CSS modules emit "<local>-<hash>": match on the class prefix.
  // Rows carry the Popup label class first, so the stream class follows a space.
  const STREAMS_PANEL = 'section[class^="streams-"]';
  const STREAM_ROW = '[class*=" stream-"]';

  // ── Stream language codes → Twemoji flags ───────────────────────────────────

  const FLAG_CODE_MAP = {
    DE: 'DE', AT: 'AT', CH: 'CH', GB: 'GB', UK: 'GB', EN: 'GB', US: 'US', AU: 'AU',
    CA: 'CA', NZ: 'NZ', IE: 'IE', FR: 'FR', ES: 'ES', MX: 'MX', AR: 'AR', CL: 'CL',
    CO: 'CO', IT: 'IT', PT: 'PT', BR: 'BR', NL: 'NL', BE: 'BE', PL: 'PL', RU: 'RU',
    UA: 'UA', JP: 'JP', JA: 'JP', KR: 'KR', KO: 'KR', CN: 'CN', ZH: 'CN', TW: 'TW',
    HK: 'HK', IN: 'IN', HI: 'IN', TR: 'TR', SE: 'SE', SV: 'SE', NO: 'NO', NB: 'NO',
    DK: 'DK', DA: 'DK', FI: 'FI', CZ: 'CZ', CS: 'CZ', HU: 'HU', RO: 'RO', GR: 'GR',
    EL: 'GR', IL: 'IL', HE: 'IL', SA: 'SA', AE: 'AE', TH: 'TH', VI: 'VN', VN: 'VN',
    ID: 'ID', PH: 'PH', BG: 'BG', HR: 'HR', SK: 'SK', SL: 'SI', SI: 'SI', LT: 'LT',
    LV: 'LV', EE: 'EE',
  };
  const FLAG_CODE_RE = new RegExp(`\\b(${Object.keys(FLAG_CODE_MAP).join('|')})\\b`, 'g');
  const FLAG_META_NEIGHBOR_RE =
    /^(?:\d{3,4}p|UHD|4K|8K|HDR10\+?|HDR|DV|DoVi|HLG|WEB-?DL|WEBRip|WEBrip|WEB|Blu-?Ray|BluRay|BDRip|BRRip|HDTV|REMUX|DVDRip|HDRip|AMZN|NF|DSNP|ATVP|HULU|PCOK|x264|x265|h\.?264|h\.?265|HEVC|AVC|AV1|XviD|AAC|DDP?5\.?1|Atmos|TrueHD|DTS(?:-HD)?|AC3|EAC3|FLAC|Opus|MULTI|DUAL|DUB(?:BED)?|SUB(?:S|BED)?|REPACK|PROPER|INTERNAL|S\d{1,2}E\d{1,3})$/i;
  let flagDecorating = false;

  /**
   * @param {string} countryCode
   * @returns {string}
   */
  function countryToFlag(countryCode) {
    const cc = String(countryCode || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 - 65 + ch.charCodeAt(0)));
  }

  /**
   * @param {string} token
   * @returns {boolean}
   */
  function isFlagMetaNeighbor(token) {
    const raw = String(token || '').trim();
    if (!raw) return false;
    if (FLAG_META_NEIGHBOR_RE.test(raw)) return true;
    if (/^\d+(?:\.\d+)?(?:GB|MB|TB|KB)$/i.test(raw)) return true;
    const upper = raw.toUpperCase();
    return raw === upper && Boolean(FLAG_CODE_MAP[upper]);
  }

  /**
   * Previous whitespace/delimiter-separated token before `offset`.
   * @param {string} full
   * @param {number} offset
   * @returns {string}
   */
  function tokenBefore(full, offset) {
    const slice = full.slice(0, offset).replace(/[\s|\/•·,\[\](){}<>~+\-_.]+$/g, '');
    const parts = slice.split(/[\s|\/•·,\[\](){}<>~+\-_.]+/);
    return parts[parts.length - 1] || '';
  }

  /**
   * Next whitespace/delimiter-separated token after `end`.
   * @param {string} full
   * @param {number} end
   * @returns {string}
   */
  function tokenAfter(full, end) {
    const slice = full.slice(end).replace(/^[\s|\/•·,\[\](){}<>~+\-_.]+/g, '');
    const parts = slice.split(/[\s|\/•·,\[\](){}<>~+\-_.]+/);
    return parts[0] || '';
  }

  /**
   * True when an UPPERCASE ISO2 token is a stream language/country tag, not title text.
   * @param {string} full
   * @param {number} offset
   * @param {string} match
   * @returns {boolean}
   */
  function isLanguageTagContext(full, offset, match) {
    const end = offset + match.length;
    if ((match === 'GB' || match === 'MB' || match === 'TB' || match === 'KB') && offset > 0) {
      const before = full.slice(Math.max(0, offset - 4), offset);
      if (/\d\s*$/.test(before) || /\d$/.test(before)) return false;
    }

    if (full.trim() === match) return true;

    const beforeChar = offset > 0 ? full[offset - 1] : '';
    const afterChar = end < full.length ? full[end] : '';
    if (
      (beforeChar === '(' && afterChar === ')') ||
      (beforeChar === '[' && afterChar === ']') ||
      (beforeChar === '{' && afterChar === '}')
    ) {
      return true;
    }

    if (/[A-Za-z]/.test(beforeChar) || /[A-Za-z]/.test(afterChar)) return false;
    if (beforeChar === '.' && offset >= 2 && /[A-Za-z]/.test(full[offset - 2])) return false;
    if (afterChar === '.' && end + 1 < full.length && /[A-Za-z]/.test(full[end + 1])) {
      const nextTok = tokenAfter(full, end);
      if (!isFlagMetaNeighbor(nextTok)) return false;
    }

    const prevToken = tokenBefore(full, offset);
    const nextToken = tokenAfter(full, end);
    if (isFlagMetaNeighbor(prevToken) || isFlagMetaNeighbor(nextToken)) return true;

    const leftDelim = offset === 0 || /[\s|\/•·,\[({~]/.test(beforeChar);
    const rightDelim = end === full.length || /[\s|\/•·,\])\}~]/.test(afterChar);
    if (leftDelim && rightDelim && !prevToken && !nextToken) return true;
    return false;
  }

  /**
   * Replaces UPPERCASE ISO2 tokens with flag emoji when they look like stream tags.
   * Skips title runs (`NO.TIME.TO.DIE`, `IT Chapter Two`) and size units (`30 GB`).
   * @param {string} text
   * @returns {string}
   */
  function replaceLanguageCodesWithFlags(text) {
    return String(text || '').replace(FLAG_CODE_RE, (match, code, offset, full) => {
      if (!isLanguageTagContext(full, offset, match)) return match;
      const country = FLAG_CODE_MAP[String(code)];
      return country ? countryToFlag(country) || match : match;
    });
  }

  /**
   * @param {Element} root
   */
  function decorateStreamFlagsIn(root) {
    if (!root || root.nodeType !== 1) return;
    root.style.fontFamily = 'inherit, TwemojiFlags, sans-serif';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let node = walker.nextNode();
    while (node) {
      nodes.push(node);
      node = walker.nextNode();
    }
    for (const textNode of nodes) {
      const raw = textNode.nodeValue;
      if (!raw) continue;
      FLAG_CODE_RE.lastIndex = 0;
      if (!FLAG_CODE_RE.test(raw)) continue;
      FLAG_CODE_RE.lastIndex = 0;
      const next = replaceLanguageCodesWithFlags(raw);
      if (next !== raw) textNode.nodeValue = next;
    }
  }

  /**
   * Converts ISO2 codes in stream rows only (never episode plot descriptions).
   */
  function decorateStreamFlags() {
    if (flagDecorating) return;
    flagDecorating = true;
    try {
      const roots = [];
      const box = findStreamsBox();
      if (box) roots.push(box);
      if (!roots.length) return;

      for (const root of roots) {
        root
          .querySelectorAll(`${STREAM_ROW} [class^="description-"], ${STREAM_ROW} [class^="name-"]`)
          .forEach((el) => decorateStreamFlagsIn(el));
      }
    } finally {
      flagDecorating = false;
    }
  }

  function api() {
    return window.StremioEnhancedAPI || null;
  }

  function asToggle(value, fallback) {
    if (value === null || value === undefined) return fallback;
    return value !== false;
  }

  async function loadSettings() {
    const a = api();
    if (!a) return;

    state.ratings = asToggle(await getSetting(SETTING_RATINGS), true);
    state.imdb = asToggle(await getSetting(SETTING_IMDB), true);
    state.watchhub = asToggle(await getSetting(SETTING_WATCHHUB), true);
    state.aftercredits = asToggle(await getSetting(SETTING_AFTERCREDITS), true);
    state.torrent = asToggle(await getSetting(SETTING_TORRENT), true);
    state.usenet = asToggle(await getSetting(SETTING_USENET), true);
    state.mergeDebridSearch = asToggle(await getSetting(SETTING_MERGE_DEBRID), true);
    state.ready = true;
  }

  function getContentKey() {
    return (location.hash || location.pathname || location.href).split('?')[0];
  }

  function streamsLoading() {
    return Boolean(document.querySelector(`${STREAMS_PANEL} [class^="loading-line-"][class*=" active-"]`));
  }

  /**
   * True while StreamUI is allowed to mutate the streams list (detail/meta only).
   * @returns {boolean}
   */
  function canRunStreamUiWork() {
    if (window.stremioCustomSuspendBackground?.()) return false;
    return /#\/detail|#\/meta/.test(location.hash || '');
  }

  /** Bumped on suspend so deferred timers/rAF cannot resurrect work after unload. */
  let runtimeGeneration = 0;

  function esc(t) {
    const d = document.createElement('span');
    d.textContent = t;
    return d.innerHTML;
  }

  function findStreamsBox() {
    return document.querySelector(`${STREAMS_PANEL} [class^="groups-"]`);
  }

  function getStreamText(el) {
    const desc = el.querySelector('[class^="description-"]');
    return desc ? desc.textContent.trim() : el.textContent.trim();
  }

  /** Stream name, or the thumbnail title when the addon shows an image instead. */
  function getStreamLabel(el) {
    const nameEl = el.querySelector('[class^="name-"]');
    if (nameEl) return nameEl.textContent.trim().split('\n')[0].trim();
    return (el.querySelector('[class^="thumbnail-container-"]')?.getAttribute('title') || '').trim();
  }

  function looksLikeStreamLabel(text) {
    if (!text) return false;
    if (/^\[/.test(text)) return true;
    if (/^(?:⚡\s*)?\[(?:RD|AD|PM|DL|TB|FHD|HD|4K|SD)\]/i.test(text)) return true;
    if (/\b(1080p|720p|2160p|4k|WEB[- ]?DL|BluRay|HEVC|x265|x264|S\d+\s*E\d+)\b/i.test(text)) return true;
    if (/👤|💾|⚙️|🧲|✏️/.test(text)) return true;
    return false;
  }

  function parseAddonFromLabel(label) {
    if (!label) return '';
    if (/aio\s*streams?(?:\s*nightly)?/i.test(label)) {
      const m = label.match(/aio\s*streams?(?:\s*nightly)?/i);
      return m ? m[0] : 'AIO Streams Nightly';
    }
    if (/⚡\s*\[TB\]\s*Store/i.test(label) || /store\s*\|\s*tb/i.test(label)) return 'Store | TB';
    if (/⚡\s*\[(?:RD|AD|PM|DL)\]\s*Store/i.test(label) || /store\s*\|\s*rd/i.test(label)) return 'Store | RD';
    return '';
  }

  function getStreamContainer(el) {
    if (!el) return null;
    return el.closest(STREAM_ROW) || el;
  }

  function getRawStreamTitle(el) {
    const node = getStreamContainer(el);
    if (!node) return '';
    return (node.getAttribute('title') || node.title || '').trim();
  }

  /** Stremio sets title={addon.manifest.name} on each stream button — use only that for grouping. */
  function getDirectAddonTitle(el) {
    const title = getRawStreamTitle(el);
    if (!title || looksLikeStreamLabel(title)) return '';
    if (/cast\s*search/i.test(title) || isExcludedAddon(title)) return '';
    return title;
  }

  const WATCHHUB_ADDON_RE = /watch\s*hub|guidebox/i;
  const WATCHHUB_MODE_RE = /\b(sub(?:scription)?|buy|rent|free|abo|kauf(?:en)?|miete(?:n)?|kostenlos)\b/i;
  const WATCHHUB_PROVIDER_RE =
    /\b(netflix|amazon|prime|disney|hbo|max|hulu|apple|itunes|paramount|peacock|sky|youtube|google\s*play|rakuten|microsoft|videoland|viaplay|joyn|crunchyroll|wow)\b/i;
  const EXCLUDE_ADDON_RE = /after\s*credits?|ratings?\s*aggregator|aggregator|imdb\s*ratings?|cast\s*search/i;

  function isExcludedAddon(name) {
    return EXCLUDE_ADDON_RE.test(name || '');
  }

  function isCustomUiChild(el) {
    if (!el || el.nodeType !== 1) return false;
    return el.id === 'sui-watchhub-root' || el.id === 'sui-ratings-bundle' || el.id === 'sui-aftercredits-root';
  }

  function getStreamsBoxTopAnchor(box) {
    if (!box) return null;
    for (const child of box.children) {
      if (child.nodeType !== 1 || isCustomUiChild(child)) continue;
      return child;
    }
    return null;
  }

  function getUiInsertAfterAfterCredits(box) {
    const ac = document.getElementById('sui-aftercredits-root');
    if (ac?.parentElement === box) return ac.nextSibling;
    return getStreamsBoxTopAnchor(box);
  }

  function getUiInsertAfterWatchHub(box) {
    const wh = document.getElementById('sui-watchhub-root');
    if (wh?.parentElement === box) return wh.nextSibling;
    return getUiInsertAfterAfterCredits(box);
  }

  function getUiInsertAfterRatings(box) {
    const ratings = document.getElementById('sui-ratings-bundle');
    if (ratings?.parentElement === box) return ratings.nextSibling;
    return getUiInsertAfterWatchHub(box);
  }

  function getAddonName(el) {
    const raw = getRawStreamTitle(el);
    if (raw && !looksLikeStreamLabel(raw)) return raw;
    const label = getStreamLabel(el);
    const fromLabel = parseAddonFromLabel(label);
    if (fromLabel) return fromLabel;
    return label || 'Unknown';
  }

  function isWatchHubStream(el) {
    const hint = getStreamTransportHint(el);
    if (hint && isSoftDisabledTransport(hint)) return false;
    const name = `${getDirectAddonTitle(el)} ${getAddonName(el)}`.trim();
    if (WATCHHUB_ADDON_RE.test(name)) {
      if (!hint) {
        const api = window.StremioCustomAddonSoftDisable;
        const bases = api?.getDisabledAddonUrls?.() || [];
        if (bases.some((b) => /watch.?hub|guidebox/i.test(String(b || '')))) return false;
      }
      return true;
    }
    const text = getStreamText(el) || '';
    if (!WATCHHUB_MODE_RE.test(text)) return false;
    if (/👤|💾|⚙️|🧲|x26[45]|web[- ]?dl|bluray|torrent/i.test(text)) return false;
    if (WATCHHUB_PROVIDER_RE.test(text)) return true;
    return /\b\d+(?:[.,]\d{1,2})?\s*(€|\$|£)\b/.test(text);
  }

  // ── Addon groups (Stremio 5.2 renders one collapsible section per addon) ────

  const KNOWN_TORRENT_ADDON_RE = /aio\s*streams?(?:\s*nightly)?|store\s*\|?\s*(?:rd|tb)|storerd|storetb|torz|stremthru|torrentio|torrents?\s*db|torrent|comet|mediafusion|debrid|peerflix|sootio|nuvio|knaben|jackett|prowlarr/i;
  const KNOWN_USENET_ADDON_RE =
    /usenet|newznab|nzbhydra|nzbdav|altmount|easynews|nntp|stremio\s*nntp|stremthru\s*newz|nzb\s*addon/i;

  /** Intelligent Debrid Search, Debrid Search, StremThru Store / Store | RD|TB|… */
  function isMergeDebridSearchAddon(name) {
    const n = String(name || '').trim().replace(/\s+/g, ' ');
    return (
      /^(?:intelligent\s+)?debrid\s+search$/i.test(n) ||
      /^stremthru\s*store$/i.test(n) ||
      /^store\s*\|?\s*(?:rd|tb|ad|pm|dl)\b/i.test(n) ||
      /^storerd$|^storetb$/i.test(n)
    );
  }

  /**
   * Grouping off: that kind of addon shows its streams without a folder.
   * Merge: the Debrid Search addons sit under the first one's folder, which counts them all.
   * Only classes, data attributes and flex order are set; React keeps owning the nodes.
   */
  function applyAddonGroups(box) {
    const sections = Array.from(box.children).filter((el) => el.tagName === 'SECTION');
    const ds = state.mergeDebridSearch
      ? sections.filter((el) => isMergeDebridSearchAddon(el.getAttribute('aria-label')))
      : [];
    const head = ds.length > 1 ? ds[0] : null;
    let total = 0;
    if (head) {
      for (const el of ds) total += parseInt(el.querySelector('[class^="group-count-"]')?.textContent, 10) || 0;
    }
    sections.forEach((el, i) => {
      const name = el.getAttribute('aria-label') || '';
      const usenet = KNOWN_USENET_ADDON_RE.test(name);
      const flat = usenet ? !state.usenet : !state.torrent && (KNOWN_TORRENT_ADDON_RE.test(name) || isMergeDebridSearchAddon(name));
      const tail = Boolean(head) && el !== head && ds.includes(el);
      el.classList.toggle('sui-flat', flat || tail);
      el.classList.toggle('sui-ds-head', el === head);
      el.classList.toggle('sui-ds-tail', tail);
      const order = String(tail ? sections.indexOf(head) : i);
      if (el.style.order !== order) el.style.order = order;
      const nameEl = el.querySelector('[class^="group-name-"]');
      const countEl = el.querySelector('[class^="group-count-"]');
      if (el === head) {
        nameEl?.setAttribute('data-sui-text', 'Debrid Search');
        countEl?.setAttribute('data-sui-text', String(total));
      } else {
        nameEl?.removeAttribute('data-sui-text');
        countEl?.removeAttribute('data-sui-text');
      }
    });
  }

  function getTopLevelStreamLinks(box) {
    return box ? Array.from(box.querySelectorAll(STREAM_ROW)) : [];
  }

  function getStreamLinks(box) {
    return getTopLevelStreamLinks(box);
  }

  function injectCSS() {
    let s = document.getElementById(STYLE_ID);
    if (!s) {
      s = document.createElement('style');
      s.id = STYLE_ID;
      document.head.appendChild(s);
    }
    s.textContent = `
/* Regional-indicator emoji need TwemojiFlags — Liquid Glass * { Inter !important } overrides inline styles */
${STREAM_ROW} [class^="description-"],
${STREAM_ROW} [class^="name-"]{
  font-family:"PlusJakartaSans","Arial","Helvetica","TwemojiFlags",sans-serif!important
}

.sui-hidden-stream{
  display:none!important;visibility:hidden!important;height:0!important;
  min-height:0!important;margin:0!important;padding:0!important;
  overflow:hidden!important;pointer-events:none!important;border:none!important
}

/* Hide raw native stream rows until StreamUI has built once (or pending timeout). */
html.sui-pending ${STREAMS_PANEL} [class^="groups-"] > section{
  visibility:hidden!important;height:0!important;min-height:0!important;
  margin:0!important;padding:0!important;overflow:hidden!important;
  border:none!important;pointer-events:none!important
}

/* Grouping off / merged Debrid Search: no folder of its own, streams always shown. */
${STREAMS_PANEL} [class^="groups-"] > section.sui-flat > [class^="group-label-"]{display:none!important}
${STREAMS_PANEL} [class^="groups-"] > section.sui-flat > ${STREAM_ROW}:not(.sui-hidden-stream){display:grid!important}
${STREAMS_PANEL} [class^="groups-"]:has(> .sui-ds-head:not([class*=" open-"])) > .sui-ds-tail{display:none!important}
${STREAMS_PANEL} [class^="groups-"] > .sui-ds-tail{margin-top:-0.875rem}
${STREAMS_PANEL} [class^="groups-"] [data-sui-text]{font-size:0!important}
${STREAMS_PANEL} [class^="groups-"] [data-sui-text]::after{content:attr(data-sui-text);font-size:0.8125rem}
${STREAMS_PANEL} [class^="groups-"] [class^="group-count-"][data-sui-text]::after{font-size:0.75rem}

/* An addon group whose rows are all panels/hidden collapses with its label. */
${STREAMS_PANEL} [class^="groups-"] > section:not(:has(${STREAM_ROW}:not(.sui-hidden-stream))){display:none!important}

#sui-ratings-bundle,#sui-watchhub-root,#sui-aftercredits-root{
  margin:8px 10px 12px 6px;animation:suiIn .35s ease-out
}
.sui-ratings-bundle-row{display:flex;flex-direction:row;align-items:flex-start;gap:10px;width:100%}
.sui-ratings-bundle-row.has-both{align-items:stretch}
.sui-ratings-bundle-row.has-both .sui-ratings-panel.sui-ratings-main{flex:2 1 0;max-width:66.666%;min-width:0}
.sui-ratings-bundle-row.has-both .sui-ratings-panel.sui-ratings-side{flex:1 1 0;max-width:33.333%;min-width:0;width:auto;align-self:stretch}
.sui-ratings-bundle-row.has-both .sui-ratings-main .sui-ratings-row{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px;overflow:visible
}
.sui-ratings-bundle-row.has-both .sui-ratings-side .sui-ratings-row{margin-top:8px;justify-content:center}
.sui-ratings-bundle-row.has-both .sui-panel-hdr{
  display:flex;align-items:center;gap:8px;min-height:42px;
  padding:4px 4px 8px;margin-bottom:0;box-sizing:border-box;
  border-bottom:1px solid rgba(255,255,255,.06);overflow:visible
}
.sui-ratings-bundle-row.has-both .sui-panel-hdr > div{
  flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;overflow:visible
}
.sui-ratings-bundle-row.has-both .sui-panel-title{font-size:12px;line-height:1.2}
.sui-ratings-bundle-row.has-both .sui-panel-title-stacked{line-height:1.1;gap:0}
.sui-ratings-bundle-row.has-both .sui-panel-title-stacked span{font-size:12px;line-height:1.15}
.sui-ratings-bundle-row.has-both .sui-rc-card{
  width:100%;min-width:0;min-height:64px;padding:8px;border-radius:12px;box-sizing:border-box;overflow:visible
}
.sui-ratings-bundle-row.has-both .sui-rc-top{
  min-height:24px;margin-bottom:4px;gap:4px;align-items:center;overflow:visible
}
.sui-ratings-bundle-row.has-both .sui-rc-icon{
  width:16px;height:16px;flex:none;display:inline-flex;align-items:center;justify-content:center;overflow:visible;line-height:0
}
.sui-ratings-bundle-row.has-both .sui-rc-icon svg{width:16px;height:16px;display:block;overflow:visible}
.sui-ratings-bundle-row.has-both .sui-rc-value{font-size:1rem;line-height:1}
.sui-ratings-bundle-row.has-both .sui-rc-label{
  font-size:.7rem;line-height:1.2;max-width:100%;white-space:normal;
  overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;text-align:center
}
.sui-ratings-bundle-row.has-both .sui-rc-age-box{font-size:.95rem;padding:4px 8px;min-width:36px}
.sui-ratings-panel{
  min-width:0;padding:12px;border-radius:16px;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.07)
}
.sui-ratings-panel.sui-ratings-main{flex:1 1 auto;max-width:100%;min-width:0}
.sui-ratings-panel.sui-ratings-side{flex:0 0 auto;width:max-content;max-width:36%;min-width:0;align-self:flex-start}
.sui-ratings-bundle-row .sui-ratings-panel:only-child{flex:1 1 100%!important;max-width:100%!important}
#sui-watchhub-root{
  padding:12px;border-radius:16px;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.07)
}
#sui-watchhub-root .sui-watchhub-header{
  display:flex;align-items:center;gap:10px;user-select:none;
  padding:0 4px 12px;margin-bottom:4px;
  border-bottom:1px solid rgba(255,255,255,.06);
  cursor:default;
}
#sui-watchhub-root .sui-watchhub-meta{flex:1;min-width:0}
#sui-watchhub-root .sui-watchhub-body{display:block;margin-top:2px}
#sui-aftercredits-root{
  padding:12px;border-radius:16px;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.07)
}
.sui-ac-list{display:flex;flex-direction:column;gap:6px}
.sui-ac-message{
  padding:10px 12px;border-radius:12px;font-size:12px;font-weight:500;line-height:1.45;
  background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.05);color:rgba(255,255,255,.72)
}
.sui-ac-message.no-stinger{color:rgba(255,255,255,.42)}
.sui-ac-message.has-stinger{
  color:#86efac;background:rgba(74,222,128,.08);border-color:rgba(74,222,128,.15)
}
@keyframes suiIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}

.sui-panel-hdr{display:flex;align-items:center;gap:8px;padding:0 4px 12px;margin-bottom:4px;border-bottom:1px solid rgba(255,255,255,.06)}
.sui-panel-title{font-size:12px;font-weight:600;color:rgba(255,255,255,.88);line-height:1.2}
.sui-panel-title-stacked{display:flex;flex-direction:column;gap:1px;line-height:1.1}
.sui-panel-title-stacked span{font-size:11px;font-weight:600;color:rgba(255,255,255,.88)}
.sui-panel-sub{font-size:11px;color:rgba(255,255,255,.55);margin-top:2px}

.sui-ratings-row{display:flex;flex-wrap:wrap;gap:10px}
.sui-rc-card{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:78px;padding:12px 16px;border-radius:12px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.09);box-shadow:inset 0 1px 0 rgba(255,255,255,.07)}
.sui-rc-card.sui-rc-card-clickable{cursor:pointer;transition:background .18s,border-color .18s,transform .18s}
.sui-rc-card.sui-rc-card-clickable:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16);transform:translateY(-1px)}
.sui-rc-top{display:flex;align-items:center;justify-content:center;gap:8px;min-height:28px;margin-bottom:8px}
.sui-rc-icon{width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center}
.sui-rc-icon svg{width:18px;height:18px;display:block}
.sui-rc-value{font-size:1.2rem;font-weight:600;color:#fff;line-height:1;font-variant-numeric:tabular-nums}
.sui-rc-label{font-size:.7rem;font-weight:500;color:rgba(255,255,255,.55);text-align:center;white-space:nowrap}
.sui-rc-age-box{min-width:38px;padding:6px 8px;border-radius:8px;background:#f5c518;color:#111;font-size:1.05rem;font-weight:600;line-height:1;text-align:center}
.sui-rc-votes{font-size:.7rem;color:rgba(255,255,255,.55);margin-top:4px;text-align:center;white-space:nowrap}

.sui-wh-list{
  display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;
}
.sui-wh-row{
  display:flex;flex-direction:column;align-items:center;
  gap:4px;
  width:calc(25% - 6px);min-width:72px;max-width:110px;flex:1 1 72px;
  padding:8px;border-radius:12px;cursor:pointer;box-sizing:border-box;
  background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.08);
  transition:background .18s,border-color .18s,transform .18s;
}
.sui-wh-row:hover{
  background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16);
  transform:translateY(-1px);
}
.sui-wh-logo-wrap{
  flex:none;width:32px;height:32px;border-radius:10px;
  display:flex;align-items:center;justify-content:center;
  background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);overflow:hidden;
}
.sui-wh-logo{width:18px;height:18px;object-fit:contain;display:block}
.sui-wh-logo-fb{font-size:12px;font-weight:600;color:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center}
.sui-wh-name{
  width:100%;min-height:2.2em;font-size:11px;font-weight:500;color:rgba(255,255,255,.9);
  text-align:center;line-height:1.15;
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;
}
.sui-wh-badge{
  margin-top:auto;
  padding:1px 6px;border-radius:5px;font-size:11px;font-weight:500;
  line-height:1.15;box-sizing:border-box;
}
.sui-wh-sub{color:rgba(255,255,255,.72);background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1)}
.sui-wh-buy{color:#fdba74;background:rgba(251,146,60,.14);border:1px solid rgba(251,146,60,.22)}
.sui-wh-rent{color:#fde047;background:rgba(250,204,21,.12);border:1px solid rgba(250,204,21,.22)}
.sui-wh-free{color:#86efac;background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.22)}
@media (max-width:520px){
  .sui-wh-row{width:calc(33.333% - 6px);min-width:64px}
}
`;
  }

  // ── Ratings panel factory ───────────────────────────────────────────────────

  const RATING_ICONS = {
    imdb: `<svg viewBox="0 0 24 24"><path fill="#f5c518" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`,
    tmdb: `<svg viewBox="0 0 24 24"><path fill="#b19cd9" d="M6 4h3.2l1.4 7.2L12.2 4H15l-2.2 11.2L17 20h-3.1l-1.5-7.4L10.8 20H7.6L6 4zm8.5 0H20v16h-2.8V4h-2.7z"/></svg>`,
    rt: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#fa320a"/><ellipse cx="12" cy="13" rx="5" ry="4" fill="#7cb342" opacity=".85"/></svg>`,
    metacritic: `<svg viewBox="0 0 24 24"><path fill="#4a9eff" d="M12 2 3 7v10l9 5 9-5V7l-9-5zm0 2.3 6.2 3.4v6.6L12 18.7 5.8 14.3V7.7L12 4.3z"/><text x="12" y="15.5" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">M</text></svg>`,
    mcusers: `<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.2" fill="#b19cd9"/><circle cx="16.5" cy="10" r="2.6" fill="#b19cd9" opacity=".75"/><path fill="#b19cd9" d="M3.5 19c0-3 2.8-5 5.5-5s5.5 2 5.5 5v1H3.5v-1zm9 1v-1c0-2.2 1.6-4 3.8-4.7.6 1.5.9 3.1.9 4.7h-4.7z"/></svg>`,
    episode: `<svg viewBox="0 0 24 24"><path fill="#f5c518" d="M8 5v14l11-7z"/></svg>`,
    series: `<svg viewBox="0 0 24 24"><path fill="#93c5fd" d="M4 6h16v2H4V6zm0 5h16v2H4v-2zm0 5h10v2H4v-2z"/></svg>`,
  };

  /**
   * @returns {string|null}
   */
  /**
   * Prefers the detail metaId segment from the hash.
   * @returns {string|null}
   */
  function extractImdbIdFromPage() {
    const hash = String(location.hash || location.href || '');
    const meta = hash.match(/#\/(?:detail|metadetails|meta)\/[^/]+\/(tt\d{7,8})/i);
    if (meta) return meta[1].toLowerCase();
    const match = hash.match(/tt\d{7,8}/i);
    return match ? match[0].toLowerCase() : null;
  }

  /**
   * Cleans a meta title for external search URLs.
   * @param {string} raw
   * @returns {string}
   */
  function cleanMetaTitle(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/\(\d{4}\)\s*$/, '')
      .replace(/\bS\d+\s*E\d+\b.*$/i, '')
      .replace(/\bSeason\s+\d+.*$/i, '')
      .trim();
  }

  /**
   * @returns {string}
   */
  function extractMetaTitleFromPage() {
    // 5.2 Hero logo carries the title; without artwork it renders the name as text.
    const logo = document.querySelector('[class^="hero-"] > [class^="hero-"] > [class^="logo-"]');
    const text = String(logo?.getAttribute('title') || logo?.textContent || '').trim();
    if (text && !/stremio|anonymous|placeholder/i.test(text)) return cleanMetaTitle(text);
    return '';
  }

  /**
   * @returns {Promise<string|null>}
   */
  async function getTmdbApiKeyForRatings() {
    const client = window.StremioCustomAPI || window.StremioEnhancedAPI;
    if (!client) return null;
    try {
      if (client.getApiKey) {
        const shared = await client.getApiKey('tmdb');
        if (shared && String(shared).trim()) return String(shared).trim();
      }
      // Fallback for older shells: any plugin that declares TMDB resolves from the vault.
      if (client.getSetting) {
        for (const base of ['data-enrichment', 'cast-overlay', 'meta-hover-panel', 'tidb']) {
          const key = await client.getSetting(base, 'tmdbApiKey');
          if (key && String(key).trim()) return String(key).trim();
        }
      }
    } catch (_) {}
    return null;
  }

  /**
   * Loads TMDB find-by-IMDb payload (cached per page open).
   * @param {string} imdbId
   * @returns {Promise<object|null>}
   */
  async function fetchTmdbFindByImdb(imdbId) {
    if (!imdbId) return null;
    if (window.__suiTmdbFindCache?.imdbId === imdbId) {
      return window.__suiTmdbFindCache.data || null;
    }
    const apiKey = await getTmdbApiKeyForRatings();
    if (!apiKey) return null;
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`
      );
      if (!response.ok) return null;
      const data = await response.json();
      window.__suiTmdbFindCache = { imdbId, data };
      return data;
    } catch (_) {
      return null;
    }
  }

  /**
   * Resolves a display title from TMDB when the meta page DOM title is missing.
   * @param {string|null} imdbId
   * @returns {Promise<string>}
   */
  async function resolveTitleFromTmdb(imdbId) {
    const data = await fetchTmdbFindByImdb(imdbId);
    if (!data) return '';
    const tv = data.tv_results?.[0];
    const movie = data.movie_results?.[0];
    return cleanMetaTitle(tv?.name || movie?.title || tv?.original_name || movie?.original_title || '');
  }

  /**
   * Resolves the Rotten Tomatoes title page via Wikidata (IMDb → RT id / P1258).
   * @param {string|null} imdbId
   * @returns {Promise<string|null>}
   */
  async function resolveRtUrlFromWikidata(imdbId) {
    if (!imdbId || !/^tt\d+$/i.test(imdbId)) return null;
    if (!window.__suiRtUrlCache) window.__suiRtUrlCache = {};
    if (Object.prototype.hasOwnProperty.call(window.__suiRtUrlCache, imdbId)) {
      return window.__suiRtUrlCache[imdbId];
    }

    const query =
      `SELECT ?rt WHERE { ?item wdt:P345 "${imdbId}". OPTIONAL { ?item wdt:P1258 ?rt. } } LIMIT 1`;
    const endpoint =
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;
    try {
      const response = await fetch(endpoint, {
        headers: { Accept: 'application/sparql-results+json' },
      });
      if (!response.ok) {
        window.__suiRtUrlCache[imdbId] = null;
        return null;
      }
      const data = await response.json();
      const raw = String(data?.results?.bindings?.[0]?.rt?.value || '').trim();
      if (!raw) {
        window.__suiRtUrlCache[imdbId] = null;
        return null;
      }
      const url = /^https?:\/\//i.test(raw)
        ? raw
        : `https://www.rottentomatoes.com/${raw.replace(/^\//, '')}`;
      window.__suiRtUrlCache[imdbId] = url;
      return url;
    } catch (_) {
      window.__suiRtUrlCache[imdbId] = null;
      return null;
    }
  }

  /**
   * Resolves a TMDB title page via find-by-IMDb (search by tt-id is unreliable).
   * @param {string|null} imdbId
   * @param {string} title
   * @returns {Promise<string|null>}
   */
  async function resolveTmdbTitleUrl(imdbId, title) {
    const data = await fetchTmdbFindByImdb(imdbId);
    if (data?.tv_results?.[0]?.id) {
      return `https://www.themoviedb.org/tv/${data.tv_results[0].id}`;
    }
    if (data?.movie_results?.[0]?.id) {
      return `https://www.themoviedb.org/movie/${data.movie_results[0].id}`;
    }
    if (title) return `https://www.themoviedb.org/search?query=${encodeURIComponent(title)}`;
    return null;
  }

  /**
   * Builds a deep-link URL for a rating source website (sync sources only).
   * @param {string} ratingKey
   * @param {{ imdbId: string|null, title: string }} ctx
   * @returns {string|null}
   */
  function buildRatingSourceUrl(ratingKey, ctx) {
    const imdbId = ctx.imdbId;
    const title = ctx.title;
    switch (ratingKey) {
      case 'imdb':
      case 'episode':
      case 'series':
        return imdbId ? `https://www.imdb.com/title/${imdbId}/` : null;
      case 'rt':
        // Search fallback only — prefer resolveRtUrlFromWikidata in openRatingSource.
        return title ? `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}` : null;
      case 'metacritic':
      case 'mcusers':
        return title ? `https://www.metacritic.com/search/${encodeURIComponent(title)}/` : null;
      case 'fsk':
        return title
          ? `https://www.google.com/search?q=${encodeURIComponent(`${title} FSK`)}`
          : null;
      case 'mpaa':
        return imdbId ? `https://www.imdb.com/title/${imdbId}/parentalguide` : null;
      default:
        return null;
    }
  }

  /**
   * Opens an external URL via the shell API when available.
   * @param {string} url
   * @returns {boolean}
   */
  function openExternalUrl(url) {
    if (!url) return false;
    const client = window.StremioCustomAPI || window.StremioEnhancedAPI;
    if (client?.openExternalUrl) {
      Promise.resolve(client.openExternalUrl(url)).catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer');
      });
      return true;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }

  /**
   * Resolves and opens the correct website for a rating card.
   * @param {string} ratingKey
   * @param {{ imdbId: string|null, title: string }} ctx
   * @returns {Promise<boolean>}
   */
  async function openRatingSource(ratingKey, ctx) {
    let title = ctx.title;
    if (!title && ctx.imdbId && (ratingKey === 'rt' || ratingKey === 'metacritic' || ratingKey === 'mcusers' || ratingKey === 'fsk')) {
      title = await resolveTitleFromTmdb(ctx.imdbId);
    }
    const resolvedCtx = { imdbId: ctx.imdbId, title };

    if (ratingKey === 'tmdb') {
      const url = await resolveTmdbTitleUrl(resolvedCtx.imdbId, resolvedCtx.title);
      return url ? openExternalUrl(url) : false;
    }
    if (ratingKey === 'rt') {
      const rtUrl = await resolveRtUrlFromWikidata(resolvedCtx.imdbId);
      if (rtUrl) return openExternalUrl(rtUrl);
    }
    const url = buildRatingSourceUrl(ratingKey, resolvedCtx);
    return url ? openExternalUrl(url) : false;
  }

  /**
   * Builds a rating card. When `sourceKey` is set, the card is clickable.
   * Aggregator cards also carry `data-sui-rating-key` for per-source websites.
   * @param {{ kind?: string, key?: string, value: string, label: string, votes?: string }} r
   * @param {string|null} [sourceKey]
   * @returns {string}
   */
  function ratingCard(r, sourceKey) {
    const clickable = sourceKey ? ' sui-rc-card-clickable' : '';
    const dataAttr = [
      sourceKey ? `data-sui-stream-src="${esc(sourceKey)}"` : '',
      r.key ? `data-sui-rating-key="${esc(r.key)}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const attrs = dataAttr ? ` ${dataAttr}` : '';
    if (r.kind === 'age') {
      return `<div class="sui-rc-card${clickable}"${attrs} role="${sourceKey ? 'button' : 'group'}" tabindex="${sourceKey ? '0' : '-1'}"><div class="sui-rc-top"><span class="sui-rc-age-box">${esc(r.value)}</span></div><div class="sui-rc-label">${esc(r.label)}</div></div>`;
    }
    const votes = r.votes ? `<div class="sui-rc-votes">${esc(r.votes)}</div>` : '';
    return `<div class="sui-rc-card${clickable}"${attrs} role="${sourceKey ? 'button' : 'group'}" tabindex="${sourceKey ? '0' : '-1'}"><div class="sui-rc-top"><span class="sui-rc-icon">${RATING_ICONS[r.key] || RATING_ICONS.imdb}</span><span class="sui-rc-value">${esc(r.value)}</span></div><div class="sui-rc-label">${esc(r.label)}</div>${votes}</div>`;
  }

  /**
   * Activates the original stream link/button that backs a rating card.
   * @param {Element|null|undefined} streamEl
   */
  function activateSourceStream(streamEl) {
    if (!streamEl) return;
    const target =
      streamEl.matches?.('a,button,[role="button"]')
        ? streamEl
        : streamEl.querySelector?.('a,button,[role="button"]') || streamEl;
    try {
      target.click();
    } catch (_) {
      target.dispatchEvent?.(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
  }

  /**
   * Wires rating cards to per-source websites. Aggregator cards never fall back to
   * the hidden stream click (that URL is often a wrong external deep-link).
   * @param {Element} root
   * @param {Element[]} aggStreams
   * @param {Element[]} imdbStreams
   */
  function bindRatingCardClicks(root, aggStreams, imdbStreams) {
    const sourceMap = {
      agg: aggStreams[0] || null,
      imdb: imdbStreams[0] || null,
    };
    const ctx = {
      imdbId: extractImdbIdFromPage(),
      title: extractMetaTitleFromPage(),
    };
    root.querySelectorAll('[data-sui-stream-src]').forEach((card) => {
      if (card.dataset.suiClickBound === '1') return;
      card.dataset.suiClickBound = '1';
      const activate = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const streamSrc = card.getAttribute('data-sui-stream-src');
        const ratingKey = card.getAttribute('data-sui-rating-key') || '';
        if (ratingKey) {
          void openRatingSource(ratingKey, ctx).then((opened) => {
            if (opened) return;
            // Only IMDb-ratings addon may fall back to its stream row.
            if (streamSrc === 'imdb') activateSourceStream(sourceMap.imdb || null);
          });
          return;
        }
        if (streamSrc === 'imdb') activateSourceStream(sourceMap.imdb || null);
      };
      card.addEventListener('click', activate);
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') activate(event);
      });
    });
  }

  function ratingPanelHTML({ title, titleStacked, cards, panelClass }) {
    const titleBlock = titleStacked
      ? `<div class="sui-panel-title sui-panel-title-stacked">${titleStacked.map((line) => `<span>${esc(line)}</span>`).join('')}</div>`
      : `<div class="sui-panel-title">${esc(title)}</div>`;
    return `<div class="sui-ratings-panel ${panelClass}">
<div class="sui-panel-hdr"><div>${titleBlock}</div></div>
<div class="sui-ratings-row">${cards}</div></div>`;
  }

  const ratingsBundle = (() => {
    const ROOT = 'sui-ratings-bundle';
    const HIDE = 'sui-hidden-stream';
    let lastSig = '';
    let hideObs = null;
    let hideTimer = null;
    const hidden = new Set();

    function hideAll(streams) {
      for (const s of streams) {
        s.classList.add(HIDE);
        s.setAttribute('aria-hidden', 'true');
        hidden.add(s);
      }
    }

    function restore() {
      for (const s of hidden) {
        if (isSoftDisabledStream(s)) continue;
        s.classList.remove(HIDE);
        s.removeAttribute('aria-hidden');
      }
      hidden.clear();
    }

    function teardown(reset) {
      document.getElementById(ROOT)?.remove();
      if (hideObs) {
        hideObs.disconnect();
        hideObs = null;
      }
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (reset) restore();
      lastSig = '';
    }

    /**
     * Picks aggregator/IMDb streams for the current title.
     * @param {Element[]} streams
     * @param {string|null} imdbId
     * @returns {Element[]}
     */
    function pickCurrentStreams(streams, imdbId) {
      if (!streams?.length) return [];
      if (!imdbId) return streams.slice(-1);
      const matching = streams.filter((el) => {
        const blob = `${getRawStreamTitle(el)}\n${getStreamText(el)}\n${el.getAttribute?.('href') || ''}`;
        return new RegExp(imdbId, 'i').test(blob);
      });
      return matching.length ? matching.slice(-1) : streams.slice(-1);
    }

    function build(box) {
      const contentKey = getContentKey();
      const imdbId = extractImdbIdFromPage();
      const aggAll = state.ratings ? getStreamLinks(box).filter(isAggregator) : [];
      const imdbAll = state.imdb ? getStreamLinks(box).filter(isImdbRatings) : [];
      const aggStreams = pickCurrentStreams(aggAll, imdbId);
      const imdbStreams = pickCurrentStreams(imdbAll, imdbId);
      const allStreams = [...new Set([...aggAll, ...imdbAll])];

      if (!aggAll.length && !imdbAll.length) {
        teardown(true);
        return;
      }
      if (!aggStreams.length && !imdbStreams.length) {
        hideAll(allStreams);
        document.getElementById(ROOT)?.remove();
        lastSig = '';
        return;
      }

      const aggParsed = aggStreams.length
        ? parseAggregatorText(aggStreams.map(getStreamText).join('\n'))
        : [];
      const imdbParsed = imdbStreams.length
        ? parseImdbText(imdbStreams.map(getStreamText).join('\n'))
        : [];

      if (!aggParsed.length && !imdbParsed.length) {
        teardown(true);
        return;
      }

      const sig = [
        contentKey,
        imdbId || '',
        aggParsed.map((r) => `a:${r.key}:${r.value}`).join(','),
        imdbParsed.map((r) => `i:${r.key}:${r.value}`).join(','),
      ].join('|');

      if (sig === lastSig && document.getElementById(ROOT)) {
        hideAll(allStreams);
        return;
      }

      document.getElementById(ROOT)?.remove();

      const panels = [];
      const aggSource = aggStreams[0] ? 'agg' : null;
      const imdbSource = imdbStreams[0] ? 'imdb' : null;
      if (state.ratings && aggParsed.length) {
        panels.push(ratingPanelHTML({
          title: msT('Ratings'),
          cards: aggParsed.map((r) => ratingCard(r, aggSource)).join(''),
          panelClass: 'sui-ratings-main',
        }));
      }
      if (state.imdb && imdbParsed.length) {
        panels.push(ratingPanelHTML({
          titleStacked: [msT('Episode'), msT('Rating')],
          cards: imdbParsed.map((r) => ratingCard(r, imdbSource)).join(''),
          panelClass: 'sui-ratings-side',
        }));
      }

      if (!panels.length) {
        hideAll(allStreams);
        return;
      }

      const root = document.createElement('div');
      root.id = ROOT;
      root.dataset.contentKey = contentKey;
      root.dataset.imdbId = imdbId || '';
      root.innerHTML = `<div class="sui-ratings-bundle-row${panels.length > 1 ? ' has-both' : ''}">${panels.join('')}</div>`;
      box.insertBefore(root, getUiInsertAfterWatchHub(box));
      bindRatingCardClicks(root, aggStreams, imdbStreams);
      hideAll(allStreams);

      if (!hideObs) {
        hideObs = new MutationObserver(() => {
          if (hideTimer) clearTimeout(hideTimer);
          hideTimer = setTimeout(() => {
            hideTimer = null;
            build(box);
          }, 80);
        });
        hideObs.observe(box, { childList: true, subtree: true });
      }
      lastSig = sig;
    }

    return { build, teardown };
  })();

  function cleanRatingLine(line) {
    return line.replace(/^[⭐🎥Ⓜ️👤🍅👶👪📺🔞❌❗]\s*/u, '').replace(/\s+/g, ' ').trim();
  }

  function parseAggregatorText(text) {
    const found = [];
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !/^─+$/.test(l));
    for (const raw of lines) {
      const line = cleanRatingLine(raw);
      let m = line.match(/^(\d{1,2}\+?)$/);
      if (m) {
        found.push({ key: 'fsk', label: 'FSK', kind: 'age', value: m[1].endsWith('+') ? m[1] : `${m[1]}+` });
        continue;
      }
      m = line.match(/^imdb\s*:\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?$/i);
      if (m) {
        found.push({ key: 'imdb', label: 'IMDb', kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^tmdb\s*:\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?$/i);
      if (m) {
        found.push({ key: 'tmdb', label: 'TMDb', kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^mc\s*users\s*:\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?$/i);
      if (m) {
        found.push({ key: 'mcusers', label: 'MC Users', kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^mc\s*:\s*(\d{1,3})\s*(?:\/\s*100)?$/i);
      if (m) {
        found.push({ key: 'metacritic', label: 'Metacritic', kind: 'score', value: m[1] });
        continue;
      }
      m = line.match(/^rt\s*:\s*(\d{1,3})\s*(?:\/\s*100)?$/i);
      if (m) {
        found.push({ key: 'rt', label: 'Rotten Tomatoes', kind: 'percent', value: `${m[1]}%` });
      }
    }
    const order = ['fsk', 'imdb', 'tmdb', 'rt', 'metacritic', 'mcusers'];
    const by = Object.fromEntries(found.map((r) => [r.key, r]));
    return order.filter((k) => by[k]).map((k) => by[k]);
  }

  function parseImdbText(text) {
    const found = [];
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !/^─+$/.test(l) && !/^❌/.test(l) && !/^❗/.test(l));
    for (const raw of lines) {
      const line = cleanRatingLine(raw);
      let m = line.match(/^mpaa\s*:\s*(.+)$/i);
      if (m) {
        found.push({ key: 'mpaa', label: 'MPAA', kind: 'age', value: m[1].trim() });
        continue;
      }
      m = line.match(/^episode\s*:\s*(\d+(?:\.\d+)?)(?:\s*\/\s*10)?/i);
      if (m) {
        found.push({ key: 'episode', label: msT('Episode'), kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^series\s*:\s*(\d+(?:\.\d+)?)(?:\s*\/\s*10)?/i);
      if (m) {
        found.push({ key: 'series', label: msT('Serie'), kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^imdb\s*:\s*(\d+(?:\.\d+)?)(?:\s*\/\s*10)?/i);
      if (m) {
        found.push({ key: 'imdb', label: 'IMDb', kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^(\d+(?:\.\d+)?)\s*\/\s*10$/);
      if (m) {
        found.push({ key: 'imdb', label: 'IMDb', kind: 'score', value: parseFloat(m[1]).toFixed(1) });
        continue;
      }
      m = line.match(/^\(?([\d.,]+[kKmM]?)\s*votes?\)?$/i);
      if (m && found.length) {
        const last = found[found.length - 1];
        if (!last.votes) last.votes = m[1];
      }
    }
    const order = ['mpaa', 'imdb', 'episode', 'series'];
    const by = Object.fromEntries(found.map((r) => [r.key, r]));
    return order.filter((k) => by[k]).map((k) => by[k]);
  }

  /**
   * Best-effort transport URL for a stream row (fiber / href / known hosts).
   * @param {Element} el
   * @returns {string}
   */
  function getStreamTransportHint(el) {
    if (!(el instanceof Element)) return '';
    try {
      let node = el;
      for (let depth = 0; node && depth < 12; depth += 1, node = node.parentElement) {
        for (const key of Object.keys(node)) {
          if (!key.startsWith('__reactFiber$') && !key.startsWith('__reactInternalInstance$')) continue;
          let fiber = node[key];
          let hops = 0;
          while (fiber && hops < 40) {
            const props = fiber.memoizedProps || fiber.pendingProps || {};
            const candidates = [
              props?.stream?.addon?.transportUrl,
              props?.stream?.addon?.transport_url,
              props?.addon?.transportUrl,
              props?.addon?.transport_url,
              props?.dataset?.addon?.transportUrl,
            ];
            for (const c of candidates) {
              if (typeof c === 'string' && c.trim()) return c.trim();
            }
            fiber = fiber.return;
            hops += 1;
          }
        }
      }
    } catch (_) {
      /* ignore */
    }
    const href = el.getAttribute?.('href') || '';
    if (/rating-aggregator\.elfhosted\.com/i.test(href)) {
      return 'https://rating-aggregator.elfhosted.com';
    }
    if (/imdb[-_]?ratings?/i.test(href) || /\/imdb.*manifest/i.test(href)) {
      try {
        return new URL(href, location.href).origin;
      } catch (_) {
        /* ignore */
      }
    }
    return '';
  }

  /**
   * @param {string} url
   * @returns {boolean}
   */
  function isSoftDisabledTransport(url) {
    const api = window.StremioCustomAddonSoftDisable;
    if (!api || !url) return false;
    try {
      if (typeof api.isDisabledUrl === 'function') return Boolean(api.isDisabledUrl(url));
      const bases = api.getDisabledAddonUrls?.() || [];
      return bases.some(
        (base) => url === base || url.startsWith(String(base).replace(/\/?$/, '/'))
      );
    } catch (_) {
      return false;
    }
  }

  const GENERIC_HOST_TOKENS = new Set([
    'com', 'net', 'org', 'io', 'app', 'www', 'https', 'http',
    'github', 'gitlab', 'stremio', 'addon', 'addons', 'cloudflare',
    'workers', 'herokuapp', 'vercel', 'netlify', 'elfhosted',
  ]);

  function disabledBaseNameTokens(base) {
    const raw = String(base || '');
    const tokens = [];
    try {
      const host = new URL(raw, location.href).hostname.replace(/^www\./i, '');
      for (const part of host.split(/[.-]/)) {
        const token = String(part || '').toLowerCase();
        if (token.length >= 4 && !GENERIC_HOST_TOKENS.has(token)) tokens.push(token);
      }
    } catch (_) {}
    const known = raw.match(/watch.?hub|guidebox|rating-aggregator/i);
    if (known) tokens.push(known[0].toLowerCase().replace(/\s+/g, ''));
    return tokens;
  }

  function isSoftDisabledStream(el) {
    if (!(el instanceof Element)) return false;
    const hint = getStreamTransportHint(el);
    if (hint) return isSoftDisabledTransport(hint);
    const api = window.StremioCustomAddonSoftDisable;
    const bases = api?.getDisabledAddonUrls?.() || [];
    if (!bases.length) return false;
    const blob = `${getDirectAddonTitle(el) || ''} ${getAddonName(el) || ''} ${getStreamText(el) || ''}`.toLowerCase();
    return bases.some((base) =>
      disabledBaseNameTokens(base).some((token) => token.length >= 4 && blob.includes(token))
    );
  }

  function hideSoftDisabledStreams(box) {
    if (!box) return;
    for (const el of getStreamLinks(box)) {
      if (!isSoftDisabledStream(el)) continue;
      el.classList.add('sui-hidden-stream');
      el.setAttribute('aria-hidden', 'true');
    }
  }

  function isAggregatorNamed(el) {
    const name = `${getDirectAddonTitle(el) || ''} ${getAddonName(el) || ''}`.trim();
    return /ratings?\s*aggregator/i.test(name);
  }

  function isAggregatorTransport(el) {
    const hint = getStreamTransportHint(el);
    return /rating-aggregator/i.test(hint || '');
  }

  function isAggregator(el) {
    const hint = getStreamTransportHint(el);
    if (hint && isSoftDisabledTransport(hint)) return false;
    // Require addon identity (name or known Aggregator transport). Content-only is not enough.
    if (!isAggregatorNamed(el) && !isAggregatorTransport(el)) return false;
    if (hint && isSoftDisabledTransport(hint)) return false;
    // Soft-disable by name when transport unknown: check disabled bases for aggregator host.
    if (!hint) {
      const api = window.StremioCustomAddonSoftDisable;
      const bases = api?.getDisabledAddonUrls?.() || [];
      if (bases.some((b) => /rating-aggregator/i.test(String(b || '')))) return false;
    }
    return true;
  }

  function isImdbRatings(el) {
    const hint = getStreamTransportHint(el);
    if (hint && isSoftDisabledTransport(hint)) return false;
    const name = getAddonName(el);
    if (/after\s*credits?/i.test(name)) return false;
    if (/ratings?\s*aggregator|aggregator/i.test(name)) return false;
    if (/imdb\s*ratings?/i.test(name)) return true;
    const text = getStreamText(el);
    if (/⭐\s*(imdb|episode)\s*:/i.test(text)) return true;
    if (/📺\s*series\s*:/i.test(text) && /\d/.test(text)) return true;
    return /^\d+(?:\.\d+)?\s*\/\s*10$/m.test(text) && /imdb/i.test(name);
  }

  // ── AfterCredits ───────────────────────────────────────────────────────────

  function isAfterCredits(el) {
    return /after\s*credits?/i.test(getAddonName(el));
  }

  function parseAfterCreditsText(el) {
    const label = getStreamLabel(el).trim();
    const desc = getStreamText(el);
    const lines = desc.split('\n').map((l) => l.trim()).filter(Boolean);
    const content = lines.filter((l) => !/^after\s*credits?$/i.test(l));
    let text = content.join(' · ') || desc.trim();
    if (!text || /^after\s*credits?$/i.test(text)) text = label || 'No information';
    if (/^after\s*credits?$/i.test(text)) text = 'No Stingers Found';
    const noStinger = /no\s*stingers?\s*found/i.test(text);
    const hasStinger = !noStinger && (/stinger|mid-?credit|post-?credit|during\s*credit|after\s*credit/i.test(text) || text.length > 0);
    return { text, noStinger, hasStinger: hasStinger && !noStinger, el };
  }

  const afterCredits = (() => {
    const ROOT = 'sui-aftercredits-root';
    const HIDE = 'sui-hidden-stream';
    const AC_RE = /after\s*credits?/i;
    let lastSig = '';
    let timer = null;
    let obs = null;
    const hidden = new Set();

    function hideAll(streams) {
      for (const s of streams) {
        s.classList.add(HIDE);
        hidden.add(s);
      }
    }

    function restore() {
      for (const s of hidden) {
        if (isSoftDisabledStream(s)) continue;
        s.classList.remove(HIDE);
      }
      hidden.clear();
    }

    function collect(box) {
      const items = [];
      const seen = new Set();
      for (const el of getStreamLinks(box).filter((l) => AC_RE.test(getAddonName(l)) && !isSoftDisabledStream(l))) {
        const parsed = parseAfterCreditsText(el);
        if (!parsed.text || seen.has(parsed.text)) continue;
        seen.add(parsed.text);
        items.push(parsed);
      }
      return items;
    }

    function messageRow(item) {
      const cls = item.hasStinger ? 'has-stinger' : item.noStinger ? 'no-stinger' : '';
      const text = item.text === 'No information' ? msT('No information') : item.text === 'No Stingers Found' ? msT('No Stingers Found') : item.text;
      return `<div class="sui-ac-message ${cls}">${esc(text)}</div>`;
    }

    function teardown(reset) {
      document.getElementById(ROOT)?.remove();
      if (obs) {
        obs.disconnect();
        obs = null;
      }
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (reset) restore();
      lastSig = '';
    }

    function build(box) {
      const acStreams = getStreamLinks(box).filter((l) => AC_RE.test(getAddonName(l)) && !isSoftDisabledStream(l));
      if (!acStreams.length) {
        teardown(true);
        return;
      }
      const items = collect(box);
      if (!items.length) {
        teardown(true);
        return;
      }
      const sig = items.map((p) => `${p.text}:${p.hasStinger}`).join('|');
      if (sig === lastSig && document.getElementById(ROOT)) {
        hideAll(acStreams);
        return;
      }
      document.getElementById(ROOT)?.remove();
      hideAll(acStreams);
      const root = document.createElement('div');
      root.id = ROOT;
      const sub = items.length === 1 && items[0].noStinger
        ? msT('No scenes after the credits')
        : items.length === 1 && items[0].hasStinger
          ? msT('Scenes after the credits')
          : items.length === 1
            ? msT('1 note')
            : msT('{count} notes', { count: items.length });
      root.innerHTML = `
<div class="sui-panel-hdr"><div><div class="sui-panel-title">${esc(msT('After credits'))}</div><div class="sui-panel-sub">${esc(sub)}</div></div></div>
<div class="sui-ac-list">${items.map(messageRow).join('')}</div>`;
      box.insertBefore(root, getStreamsBoxTopAnchor(box));
      if (!obs) {
        obs = new MutationObserver(() => {
          const current = getStreamLinks(box).filter((l) => AC_RE.test(getAddonName(l)) && !isSoftDisabledStream(l));
          const nextSig = collect(box).map((p) => `${p.text}:${p.hasStinger}`).join('|');
          if (nextSig !== lastSig) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => build(box), 300);
          } else hideAll(current);
        });
        obs.observe(box, { childList: true, subtree: true });
      }
      lastSig = sig;
    }

    return { build, teardown };
  })();

  // ── WatchHub ───────────────────────────────────────────────────────────────

  const watchhub = (() => {
    const ROOT = 'sui-watchhub-root';
    const HIDE = 'sui-hidden-stream';
    const WH_RE = /watch\s*hub|guidebox/i;
    const TYPE_RE = /^(subscription|buy|rent|free|ads|stream|flatrate|purchase)$/i;
    const CDN = 'https://cdn.jsdelivr.net/gh/walkxcode/dashboard-icons/svg';
    const PROVIDERS = {
      netflix: { slug: 'netflix', color: '#e50914' },
      'amazon video': { slug: 'amazon-prime', color: '#00a8e1' },
      'amazon prime': { slug: 'amazon-prime', color: '#00a8e1' },
      'prime video': { slug: 'amazon-prime', color: '#00a8e1' },
      'google play movies': { slug: 'google-play', color: '#34a853' },
      'google play': { slug: 'google-play', color: '#34a853' },
      'disney+': { slug: 'disneyplus', color: '#113ccf' },
      disney: { slug: 'disneyplus', color: '#113ccf' },
      hulu: { slug: 'hulu', color: '#1ce783' },
      'apple tv': { slug: 'appletv', color: '#000' },
      'apple tv+': { slug: 'appletv', color: '#000' },
      'hbo max': { slug: 'hbo-max', color: '#b535f6' },
      hbo: { slug: 'hbo', color: '#000' },
      'paramount+': { slug: 'paramount-plus', color: '#0064ff' },
      paramount: { slug: 'paramount-plus', color: '#0064ff' },
      peacock: { slug: 'peacock', color: '#000' },
      youtube: { slug: 'youtube', color: '#ff0000' },
      crunchyroll: { slug: 'crunchyroll', color: '#f47521' },
    };
    const BADGE = {
      subscription: { label: 'Sub', cls: 'sui-wh-sub' },
      flatrate: { label: 'Sub', cls: 'sui-wh-sub' },
      buy: { label: 'Buy', cls: 'sui-wh-buy' },
      purchase: { label: 'Buy', cls: 'sui-wh-buy' },
      rent: { label: 'Rent', cls: 'sui-wh-rent' },
      free: { label: 'Free', cls: 'sui-wh-free' },
      ads: { label: 'Ads', cls: 'sui-wh-free' },
      stream: { label: 'Stream', cls: 'sui-wh-sub' },
    };

    let lastSig = '';
    let obs = null;
    let timer = null;
    const hidden = new Set();

    function normType(raw) {
      const t = String(raw || '').trim().toLowerCase();
      if (!t) return 'stream';
      if (t.includes('subscr') || t === 'flatrate') return 'subscription';
      if (t.includes('buy') || t.includes('purchase')) return 'buy';
      if (t.includes('rent')) return 'rent';
      if (t.includes('ads')) return 'ads';
      if (t.includes('free')) return 'free';
      return t;
    }

    /**
     * Collapses WatchHub name variants (e.g. "HBO Max Amazon Channels" → "HBO Max").
     * @param {string} name
     * @returns {string}
     */
    function canonicalProviderName(name) {
      const raw = String(name || '').trim();
      const key = raw.toLowerCase();
      if (/hbo\s*max|\bmax\b/.test(key)) return 'HBO Max';
      if (/prime\s*video|amazon\s*(prime|video)|amazon$/.test(key)) return 'Amazon Video';
      if (/google\s*play/.test(key)) return 'Google Play Movies';
      if (/disney\+?/.test(key)) return 'Disney+';
      if (/paramount\+?/.test(key)) return 'Paramount+';
      if (/apple\s*tv/.test(key)) return 'Apple TV';
      return raw;
    }

    function resolve(name) {
      const key = canonicalProviderName(name).toLowerCase().trim();
      if (PROVIDERS[key]) return PROVIDERS[key];
      for (const [k, v] of Object.entries(PROVIDERS)) {
        if (key.includes(k) || k.includes(key)) return v;
      }
      return { slug: null, color: '#64748b' };
    }

    function parseSingle(el) {
      const nameEl = el.querySelector('[class^="name-"]');
      const descEl = el.querySelector('[class^="description-"]');
      const nameLines = (nameEl?.textContent || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
      const descLines = (descEl?.textContent || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
      let service = nameLines[0] || '';
      let type = descLines[0] || '';
      if (WH_RE.test(service) && descLines.length >= 2) {
        service = descLines[0];
        type = descLines[1];
      }
      if (!service && descLines.length) {
        service = descLines[0];
        type = descLines[1] || type;
      }
      const inline = `${service} ${type}`.trim();
      const m = inline.match(/^(.+?)\s+(subscription|buy|rent|free|ads|stream|flatrate|purchase)$/i);
      if (m) {
        service = m[1].trim();
        type = m[2];
      }
      if (!service || WH_RE.test(service)) return null;
      return { name: service, type: normType(type), el };
    }

    function parseMulti(text, el) {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const items = [];
      for (const line of lines) {
        if (TYPE_RE.test(line) && items.length) {
          items[items.length - 1].type = normType(line);
          continue;
        }
        const pair = line.match(/^(.+?)\s+(subscription|buy|rent|free|ads|stream|flatrate|purchase)$/i);
        if (pair) {
          items.push({ name: pair[1].trim(), type: normType(pair[2]), el });
          continue;
        }
        if (!TYPE_RE.test(line) && !WH_RE.test(line)) items.push({ name: line, type: '', el });
      }
      return items.filter((p) => p.name);
    }

    function parseStream(el) {
      const desc = el.querySelector('[class^="description-"]')?.textContent.trim() || '';
      const multi = parseMulti(desc, el);
      if (multi.length > 1) return multi;
      const single = parseSingle(el);
      return single ? [single] : multi;
    }

    function collect(box) {
      const items = [];
      for (const el of getStreamLinks(box).filter((l) => isWatchHubStream(l))) {
        for (const p of parseStream(el)) {
          items.push({ ...p, name: canonicalProviderName(p.name) });
        }
      }
      const seen = new Set();
      return items.filter((p) => {
        const k = `${p.name.toLowerCase()}|${p.type}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }

    function hideAll(streams) {
      for (const s of streams) {
        s.classList.add(HIDE);
        hidden.add(s);
      }
    }

    function restore() {
      for (const s of hidden) {
        if (isSoftDisabledStream(s)) continue;
        s.classList.remove(HIDE);
      }
      hidden.clear();
    }

    function row(p, i) {
      const meta = resolve(p.name);
      const src = meta.slug ? `${CDN}/${meta.slug}.svg` : null;
      const initial = (p.name.replace(/[^a-zA-Z0-9]/g, '') || '?')[0].toUpperCase();
      const b = BADGE[p.type] || { label: p.type || 'Stream', cls: 'sui-wh-sub' };
      const logo = src
        ? `<img class="sui-wh-logo" src="${src}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><span class="sui-wh-logo-fb" style="display:none;background:${meta.color}">${esc(initial)}</span>`
        : `<span class="sui-wh-logo-fb" style="background:${meta.color}">${esc(initial)}</span>`;
      return `<div class="sui-wh-row" data-sui-wh="${i}"><div class="sui-wh-logo-wrap">${logo}</div><div class="sui-wh-name">${esc(p.name)}</div><span class="sui-wh-badge ${b.cls}">${esc(msT(b.label))}</span></div>`;
    }

    function teardown(reset) {
      document.getElementById(ROOT)?.remove();
      if (obs) {
        obs.disconnect();
        obs = null;
      }
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (reset) restore();
      lastSig = '';
    }

    function build(box) {
      const whStreams = getStreamLinks(box).filter((l) => isWatchHubStream(l));
      if (!whStreams.length) {
        teardown(true);
        return;
      }
      const providers = collect(box);
      if (!providers.length) {
        teardown(true);
        return;
      }
      const sig = providers.map((p) => `${p.name}:${p.type}`).join('|');
      if (sig === lastSig && document.getElementById(ROOT)) {
        hideAll(whStreams);
        return;
      }
      document.getElementById(ROOT)?.remove();
      hideAll(whStreams);
      const root = document.createElement('div');
      root.id = ROOT;
      root.innerHTML = `
<div class="sui-watchhub-header">
  <div class="sui-watchhub-meta">
    <div class="sui-panel-title">${esc(msT('Available on'))}</div>
    <div class="sui-panel-sub">${providers.length === 1 ? esc(msT('1 streaming service')) : esc(msT('{count} streaming services', { count: providers.length }))}</div>
  </div>
</div>
<div class="sui-watchhub-body"><div class="sui-wh-list">${providers.map(row).join('')}</div></div>`;
      box.insertBefore(root, getUiInsertAfterAfterCredits(box));
      root.addEventListener('click', (e) => {
        const r = e.target.closest('[data-sui-wh]');
        if (!r) return;
        e.preventDefault();
        e.stopPropagation();
        const p = providers[parseInt(r.getAttribute('data-sui-wh'), 10)];
        if (p?.el) p.el.click();
      });
      if (!obs) {
        obs = new MutationObserver(() => {
          const current = getStreamLinks(box).filter((l) => isWatchHubStream(l));
          const nextSig = collect(box).map((p) => `${p.name}:${p.type}`).join('|');
          // React may wipe #sui-watchhub-root while signature stays the same —
          // rebuild instead of only re-hiding native rows (panel would stay gone).
          if (nextSig !== lastSig || !document.getElementById(ROOT)) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => build(box), 400);
          } else {
            hideAll(current);
          }
        });
        obs.observe(box, { childList: true, subtree: true });
      }
      lastSig = sig;
    }

    return { build, teardown };
  })();

  // ── Orchestrator ───────────────────────────────────────────────────────────

  function teardownAll(reset) {
    ratingsBundle.teardown(reset);
    watchhub.teardown(reset);
    afterCredits.teardown(reset);
    state.lastBox = null;
  }

  const PENDING_CLASS = 'sui-pending';
  /** Fail-open quickly so users never stare at a blank streams panel. */
  const PENDING_TIMEOUT_MS = 1500;
  let tickInterval = null;
  let streamsObserver = null;
  let streamsObserveRaf = 0;
  let streamsObserverTarget = null;
  let pendingTimer = null;
  let firstBuildDone = false;

  /**
   * @returns {boolean}
   */
  function isStreamUiRoute() {
    // Hash only — do not treat leftover streams-list DOM on the board as "on route".
    return /#\/detail|#\/meta/.test(location.hash || '');
  }

  /**
   * Hides native stream rows until StreamUI finishes its first build (or timeout).
   */
  function markStreamsPending() {
    if (!isStreamUiRoute()) return;
    firstBuildDone = false;
    document.documentElement.classList.add(PENDING_CLASS);
    if (pendingTimer) window.clearTimeout(pendingTimer);
    const gen = runtimeGeneration;
    pendingTimer = window.setTimeout(() => {
      pendingTimer = null;
      if (gen !== runtimeGeneration) return;
      clearStreamsPending();
    }, PENDING_TIMEOUT_MS);
  }

  /**
   * Reveals native stream rows (after build or timeout).
   */
  function clearStreamsPending() {
    document.documentElement.classList.remove(PENDING_CLASS);
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  /**
   * Observes the streams container (not the whole document) for list changes.
   */
  function bindStreamsObserver() {
    if (!canRunStreamUiWork()) return;
    const box = findStreamsBox();
    const target = box || document.querySelector(STREAMS_PANEL);
    if (!target) return;
    if (streamsObserver && streamsObserverTarget === target) return;
    unbindStreamsObserver();
    streamsObserverTarget = target;
    const gen = runtimeGeneration;
    streamsObserver = new MutationObserver(() => {
      if (gen !== runtimeGeneration || !canRunStreamUiWork()) return;
      if (streamsObserveRaf) return;
      streamsObserveRaf = window.requestAnimationFrame(() => {
        streamsObserveRaf = 0;
        if (gen !== runtimeGeneration || !canRunStreamUiWork()) return;
        // Rebind if the streams box appeared after we attached to the list root.
        if (!findStreamsBox() || streamsObserverTarget === findStreamsBox()) {
          tick();
          return;
        }
        bindStreamsObserver();
        tick();
      });
    });
    streamsObserver.observe(target, { childList: true, subtree: true });
  }

  /**
   * Disconnects the streams MutationObserver.
   */
  function unbindStreamsObserver() {
    if (streamsObserveRaf) {
      window.cancelAnimationFrame(streamsObserveRaf);
      streamsObserveRaf = 0;
    }
    if (!streamsObserver) {
      streamsObserverTarget = null;
      return;
    }
    streamsObserver.disconnect();
    streamsObserver = null;
    streamsObserverTarget = null;
  }

  function tick() {
    if (!canRunStreamUiWork()) return;

    const contentKey = getContentKey();
    if (contentKey !== state.contentKey) {
      teardownAll(true);
      state.contentKey = contentKey;
      if (isStreamUiRoute()) markStreamsPending();
    }

    if (!state.ready) return;

    const box = findStreamsBox();
    if (!box) {
      teardownAll(true);
      return;
    }

    hideSoftDisabledStreams(box);

    if (box !== state.lastBox) {
      state.lastBox = box;
      bindStreamsObserver();
    }

    if (state.aftercredits) afterCredits.build(box);
    else afterCredits.teardown(true);

    if (state.watchhub) watchhub.build(box);
    else watchhub.teardown(true);

    ratingsBundle.build(box);

    hideSoftDisabledStreams(box);
    decorateStreamFlags();
    applyAddonGroups(box);

    if (!firstBuildDone && isStreamUiRoute()) {
      const hasCustomUi = Boolean(
        document.getElementById('sui-ratings-bundle') ||
          document.getElementById('sui-watchhub-root') ||
          document.getElementById('sui-aftercredits-root')
      );
      const failedOrEmpty =
        !streamsLoading() && getTopLevelStreamLinks(box).length === 0 && !hasCustomUi;
      if (hasCustomUi || !streamsLoading() || failedOrEmpty) {
        firstBuildDone = true;
        clearStreamsPending();
      }
    }
  }

  /**
   * Stops the poll + DOM work while off meta/detail (or on player).
   */
  function suspendRuntime() {
    runtimeGeneration += 1;
    if (tickInterval) {
      window.clearInterval(tickInterval);
      tickInterval = null;
    }
    unbindStreamsObserver();
    clearStreamsPending();
    firstBuildDone = false;
    teardownAll(true);
    document.getElementById(STYLE_ID)?.remove();
  }

  function onDisabledAddonsChanged() {
    ratingsBundle.teardown(false);
    watchhub.teardown(false);
    afterCredits.teardown(false);
    firstBuildDone = false;
    if (isStreamUiRoute()) markStreamsPending();
    tick();
  }

  /**
   * Hard unload for live disable — clears Ready gate so re-inject can boot again.
   */
  function hardUnload() {
    suspendRuntime();
    document.removeEventListener('stremio-custom-route-change', ensureRuntime);
    document.removeEventListener('stremio-custom-playback-route', ensureRuntime);
    document.removeEventListener('stremio-custom-playback-stopped', ensureRuntime);
    document.removeEventListener('stremio-custom-disabled-addons-changed', onDisabledAddonsChanged);
    try {
      delete window.__stremioStreamUiReady;
    } catch (_) {
      window.__stremioStreamUiReady = false;
    }
  }

  window.__stremioStreamUiUnload = hardUnload;

  /**
   * Restarts the poll when back on a streams-list route.
   */
  function ensureRuntime() {
    const onRoute = isStreamUiRoute();
    const suspendBg = Boolean(window.stremioCustomSuspendBackground?.());
    if (!onRoute || suspendBg) {
      suspendRuntime();
      return;
    }
    if (!firstBuildDone) markStreamsPending();
    injectCSS();
    bindStreamsObserver();
    if (!tickInterval) {
      // Adaptive timer: 700ms while streams are loading, 2500ms once settled (streamsObserver handles DOM mutations).
      const scheduleTick = () => {
        tickInterval = window.setTimeout(() => {
          tickInterval = null;
          if (!isStreamUiRoute() || window.stremioCustomSuspendBackground?.()) return;
          tick();
          scheduleTick();
        }, streamsLoading() ? 700 : 2500);
      };
      scheduleTick();
    }
    tick();
  }

  async function init() {
    injectCSS();
    await loadSettings();

    const a = api();
    if (a?.onSettingsSaved) {
      a.onSettingsSaved(PLUGIN_ID, async () => {
        await loadSettings();
        teardownAll(true);
        firstBuildDone = false;
        if (isStreamUiRoute()) markStreamsPending();
        tick();
      });
    }

    document.addEventListener('stremio-custom-route-change', ensureRuntime);
    document.addEventListener('stremio-custom-playback-route', ensureRuntime);
    document.addEventListener('stremio-custom-playback-stopped', ensureRuntime);
    document.addEventListener('stremio-custom-disabled-addons-changed', onDisabledAddonsChanged);
    ensureRuntime();
  }

  init();
})();
