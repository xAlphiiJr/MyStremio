/**
 * @name Player Info
 * @description Shows the title and the video, audio and subtitle details while paused.
 * @version 1.0.0
 * @author MyStremio
 * @category player
 */
/* jshint esversion: 11, browser: true, devel: true */

(function () {
  'use strict';

  const INFO_ID = 'mystremio-player-info';
  const STYLE_ID = 'mystremio-player-info-styles';
  // Everything that can lie over the info: plugin panels (Cast Overlay), Stremio's menus, episode list, Next episode.
  const PANELS =
    '.mystremio-player-panel.open, [class*="player-container"] :is([class*="menu-layer"], [class*="side-drawer-layer"], [class*="next-video-popup-container"])';
  const MIN_WIDTH = 240;
  const PLACE_MS = 200;
  const msT = (text, vars) => window.MyStremioI18n.t(text, vars);

  window.__stremioPlayerInfoUnload?.();

  let placeTimer = null;
  let generation = 0;

  // ---- what the values are called; an unknown one is '' and left out ----

  const VIDEO_CODECS = {
    h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp8: 'VP8', vp9: 'VP9', vc1: 'VC-1', wmv3: 'WMV',
    mpeg1video: 'MPEG-1', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', vvc: 'H.266',
  };
  const AUDIO_CODECS = {
    aac: 'AAC', ac3: 'DD', eac3: 'DD+', truehd: 'TrueHD', dts: 'DTS', opus: 'Opus', flac: 'FLAC', vorbis: 'Vorbis',
    mp3: 'MP3', mp2: 'MP2', alac: 'ALAC', ac4: 'AC-4',
  };

  /** Named by width or height, whichever says more: a 1920x800 film is 1080p. */
  function resolutionLabel(width, height) {
    if (!(width > 0 && height > 0)) return '';
    const w = Math.max(width, height);
    const h = Math.min(width, height);
    const known = [[7000, 4000, '8K'], [3200, 1800, '4K'], [2300, 1300, '1440p'], [1700, 1000, '1080p'], [1150, 700, '720p']]
      .find(([minW, minH]) => w >= minW || h >= minH);
    return known ? known[2] : `${h}p`;
  }

  /** Above 240 it is a file without a real frame rate (mpv then reports its time base, e.g. 1000). */
  function fpsLabel(fps) {
    return fps > 0 && fps <= 240 ? `${Math.round(fps * 1000) / 1000} fps` : '';
  }

  function rangeLabel(track, params) {
    if (track['dolby-vision-profile'] != null) return 'Dolby Vision';
    const gamma = params?.gamma;
    if (!gamma) return '';
    return gamma === 'pq' ? 'HDR' : gamma === 'hlg' ? 'HLG' : 'SDR';
  }

  function audioLabel(track) {
    const codec = String(track.codec || '').toLowerCase();
    const profile = String(track['codec-profile'] || '');
    let name = AUDIO_CODECS[codec] || (codec.startsWith('pcm_') ? 'PCM' : codec.toUpperCase());
    if (codec === 'dts' && /^DTS-HD (MA|HRA)/.test(profile)) name = profile.match(/^DTS-HD (MA|HRA)/)[0];
    if (/atmos/i.test(profile)) name += ' Atmos';
    return name;
  }

  function channelsLabel(track) {
    const layout = String(track['demux-channels'] || '').replace(/\(.*\)$/, '');
    if (/^\d\.\d(\.\d)?$/.test(layout)) return layout;
    return { 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' }[track['demux-channel-count']] || '';
  }

  /** A language in its own name ("ger", "de" -> Deutsch), as in the app's track menus. */
  function languageLabel(code) {
    if (!code || /^(und|mis|mul|zxx)$/i.test(code)) return '';
    try {
      const locale = Intl.getCanonicalLocales(String(code).replace(/_/g, '-'))[0];
      const name = new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(locale);
      if (name) return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    } catch (_) {
      /* not a language code: some addons write the name itself */
    }
    return cleanName(code);
  }

  /** Sizes under 1 MB are a playlist (HLS), not the video. */
  function sizeLabel(bytes) {
    const mb = bytes / 1048576;
    if (!(mb >= 1)) return '';
    return mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 1 : 2)} GB` : `${Math.round(mb)} MB`;
  }

  /** A name for the screen; anything that looks like an address may carry a login or token and is dropped. */
  function cleanName(name) {
    const text = String(name || '').replace(/\s+/g, ' ').trim();
    return /:\/\/|www\.|\w\.\w{2,}[:\/]|[?&]\w+=|[\w-]{24,}/i.test(text) || text.length > 60 ? '' : text;
  }

  // ---- the element ----

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    // Behind the controls, down to the screen edge, so the scrim has no edge above the seek bar.
    style.textContent = `
      #${INFO_ID} {
        position: absolute;
        z-index: -1;
        left: 0;
        right: 0;
        bottom: 0;
        /* Every size below follows the window: 22px at 1920x1080. */
        font-size: clamp(16px, min(1.15vw, 2.05vh), 44px);
        padding: 10em 0 var(--mpi-bottom, 8em);
        background: radial-gradient(64em 100% at 0 100%, rgba(0,0,0,.4) 0%, rgba(0,0,0,.4) 55%, rgba(0,0,0,.295) 63.55%, rgba(0,0,0,.216) 70.3%, rgba(0,0,0,.153) 76.15%, rgba(0,0,0,.078) 84.25%, rgba(0,0,0,.03) 91%, rgba(0,0,0,.008) 95.95%, rgba(0,0,0,0) 100%), linear-gradient(to top, rgba(0,0,0,.6) 0%, rgba(0,0,0,.6) 35%, rgba(0,0,0,.443) 47.35%, rgba(0,0,0,.325) 57.1%, rgba(0,0,0,.229) 65.55%, rgba(0,0,0,.116) 77.25%, rgba(0,0,0,.045) 87%, rgba(0,0,0,.013) 94.15%, rgba(0,0,0,0) 100%);
        background-repeat: no-repeat; /* a fractional height would repeat the dark bottom as a line on top */
        color: var(--ms-text);
        text-shadow: 0 1px 2px rgba(0,0,0,.8), 0 0 12px rgba(0,0,0,.6);
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--ms-dur) var(--ms-ease);
      }
      #${INFO_ID}.open { opacity: 1; }
      /* Stremio gives every element 1rem of its own. */
      #${INFO_ID} * { font-size: inherit; font-weight: inherit; line-height: inherit; }
      #${INFO_ID} .mpi-content {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.5em;
        margin: 0 0 0.375em var(--mpi-left, 2rem);
        width: var(--mpi-width, 40em);
        overflow: visible;
        transition: opacity var(--ms-dur-fast) var(--ms-ease);
      }
      #${INFO_ID}.covered .mpi-content { opacity: 0; }
      #${INFO_ID} .mpi-logo {
        max-width: min(22em, 100%);
        max-height: min(7.5em, 18vh);
        margin: 0.375em 0 0.75em;
        object-fit: contain;
        object-position: left center;
        opacity: 0;
        transition: opacity var(--ms-dur) ease-out;
      }
      #${INFO_ID} .mpi-logo.loaded { opacity: 1; }
      #${INFO_ID}.low .mpi-logo { display: none; }
      @media (max-height: 400px) { #${INFO_ID} { font-size: 14px; } }
      #${INFO_ID} .mpi-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; padding-bottom: 0.1em; margin: 0.1em 0 0.25em; font-size: 2em; font-weight: 600; line-height: 1.3; }
      #${INFO_ID} .mpi-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25em 1.25em; font-weight: 500; line-height: 1.6; }
      #${INFO_ID} .mpi-row > span { display: inline-flex; align-items: center; gap: 0.5em; white-space: nowrap; }
      #${INFO_ID} .mpi-quiet { color: var(--ms-text-2); }
      #${INFO_ID} .mpi-row.mpi-quiet { font-size: 0.9em; font-weight: 400; }
      #${INFO_ID} .mpi-badge { padding: 0 0.625em; border: 1px solid var(--ms-btn-active-border); border-radius: 999px; font-weight: 600; }
      #${INFO_ID} svg { flex: none; width: 1.2em; height: 1.2em; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  const ICONS = {
    audio: ['M11 5 6 9H3v6h3l5 4z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M18.5 5.5a9 9 0 0 1 0 13'],
    subtitles: ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M7 15h4', 'M15 15h2', 'M7 11h2', 'M13 11h4'],
  };

  /** Text goes in as text only: titles and names come from addons. */
  function node(tag, className, ...children) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children.filter(Boolean));
    return el;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of ICONS[name]) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

  const words = (...parts) => parts.filter(Boolean).join(' ');

  function build(info, player) {
    const track = (type) => info.tracks.find((t) => t.type === type && t.selected && !t.albumart) || null;
    const meta = player?.metaItem?.type === 'Ready' ? player.metaItem.content : null;
    const content = node('div', 'mpi-content');

    const name = meta?.name || player?.title || '';
    // The phone's player already shows the name at the top left.
    const title = name && !document.documentElement.classList.contains('mystremio-phone') ? node('div', 'mpi-name', name) : null;
    if (/^https?:\/\//.test(meta?.logo || '')) {
      const logo = node('img', 'mpi-logo');
      logo.alt = name;
      logo.onerror = () => (title ? logo.replaceWith(title) : logo.remove());
      logo.onload = () => logo.classList.add('loaded');
      logo.src = meta.logo;
      content.append(logo);
    } else if (title) {
      content.append(title);
    }

    const formats = [];
    const video = track('video');
    if (video) {
      const resolution = resolutionLabel(video['demux-w'] || info.video?.w, video['demux-h'] || info.video?.h);
      const codec = String(video.codec || '').toLowerCase();
      const text = words(VIDEO_CODECS[codec] || codec.toUpperCase(), fpsLabel(video['demux-fps']), rangeLabel(video, info.video));
      if (resolution) formats.push(node('span', 'mpi-badge', resolution));
      if (text) formats.push(node('span', '', text));
    }
    const audio = track('audio');
    const audioText = audio && words(languageLabel(audio.lang), audioLabel(audio), channelsLabel(audio));
    if (audioText) formats.push(node('span', '', icon('audio'), audioText));
    const subtitle = window.__mystremioSubtitle;
    const subtitleLang = subtitle && languageLabel(subtitle.lang);
    if (subtitleLang) {
      const origin = subtitle.origin === 'embedded' ? msT('embedded') : subtitle.origin === 'addon' ? msT('addon') : '';
      formats.push(node('span', '', icon('subtitles'), subtitleLang, origin && node('span', 'mpi-quiet', origin)));
    }
    if (formats.length) content.append(node('div', 'mpi-row', ...formats));

    const genre = (meta?.links || []).find((link) => /^genres?$/i.test(link.category || ''))?.name;
    const addon = cleanName(player?.addon?.manifest?.name);
    const about = [meta?.releaseInfo, genre, sizeLabel(info.size), addon && msT('via {addon}', { addon })].filter(Boolean);
    if (about.length) content.append(node('div', 'mpi-row mpi-quiet', ...about.map((text) => node('span', '', String(text)))));
    return content;
  }

  /** Above the seek bar and a Skip button, and left of whatever panel is open; without room it steps aside. */
  function place() {
    const root = document.getElementById(INFO_ID);
    const layer = root?.parentElement;
    if (!layer) return;
    const seek = layer.querySelector('[class*="seek-bar-container"]');
    if (!seek) return;
    const box = layer.getBoundingClientRect();
    const bar = seek.getBoundingClientRect();
    const left = bar.left + parseFloat(getComputedStyle(seek).paddingLeft || 0);
    const skip = document.querySelector('.tidb-skip-btn:not(.tidb-skip-hidden)')?.getBoundingClientRect();
    const top = skip?.height ? Math.min(bar.top, skip.top) : bar.top;
    // A phone, above all with a Skip button: no room for the logo below the title and the subtitles.
    root.classList.toggle('low', top < 280);
    let right = Math.min(bar.right, left + 45 * parseFloat(getComputedStyle(root).fontSize));
    for (const panel of document.querySelectorAll(PANELS)) {
      const rect = panel.getBoundingClientRect();
      if (rect.width && rect.height) right = Math.min(right, rect.left - 16);
    }
    // The phone's play button is in the middle of the screen; the rows end before it when they reach up to it (Skip button shown).
    const play = layer.querySelector('[class*="control-bar-button-"]')?.getBoundingClientRect();
    const rows = root.querySelector('.mpi-row')?.getBoundingClientRect();
    if (play?.height && rows && play.left > left && play.bottom > rows.top && play.top < rows.bottom) right = Math.min(right, play.left - 8);
    const width = right - left;
    root.classList.toggle('covered', width < MIN_WIDTH);
    root.style.setProperty('--mpi-bottom', `${Math.round(box.bottom - top + 12)}px`);
    root.style.setProperty('--mpi-left', `${Math.round(left - box.left)}px`);
    root.style.setProperty('--mpi-width', `${Math.round(Math.max(width, MIN_WIDTH))}px`);
    let line = root.firstElementChild.getBoundingClientRect().top - 8;
    // On a tablet the subtitles would land on that play button: two lines of them take about a tenth of the height.
    if (play?.height && play.top < line && play.bottom > line - window.innerHeight * 0.1) line = play.top - 8;
    liftSubtitles(width < MIN_WIDTH ? 0 : Math.round(box.bottom - line));
  }

  /** The player keeps the subtitles above the info (Player.js in player.patch). */
  function liftSubtitles(height) {
    if ((window.__mystremioPlayerInfoHeight || 0) === height) return;
    window.__mystremioPlayerInfoHeight = height;
    document.dispatchEvent(new CustomEvent('mystremio-player-info'));
  }

  function hide() {
    generation += 1;
    window.clearInterval(placeTimer);
    placeTimer = null;
    document.getElementById(INFO_ID)?.remove();
    liftSubtitles(0);
  }

  async function update() {
    const info = window.StremioCustomPlayback?.getMediaInfo?.();
    if (!/#\/player/.test(location.hash) || !info?.paused || !info.started || !info.tracks.length || window.__stremioCustomPipMode) {
      return hide();
    }
    const current = ++generation;
    const player = await Promise.resolve(window.core?.getState?.('player')).catch(() => null);
    const layer = document.querySelector('[class*="player-container"] [class*="control-bar-layer"]');
    if (current !== generation || !layer) return;
    injectStyles();
    let root = document.getElementById(INFO_ID);
    if (root && root.parentElement !== layer) {
      root.remove();
      root = null;
    }
    const fresh = !root;
    if (fresh) {
      root = node('div');
      root.id = INFO_ID;
      layer.append(root);
    }
    const content = build(info, player);
    // Unchanged content stays, or the logo would fade in again with every event.
    if (root.dataset.shown !== content.outerHTML) {
      root.dataset.shown = content.outerHTML;
      root.replaceChildren(content);
    }
    place();
    if (fresh) requestAnimationFrame(() => root.classList.add('open'));
    // shortcut: panels and the Skip button come and go without an event, so their place is read while paused.
    if (!placeTimer) placeTimer = window.setInterval(place, PLACE_MS);
  }

  const EVENTS = ['mystremio-media-info', 'stremio-custom-route-change', 'stremio-custom-playback-stopped'];
  for (const name of EVENTS) document.addEventListener(name, update);

  window.__stremioPlayerInfoUnload = () => {
    for (const name of EVENTS) document.removeEventListener(name, update);
    hide();
    document.getElementById(STYLE_ID)?.remove();
    window.__stremioPlayerInfoUnload = undefined;
  };

  update();
})();
