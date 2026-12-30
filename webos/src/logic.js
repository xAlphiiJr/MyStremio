// Pure helpers, shared by the app and the unit tests (npm test).
(function (root) {
  'use strict';

  // ---- quick play: the same lists and ranking as custom_quick_play.js of the Windows app ----

  var RESOLUTIONS = [
    { id: '4320p', label: '8K', height: 4320 }, { id: '2160p', label: '4K', height: 2160 }, { id: '1440p', label: '1440p', height: 1440 },
    { id: '1080p', label: '1080p', height: 1080 }, { id: '720p', label: '720p', height: 720 }, { id: '576p', label: '576p', height: 576 },
    { id: '480p', label: '480p', height: 480 }, { id: '360p', label: '360p', height: 360 },
  ];
  // Best first: the position in this list is the rank.
  var QUALITIES = [
    { id: 'dv', label: 'Dolby Vision', re: /\b(dv|dovi|dolby[\s.-]?vision)\b/i }, { id: 'hdr', label: 'HDR', re: /\bhdr(10)?\b/i },
    { id: 'remux', label: 'Remux', re: /remux/i }, { id: 'bluray', label: 'BluRay', re: /blu-?ray/i },
    { id: 'bdrip', label: 'BDRip / BRRip', re: /\b(bd|br)-?rip\b/i }, { id: 'webdl', label: 'WEB-DL', re: /web-?dl/i },
    { id: 'webrip', label: 'WEBRip', re: /web-?rip/i }, { id: 'hdrip', label: 'HDRip', re: /\bhd-?rip\b/i },
    { id: 'hdtv', label: 'HDTV', re: /\bhdtv\b/i }, { id: 'dvdrip', label: 'DVDRip', re: /\bdvd-?rip\b/i },
  ];
  // How releases name their audio language. Keys are the codes of the Stremio settings (see lang()).
  var RELEASE_LANGS = {
    ger: /\b(german|deutsch|ger|deu)\b|🇩🇪/i, eng: /\b(english|eng)\b|🇬🇧|🇺🇸/i, jpn: /\b(japanese|jpn|jap)\b|🇯🇵/i,
    fre: /\b(french|fran[cç]ais|truefrench|vff|fre|fra)\b|🇫🇷/i, spa: /\b(spanish|espa[nñ]ol|castellano|latino|spa|esp)\b|🇪🇸|🇲🇽/i,
    ita: /\b(italian|italiano|ita)\b|🇮🇹/i, por: /\b(portuguese|portugu[eê]s|dublado|pt-?br|por)\b|🇵🇹|🇧🇷/i, rus: /\b(russian|rus)\b|🇷🇺/i,
    kor: /\b(korean|kor)\b|🇰🇷/i, chi: /\b(chinese|mandarin|chs|cht|chi|zho)\b|🇨🇳|🇹🇼/i, ara: /\b(arabic|ara)\b|🇸🇦/i,
    dut: /\b(dutch|nederlands|nld|dut)\b|🇳🇱/i, pol: /\b(polish|polski|pol)\b|🇵🇱/i, tur: /\b(turkish|t[uü]rk[cç]e|tur)\b|🇹🇷/i,
  };
  var CAM_RE = /\b(cam|camrip|hdcam|ts|telesync|hdts|tc|telecine|scr|screener)\b/i;
  var UNCACHED_RE = /\bdownload\b|uncached|⏳/i;

  function streamText(stream) {
    var hints = stream.behaviorHints || {};
    return [stream.name, stream.description, stream.title, hints.filename].filter(Boolean).join(' ');
  }
  /** Vertical resolution a stream advertises in its texts (4320 … 360), or 0 if it says nothing. */
  function resolution(stream) {
    var text = streamText(stream);
    if (/\b(4320p|8k)\b/i.test(text)) return 4320;
    if (/\b(2160p|4k|uhd)\b/i.test(text)) return 2160;
    if (/\b(1440p|2k)\b/i.test(text)) return 1440;
    if (/\b(1080p|fhd)\b/i.test(text)) return 1080;
    if (/\b(720p|hd)\b/i.test(text)) return 720;
    if (/\b576p\b/i.test(text)) return 576;
    if (/\b(480p|sd)\b/i.test(text)) return 480;
    if (/\b360p\b/i.test(text)) return 360;
    return 0;
  }
  function resolutionLabel(height) {
    var r = RESOLUTIONS.filter(function (x) { return x.height === height; })[0];
    return r ? r.label : height + 'p';
  }

  // ---- Player Info: what the player says about the file; an unknown value is '' and left out ----

  // By mpv's names (Android TV) and Matroska's codec ids (webOS).
  var VIDEO_NAMES = [[/h264|avc/i, 'H.264'], [/hevc/i, 'HEVC'], [/av1/i, 'AV1'], [/vp9/i, 'VP9'], [/vp8/i, 'VP8'], [/mpeg-?2/i, 'MPEG-2'], [/vc-?1/i, 'VC-1'], [/mpeg-?4/i, 'MPEG-4']];
  var AUDIO_NAMES = [[/truehd/i, 'TrueHD'], [/e-?ac-?3/i, 'DD+'], [/ac-?3/i, 'DD'], [/dts/i, 'DTS'], [/aac/i, 'AAC'], [/opus/i, 'Opus'], [/flac/i, 'FLAC'], [/vorbis/i, 'Vorbis'], [/mp3|mpeg\/l3/i, 'MP3'], [/pcm/i, 'PCM']];
  function named(table, codec) {
    return (table.filter(function (x) { return x[0].test(codec || ''); })[0] || [])[1] || '';
  }
  /** A name for the screen; anything that looks like an address may carry a login or token and is dropped. */
  function cleanName(name) {
    var text = String(name || '').replace(/\s+/g, ' ').trim();
    return /:\/\/|www\.|\w\.\w{2,}[:\/]|[?&]\w+=|[\w-]{24,}/i.test(text) || text.length > 60 ? '' : text;
  }
  /** A track's language in its own name; '' when the file does not say. */
  function knownLang(code) {
    return !code || /^(und|mis|mul|zxx|local)$/i.test(code) ? '' : cleanName(langName(code));
  }
  /**
   * The texts of the Player Info plugin: { resolution, video, audio, size }. m: { width, height, codec, fps, range,
   * size (bytes), audio: { lang, codec, profile, channels } }, each may be missing. The desktop's twin is player-info.plugin.js.
   */
  function mediaLabels(m) {
    var w = Math.max(m.width || 0, m.height || 0), h = Math.min(m.width || 0, m.height || 0), mb = (m.size || 0) / 1048576, a = m.audio || {};
    // By width or height, whichever says more: a 1920x800 film is 1080p.
    var known = h > 0 && [[7000, 4000, '8K'], [3200, 1800, '4K'], [2300, 1300, '1440p'], [1700, 1000, '1080p'], [1150, 700, '720p']].filter(function (r) { return w >= r[0] || h >= r[1]; })[0];
    return {
      resolution: known ? known[2] : h > 0 ? h + 'p' : '',
      // Above 240 it is no frame rate but the file's time base.
      video: [named(VIDEO_NAMES, m.codec + ' ' + m.fourcc), m.fps > 0 && m.fps <= 240 ? Math.round(m.fps * 1000) / 1000 + ' fps' : '', m.range].filter(Boolean).join(' '),
      audio: [knownLang(a.lang), named(AUDIO_NAMES, a.codec), /atmos/i.test(a.profile || '') ? 'Atmos' : '', { 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' }[a.channels]].filter(Boolean).join(' '),
      // Under 1 MB it is a playlist (HLS), not the video.
      size: mb >= 1024 ? (mb / 1024).toFixed(mb >= 10240 ? 1 : 2) + ' GB' : mb >= 1 ? Math.round(mb) + ' MB' : '',
    };
  }

  /** What a click on a stream does on the TV: 'play', 'external' (opens the browser) or 'server' (needs a streaming server). */
  function streamKind(stream, hasServer) {
    if (typeof stream.url === 'string' || typeof stream.ytId === 'string') return 'play';
    if (typeof stream.externalUrl === 'string') return 'external';
    return hasServer ? 'play' : 'server';
  }

  function heights(ids) {
    return ids.map(function (id) { var r = RESOLUTIONS.filter(function (x) { return x.id === id; })[0]; return r && r.height; }).filter(Boolean);
  }
  function ranks(ids) {
    return ids.map(function (id) { return QUALITIES.map(function (q) { return q.id; }).indexOf(id); }).filter(function (i) { return i >= 0; });
  }
  var max = function (list) { return Math.max.apply(null, list); }, min = function (list) { return Math.min.apply(null, list); };

  // A chosen resolution wins; nothing chosen = the highest; a stream above the best chosen one is the next better
  // (tier 1); one below, or one that does not state its resolution, is out.
  function rankRes(height, ids) {
    var selected = heights(ids);
    if (!selected.length) return { tier: 0, penalty: height ? -height : 0 };
    if (!height) return null;
    if (selected.indexOf(height) >= 0) return { tier: 0, penalty: -height };
    return height > max(selected) ? { tier: 1, penalty: height - max(selected) } : null;
  }
  // The same for the release quality: a chosen one wins (the better of two chosen first), a better one than
  // chosen is tier 1, a worse or unnamed one is out.
  function rankQual(text, ids) {
    var hits = [], selected = ranks(ids);
    QUALITIES.forEach(function (q, i) { if (q.re.test(text)) hits.push(i); });
    if (!selected.length) return { tier: 0, penalty: 0, qualityIndex: hits.length ? min(hits) : null };
    var matched = hits.filter(function (i) { return selected.indexOf(i) >= 0; });
    if (matched.length) return { tier: 0, penalty: min(matched), qualityIndex: min(matched) };
    var better = hits.filter(function (i) { return i < min(selected); });
    return better.length ? { tier: 1, penalty: min(selected) - max(better), qualityIndex: max(better) } : null;
  }
  function hasLang(text, code) {
    var name = LANG_NAMES[code];
    var re = RELEASE_LANGS[code] || (name ? new RegExp(name, 'i') : null);
    if (re && re.test(text)) return true;
    // A release that names no language is taken to be English, as on the desktop.
    return code === 'eng' && !Object.keys(RELEASE_LANGS).some(function (k) { return k !== 'eng' && RELEASE_LANGS[k].test(text); });
  }

  // ---- what the TV can play: audio and Dolby Vision as releases name them ----

  var DV_RE = QUALITIES[0].re, HDR10PLUS_RE = /\bhdr10(\+|plus|p\b)/i, MKV_RE = /\bmkv\b/i;
  var DDP_RE = /\b(dd\+|ddp(?![a-z])|e-?ac-?3|dolby\s?digital\s?(plus|\+))/ig;
  // Dual-layer Dolby Vision (UHD-BD remux): no LG TV plays it as Dolby Vision.
  var DV7_RE = /\b(fel|bl\+el|dvhe[.\s]?07)\b/i, P7_RE = /\b(p7|profile[\s.]?7)\b/i;
  /** Audio formats a text names, as labels in a fixed order: Atmos, DD+, DD, DTS, TrueHD, AAC. */
  function audioNames(text) {
    var rest = text.replace(DDP_RE, ' '), out = [];
    if (/\batmos\b/i.test(text)) out.push('Atmos');
    if (rest !== text) out.push('DD+');
    if (/\b(dd(?![a-z])|ac-?3\b|dolby\s?digital)/i.test(rest)) out.push('DD');
    if (/\bdts/i.test(text)) out.push('DTS');
    if (/\btrue-?hd\b/i.test(text)) out.push('TrueHD');
    if (/\baac(?![a-z])/i.test(text)) out.push('AAC');
    return out;
  }
  /** Short labels of a stream for its row: resolution, then one of DV / HDR10+ / HDR, then the audio formats named. */
  function streamTags(stream) {
    var text = streamText(stream), height = resolution(stream), tags = height ? [resolutionLabel(height)] : [];
    // One picture label: a Dolby Vision release names its HDR10 fallback too.
    if (DV_RE.test(text)) tags.push('DV');
    else if (HDR10PLUS_RE.test(text)) tags.push('HDR10+');
    else if (QUALITIES[1].re.test(text)) tags.push('HDR');
    return tags.concat(audioNames(text));
  }
  /** Audio codecs the TV cannot decode, from the luna config "tv.model.edidType". An unknown TV is taken to play all. */
  function audioCaps(edidType) {
    var edid = String(edidType || '').toLowerCase();
    return { undecodable: edid ? ['dts', 'truehd'].filter(function (c) { return edid.indexOf(c) < 0; }) : [] };
  }
  /**
   * The name of a video format LG lists for no TV of this webOS version, or null (also when nothing is known). From LG's
   * "Video and Audio Format" pages, webOS TV 3.0 to 26: H.264 up to High, HEVC Main/Main10, AV1 from webOS 5 (Chrome 68),
   * VC-1 only in WMV/ASF. video: the file's own ({ codec, profile, fourcc }, service/mkv.js); without it the stream's text counts.
   */
  function unsupportedVideo(video, text, chrome) {
    var noAv1 = chrome > 0 && chrome < 68;
    if (!video) return noAv1 && /\bav1\b/i.test(text) ? 'AV1' : /\bhi10p?\b/i.test(text) ? 'H.264 10-bit' : /\bvc-?1\b/i.test(text) ? 'VC-1' : null;
    var codec = video.codec, p = video.profile;
    if (codec === 'V_AV1') return noAv1 ? 'AV1' : null;
    if (codec === 'V_MPEG4/ISO/AVC') return { 110: 'H.264 10-bit', 122: 'H.264 4:2:2', 244: 'H.264 4:4:4' }[p] || null;
    if (codec === 'V_MPEGH/ISO/HEVC') return p >= 4 ? 'HEVC 4:2:2 / 4:4:4 / 12-bit' : null;
    if (codec === 'V_MPEGI/ISO/VVC') return 'H.266 (VVC)';
    if (/^V_REAL/.test(codec)) return 'RealVideo';
    if (codec === 'V_THEORA') return 'Theora';
    if (codec === 'V_PRORES') return 'ProRes';
    return /^(WVC1|WMV3)$/i.test(video.fourcc) ? 'VC-1' : /^DIV3$/i.test(video.fourcc) ? 'DivX 3' : null;
  }
  /** The file type of a stream when LG lists it for no TV ("FLV"), from its file name or link; else null. */
  function unsupportedFile(stream) {
    var names = [(stream.behaviorHints || {}).filename, String(stream.url || '').split(/[?#]/)[0]];
    var hit = names.map(function (n) { return /\.(flv|f4v|rm|rmvb|ogm|ogv|iso|rar|zip|7z)$/i.exec(n || ''); }).filter(Boolean)[0];
    return hit ? hit[1].toUpperCase() : null;
  }
  /** The first of the undecodable codecs a codec id or label names, as its label ('DTS', 'TrueHD'), or null. */
  function undecodableAudio(codec, undecodable) {
    var plain = String(codec || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    var hit = (undecodable || []).filter(function (c) { return plain.indexOf(c) >= 0; })[0];
    return hit ? { dts: 'DTS', truehd: 'TrueHD' }[hit] : null;
  }
  // Every audio format the text names is one the TV cannot decode (Atmos alone says nothing: it rides on DD+ or TrueHD).
  function silent(text, undecodable) {
    var named = audioNames(text).filter(function (n) { return n !== 'Atmos'; });
    return named.length > 0 && named.every(function (n) { return (undecodable || []).indexOf(n.toLowerCase()) >= 0; });
  }
  /** Does the stream's name promise only audio the TV cannot decode (it would play without sound)? */
  function streamSilent(stream, undecodable) { return silent(streamText(stream), undecodable); }

  /**
   * Quick play ("Watch Now"): the stream to start without asking, or null when none fits the settings.
   * langs: wanted audio languages, best first ([] = any). resolutionIds / qualityIds: what the user ticked.
   * tv (optional): { undecodable: audioCaps().undecodable, chrome: major version or 0 }. Between streams that are
   * equal otherwise, one with audio the TV decodes and without Dolby Vision profile 7 wins.
   * Returns { stream, height, langIndex, resTier, qualTier, qualityIndex, cam, uncached, silent, dv7, dvAsHdr }.
   */
  function pickStream(streams, langs, resolutionIds, qualityIds, hasServer, tv) {
    var ORDER = ['langIndex', 'resTier', 'qualTier', 'resPenalty', 'qualPenalty', 'cam', 'uncached', 'silent', 'dv7'], best = null;
    (streams || []).forEach(function (stream) {
      if (streamKind(stream, hasServer) !== 'play' || typeof stream.ytId === 'string') return;
      var text = streamText(stream), height = resolution(stream), dv = !!tv && DV_RE.test(text);
      // Before webOS 25 (Chrome 120) Dolby Vision in MKV plays as HDR10.
      var dvAsHdr = dv && tv.chrome > 0 && tv.chrome < 120 && (MKV_RE.test(text) || /\.mkv\b/i.test(stream.url || '')) ? 1 : 0;
      var res = rankRes(height, resolutionIds), langIndex = 0;
      var qual = res && rankQual(dvAsHdr ? text.replace(new RegExp(DV_RE.source, 'gi'), 'HDR') : text, qualityIds);
      if (!qual) return;
      if (langs.length) {
        for (langIndex = 0; langIndex < langs.length && !hasLang(text, langs[langIndex]); langIndex++);
        if (langIndex === langs.length) return;
      }
      var rank = { stream: stream, height: height, langIndex: langIndex, resTier: res.tier, resPenalty: res.penalty, qualTier: qual.tier,
        qualPenalty: qual.penalty, qualityIndex: qual.qualityIndex, cam: CAM_RE.test(text) ? 1 : 0, uncached: UNCACHED_RE.test(text) ? 1 : 0,
        silent: tv && silent(text, tv.undecodable) ? 1 : 0, dv7: tv && (DV7_RE.test(text) || (dv && P7_RE.test(text))) ? 1 : 0, dvAsHdr: dvAsHdr };
      for (var i = 0; best && i < ORDER.length; i++) {
        if (rank[ORDER[i]] !== best[ORDER[i]]) { if (rank[ORDER[i]] < best[ORDER[i]]) best = rank; return; }
      }
      if (!best) best = rank;
    });
    return best;
  }
  /** Nothing better can still arrive from a slower addon: quick play need not wait for it. */
  function isPerfect(picked, resolutionIds, qualityIds) {
    if (!picked || picked.cam || picked.uncached || picked.langIndex || picked.resTier || picked.qualTier || picked.silent || picked.dv7) return false;
    if (!resolutionIds.length || picked.height !== max(heights(resolutionIds))) return false;
    return !ranks(qualityIds).length || picked.qualityIndex === min(ranks(qualityIds));
  }
  /** Why the stream that plays is not the one asked for, in words for the screen. */
  function explain(picked, langs, resolutionIds, qualityIds) {
    var reasons = [], hs = heights(resolutionIds), qs = ranks(qualityIds);
    if (picked.langIndex > 0) reasons.push(msT('No {language} audio, using {other}', { language: langName(langs[0]), other: langName(langs[picked.langIndex]) }));
    if (hs.length && picked.height !== max(hs)) reasons.push(msT('No {wanted}, playing {used}', { wanted: resolutionLabel(max(hs)), used: resolutionLabel(picked.height) }));
    if (qs.length && picked.qualTier) reasons.push(msT('No {wanted}, playing {used}', { wanted: QUALITIES[min(qs)].label, used: QUALITIES[picked.qualityIndex].label }));
    if (picked.cam) reasons.push(msT('Only CAM/TS releases'));
    if (picked.uncached) reasons.push(msT('No cached stream'));
    if (picked.silent) reasons.push(msT('Only audio this TV cannot play'));
    if (picked.dv7) reasons.push(msT('Only Dolby Vision profile 7, may play as HDR or fail'));
    if (picked.dvAsHdr) reasons.push(msT('Dolby Vision in MKV plays as HDR on this TV'));
    return reasons;
  }

  /** Milliseconds as 1:02:03 or 2:03. */
  function formatTime(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h ? h + ':' + two(m) : String(m)) + ':' + two(s % 60);
  }

  // Tracks name their language as ISO 639-1, 639-2/B or 639-2/T; the Stremio settings use 639-2/B mostly.
  var LANG = { en: 'eng', de: 'ger', deu: 'ger', fr: 'fre', fra: 'fre', es: 'spa', it: 'ita', pt: 'por', nl: 'dut', nld: 'dut',
    pl: 'pol', tr: 'tur', ru: 'rus', ja: 'jpn', ko: 'kor', zh: 'chi', zho: 'chi', ar: 'ara', hi: 'hin', sv: 'swe', no: 'nor',
    da: 'dan', fi: 'fin', cs: 'cze', ces: 'cze', hu: 'hun', ro: 'rum', ron: 'rum', el: 'gre', ell: 'gre', hr: 'hrv', sr: 'srp' };
  var LANG_NAMES = { eng: 'English', ger: 'German', fre: 'French', spa: 'Spanish', ita: 'Italian', por: 'Portuguese', dut: 'Dutch',
    pol: 'Polish', tur: 'Turkish', rus: 'Russian', jpn: 'Japanese', kor: 'Korean', chi: 'Chinese', ara: 'Arabic', hin: 'Hindi',
    swe: 'Swedish', nor: 'Norwegian', dan: 'Danish', fin: 'Finnish', cze: 'Czech', hun: 'Hungarian', rum: 'Romanian', gre: 'Greek',
    hrv: 'Croatian', srp: 'Serbian' };
  // What the user reads: each language in its own name (Stremio's languageNames.json), whatever the interface language.
  var NATIVE_NAMES = { eng: 'English', ger: 'Deutsch', fre: 'Français', spa: 'Español', ita: 'Italiano', por: 'Português', dut: 'Nederlands',
    pol: 'Polski', tur: 'Türkçe', rus: 'Русский язык', jpn: '日本語 (にほんご)', kor: '한국어 (韓國語)', chi: '中文 (Zhōngwén)', ara: 'العربية', hin: 'हिन्दी',
    swe: 'Svenska', nor: 'Norsk', dan: 'Dansk', fin: 'Suomi', cze: 'Čeština', hun: 'Magyar', rum: 'Limba română', gre: 'Ελληνικά',
    hrv: 'Hrvatski jezik', srp: 'Српски језик' };
  function lang(code) {
    var c = String(code || '').toLowerCase().split(/[-_]/)[0];
    return LANG[c] || c;
  }
  function langName(code) {
    return NATIVE_NAMES[lang(code)] || String(code || msT('Unknown'));
  }

  /** "#/player/<stream>/<streamTransportUrl>/<metaTransportUrl>/<type>/<id>/<videoId>?x" -> { name, seg[], query }. */
  function parseRoute(hash) {
    var parts = String(hash || '').replace(/^#\/?/, '').split('?');
    var seg = parts[0].split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (e) { return s; }
    });
    return { name: seg[0] || 'home', seg: seg.slice(1), query: parts.slice(1).join('?') };
  }

  // ---- Skip Intro: four sources, as on the desktop ----

  var SEGMENT_TYPES = ['intro', 'recap', 'credits', 'preview'];
  var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
  /**
   * Skip segments of an episode or film as { type, start, end } in milliseconds; end null = until the end.
   * Takes the raw answers of IntroDB (one object per type), TheIntroDB (lists per type), AniSkip (op, ed,
   * recap in seconds) and SkipDB (one object per type under "segments"); any may be null. Per segment type the first source that knows it wins, in that order.
   */
  function skipSegments(introdb, tidb, aniskip, skipdb) {
    var a = {}, b = {}, c = {}, d = {};
    var perType = function (answer, into) { [['intro', 'intro'], ['recap', 'recap'], ['outro', 'credits'], ['preview', 'preview']].forEach(function (pair) {
      var s = answer && answer[pair[0]];
      if (!s || typeof s !== 'object') return;
      var start = num(s.start_sec) !== null ? s.start_sec * 1000 : num(s.start_ms), end = num(s.end_sec) !== null ? s.end_sec * 1000 : num(s.end_ms);
      if (start !== null) into[pair[1]] = { start: start, end: end };
    }); };
    perType(introdb, a);
    perType(skipdb && skipdb.segments, d);
    SEGMENT_TYPES.forEach(function (type) {
      var s = ((tidb && tidb[type]) || [])[0];
      if (s) b[type] = { start: s.start_ms == null ? 0 : s.start_ms, end: s.end_ms == null ? null : s.end_ms };
    });
    ((aniskip && aniskip.found && aniskip.results) || []).forEach(function (r) {
      var type = { op: 'intro', ed: 'credits', recap: 'recap' }[String(r.skipType || r.skip_type).toLowerCase()], i = r.interval || {};
      var start = num(i.startTime != null ? i.startTime : i.start_time), end = num(i.endTime != null ? i.endTime : i.end_time);
      if (type && !c[type] && start !== null && end !== null && end > start) c[type] = { start: start * 1000, end: end * 1000 };
    });
    return SEGMENT_TYPES.map(function (type) {
      var s = a[type] || b[type] || c[type] || d[type];
      return s && { type: type, start: s.start, end: s.end };
    }).filter(Boolean);
  }
  /**
   * Who a video is, for the skip services: { imdb, tmdb, season, episode }. Only Cinemeta titles have an IMDb id
   * as their own id; with other catalogs it is in the video id ("tt0944947:1:2" under a "tmdb:1399" title) or in
   * the IMDb link of the meta. season/episode are 0 for films and for Kitsu's absolute episode numbers.
   */
  function mediaIds(metaId, videoId, meta) {
    var texts = [videoId, metaId].concat(meta ? [meta.id].concat((meta.links || []).map(function (l) { return l.category === 'imdb' ? l.url : ''; })) : []);
    var imdb = null, tmdb = null, parts = String(videoId || '').split(':'), n = parts.length;
    texts.forEach(function (t) {
      var tt = /tt\d{7,8}/i.exec(String(t || '')), id = /(?:^|:)tmdb:(\d+)/i.exec(String(t || ''));
      if (!imdb && tt) imdb = tt[0].toLowerCase();
      if (!tmdb && id) tmdb = Number(id[1]);
    });
    var numbered = n >= 3 && !/^kitsu$/i.test(parts[0]), season = numbered ? Number(parts[n - 2]) : 0, episode = numbered ? Number(parts[n - 1]) : 0;
    return season > 0 && episode > 0 ? { imdb: imdb, tmdb: tmdb, season: season, episode: episode } : { imdb: imdb, tmdb: tmdb, season: 0, episode: 0 };
  }
  /** AniSkip knows anime by MyAnimeList id and episode number. Ids: "kitsu:7442:3", "mal:21:3", "tt0388629:1:3". */
  function animeIds(metaId, videoId) {
    var both = metaId + ' ' + videoId, parts = String(videoId || '').split(':');
    var kitsu = /(?:^|[\s:])kitsu:(\d+)/i.exec(both), mal = /(?:^|[\s:])mal:(\d+)/i.exec(both);
    var episode = parts.length < 3 ? 1 : Number(parts[parts.length - 1]);
    // shortcut: with an IMDb id only season 1 is asked for; later seasons are separate MyAnimeList entries
    // that need the absolute-episode mapping of the desktop app. Kitsu ids have no such problem.
    if (/^tt\d+$/.test(parts[0]) && parts.length === 3 && Number(parts[1]) !== 1) episode = null;
    return { kitsu: kitsu ? Number(kitsu[1]) : null, mal: mal ? Number(mal[1]) : null, episode: episode > 0 ? episode : null };
  }
  /** The MyAnimeList id from a Jikan title search: exact title and year beat exact title, that beats the year, that beats the first hit. */
  function pickMal(entries, title, year) {
    var needle = String(title || '').trim().toLowerCase(), best = null, bestScore = -1;
    (entries || []).forEach(function (e) {
      if (!(e && e.mal_id > 0)) return;
      var titles = [e.title, e.title_english, e.title_japanese].concat((e.titles || []).map(function (t) { return t && t.title; }));
      var exact = titles.some(function (t) { return String(t || '').toLowerCase() === needle; });
      var sameYear = !!year && (e.year || (((e.aired || {}).prop || {}).from || {}).year) === year;
      var score = (exact ? 2 : 0) + (sameYear ? 1 : 0);
      if (score > bestScore) { best = e.mal_id; bestScore = score; }
    });
    return best;
  }
  /**
   * What is sent when the user submits a skip time. c: { segment, start, end (ms or null), duration (ms),
   * imdb, tmdb, season, episode }. Returns { error } or { theintrodb, introdb }: the request body per service,
   * null where that service cannot take this segment.
   */
  function submitBodies(c) {
    var opening = c.segment === 'intro' || c.segment === 'recap', episode = c.season > 0 && c.episode > 0;
    if (opening && c.end == null) return { error: msT('Mark where the {segment} ends.', { segment: msT(c.segment) }) };
    if (!opening && c.start == null) return { error: msT('Mark where the {segment} starts.', { segment: msT(c.segment) }) };
    var start = c.start == null ? 0 : c.start, end = c.end == null ? c.duration : c.end;
    if (!(end > start)) return { error: msT('The end must be after the start.') };
    var tidb = null, idb = null;
    if (c.tmdb) {
      tidb = { type: episode ? 'tv' : 'movie', segment: c.segment, video_duration_ms: Math.round(c.duration), tmdb_id: c.tmdb };
      if (c.imdb) tidb.imdb_id = c.imdb;
      if (episode) { tidb.season = c.season; tidb.episode = c.episode; }
      if (c.start != null) tidb.start_ms = Math.round(c.start);
      if (c.end != null) tidb.end_ms = Math.round(c.end);
    }
    // IntroDB: episodes with an IMDb id only, and it has no previews.
    if (c.imdb && episode && c.segment !== 'preview') {
      idb = { segment_type: c.segment === 'credits' ? 'outro' : c.segment, imdb_id: c.imdb, season: c.season, episode: c.episode, start_sec: start / 1000, end_sec: end / 1000 };
      if (c.tmdb) idb.tmdb_id = c.tmdb;
    }
    return { theintrodb: tidb, introdb: idb };
  }

  // ---- metadata ----

  /** Rating badges [{ key, label, value }] from an MDBList answer, formatted like the ratings bar of the desktop. */
  function ratingBadges(mdblist) {
    var FORMATS = { imdb: ['IMDb', 1], tomatoes: ['RT', '%'], metacritic: ['MC', ''], tmdb: ['TMDb', '%'], trakt: ['Trakt', '%'], letterboxd: ['LB', 1] };
    var ALIAS = { rottentomatoes: 'tomatoes', rt: 'tomatoes' }, out = {};
    ((mdblist && mdblist.ratings) || []).forEach(function (r) {
      var key = String(r.source || '').toLowerCase();
      key = ALIAS[key] || key;
      var f = FORMATS[key], value = num(r.value), score = num(r.score);
      if (!f || out[key]) return;
      if (f[1] === 1) { if (value > 0) out[key] = value.toFixed(1); }
      else if (score > 0 || value > 0) out[key] = Math.round(score > 0 ? score : key === 'tmdb' ? value * 10 : value) + f[1];
    });
    return Object.keys(FORMATS).filter(function (k) { return out[k]; }).map(function (k) { return { key: k, label: FORMATS[k][0], value: out[k] }; });
  }
  /** A real IMDb score ("7.4"), or null for what catalogs carry when there is none ("N/A", ""). */
  function imdbScore(text) {
    var v = parseFloat(String(text == null ? '' : text).replace(',', '.'));
    return v > 0 && v <= 10 ? v.toFixed(1) : null;
  }
  /**
   * A card's picture at about the size it is shown (a poster is 188 px wide). Catalogs hand out 500-680 px posters
   * and 1280 px backgrounds: decoding dozens of those at once froze the board on the TV while it slid fast.
   */
  function cardArt(url) {
    return String(url || '')
      .replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(w500|w780|original|w600_and_h900_bestv2)\//, '$1w342/')
      .replace(/^(https:\/\/artworks\.thetvdb\.com\/banners\/(?:.*\/)?posters\/[^/._]+)\.jpg$/, '$1_t.jpg')
      .replace(/^(https:\/\/static\.tvmaze\.com\/uploads\/images\/)original_untouched\//, '$1medium_landscape/') // episode stills, 1920 px wide
      .replace(/^(https:\/\/images\.metahub\.space\/background\/)medium\//, '$1small/');
  }
  /**
   * The board's backdrop or a title logo at screen size. TMDB's "original" is up to 4K for a backdrop and was once
   * a 14481 px wide logo: decoding it held the TV's screen still for 3-4 s while the hover panel came in.
   */
  function screenArt(url, logo) {
    return String(url || '').replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)original\//, logo ? '$1w500/' : '$1w1280/');
  }
  /** The score of an IMDb Ratings addon answer: a stream whose text reads "IMDb: 9.1/10". Null without one. */
  function imdbAddonScore(answer) {
    var streams = (answer && answer.streams) || [];
    for (var i = 0; i < streams.length; i++) {
      var m = /IMDb\s*:\s*(\d+(?:[.,]\d+)?)\s*\/\s*10/i.exec((streams[i].description || '') + '\n' + (streams[i].name || ''));
      if (m && imdbScore(m[1])) return imdbScore(m[1]);
    }
    return null;
  }
  /**
   * Skip segments from the chapters of the file ([{ start, end, title }], ms), for when the skip services know
   * none: chapters named like an opening, ending, recap or preview ("Opening", "OP", "Intro", "ED", "Credits"…).
   * A chapter without an end lasts until the next one (the last: until the end of the video, end null).
   */
  function chapterSegments(chapters) {
    var names = [['intro', /^(opening|intro|op)(\b|\d)/i], ['credits', /^(ending|outro|ed|credits|end credits)(\b|\d)/i],
      ['recap', /^(recap|previously)\b/i], ['preview', /^(preview|next episode|next time)\b/i]];
    var list = (chapters || []).slice().sort(function (a, b) { return a.start - b.start; }), out = [];
    list.forEach(function (c, i) {
      var title = String(c.title || '').trim(), hit = names.filter(function (n) { return n[1].test(title); })[0];
      if (!hit || out.some(function (s) { return s.type === hit[0]; })) return;
      var end = c.end != null && c.end > c.start ? c.end : list[i + 1] ? list[i + 1].start : null;
      out.push({ type: hit[0], start: c.start, end: end, chapter: true });
    });
    return out;
  }
  /** The segment the player is in at time t (ms), if any. The last second does not count: nothing left to skip. */
  function segmentAt(segments, t, duration) {
    for (var i = 0; i < segments.length; i++) {
      var end = segments[i].end == null || (duration > 0 && segments[i].end > duration) ? duration : segments[i].end;
      if (t >= segments[i].start && t < end - 1000) return segments[i];
    }
    return null;
  }
  /** Where skipping a segment jumps to (ms). Credits jump to the episode end when creditsToEnd is on. */
  function skipTarget(segment, duration, creditsToEnd) {
    var d = duration || 0;
    return segment.end == null || (creditsToEnd && segment.type === 'credits' && d > 0) ? Math.max(0, d - 1000) : segment.end;
  }

  /**
   * After a skip ({ type, from }), the guard that keeps that segment's button away, or null once it ends. Players
   * report the target first and then stale pre-seek times inside the segment, for as long as the seek takes, so the
   * guard holds outside the segment too; it ends in another segment or well before the skip (a user seek clears it).
   */
  function skipGuard(skipped, raw, t) {
    return skipped && (!raw || raw.type === skipped.type) && t >= skipped.from - 1500 ? skipped : null;
  }

  // ---- Settings > Content: order and visibility of catalogs and stream addons, same storage as the desktop ----

  var CONTENT_TABS = ['board', 'discover', 'search', 'streams'];
  var strings = function (v) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : []; };
  /** localStorage['mystremio-content-v1'] (or null, or garbage) -> { board, discover, search, streams }, each { order: [], hidden: [] }. */
  function contentPrefs(raw) {
    var stored = null, out = {};
    try { stored = JSON.parse(raw || '{}'); } catch (e) { /* garbage counts as empty */ }
    CONTENT_TABS.forEach(function (tab) {
      var t = (stored && stored[tab]) || {};
      out[tab] = { order: strings(t.order), hidden: strings(t.hidden) };
    });
    return out;
  }
  function catalogKey(transportUrl, type, id) { return transportUrl + '|' + type + '|' + id; }
  /** Items in the user's order: saved keys first, the rest in source order. -> [{ item, key, hidden, index }], index = place in items. */
  function arrange(items, keyOf, tabPrefs) {
    var place = function (r) { var p = tabPrefs.order.indexOf(r.key); return p < 0 ? Infinity : p; };
    return (items || []).map(function (item, index) { var key = keyOf(item); return { item: item, key: key, hidden: tabPrefs.hidden.indexOf(key) >= 0, index: index }; })
      .sort(function (a, b) { var pa = place(a), pb = place(b); return pa === pb ? a.index - b.index : pa - pb; });
  }
  function withTab(prefs, tab, patch) {
    var next = {};
    CONTENT_TABS.forEach(function (t) { next[t] = prefs[t]; });
    next[tab] = { order: patch.order || prefs[tab].order, hidden: patch.hidden || prefs[tab].hidden };
    return next;
  }
  /** Moves key by delta places (-1 = up) in the list as shown; the whole shown order is saved, as on the desktop. */
  function moveContent(prefs, tab, keysInCurrentOrder, key, delta) {
    var keys = keysInCurrentOrder.slice(), from = keys.indexOf(key), to = from + delta;
    if (from < 0 || to < 0 || to >= keys.length) return prefs;
    keys.splice(to, 0, keys.splice(from, 1)[0]);
    return withTab(prefs, tab, { order: keys });
  }
  function toggleContent(prefs, tab, key) {
    var hidden = prefs[tab].hidden;
    return withTab(prefs, tab, { hidden: hidden.indexOf(key) >= 0 ? hidden.filter(function (k) { return k !== key; }) : hidden.concat(key) });
  }
  // Manifests list extras either in full or as extraRequired / extraSupported names.
  function extrasOf(catalog) {
    if (Array.isArray(catalog.extra)) return catalog.extra;
    var required = catalog.extraRequired || [];
    return required.map(function (name) { return { name: name, isRequired: true }; })
      .concat((catalog.extraSupported || []).filter(function (name) { return required.indexOf(name) < 0; }).map(function (name) { return { name: name }; }));
  }
  function requiredOf(catalog) { return extrasOf(catalog).filter(function (e) { return e.isRequired; }); }
  /** Whether a catalog of a manifest belongs on the tab ('board' | 'discover' | 'search'): the rules of the core. */
  function showsOn(tab, catalog) {
    var extras = extrasOf(catalog), required = requiredOf(catalog);
    if (tab === 'board') return !required.length && !extras.some(function (e) { return e.name === 'lastVideosIds' || e.name === 'calendarVideosIds'; });
    if (tab === 'discover') return required.every(function (e) { return Array.isArray(e.options) && e.options.length > 0; });
    if (tab === 'search') return extras.some(function (e) { return e.name === 'search'; }) && required.every(function (e) { return e.name === 'search'; });
    return false;
  }
  /**
   * The catalog Discover opens without one in the address: the first shown one of Settings > Content, with the first
   * option of each required extra. addons: ctx.profile.addons. -> { base, path: { resource, type, id, extra } } or null.
   */
  function firstDiscoverRequest(addons, prefs) {
    var catalogs = [];
    (addons || []).forEach(function (addon) {
      ((addon.manifest || {}).catalogs || []).forEach(function (catalog) { if (showsOn('discover', catalog)) catalogs.push({ addon: addon, catalog: catalog }); });
    });
    var first = arrange(catalogs, function (c) { return catalogKey(c.addon.transportUrl, c.catalog.type, c.catalog.id); }, prefs.discover || prefs)
      .filter(function (r) { return !r.hidden; })[0];
    if (!first) return null;
    var catalog = first.item.catalog;
    return { base: first.item.addon.transportUrl, path: { resource: 'catalog', type: catalog.type, id: catalog.id,
      extra: requiredOf(catalog).map(function (e) { return [e.name, e.options[0]]; }) } };
  }
  /**
   * One-time import of the old TV board prefs (keys "manifest.id/type/id"). rows: [{ oldKey, key }] of the board's
   * catalogs. Old hides are added; the old order is taken only while no new one is saved.
   */
  function migrateBoardRows(prefs, rows, oldHidden, oldOrder) {
    var map = function (oldKeys) {
      var out = [];
      (oldKeys || []).forEach(function (old) { rows.forEach(function (r) { if (r.oldKey === old && out.indexOf(r.key) < 0) out.push(r.key); }); });
      return out;
    };
    var board = prefs.board, hidden = board.hidden.concat(map(oldHidden).filter(function (k) { return board.hidden.indexOf(k) < 0; }));
    return withTab(prefs, 'board', { order: board.order.length ? board.order : map(oldOrder), hidden: hidden });
  }

  /** Stream group of an addon on the title page: what the user did last wins, else open when alone or holding the last used stream. */
  function groupOpen(savedMap, name, groupCount, hasLastUsed) {
    var saved = savedMap && Object.prototype.hasOwnProperty.call(savedMap, name) ? savedMap[name] : null;
    return typeof saved === 'boolean' ? saved : groupCount === 1 || !!hasLastUsed;
  }

  // ---- Stream UI plugin: the stream groups of the title page ----

  /** The Debrid Search addons the Stream UI plugin can put into one group (as isMergeDebridSearchAddon on Windows). */
  function isDebridSearch(name) {
    var n = String(name || '').trim().replace(/\s+/g, ' ');
    return /^(?:intelligent\s+)?debrid\s+search$/i.test(n) || /^stremthru\s*store$/i.test(n) ||
      /^store\s*\|?\s*(?:rd|tb|ad|pm|dl)\b/i.test(n) || /^store(?:rd|tb)$/i.test(n);
  }
  /**
   * One group per addon, in the order given; with merge the Debrid Search addons share one group named "Debrid Search",
   * where the first of them stands. rows: [{ name, key, list }] -> [{ name, key, items: [{ row, stream, i }] }].
   */
  function streamGroups(rows, merge) {
    var out = [], debrid = null;
    rows.forEach(function (r) {
      var items = r.list.map(function (x, i) { return { row: r, stream: x, i: i }; });
      if (merge && isDebridSearch(r.name)) {
        if (debrid) { debrid.items = debrid.items.concat(items); return; }
        debrid = { name: 'Debrid Search', key: 'debrid-search', items: items };
        return out.push(debrid);
      }
      out.push({ name: r.name, key: r.key, items: items });
    });
    return out;
  }

  // ---- tracks: what the title remembers (player.streamState), then the settings, then the favourites ----

  function byLang(tracks, code) {
    return code ? tracks.filter(function (t) { return lang(t.lang) === code; })[0] || null : null;
  }
  // The remembered track, while it still is the remembered language (track ids are reused between files).
  function savedTrack(tracks, saved) {
    var hit = saved && saved.id != null ? tracks.filter(function (t) { return t.id === saved.id; })[0] : null;
    return hit && (!lang(saved.language) || lang(hit.lang) === lang(saved.language)) ? hit : null;
  }
  /**
   * The audio track to switch to, or null to leave the player's choice. undecodable: audioCaps().undecodable; a track
   * of such a codec is passed over while another one can be played, also at the cost of the language: sound first.
   */
  function pickAudioTrack(tracks, streamState, settingsLang, favourites, undecodable) {
    var saved = (streamState && streamState.audioTrack) || null, all = tracks || [];
    var usable = all.filter(function (t) {
      return !undecodableAudio(t.codec, undecodable);
    });
    var skipped = usable.length > 0 && usable.length < all.length, pool = usable.length ? usable : all;
    var hit = savedTrack(pool, saved), codes = [saved && saved.language, settingsLang].concat(favourites || []);
    for (var i = 0; !hit && i < codes.length; i++) hit = byLang(pool, lang(codes[i]));
    return hit || (skipped ? pool[0] : null);
  }
  // What kinds of subtitles there are, in the order that serves without a wish (subtitleKinds.ts of the web UI has the same rules).
  var SUB_KINDS = ['full', 'sdh', 'signs', 'forced', 'commentary'];
  /**
   * The kind of a subtitle track, from its name and the flags of the file ({ forced, hearing, commentary }). A name says
   * more than a flag (full anime tracks are often marked forced); a track that says nothing counts as full.
   */
  function subtitleKind(label, flags) {
    var f = flags || {}, text = String(label || ''), url = /^[a-z]+:\/\//i.test(text);
    if (url) { text = text.split(/[?#]/)[0].split('/').pop(); try { text = decodeURIComponent(text); } catch (e) { /* as it is */ } }
    text = text.toLowerCase().replace(/[._-]+/g, ' ').replace(/\bno[nt] forced\b/g, '');
    if (!url && /comment/.test(text)) return 'commentary';
    if (/\b(sdh|cc|hoh)\b|[[(]hi[\])]|closed ?caption|hearing|\bdeaf\b|hörgesch|gehörlos|malentendant|sourds|sordos|non udenti/.test(text)) return 'sdh';
    if (!url && /\b(?!hindi)[a-z]{3,} hi$/.test(text)) return 'sdh'; // "English HI", not Hindi's code
    // Before full: "Foreign Dialogue".
    if (!url && /\b(foreign|non english) (parts?|dialogues?|languages?|only)\b|fremdsprach/.test(text)) return 'forced';
    // Not from a file name: a title may well have "Song" in it.
    if (!url && /\b(full|complete|dialogues?|vollständig|komplett|complets?|completos?)\b/.test(text)) return 'full';
    if (!url && /\bsigns?\b|\bsongs?\b|\bs ?& ?s\b|karaoke|schilder/.test(text)) return 'signs';
    if (/\bforced\b|forcé|forzad|forzat|forçad|erzwungen/.test(text)) return 'forced';
    return f.commentary ? 'commentary' : f.hearing ? 'sdh' : f.forced ? 'forced' : 'full';
  }
  /**
   * Subtitles to show by themselves: { embedded, track }, { off: true } or null (leave as is). The tracks carry their
   * kind (subtitleKind). In this order: what was picked for this title (off, that track, its language and kind); the
   * wanted kinds for the language of the audio (order, a list of SUB_KINDS, may end in 'off': then nothing else is
   * tried); the language from Settings and the favourites, which count only while Settings name a language.
   * A track of the file beats one of an addon, unless an addon track was picked last. Among the
   * wanted kinds the order comes first: the file only wins between tracks of the same kind.
   */
  function pickSubtitleTrack(embedded, extra, streamState, settingsLang, favourites, audioLang, order) {
    var st = streamState || {}, saved = st.subtitleTrack || null, inFile = embedded || [], fromAddon = extra || [];
    if (st.subtitlesEnabled === false) return { off: true };
    var first = !saved || !!saved.embedded, exact = savedTrack(first ? inFile : fromAddon, saved);
    var wanted = order && order.length ? order : null, own = lang(saved && saved.language), audio = lang(audioLang);
    // Picks saved before kinds existed have none: their id may be another kind of track here, so the wanted kinds go first.
    if (exact && (saved.kind ? (exact.kind || 'full') === saved.kind : !(wanted && own === audio))) return { embedded: first, track: exact };
    var find = function (code, kinds) {
      for (var i = 0; code && i < 2; i++) {
        var list = (i === 0) === first ? inFile : fromAddon;
        for (var k = 0; k < kinds.length; k++) {
          var hit = list.filter(function (t) { return lang(t.lang) === code && (t.kind || 'full') === kinds[k]; })[0];
          if (hit) return { embedded: list === inFile, track: hit };
        }
      }
      return null;
    };
    var findWanted = function () {
      return wanted.reduce(function (hit, kind) { return hit || find(audio, [kind]); }, null);
    };
    var pick = (saved && saved.kind && find(own, [saved.kind])) || (!(wanted && own === audio) && find(own, SUB_KINDS)) || (wanted && findWanted());
    if (pick) return pick;
    if (wanted && wanted.indexOf('off') >= 0) return { off: true };
    var codes = settingsLang ? [settingsLang].concat(favourites || []) : [];
    for (var i = 0; !pick && i < codes.length; i++) pick = find(lang(codes[i]), SUB_KINDS);
    return pick || (wanted || !settingsLang ? { off: true } : null);
  }
  /** The part of player.streamState a manual pick changes. kind: 'audio' | 'embedded' | 'extra' (subtitles) | 'off'; no track = off. */
  function streamStatePatch(kind, track) {
    if (kind === 'off' || !track) return { subtitlesEnabled: false };
    var code = lang(track.lang), ref = { id: track.id };
    if (kind === 'audio') { if (code) ref.language = code; return { audioTrack: ref }; }
    ref.embedded = kind === 'embedded';
    if (code) ref.language = code;
    if (track.kind) ref.kind = track.kind;
    return { subtitleTrack: ref, subtitlesEnabled: true };
  }

  /** The content of a Loadable ({ type: 'Ready', content }) of the core, or null while it loads or failed. */
  function readyContent(loadable) {
    return loadable && loadable.type === 'Ready' ? loadable.content : null;
  }

  var api = { RESOLUTIONS: RESOLUTIONS, QUALITIES: QUALITIES, resolution: resolution, resolutionLabel: resolutionLabel, mediaLabels: mediaLabels, cleanName: cleanName, knownLang: knownLang, streamKind: streamKind, pickStream: pickStream,
    isPerfect: isPerfect, explain: explain, skipSegments: skipSegments, chapterSegments: chapterSegments, segmentAt: segmentAt, skipTarget: skipTarget, skipGuard: skipGuard, animeIds: animeIds, pickMal: pickMal, submitBodies: submitBodies,
    ratingBadges: ratingBadges, imdbScore: imdbScore, cardArt: cardArt, screenArt: screenArt,imdbAddonScore: imdbAddonScore, mediaIds: mediaIds, formatTime: formatTime, lang: lang, langName: langName, LANG_NAMES: LANG_NAMES, NATIVE_NAMES: NATIVE_NAMES, parseRoute: parseRoute,
    contentPrefs: contentPrefs, catalogKey: catalogKey, arrange: arrange, moveContent: moveContent, toggleContent: toggleContent, showsOn: showsOn,
    firstDiscoverRequest: firstDiscoverRequest, migrateBoardRows: migrateBoardRows, groupOpen: groupOpen, pickAudioTrack: pickAudioTrack,
    pickSubtitleTrack: pickSubtitleTrack, subtitleKind: subtitleKind, SUB_KINDS: SUB_KINDS, streamStatePatch: streamStatePatch, streamTags: streamTags, streamSilent: streamSilent, streamText: streamText, audioCaps: audioCaps, unsupportedVideo: unsupportedVideo, unsupportedFile: unsupportedFile, undecodableAudio: undecodableAudio, readyContent: readyContent,
    isDebridSearch: isDebridSearch, streamGroups: streamGroups };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
