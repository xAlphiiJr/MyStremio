// The player screen. Playback is stremio-video, the player of the official Stremio apps: on a TV its
// WebOsVideo drives the hardware player and switches audio/subtitle tracks through the TV's media service.
// This file is the on-screen display, the remote keys, and the reports to stremio-core (watch progress).
(function () {
  'use strict';
  var L = window.Logic, C = window.Core, N = window.Nav, D = window.Data;
  var $ = function (id) { return document.getElementById(id); };
  var isTV = /Web0S/i.test(navigator.userAgent);
  // The simulator or a browser, not a TV (some TVs report an x86_64 platform, but all say SmartTV).
  var isDesktop = !/arm|aarch/i.test(navigator.platform) && !/SmartTV/i.test(navigator.userAgent);

  var opened = false, app = null, route = null, state = null;
  var video = null, manifest = null, props = {}, started = false, failed = false;
  var marked = '';
  var seekTarget = null, seekTimer = 0, hideTimer = 0, lastReport = 0, subtitlesSent = 0, subsPicked = false, audioPicked = false, playingSince = 0;
  var restTimer = 0, lifted = 0, formatWarned = false;

  // Tracks of the file (languages, codecs): stremio-video's WebOsVideo asks a streaming server on the TV itself
  // for them, and none runs there. With a server set up in the app (the PC's), that one request goes to it;
  // without one, the app's webOS service reads them from the head of the file (service/mkv.js).
  var TRACKS = 'http://127.0.0.1:11470/tracks/', tracksBase = null, fileTracks = [], fileVideo = null, fileSize = 0, plainFetch = window.fetch, assLater = null, nativeListed = false;
  // The ASS/SSA tracks of a file, as the player asks for them (a minute at a time), are answered by the webOS service
  // from what passed its pass-through (PASSED: the address the player loads such a video from).
  var ASS = 'http://127.0.0.1:11470/mystremio-ass/', SERVICE = 'luna://com.xalphiijr.mystremio.service', TORRENT = 'luna://com.xalphiijr.mystremio.torrent', PASSED = 'http://127.0.0.1:11471/v/';
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.indexOf(ASS) === 0) return fileAss(input);
    if (typeof input !== 'string' || input.indexOf(TRACKS) !== 0) return plainFetch.apply(window, arguments);
    var r = route, url = decodeURIComponent(input.slice(TRACKS.length));
    if (!tracksBase) return fileTrackList(url).then(function (list) {
      if (opened && route === r) { fileTracks = list; autoAudio(); assLater = { url: url, native: list, mine: list }; setTimeout(function () { if (opened && route === r) autoSubtitles(); }, 100); } // a file with PGS tracks only: the player lists none
      return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } });
    });
    return plainFetch.call(window, tracksBase + 'tracks/' + input.slice(TRACKS.length), init).then(function (response) {
      // The codecs are kept: the TV's own track list has none, and the audio choice needs them.
      response.clone().json().then(function (list) {
        if (!opened || route !== r || !Array.isArray(list)) return;
        fileTracks = list;
        autoAudio();
        fileTrackList(url).then(function (mine) { if (opened && route === r) { assLater = { url: url, native: list, mine: mine }; if (nativeListed) drawAssItself(); } }).catch(function () {});
      }).catch(function () {});
      return response;
    });
  };
  /**
   * The tracks of a file in the shape of a streaming server's /tracks, from the app's webOS service, in file order:
   * for a video through the pass-through from the head the player loads, else from a request of the service's own.
   */
  function fileTrackList(url) {
    var r = route;
    return new Promise(function (resolve, reject) {
      if (!window.webOS || !window.webOS.service) return reject(new Error('not a TV'));
      window.webOS.service.request(SERVICE, {
        method: isPassed(url) ? 'videoTracks' : 'mkvTracks',
        parameters: { url: url },
        onSuccess: function (res) {
          var list = res && res.returnValue !== false && Array.isArray(res.tracks) ? res.tracks : null;
          if (!list) return reject(new Error((res && res.errorText) || 'no track list'));
          if (opened && route === r && res.video) { fileVideo = res.video; warnPicture(); }
          if (opened && route === r) { fileSize = res.size || 0; setTimeout(showInfo, 0); } // once fileTracks is set
          if (opened && route === r && Array.isArray(res.chapters)) useChapters(res.chapters);
          if (opened && route === r && res.fonts > 0) fileFonts = res.fonts;
          // Matroska's codec ids without "S_": picture subtitles become "HDMV/PGS" and "VOBSUB", which WebOsVideo leaves out (the TV cannot draw them).
          resolve(list.map(function (t, i) { return { id: i, type: t.type, lang: t.lang, label: t.label, codec: t.type === 'text' ? t.codec.replace(/^S_/, '') : t.codec, number: t.number, channels: t.channels, ass: t.ass, forced: t.forced, hearing: t.hearing, commentary: t.commentary }; }));
        },
        onFailure: function (e) { reject(new Error(e && e.errorText)); },
      });
    });
  }
  /**
   * One window of an ASS track (url: ASS + '<track number>.ass?mediaURL=…&from=…&to=…') as an ASS file, from the lines
   * that passed the pass-through. The TV loads only some tens of seconds ahead, so a window comes back as soon as the
   * next seconds are there; if it was not complete yet, the service reports each new line of it, and the track is
   * picked again, so the player takes the window anew (it asks for each window once).
   * A failed read hands the track back to the TV's renderer (tags as text). Only the first window of a track may do
   * that: once one was read, a failing window is tried again and then shown empty, so the track stays ours.
   */
  // input path -> that track's ASS file without lines / how many windows were asked; assReady: { at (window), res } to hand the player next
  var assEmpty = {}, assAsks = {}, assReady = null;
  function fileAss(input) {
    var u = new URL(input), q = u.searchParams, key = u.pathname + '?' + q.get('mediaURL'), v = video;
    var number = parseInt(u.pathname.split('/').pop(), 10);
    var ask = function (newer) {
      return new Promise(function (resolve, reject) {
        window.webOS.service.request(SERVICE, {
          method: 'videoAss',
          parameters: { url: q.get('mediaURL'), number: number, from: +q.get('from'), to: +q.get('to'), now: props.time || 0, newer: newer },
          onSuccess: function (res) {
            if (!res || res.returnValue === false || typeof res.text !== 'string') return reject(new Error((res && res.errorText) || 'no subtitles'));
            if (styled && plainTracks[number]) res.text = plainStyle(res.text);
            assEmpty[key] = res.text.replace(/^Dialogue:.*$/gm, '');
            resolve(res);
          },
          onFailure: function (e) { reject(new Error(e && e.errorText)); },
        });
      });
    };
    // [start, end] (ms) of the lines of an answer.
    var times = function (text) {
      var list = [], re = /^Dialogue: [^,]*,(\d+):(\d+):(\d+)\.(\d+),(\d+):(\d+):(\d+)\.(\d+),/gm, m;
      var ms = function (h, mi, s, cs) { return ((+h * 60 + +mi) * 60 + +s) * 1000 + +cs * 10; };
      while ((m = re.exec(text))) list.push([ms(m[1], m[2], m[3], m[4]), ms(m[5], m[6], m[7], m[8])]);
      return list;
    };
    var now = function () { var el = document.querySelector('#pvideo video'); return el ? el.currentTime * 1000 : props.time || 0; };
    // A slow source keeps the TV only seconds ahead, so the window rarely fills up: the app keeps a request open with
    // newer, which the service answers the moment a new line of the window passes. The track is then picked again,
    // and the player takes the window anew (from assReady, at once). Picking it again clears the screen for a moment,
    // so that waits for a pause between lines, once the new line is due within 10 s (or for the line itself).
    var gen = assAsks[key] = (assAsks[key] || 0) + 1, windowKey = key + '#' + q.get('from');
    var current = function (on) { return video === v && assAsks[key] === gen && props.selectedSubtitlesTrackId === on; };
    var listen = function (had, seen) {
      var on = props.selectedSubtitlesTrackId;
      if (!current(on) || assSources[on] !== number) return;
      ask(seen).then(function (res) {
        if (!current(on)) return;
        var all = times(res.text), fresh = all.filter(function (l) { return had.indexOf(l[0]) < 0; });
        if (!fresh.length) { if (!res.complete) listen(had, all.length); return; }
        var next = Math.min.apply(null, fresh.map(function (l) { return l[0]; }));
        (function pick() {
          if (!current(on)) return;
          var t = now(), showing = all.some(function (l) { return l[0] <= t && t < l[1]; });
          if (next - t > 300 && (showing || next - t > 10000)) return setTimeout(pick, 100);
          assReady = { at: windowKey, res: res };
          setProp('selectedSubtitlesTrackId', null);
          setProp('selectedSubtitlesTrackId', on);
        })();
      }).catch(function () {});
    };
    var ready = assReady && assReady.at === windowKey ? assReady.res : null;
    assReady = null;
    return (ready ? Promise.resolve(ready) : ask(-1)).then(function (res) {
      if (!res.complete) { var all = times(res.text); listen(all.map(function (l) { return l[0]; }), all.length); }
      return res.text;
    }).catch(function (error) {
      if (!(key in assEmpty)) throw error;
      return new Promise(function (resolve) { setTimeout(resolve, 3000); }).then(function () { return ask(-1); })
        .then(function (res) { return res.text; }, function () { return assEmpty[key]; });
    }).then(function (text) { return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } }); });
  }
  var assSources = {}; // trackId -> Matroska track number, of the tracks handed to the player (drawAssItself)
  // styled: Stremio's "ASS styling" setting for this playback (the player then draws ASS tracks on a canvas with their own
  // styles and the file's fonts); plainTracks: track numbers of SRT/WebVTT tracks; fileFonts: how many fonts the file has.
  var styled = false, plainTracks = {}, fileFonts = 0;
  /**
   * With ASS styling on, the player draws every track it reads on its canvas, SRT too: its Default style then takes
   * the look from the subtitle settings (size, colour, background, bold, position), as the plain renderer would.
   */
  function plainStyle(text) {
    var s = Object.assign({}, app.settings(), look), hex = function (c, fallback) {
      var m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(c || '')) || /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(fallback);
      var alpha = 255 - parseInt(m[2] || 'FF', 16); // ASS: 00 opaque
      var two = function (n) { return ('0' + n.toString(16)).slice(-2).toUpperCase(); };
      return '&H' + two(alpha) + m[1].slice(4, 6).toUpperCase() + m[1].slice(2, 4).toUpperCase() + m[1].slice(0, 2).toUpperCase();
    };
    var box = !/00$/.test(String(s.subtitlesBackgroundColor || '#00000000'));
    var style = 'Style: Default,Arial,' + Math.round(54 * (s.subtitlesSize || 100) / 100) + ',' + hex(s.subtitlesTextColor, '#FFFFFF') + ',&H000000FF,' +
      (box ? hex(s.subtitlesBackgroundColor, '#000000B3') : '&H00000000') + ',&H00000000,' + (s.subtitlesBold ? -1 : 0) + ',0,0,0,100,100,0,0,' +
      (box ? 3 : 1) + ',' + (box ? 8 : 3) + ',0,2,40,40,' + Math.max(20, Math.round(10.8 * (s.subtitlesOffset || 0))) + ',1';
    return text.replace(/^Style: Default,.*$/m, style).replace(/^\[Script Info\]$/m, '[Script Info]\nPlayResX: 1920\nPlayResY: 1080');
  }
  /**
   * The TV's own renderer prints the style tags of ASS/SSA tracks ({\fad(0,250)\move(…)}) as text. stremio-video draws
   * such a track itself, without the tags, once it knows where to read it (addEmbeddedASSSources, the way Stremio's
   * streaming server feeds it): a source under the id of the TV's track takes that track over. If its first read fails, the
   * player goes back to the TV's renderer. Runs once WebOsVideo has listed the tracks itself (it switches its first one on
   * then): sources handed over before that are listed as tracks of their own and the TV keeps drawing.
   * assLater: { url, native (the track list WebOsVideo got), mine (the service's, with track numbers) }.
   */
  function drawAssItself() {
    var a = assLater;
    assLater = null;
    if (!a || !video || !isPassed(a.url)) return; // without the pass-through the TV draws them (reading them would cost the source requests)
    var text = function (t) { return t && t.type === 'text'; }, nativeTexts = a.native.filter(text), myTexts = a.mine.filter(text), sources = [], url = a.url;
    // The fonts attached to the file, served by the pass-through (/f/<token>/<index>) for the canvas renderer.
    var fonts = [];
    for (var i = 0; styled && i < fileFonts; i++) fonts.push(url.replace(/\/v\/([0-9a-f]+)\/.*$/, '/f/$1/') + i);
    nativeTexts.filter(function (t) { return ['HDMV/PGS', 'VOBSUB'].indexOf(t.codec || '') < 0; }).forEach(function (t, k) {
      var m = myTexts[nativeTexts.indexOf(t)];
      if (m && m.ass) assSources['EMBEDDED_' + k] = m.number;
      if (m && m.ass && !/ASS|SSA/.test(m.codec)) plainTracks[m.number] = true;
      if (m && m.ass) sources.push({ trackId: 'EMBEDDED_' + k, codec: /SSA$/.test(m.codec) ? 'ssa' : 'ass', lang: m.lang, label: m.label, fonts: fonts, windowed: true,
        url: ASS + m.number + '.ass?mediaURL=' + encodeURIComponent(url) });
    });
    if (!sources.length) return;
    video.dispatch({ type: 'command', commandName: 'addEmbeddedASSSources', commandArgs: { sources: sources } });
    // A track the TV switched on by itself moves over to the player (picking it again is a no-op once it is there).
    var v = video;
    setTimeout(function () {
      if (video !== v) return;
      autoSubtitles(); // the TV reports its own track after the pick
      var on = !subsPicked && subsWanted !== undefined ? subsWanted : props.selectedSubtitlesTrackId;
      if (sources.some(function (s) { return s.trackId === on; })) setProp('selectedSubtitlesTrackId', on);
    }, 500);
  }

  /**
   * PGS picture subtitles (Blu-ray remuxes): the TV cannot draw them, so WebOsVideo leaves them out. Through the
   * pass-through the service keeps their display sets from the passing video ("videoPgs") and src/pgs.js paints them.
   * pgsOn: { number, renderer, have (time of the newest set fetched), timer } while one is shown.
   */
  var pgsOn = null;
  function pgsTracks() {
    return passed ? fileTracks.filter(function (t) { return t && t.type === 'text' && t.codec === 'HDMV/PGS'; }) : [];
  }
  function pgsStop() {
    if (!pgsOn) return;
    clearTimeout(pgsOn.timer);
    clearInterval(pgsOn.watch);
    pgsOn.renderer.destroy();
    pgsOn = null;
  }
  function pgsStart(number) {
    pgsStop();
    var on = pgsOn = { number: number, renderer: window.Pgs.create($('pvideo')), have: -1, at: null, ask: 0, timer: 0, watch: 0 }, v = video;
    on.renderer.opacity(app.pref('subsOpacity'));
    // After the first answer for a place the app keeps a request open with newer, which the service answers the
    // moment a new set has passed whole; a seek (time far from where it asked) asks anew at once.
    var poll = function () {
      if (pgsOn !== on || video !== v) return;
      clearTimeout(on.timer);
      var t = props.time || 0, seeked = on.at === null || (on.have >= 0 && (on.have < t - 70000 || on.have > t + 70000));
      if (seeked) { on.renderer.clear(); on.have = -1; }
      var from = on.have >= 0 ? on.have + 1 : Math.max(0, t - 5000), ask = ++on.ask, args = { url: passed, number: number, from: from, to: t + 60000, now: t };
      if (!seeked) args.newer = on.have;
      on.at = t;
      serviceCall('videoPgs', args, function (res) {
        if (pgsOn !== on || on.ask !== ask) return;
        if (res && res.sets && res.sets.length) {
          on.renderer.add(res.sets);
          on.have = Math.max(on.have, res.sets[res.sets.length - 1].time);
          on.renderer.draw(props.time || 0);
        }
        on.timer = setTimeout(poll, res && res.returnValue !== false ? 0 : 2000);
      });
    };
    on.watch = setInterval(function () {
      var t = props.time || 0;
      if (on.at !== null && (t < on.at - 5000 || t > on.at + 50000)) { on.at = null; poll(); }
    }, 500);
    poll();
  }

  // The pulsing logo is the loading sign; "Loading…" / "Buffering…" only stand in while no logo is shown.
  // slow: the speed hint, text with a warning sign (player.css). DOTS in a text marks where dots count 1-2-3.
  var DOTS = '\u0001', dotsTimer = 0, dotsN = 0;
  function status(text, slow) {
    if ((text === msT('Loading…') || text === msT('Buffering…')) && $('pload').classList.contains('art')) text = '';
    var el = $('pstatus'), parts = (text || '').split(DOTS);
    clearInterval(dotsTimer);
    el.textContent = parts[0];
    el.classList.toggle('slow', !!(slow && text));
    if (parts.length < 2) return;
    var dots = document.createElement('span');
    dots.className = 'dots';
    el.appendChild(dots);
    el.appendChild(document.createTextNode(parts[1]));
    var tick = function () { dots.textContent = '...'.slice(0, dotsN++ % 3 + 1); };
    tick();
    dotsTimer = setInterval(tick, 500);
  }
  /** The loading screen (backdrop + pulsing title logo) until the first frame; never again for this video. */
  function loadScreen(on) {
    $('pload').hidden = !on;
    $('player').classList.toggle('loading', on);
    $('pload').classList.remove('art');
    if (!on) Array.prototype.forEach.call($('pload').querySelectorAll('img'), function (i) { i.removeAttribute('src'); });
  }
  /** Fills only what is still empty: the route's IMDb art comes first, the meta's art is the fallback. */
  function loadArt(bg, logo) {
    var b = $('pload').querySelector('.bg'), l = $('pload').querySelector('.logo');
    if (bg && !b.getAttribute('src')) { b.onerror = function () { b.removeAttribute('src'); }; b.src = bg; }
    if (logo && !l.getAttribute('src')) { l.onerror = function () { l.onerror = null; l.src = 'stremio_symbol.png'; };
      l.onload = function () { if ($('pload').hidden) return; $('pload').classList.add('art'); status($('pstatus').textContent); };
      l.src = logo;
    }
  }
  function setProp(name, value) { if (video) video.dispatch({ type: 'setProp', propName: name, propValue: value }); }
  function core(action, args) {
    C.dispatch({ action: 'Player', args: args === undefined ? { action: action } : { action: action, args: args } }, 'player');
  }

  // ---- on-screen display ----

  function hideOsd() {
    clearTimeout(hideTimer);
    $('osd').classList.add('hide');
    liftSubtitles();
    syncSkips();
    // The hidden bar keeps the focus, so the next key press lands in key(); a skip button on screen gets it instead.
    N.focus($('pskip').hidden || $('pskips').classList.contains('hide') ? $('seek') : $('pskip'));
  }
  function showOsd() {
    $('osd').classList.remove('hide');
    updateBar();
    liftSubtitles();
    syncSkips();
    wake();
    clearTimeout(hideTimer);
    hideTimer = setTimeout(autoHide, 6000);
  }
  /**
   * Paused (for a minute, see wake) or failed, the display stays; while playing it goes away by itself. A side panel (Cast, Submit timestamp)
   * or a dialog keeps it up (hiding it moves the focus to the bar): it waits for them to close and then stays the full time again.
   */
  function autoHide() {
    if (!opened || props.paused || failed) return;
    var free = function () { return $('menu').hidden && $('dialog').hidden; };
    if (free()) return hideOsd();
    hideTimer = setTimeout(function () { if (free()) showOsd(); else autoHide(); }, 500);
  }
  /** Subtitles stand above the display while it is up, not behind its buttons. */
  function liftSubtitles() {
    // Above the Player Info too, where it is shown (in percent of the 1080 px stage).
    var shown = !$('osd').classList.contains('hide'), top = shown && !$('pinfo').hidden ? 1080 - $('pbot').offsetTop - $('pinfo').offsetTop : 0;
    var up = shown ? Math.max(25, Math.ceil((top + 16) / 10.8)) : 0;
    $('toast').style.setProperty('--toast-bottom', Math.max(312, top + 24) + 'px'); // notices too (player.css)
    // The TV draws the subtitles itself in five steps of position only, so there they stay put rather than jump.
    if (!manifest || up === lifted || tvDraws()) return;
    lifted = up;
    setProp('subtitlesOffsetMinimum', up);
  }
  /**
   * The Player Info plugin: paused, the title with what is known about picture, sound, subtitles and source, above the
   * bar (its texts: Logic.mediaLabels). webOS knows the file from its service, Android TV from mpv (tv-shell.js).
   */
  function showInfo() {
    var box = $('pinfo'), st = state, on = opened && !!st && props.paused === true && !failed && $('pload').hidden && app.pref('playerInfo');
    if (!on) { if (!box.hidden) { box.hidden = true; liftSubtitles(); } return; }
    var el = function (tag, name, text) { var e = document.createElement(tag); e.className = name; e.textContent = text || ''; return e; };
    var row = function (name, parts) { parts = parts.filter(Boolean); if (parts.length) { var r = box.appendChild(el('p', name)); parts.forEach(function (p) { r.appendChild(p); }); } };
    var icon = function (from, text) { var e = el('span', ''), svg = document.querySelector('#osd .btns [data-act="' + from + '"] svg'); if (svg) e.appendChild(svg.cloneNode(true)); e.appendChild(document.createTextNode(text)); return e; };
    var meta = L.readyContent(st.metaItem) || {}, stream = (st.selected && st.selected.stream) || {}, tag = document.querySelector('#pvideo video') || {};
    var tracks = audioTracks(), at = tracks.indexOf(byId(tracks, props.selectedAudioTrackId)), inFile = fileTracks.filter(function (t) { return t && t.type === 'audio'; });
    var m = window.__mystremioMedia ? window.__mystremioMedia() : Object.assign({}, fileVideo, { size: fileSize, audio: Object.assign({}, inFile.length === tracks.length && inFile[at], tracks[at]) });
    if (!m.width) { m.width = tag.videoWidth; m.height = tag.videoHeight; }
    m.size = m.size || (stream.behaviorHints && stream.behaviorHints.videoSize);
    var text = L.mediaLabels(m), addonSub = byId(props.extraSubtitlesTracks, props.selectedExtraSubtitlesTrackId);
    var sub = pgsOn ? pgsTracks().filter(function (t) { return t.number === pgsOn.number; })[0] : byId(props.subtitlesTracks, props.selectedSubtitlesTrackId) || addonSub;
    var subLang = sub && L.knownLang(sub.lang), genre = (meta.links || []).filter(function (l) { return /^genres?$/i.test(l.category || ''); })[0];
    var source = L.cleanName(st.addon && st.addon.manifest && st.addon.manifest.name), name = meta.name || st.title || '';
    box.textContent = '';
    // Without a logo the name at the top left is enough.
    var logo = meta.logo && el('img', 'logo');
    if (logo) { logo.alt = name; logo.onload = function () { logo.classList.add('loaded'); liftSubtitles(); }; logo.onerror = function () { logo.remove(); liftSubtitles(); }; logo.src = L.screenArt(meta.logo, true); box.appendChild(logo); }
    var subs = subLang && icon('subs', subLang);
    if (subs) subs.appendChild(el('em', 'quiet', sub === addonSub ? msT('addon') : msT('embedded')));
    row('', [text.resolution && el('span', 'badge', text.resolution), text.video && el('span', '', text.video), text.audio && icon('audio', text.audio), subs]);
    row('quiet', [meta.releaseInfo, genre && msS(genre.name, genre.name), text.size, source && msT('via {addon}', { addon: source })].map(function (t) { return t && el('span', '', String(t)); }));
    box.hidden = false;
    liftSubtitles();
  }
  // It ends left of an open panel; the subtitles panel is wide enough to cover it.
  new MutationObserver(function () { $('pinfo').classList.toggle('narrow', !$('menu').hidden); $('pinfo').classList.toggle('covered', !$('menu').hidden && $('menu').classList.contains('cols')); liftSubtitles(); }).observe($('menu'), { attributes: true, attributeFilter: ['hidden', 'class'] });
  /** The TV's own renderer draws the selected subtitles (a track of the file the player does not draw itself). */
  function tvDraws() {
    return !!(manifest && /WebOs/i.test(manifest.name) && props.selectedSubtitlesTrackId && !assSources[props.selectedSubtitlesTrackId]);
  }
  /**
   * A subtitle setting as the TV's own renderer (tracks of the file) takes it. Its sizes are five steps and WebOsVideo
   * puts 75 % and 100 % on the same one: 75 % and less get the smallest. Its positions end at 20 %: WebOsVideo drops
   * anything higher to the bottom. Its background takes only names from WebOsVideo's colour table.
   */
  function forTv(name, value) {
    if (!manifest || !/WebOs/i.test(manifest.name)) return value;
    if (name === 'subtitlesSize' && value <= 75) return 25;
    if (name === 'subtitlesOffset') return Math.min(value, 20);
    if (name === 'subtitlesBackgroundColor') return /00$/.test(String(value)) ? 'rgba(0, 0, 0, 0)' : '#000000FF';
    return value;
  }
  /** Paused, the display goes away after a minute (a still picture to look at, and no fixed bar on an OLED). Any key brings it back. */
  function wake() {
    clearTimeout(restTimer);
    if (opened && props.paused) restTimer = setTimeout(function () { if ($('menu').hidden) hideOsd(); else wake(); }, 60000);
  }
  var lastTimeStr = '', lastDurStr = '';
  function updateBar() {
    if ($('osd').classList.contains('hide')) return;
    var d = props.duration || 0, t = seekTarget !== null ? seekTarget : props.time || 0;
    $('ppos').style.width = (d ? Math.min(100, (t / d) * 100) : 0) + '%';
    $('pbuf').style.width = (d && props.buffered ? Math.min(100, (props.buffered / d) * 100) : 0) + '%';
    // The skip segments, marked on the bar.
    var marks = d ? segments.map(function (s) {
      return '<i class="seg ' + s.type + '" style="left:' + (s.start / d) * 100 + '%;width:' + Math.max(0.3, (((s.end == null ? d : s.end) - s.start) / d) * 100) + '%"></i>';
    }).join('') + chapters.map(function (c) { return '<i class="chap" style="left:' + (c / d) * 100 + '%"></i>'; }).join('') : '';
    if (marks !== marked) $('psegs').innerHTML = marked = marks;
    var ts = L.formatTime(t), ds = d ? L.formatTime(d) : '';
    if (ts !== lastTimeStr) $('ptime').textContent = lastTimeStr = ts;
    if (ds !== lastDurStr) $('pdur').textContent = lastDurStr = ds;
  }

  // ---- playback ----

  function report(force) {
    if (!manifest || typeof props.time !== 'number' || typeof props.duration !== 'number') return;
    if (props.duration < leftAt()) return; // an error clip (isErrorClip) must not overwrite the place in the real video
    if (!force && Date.now() - lastReport < 1000) return;
    lastReport = Date.now();
    core('TimeChanged', { time: Math.max(0, Math.round(props.time)), duration: Math.max(0, Math.round(props.duration)), device: manifest.name });
  }
  function togglePause() { setProp('paused', !props.paused); }
  // Holding a seek key speeds up, as on other TV players: 1× for the first second, then 3×, 6×, and 12× after six seconds.
  var seekRun = null;
  function seekBy(ms) {
    if (!props.duration) return;
    var now = Date.now(), dir = ms > 0 ? 1 : -1;
    if (!seekRun || seekRun.dir !== dir || now - seekRun.last > 400) seekRun = { dir: dir, since: now };
    seekRun.last = now;
    var held = now - seekRun.since;
    ms *= held < 1000 ? 1 : held < 3000 ? 3 : held < 6000 ? 6 : 12;
    var from = seekTarget !== null ? seekTarget : props.time || 0;
    seekTarget = Math.max(0, Math.min(props.duration - 1000, from + ms));
    updateBar();
    clearTimeout(seekTimer);
    // Holding the key adds up; the jump happens once the key rests.
    seekTimer = setTimeout(commitSeek, 500);
  }
  function commitSeek() {
    if (seekTarget === null || !manifest) return;
    skipped = null;
    setProp('time', seekTarget);
    core('Seek', { time: Math.round(seekTarget), duration: Math.round(props.duration || 0), device: manifest.name });
    seekTarget = null;
  }

  // ---- Skip Intro plugin: intro, recap, credits and preview from IntroDB, TheIntroDB, AniSkip and SkipDB ----

  var segments = [], segment = null, autoSkipped = {}, segmentsAsked = false, tmdbId = null, skipAt = 0;
  var skipGraceUntil = 0, skipGraceTimer = 0, skipped = null;
  var stillSince = 0, moving = false, moveTimer = 0; // stillSince: the video stands since then, and the countdowns with it
  var ids = { imdb: null, tmdb: null, season: 0, episode: 0 }; // who the video is, for the skip services
  var SKIP_LABELS = { intro: msK('intro'), recap: msK('recap'), credits: msK('credits'), preview: msK('preview') };
  /**
   * Asks the skip services once per video. A video whose ids say who it is (IMDb, TMDB, Kitsu, MyAnimeList) is
   * asked about right away, since an intro can start at 0:00; the others wait for the title's meta, which may
   * carry the IMDb id and has the title AniSkip is searched with.
   */
  function loadSegments(meta) {
    var r = route, anime = L.animeIds(r.seg[4], r.seg[5]);
    // The meta may name the IMDb id the video id lacks: Submit needs it even when the services were asked already.
    if (meta || !segmentsAsked) ids = L.mediaIds(r.seg[4], r.seg[5], meta);
    if (segmentsAsked) return;
    if (!app.pref('skipIntro') || !(meta || ids.imdb || ids.tmdb || anime.kitsu || anime.mal)) return;
    segmentsAsked = true;
    var genres = meta ? (meta.links || []).filter(function (l) { return l.category === 'Genres'; }).map(function (l) { return String(l.name).toLowerCase(); }) : [];
    D.segments({
      ids: ids, use: app.pref('options'), metaId: r.seg[4], videoId: r.seg[5], type: r.seg[3], title: meta && meta.name, year: meta && parseInt(meta.releaseInfo, 10) || null,
      anime: !!meta && (meta.type === 'anime' || genres.indexOf('anime') >= 0),
    }, app.pref('keys'), function (list, tmdb) {
      if (!opened || route !== r) return;
      // A time the user just submitted, or one from the file's chapters, stays until a service knows that segment itself.
      segments = list.concat(segments.filter(function (s) { return (s.mine || s.chapter) && !list.some(function (x) { return x.type === s.type; }); }));
      tmdbId = tmdb || tmdbId;
      updateBar();
    });
  }
  /**
   * The chapters of the file (through the pass-through, from the head the player loads): marked on the bar, and
   * named ones (Opening, ED, Recap…) give the skip button what the skip services do not know.
   */
  var chapters = [];
  function useChapters(list) {
    chapters = list.filter(function (c) { return c.start > 0; }).map(function (c) { return c.start; });
    if (app.pref('skipIntro') && app.pref('options').chapters !== false) {
      var mine = L.chapterSegments(list).filter(function (c) { return !segments.some(function (s) { return s.type === c.type; }); });
      segments = segments.concat(mine);
    }
    marked = null;
    updateBar();
  }
  /** Restarts the fill behind the Skip label: 'fill' up to an AutoSkip, 'drain' until the button hides, null clears it. */
  function countdown(kind, ms) {
    var b = $('pskip');
    b.classList.remove('fill', 'drain');
    if (!kind) return;
    b.style.setProperty('--pskip-ms', ms + 'ms');
    void b.offsetWidth; // restart the animation
    b.classList.add(kind);
  }
  function clearGrace() {
    clearTimeout(skipGraceTimer);
    skipGraceTimer = 0;
    skipGraceUntil = 0;
    countdown(null);
  }
  /** Time updates decide whether the video runs: after a jump the TV loads without reporting it as buffering. */
  function noteMove(step) {
    if (!step) return;
    moving = step > 0 && step < 5000;
    clearTimeout(moveTimer);
    if (moving) moveTimer = setTimeout(function () { moving = false; holdSkips(); }, 1000);
  }
  /** Loading, buffering or paused: both countdowns stand still, and go on with what was left once the video runs. */
  function holdSkips() {
    var still = !moving || !!props.buffering || !!props.paused, now = Date.now();
    if (still === !!stillSince) return;
    $('pskip').classList.toggle('still', still);
    clearTimeout(skipGraceTimer);
    if (still) { stillSince = now; return; }
    if (skipAt) skipAt += now - stillSince;
    if (skipGraceUntil) { skipGraceUntil += now - stillSince; skipGraceTimer = setTimeout(syncSkips, skipGraceUntil - now); }
    stillSince = 0;
  }
  function startGrace() {
    clearTimeout(skipGraceTimer);
    if (stillSince) stillSince = Date.now();
    var ms = (app.pref('autoskipDelay') || 10) * 1000;
    skipGraceUntil = Date.now() + ms;
    if (!stillSince) skipGraceTimer = setTimeout(syncSkips, ms);
    countdown('drain', ms);
  }
  /** As on Windows: visible during the initial grace window (or an AutoSkip countdown), then follows the OSD. */
  function syncSkips() {
    var on = !$('pskip').hidden && (skipAt > 0 || (stillSince || Date.now()) < skipGraceUntil || !$('osd').classList.contains('hide'));
    $('pskips').classList.toggle('hide', !on);
    $('pinfo').classList.toggle('up', on); // above the Skip button
    liftSubtitles();
    if (!on && (document.activeElement === $('pskip') || document.activeElement === $('psubmit'))) N.focus($('seek'));
  }
  function hideSkips() {
    var hadFocus = document.activeElement === $('pskip') || document.activeElement === $('psubmit');
    // Left before the countdown was over (a jump can land just before the segment first): AutoSkip still has its turn.
    if (segment && skipAt) autoSkipped[segment.type + segment.start] = false;
    segment = null;
    skipAt = 0;
    clearGrace();
    $('pskip').hidden = true;
    $('psubmit').hidden = true;
    $('pinfo').classList.remove('up');
    $('pskips').classList.remove('hide');
    if (hadFocus) N.focus($('seek'));
  }
  function skip() {
    if (!segment || !manifest) return;
    var s = segment, now = props.time || 0;
    var target = L.skipTarget(s, props.duration, app.pref('options').creditsToEnd);
    skipAt = 0;
    if (!(target > now)) return hideSkips();
    clearTimeout(seekTimer);
    seekTarget = null;
    // Hide at once and ignore stale pre-seek time updates (Logic.skipGuard) until the user seeks or another segment comes.
    skipped = { type: s.type, from: now };
    hideSkips();
    setProp('time', target);
    core('Seek', { time: Math.round(target), duration: Math.round(props.duration || 0), device: manifest.name });
  }
  /** Called with every time update: shows "Skip …" while inside a segment, or skips by itself if set so. */
  function checkSkip() {
    var t = props.time || 0, raw = L.segmentAt(segments, t, props.duration || 0), button = $('pskip');
    skipped = L.skipGuard(skipped, raw, t);
    var now = skipped ? null : raw;
    if ((now && segment && now.type === segment.type && now.start === segment.start) || (!now && !segment)) {
      if (now) {
        if (now !== segment) { segment = now; offerSubmit(now); } // only a new segment object re-offers Submit: a submitted time stays hidden
        // AutoSkip counts down as a fill on the button: OK skips now, Back keeps watching.
        if (skipAt && !stillSince && Date.now() >= skipAt) skip();
      }
      return;
    }
    if (!now) return hideSkips();
    segment = now;
    skipAt = 0;
    offerSubmit(now);
    if (app.pref('autoskip')[now.type] && !autoSkipped[now.type + now.start]) {
      autoSkipped[now.type + now.start] = true; // once: seeking back into it must stay possible
      if (!app.pref('autoskipDelay')) { app.toast(msT('Skipped the {segment}.', { segment: msT(SKIP_LABELS[now.type]) })); return skip(); }
      if (stillSince) stillSince = Date.now();
      skipAt = Date.now() + app.pref('autoskipDelay') * 1000;
      clearGrace();
      countdown('fill', app.pref('autoskipDelay') * 1000);
    } else {
      startGrace();
    }
    button.textContent = msT('Skip {segment}', { segment: msT(SKIP_LABELS[now.type]) }) + (skipAt ? ' · ' + msT('Back cancels') : '');
    button.hidden = false;
    syncSkips();
    // With the controls away, OK should skip; with them up, the user is busy there. A countdown always gets the focus: Back must reach it.
    if (skipAt || $('osd').classList.contains('hide')) N.focus(button);
  }
  $('pskip').addEventListener('click', skip);

  // A segment found only in the file's chapters: "Submit intro" beside Skip sends its times to the services the
  // user has a key for, the same way "Submit timestamp" does.
  function offerSubmit(now) {
    var keys = app.pref('keys'), button = $('psubmit');
    button.hidden = !(now && now.chapter && (keys.theintrodb || keys.introdb) && (ids.imdb || ids.tmdb));
    if (!button.hidden) button.textContent = msT('Submit {segment}', { segment: msT(SKIP_LABELS[now.type]) });
  }
  function submitChapter() {
    var s = segment, r = route;
    if (!s || !s.chapter) return;
    var hadFocus = document.activeElement === $('psubmit');
    $('psubmit').hidden = true;
    if (hadFocus) N.focus($('pskip').hidden || $('pskips').classList.contains('hide') ? $('seek') : $('pskip'));
    app.toast(msT('Submitting…'));
    D.submit({ segment: s.type, start: s.start, end: s.end, duration: props.duration || 0, imdb: ids.imdb, tmdb: tmdbId || ids.tmdb, type: r.seg[3],
      season: ids.season, episode: ids.episode }, app.pref('keys')).then(function (results) {
      app.toast(results.map(function (x) { return (x.label ? x.label + ': ' : '') + x.message; }).join(' · '));
      if (!opened || route !== r) return;
      // Sent: from now on the user's own time, as after Submit timestamp; failed: offered again.
      if (results.some(function (x) { return x.ok; })) {
        segments = segments.map(function (x) { return x === s ? { type: s.type, start: s.start, end: s.end, mine: true } : x; });
        if (segment === s) { segment = null; autoSkipped[s.type + s.start] = true; }
      }
      else if (segment === s) offerSubmit(s);
      updateBar();
    });
  }
  $('psubmit').addEventListener('click', submitChapter);

  // "Submit timestamp", as on the desktop: mark start and end at the playhead, pick the segment, send. The
  // side panel stays open meanwhile; the media keys of the remote still play, pause and seek behind it.
  var mark = { segment: 'intro', start: null, end: null }, markPaused = false, markSet = false;
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  /** The desktop's default times: intro and recap from the beginning to now, credits and preview from now to the end. */
  function markDefaults(type) {
    var now = Math.round(props.time || 0), opening = type === 'intro' || type === 'recap';
    mark = { segment: type, start: opening ? null : now, end: opening ? now : null };
  }
  function markMenu(focusValue) {
    var keys = app.pref('keys'), r = route;
    var targets = [keys.theintrodb && 'TheIntroDB', keys.introdb && 'IntroDB'].filter(Boolean);
    if (!ids.imdb && !ids.tmdb) return app.toast(msT('This title has no IMDb or TMDB id the services know it by ({id}).', { id: r.seg[4] }));
    if (!targets.length) return app.toast(msT('Submitting timestamps needs a TheIntroDB or IntroDB key: Settings > Plugins.'));
    var opening = mark.segment === 'intro' || mark.segment === 'recap', types = Object.keys(SKIP_LABELS);
    // The video stands still while times are set, as on the desktop; it goes on when the panel closes.
    if ($('menu').hidden) {
      markPaused = !props.paused;
      if (markPaused) setProp('paused', true);
      if (!markSet) markDefaults(mark.segment); // nothing set by hand yet: start from the defaults at the playhead
    }
    var time = function (which, unset) {
      var at = mark[which] == null ? unset : L.formatTime(mark[which]);
      return [{ heading: which === 'start' ? msT('Start: {time}', { time: at }) : msT('End: {time}', { time: at }) },
        { row: [{ label: '−', value: which + '-' }, { label: msT('Set to now'), value: which }, { label: '+', value: which + '+' },
          { label: which === 'start' ? msT('Episode start') : msT('Episode end'), value: which + '0' }] }];
    };
    app.openMenu(msT('Submit timestamp'), [
      { heading: msT('Goes to {services}. − and + move a time by one second.', { services: targets.join(' ' + msT('and') + ' ') }) },
      { row: types.map(function (t) { return { label: cap(msT(SKIP_LABELS[t])), value: 'seg:' + t, on: t === mark.segment }; }) },
    ].concat(time('start', opening ? msT('from the beginning') : msT('not set')), time('end', opening ? msT('not set') : msT('to the end')), [
      { heading: msT('Send') },
      { label: msT('Submit'), value: 'submit' },
    ]), function (v) {
      var step = /^(start|end)([-+0])$/.exec(v);
      if (/^seg:/.test(v)) { markDefaults(v.slice(4)); markSet = false; }
      else if (v === 'start' || v === 'end') { mark[v] = Math.round(props.time || 0); markSet = true; }
      // A time that is not set yet is stepped from where the video is; "0" takes the time away again (beginning / end of the episode).
      else if (step) {
        mark[step[1]] = step[2] === '0' ? null : Math.max(0, (mark[step[1]] == null ? Math.round(props.time || 0) : mark[step[1]]) + (step[2] === '+' ? 1000 : -1000));
        markSet = true;
      }
      else {
        app.toast(msT('Submitting…'));
        var sent0 = mark;
        D.submit({ segment: mark.segment, start: mark.start, end: mark.end, duration: props.duration || 0, imdb: ids.imdb, tmdb: tmdbId || ids.tmdb, type: r.seg[3],
          season: ids.season, episode: ids.episode }, keys).then(function (results) {
          app.toast(results.map(function (x) { return (x.label ? x.label + ': ' : '') + x.message; }).join(' · '));
          if (!opened || route !== r) return;
          if (!results.some(function (x) { return x.ok; })) { if (!$('menu').hidden) markMenu('submit'); return; }
          // Shown on the bar and skippable right away; the services may only publish it after review.
          var sent = { type: sent0.segment, start: sent0.start == null ? 0 : sent0.start, end: sent0.end, mine: true };
          segments = segments.filter(function (s) { return s.type !== sent.type; }).concat(sent);
          segment = null;
          autoSkipped[sent.type + sent.start] = true; // just watched: AutoSkip must not jump away from under the user
          updateBar();
          markSet = false;
          if (!$('menu').hidden) app.closeMenu();
        });
        return true;
      }
      markMenu(v);
      return true;
    }, focusValue, function () { if (markPaused) setProp('paused', false); markPaused = false; });
  }

  function byId(list, id) { return (list || []).filter(function (t) { return t.id === id; })[0]; }
  function sameLang(track, wanted) { return L.lang(track.lang) === L.lang(wanted); }
  /** Saves a track choice made by hand with the title (the core's player.streamState), so the next episode starts with it. */
  function remember(kind, track) {
    core('StreamStateChanged', { state: Object.assign({}, state && state.streamState, L.streamStatePatch(kind, track)) });
  }
  /** The k-th text track the TV can draw (picture formats are left out) is its EMBEDDED_k: that track as fileTracks has it. */
  function textTrack(id) {
    var k = /^EMBEDDED_(\d+)$/.exec(id || '');
    return k && fileTracks.filter(function (t) { return t && t.type === 'text' && !/PGS|VOBSUB/i.test(t.codec || ''); })[+k[1]];
  }
  /** The subtitles inside the file with their kind: what the player lists, then the PGS tracks (drawn here). */
  function fileSubtitles() {
    var flags = window.__mystremioTrackFlags || textTrack; // Android TV: mpv's (tv-shell.js)
    return (props.subtitlesTracks || []).map(function (t) { return Object.assign({}, t, { kind: L.subtitleKind(t.label, flags(t.id)) }); })
      .concat(pgsTracks().map(function (t) { return { id: 'PGS_' + t.number, lang: t.lang, label: t.label, pgs: t.number, kind: L.subtitleKind(t.label, t) }; }));
  }
  function addonSubtitles() {
    return (props.extraSubtitlesTracks || []).map(function (t) { return Object.assign({}, t, { kind: L.subtitleKind(t.label) }); });
  }
  // audioWanted: the audio track asked for (the TV reports the switch late); subsWanted: the TV track autoSubtitles wants, null for none, undefined while it has no say.
  var audioWanted = null, subsWanted;
  /** What was chosen for this title before, else the kinds wanted for the audio's language, else the languages from Settings (Logic.pickSubtitleTrack). */
  function autoSubtitles() {
    if (subsPicked || !video) return;
    var audio = byId(props.audioTracks, audioWanted || props.selectedAudioTrackId), audioLang = audio && audio.lang;
    var pick = L.pickSubtitleTrack(fileSubtitles(), addonSubtitles(), state && state.streamState, app.settings().subtitlesLanguage, app.pref('favSubs'),
      audioLang, app.pref('subsOrder')[L.lang(audioLang)]);
    subsWanted = undefined;
    if (!pick) return;
    var pgs = pick.off ? undefined : pick.track.pgs;
    var inFile = pick.off || !pick.embedded || pgs !== undefined ? null : pick.track.id, fromAddon = pick.off || pick.embedded ? null : pick.track.id;
    subsWanted = inFile;
    if (pgs === undefined) pgsStop();
    else if (!pgsOn || pgsOn.number !== pgs) pgsStart(pgs);
    if ((props.selectedSubtitlesTrackId || null) !== inFile) setProp('selectedSubtitlesTrackId', inFile);
    if ((props.selectedExtraSubtitlesTrackId || null) !== fromAddon) setProp('selectedExtraSubtitlesTrackId', fromAddon);
  }
  /** The audio tracks with their codec: from the streaming server's list when it matches, else whatever the label says ("DTS-HD MA 5.1"). */
  function audioTracks() {
    var list = props.audioTracks || [], known = fileTracks.filter(function (t) { return t && t.type === 'audio'; });
    return list.map(function (t, i) {
      return t.codec ? t : Object.assign({}, t, { codec: (known.length === list.length && known[i].codec) || t.label || '' });
    });
  }
  function autoAudio() {
    var tracks = audioTracks(), undecodable = L.audioCaps(N.tv.edidType).undecodable;
    if (audioPicked || !tracks.length) return;
    var track = L.pickAudioTrack(tracks, state && state.streamState, app.settings().audioLanguage, app.pref('favAudio'), undecodable);
    if (track) audioWanted = track.id;
    if (track && props.selectedAudioTrackId !== track.id) setProp('selectedAudioTrackId', track.id);
    // What will sound: the pick, else the player's own choice. A format the TV has no decoder for plays silent, so it is said once.
    var playing = track || tracks.filter(function (t) { return t.id === props.selectedAudioTrackId; })[0] || tracks[0];
    if (!formatWarned && !failed) formatWarned = warnSound(playing);
    if (!window.__mystremioSound) sendSound(); // which track plays is known now
  }
  var WARN_MS = 10000; // long enough to read a sentence from the sofa
  /** Says that an audio track will play silent on this TV; false when it will not. */
  function warnSound(track, undecodable) {
    var codec = track && L.undecodableAudio(track.codec, undecodable || L.audioCaps(N.tv.edidType).undecodable);
    if (codec) app.toast(anotherStream(msT('This TV does not support the audio format of this stream ({codec})', { codec: codec })), WARN_MS);
    return !!codec;
  }
  /** A video format LG does not list for this TV may play as sound without a picture and without an error: said once. */
  function warnPicture() {
    var codec = isTV && !failed && !formatWarned && L.unsupportedVideo(fileVideo, '', N.tv.chrome);
    if (!codec) return;
    formatWarned = true;
    app.toast(msT('{error}. If there is no picture, pick another stream.', { error: msT('This TV does not support the video format of this stream ({codec})', { codec: codec }) }), WARN_MS);
  }
  function anotherStream(error) { return msT('{error}. Press Back and pick another stream.', { error: error }); }
  /** Subtitles the addons found for this video are handed to the player as they arrive, but not before it has its stream: loading one clears them. */
  function sendSubtitles() {
    var list = (state && state.subtitles) || [];
    if (!props.stream || list.length === subtitlesSent) return;
    subtitlesSent = list.length;
    video.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: list.map(function (s) {
      return Object.assign({}, s, { id: String(s.id), lang: String(s.lang), label: s.label || s.url || String(s.id), origin: s.origin || s.name || 'Addon' });
    }) } });
  }

  var replaying = false; // on the way to a fresh stream
  /** A resumed title whose saved link is dead: the app looks for a fresh stream. Nothing of the dead one is reported as watched. */
  function replay() {
    var again = app.replay, r = route, dead = state && state.selected && (state.selected.stream || {}).url;
    replaying = true;
    props = {};
    // Not from inside the video's own event.
    setTimeout(function () { if (!opened || route !== r) return; window.Player.close(); again(dead); }, 0);
  }
  /**
   * Addons answer a dead link with a clip that says so (2 minutes long at AIOStreams), which plays like any video.
   * shortcut: a resumed video under 2.5 minutes, or one that ends before the place it was left at, is taken for one.
   */
  function isErrorClip(duration) { return leftAt() > 0 && duration > 0 && (duration < 150000 || duration < leftAt()); }
  /** Where this video was left (ms), 0 for one not started. */
  function leftAt() {
    var lib = state && state.libraryItem;
    return lib && lib.state.video_id === route.seg[5] ? lib.state.timeOffset : 0;
  }

  function onProp(name, value) {
    if (replaying) return;
    if (name === 'duration' && app.replay && isErrorClip(value)) return replay();
    // A track the player draws itself (drawAssItself) is listed twice under one id: once is enough.
    if (name === 'subtitlesTracks' && Array.isArray(value)) value = value.filter(function (t, i) { return !value.slice(0, i).some(function (x) { return x.id === t.id; }); });
    // stremio-video leaves the last line of a track it drew (drawAssItself) on screen when another track is picked:
    // it stops drawing before it clears. Addon subtitles share the overlay and clear it themselves.
    if (name === 'selectedSubtitlesTrackId' && value !== props[name] && !props.selectedExtraSubtitlesTrackId) {
      var overlay = document.querySelector('#pvideo > div[style*="text-align: center"]');
      if (overlay) overlay.textContent = '';
    }
    if (name === 'time') noteMove((value || 0) - (props.time || 0));
    props[name] = value;
    if (name === 'time' || name === 'buffering' || name === 'paused') holdSkips();
    if (name === 'time' && value > 0 && !$('pload').hidden) loadScreen(false);
    if (name === 'subtitlesTracks' && !nativeListed && value && value.some(function (t) { return t.nativeIndex !== undefined; })) {
      nativeListed = true; // WebOsVideo's own list (its tracks carry nativeIndex); before autoSubtitles picks from it
      drawAssItself();
    }
    if (name === 'time' || name === 'duration' || name === 'buffered') {
      updateBar();
      if (name === 'time') { report(false); checkSkip(); checkSound(); if (pgsOn) pgsOn.renderer.draw(value || 0); }
    } else if (name === 'paused') {
      $('ppause').className = value ? 'paused' : '';
      $('ppause').setAttribute('aria-label', value ? msT('Play') : msT('Pause'));
      if (typeof value === 'boolean') core('PausedChanged', { paused: value });
      showInfo();
      showOsd();
    } else if (name === 'videoParams') {
      // File hash and size: with them the core asks the subtitle addons for this exact file.
      if (value) core('VideoParamsChanged', { videoParams: value });
    } else if (name === 'stream') sendSubtitles();
    else if (name === 'subtitlesTracks' || name === 'extraSubtitlesTracks') autoSubtitles();
    else if (name === 'audioTracks') { autoAudio(); autoSubtitles(); }
    else if (name === 'selectedAudioTrackId') autoSubtitles();
    if (!failed && (name === 'loaded' || name === 'buffering')) status(!props.loaded ? msT('Loading…') : props.buffering ? msT('Buffering…') : '');
    if (/Tracks$|TrackId$|^loaded$/.test(name)) showInfo();
    if (name === 'buffering' && value && (passed || window.__mystremioSpeed)) { clearTimeout(speedTimer); speedHint(); }
  }
  /**
   * Buffering for a while: if the connection brings less than the video needs, the status says so, so slow
   * internet is not taken for a fault of the app. webOS: the pass-through service measures both. Android TV has
   * no service: tv-shell.js gives window.__mystremioSpeed() from mpv ({ down, need } in Mbit/s).
   */
  var speedTimer = 0;
  function speedHint() {
    var v = video;
    if (!props.buffering || failed || !(passed || window.__mystremioSpeed)) return;
    var done = function (res) {
      if (video !== v || !props.buffering || failed) return;
      speedTimer = setTimeout(speedHint, 5000); // again while it lasts
      if (!res || !res.down || !res.need || res.down >= res.need * 0.9) return;
      status(msT('Buffering{dots} · {down} of {need} Mbit/s', { dots: DOTS, down: mbit(res.down), need: mbit(res.need) }), true);
    };
    if (window.__mystremioSpeed) done(window.__mystremioSpeed());
    else serviceCall('videoSpeed', { url: passed }, done);
  }
  // One decimal below 10, so a crawl does not read as 0.
  function mbit(x) { return x < 10 ? x.toFixed(1) : Math.round(x); }
  function serviceCall(method, parameters, done) {
    window.webOS.service.request(SERVICE, { method: method, parameters: parameters, onSuccess: done, onFailure: function () { done(null); } });
  }
  /**
   * A desktop browser (the simulator is one) has no decoder for the surround formats most releases carry
   * (AC3, E-AC3, DTS) and plays them silently. Said once, so silence is not taken for a fault. A TV decodes them,
   * except DTS and TrueHD on some: it then lists no audio track at all (newer webOS refuses to say what it decodes).
   */
  function checkSound() {
    if (!(isDesktop || isTV) || playingSince < 0 || props.paused || !props.loaded) return;
    if (!playingSince) return void (playingSince = Date.now());
    if (Date.now() - playingSince < 6000) return;
    var v = $('pvideo').querySelector('video');
    playingSince = -1;
    if (isTV) {
      var silent = !failed && !formatWarned && !(props.audioTracks || []).length && fileTracks.filter(function (t) { return t && t.type === 'audio'; })[0];
      if (silent) formatWarned = warnSound(silent, ['dts', 'truehd']);
      return;
    }
    if (v && v.webkitAudioDecodedByteCount === 0 && v.webkitVideoDecodedByteCount > 0) app.toast(msT('No sound: this browser cannot decode the audio of this stream (AC3, DTS…). A TV can.'));
  }
  /**
   * Dim, the part of the desktop's Picture Settings a TV app can do. A webOS app cannot touch the decoded picture (the TV draws the video on its own layer
   * under the page), so contrast, brightness, gamma and saturation stay in the TV's picture menu. Dim works:
   * a black veil over the video, under the subtitles.
   */
  function applyDim() { $('pvideo').style.setProperty('--dim', (app.pref('picture') ? app.pref('dim') : 0) / 100); }
  function pictureMenu() {
    var dim = app.pref('dim');
    // A slider: left/right or the wheel darken and lighten the picture at once, OK or Back close the panel.
    app.openMenu(msT('Dim'), [{ label: msT('Darken the picture'), slider: { value: dim, min: 0, max: 100, step: 10, text: function (n) { return n ? n + ' %' : msT('Off'); } } }], function (n) {
      app.setPref('dim', n);
      applyDim();
      return true;
    });
  }
  // ---- Cast Overlay plugin: who plays whom, the title page's TMDB credits, in the side panel ----
  function castMenu() {
    var keys = app.pref('keys'), r = route, type = r.seg[3];
    if (!keys.tmdb) return app.toast(msT('The cast needs a TMDB key: Settings > Plugins.'));
    var keep = function () { return true; }; // OK on a person does nothing: playback is not left for a search
    app.openMenu(msT('Cast'), [{ heading: msT('Loading cast…') }], keep);
    D.credits(r.seg[4], type, keys).then(function (json) {
      if (!opened || route !== r || $('menu').hidden) return;
      // shortcut: a series shows its whole cast (TMDB aggregate credits), not the episode's season as Windows does.
      var cast = json ? window.Detail.credits(json, type === 'series').cast.slice(0, 40) : [];
      app.openMenu(msT('Cast'), cast.length ? cast.map(function (p, i) { return { person: p, value: i }; }) : [{ heading: msT('No cast information found') }], keep);
    });
  }

  function onError(error) {
    if (replaying) return;
    console.warn('[MyStremio] player error', error && error.code, error && error.message);
    // A track of the file the player could not draw itself (drawAssItself): the TV draws it again, nothing to say.
    if (error && !error.critical && error.track && String(error.track.url).indexOf(ASS) === 0) return;
    if (!error || !error.critical) return app.toast((error && error.message) || msT('Playback problem.'));
    if (app.replay && !props.loaded) return replay(); // not one frame came
    failed = true;
    loadScreen(false);
    var say = function (message) {
      status(anotherStream(message) +
        (isDesktop ? ' ' + msT('(This is a desktop browser: it plays fewer formats than a TV, live TV streams among them.)') : ''));
    };
    say(formatProblem(error) || (error && error.message) || msT('This stream cannot be played'));
    showOsd();
    // Through the pass-through the service saw the source's answer: a refusal is named instead.
    var v = video, refused = false;
    if (!passed) return;
    serviceCall('videoSpeed', { url: passed }, function (res) {
      var why = res && sourceProblem(res.status);
      if (why && video === v && failed) { refused = true; say(why); }
    });
    // The player may give up before the file's formats were asked for.
    fileTrackList(passed).then(function (list) {
      if (refused || video !== v || !failed) return;
      fileTracks = list;
      var why = formatProblem(error);
      if (why) say(why);
    }).catch(function () { /* not a Matroska file: what the name says stays */ });
  }
  /**
   * Why the TV gave up on a video, in words: the file type, video or audio format it does not support, as far as they
   * are known (the file's own tracks, else what the stream's name says). null for errors that say it themselves.
   * The codes are stremio-video's for the errors of the video element: 81 network, 82 decoding, 83 not supported.
   */
  function formatProblem(error) {
    var code = error && error.code, stream = (state && state.selected && state.selected.stream) || {};
    if (!isTV || [81, 82, 83].indexOf(code) < 0) return null;
    if (code === 81) return msT('The connection to the source of this stream was interrupted');
    var text = L.streamText(stream), undecodable = L.audioCaps(N.tv.edidType).undecodable;
    var file = L.unsupportedFile(stream), codec = L.unsupportedVideo(fileVideo, text, N.tv.chrome);
    if (file) return msT('This TV does not support this file type ({type})', { type: file });
    if (codec) return msT('This TV does not support the video format of this stream ({codec})', { codec: codec });
    var sound = fileTracks.filter(function (t) { return t && t.type === 'audio'; }).map(function (t) { return L.undecodableAudio(t.codec, undecodable); });
    if (!sound.length && L.streamSilent(stream, undecodable)) sound = [L.undecodableAudio(text, undecodable)];
    if (sound.length && sound.every(Boolean)) return msT('This TV does not support the audio format of this stream ({codec})', { codec: sound[0] });
    return msT('This TV could not play this stream: its format may not be supported, or the link may have expired');
  }
  /** What a source's answer (HTTP status, or 'unreachable') means for the viewer; null for none. */
  function sourceProblem(s) {
    if (s === 'unreachable') return msT('The source of this stream cannot be reached');
    if (s === 401 || s === 403) return msT('The source refused this stream (no access, error {code})', { code: s });
    if (s === 404 || s === 410) return msT('The source no longer has this video (error {code})', { code: s });
    if (s === 429) return msT('The source refused: too many requests. Wait a moment and try again (error 429)');
    if (s >= 500) return msT('The source has a server problem (error {code})', { code: s });
    if (s >= 400) return msT('The source refused this stream (error {code})', { code: s });
    return null;
  }
  /** Top left: the title; for an episode the series name, with season, episode and its name under it. */
  function showTitle(st) {
    var meta = L.readyContent(st.metaItem), id = route.seg[5] || '', p = id.split(':'), sub = '';
    var video = meta && (meta.videos || []).filter(function (v) { return v.id === id; })[0];
    // The episode's own numbers first: Kitsu ids are kitsu:<anime>:<episode>, so the id has no season.
    var season = video && video.season != null ? video.season : p[p.length - 2], episode = video && video.episode != null ? video.episode : p[p.length - 1];
    if (meta && p.length >= 3 && +season > 0) {
      sub = 'S' + season + ' E' + episode +(video && (video.title || video.name) ? ' · ' + (video.title || video.name) : '');
    }
    $('ptitle').textContent = (sub && meta.name) || st.title || '';
    $('psub').textContent = sub;
  }
  function next() {
    var v = state && state.nextVideo;
    if (!v) return;
    core('NextVideo');
    // The core knows the next stream when the addon marked the streams as one series pack; otherwise the
    // episode's stream list opens and "Watch now" picks one.
    if (v.deepLinks.player) return app.replaceHash(v.deepLinks.player);
    app.replaceHash(v.deepLinks.metaDetailsStreams);
    app.autoPlayAt(v.id);
  }
  function onEnded() {
    if (replaying) return;
    if (props.duration < leftAt()) return app.leave(); // an error clip: the episode was not watched
    core('Ended');
    if (state && state.nextVideo && app.settings().bingeWatching) next(); else app.leave();
  }

  function start(st, stream) {
    var s = app.settings(), lib = st.libraryItem, req = st.selected.streamRequest, server = app.state.streaming_server;
    var serverUrl = app.hasServer() ? server.baseUrl || server.selected.transportUrl : null;
    tracksBase = serverUrl && !/^https?:\/\/(127\.0\.0\.1|localhost)[:\/]/i.test(serverUrl) ? serverUrl.replace(/\/*$/, '/') : null;
    var Video = window.StremioVideo;
    video = new Video();
    video.on('propChanged', onProp);
    video.on('propValue', onProp);
    video.on('ended', onEnded);
    video.on('error', onError);
    video.on('implementationChanged', function (m) {
      manifest = m;
      m.props.forEach(function (p) { video.dispatch({ type: 'observeProp', propName: p }); });
      // Subtitle look from the Stremio settings, for tracks of the file and tracks from addons alike.
      [['Size', s.subtitlesSize], ['Offset', s.subtitlesOffset], ['TextColor', s.subtitlesTextColor], ['BackgroundColor', s.subtitlesBackgroundColor], ['Opacity', app.pref('subsOpacity')]]
        .forEach(function (p) { if (p[1] != null) { setProp('subtitles' + p[0], forTv('subtitles' + p[0], p[1])); setProp('extraSubtitles' + p[0], p[1]); } });
      liftSubtitles();
    });
    var v = video, r = route;
    styled = !!s.assSubtitlesStyling;
    passThrough(serverUrl ? null : stream, function (played) {
      if (!opened || video !== v || route !== r) return;
      video.dispatch({ type: 'command', commandName: 'load', commandArgs: {
        stream: played || stream,
        autoplay: true,
        // Resume where this video was left.
        time: lib && req && req.path && lib.state.video_id === req.path.id ? lib.state.timeOffset : 0,
        forceTranscoding: false,
        maxAudioChannels: s.surroundSound ? 32 : 2,
        hardwareDecoding: true,
        assSubtitlesStyling: styled,
        videoMode: null,
        platform: isTV ? 'webOS' : undefined,
        streamingServerURL: serverUrl,
        seriesInfo: st.seriesInfo,
      } }, { containerElement: $('pvideo') });
    });
  }
  /** Whether this stream is a torrent this device fetches itself (app.ownTorrents), instead of a streaming server elsewhere. */
  function isOwnTorrent(stream) { return !!stream && typeof stream.infoHash === 'string' && typeof stream.url !== 'string' && app.ownTorrents(); }
  /**
   * A torrent this device fetches itself. After the notice (upload, visible IP address) the torrent service of the app
   * (torrent/, running only while its request is open) gives a local address, which plays like any link. On Android TV
   * the stream itself goes to stremio-video, and the app's own server answers at its streaming server address.
   */
  var torrentSub = null;
  function startTorrent(stream) {
    var r = route, here = function () { return opened && route === r && !failed; };
    app.askTorrent(function (yes) {
      if (!here()) return;
      if (!yes) return app.leave();
      if (!isTV) return start(state, stream);
      var info = state.seriesInfo || {};
      torrentSub = window.webOS.service.request(TORRENT, {
        method: 'open', subscribe: true,
        parameters: { infoHash: stream.infoHash, fileIdx: stream.fileIdx, sources: stream.announce, season: info.season, episode: info.episode },
        onSuccess: function (res) {
          if (!here() || video) return;
          if (res.url) start(state, Object.assign({}, stream, { url: res.url }));
          else if (typeof res.peers === 'number') status(msT('Connecting to the torrent{dots} · {n} connected', { dots: DOTS, n: res.peers }));
        },
        onFailure: function (e) {
          if (!here() || video) return; // a video that plays reports its own error
          console.warn('[MyStremio] torrent', e && e.errorText, e && e.detail);
          onError({ critical: true, message: e && e.errorText === 'peers' ? msT('Nobody is sharing this torrent right now') : msT('The torrent player could not start') });
        },
      });
    });
  }
  // Out of sight (Home button) a torrent would go on uploading: the player closes, and with it the service.
  document.addEventListener('visibilitychange', function () { if (document.hidden && opened && torrentSub) app.leave(); });
  /**
   * The video through the service's pass-through (service/passthrough.js): it forwards the player's requests as they
   * are and reads the ASS/SSA subtitles out of what passes, so they cost the source no request of their own. Only
   * for http(s) links the TV loads itself (a streaming server set up in the app loads the video instead); if the
   * service does not answer within 3 s, the link is played as it is. done(stream to play).
   */
  var passSub = null, passed = null; // passed: the pass-through address the player loads, if it does
  function passThrough(stream, done) {
    var url = stream && stream.url, called = false, sub = null;
    var finish = function (s) { if (!called) { called = true; done(s); return true; } };
    if (passSub) { try { passSub.cancel(); } catch (e) { /* gone */ } passSub = null; }
    if (!isTV || !window.webOS || !window.webOS.service || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return finish(stream);
    setTimeout(function () { finish(stream); }, 3000);
    sub = passSub = window.webOS.service.request(SERVICE, {
      method: 'videoOpen', parameters: Object.assign({ url: url }, soundArgs()), subscribe: true,
      onSuccess: function (res) {
        var ok = res && res.returnValue !== false && res.url;
        if (ok && !called) passed = res.url;
        if (!(ok && finish(Object.assign({}, stream, { url: res.url })))) { finish(stream); if (passSub === sub) { try { sub.cancel(); } catch (e) { /* gone */ } passSub = null; } }
      },
      onFailure: function () { finish(stream); },
    });
  }
  function isPassed(url) { return typeof url === 'string' && url.indexOf(PASSED) === 0; }

  // ---- menus ----

  function trackLabel(t, extra) {
    var label = t.label && t.label !== t.lang && !/^https?:/.test(t.label) ? ' · ' + t.label : '';
    return L.langName(t.lang) + label + (extra && t.origin ? ' · ' + t.origin : '');
  }
  // The sound profile picked in the player, for that title until the app closes; else the one from the settings.
  var soundPicked = null;
  function sound() { return soundPicked && soundPicked.title === route.seg[4] ? soundPicked.id : app.pref('sound'); }
  function soundArgs() {
    if (!app.hasSound()) return {};
    var s = app.sounds.filter(function (x) { return x[0] === sound(); })[0];
    return s[3] ? { profile: 'equalizer', gains: s[3] } : { profile: s[0], gains: [] };
  }
  /** The track of the file that plays (fileTracks: codec, number), null when it cannot be told. */
  function soundTrack() {
    var list = props.audioTracks || [], known = fileTracks.filter(function (t) { return t && t.type === 'audio'; });
    return (known.length === 1 || known.length === list.length) && known[Math.max(0, list.indexOf(byId(list, audioWanted || props.selectedAudioTrackId)))] || null;
  }
  /** Whether the service can change the track that plays: Dolby Digital that comes through it. */
  function canSound() { var track = soundTrack(); return !!(passed && track && /^A_E?AC3/.test(track.codec)); }
  /**
   * now: picked while the video plays. On webOS the TV has the next seconds loaded with the old sound: a jump to the same
   * place loads them anew. A jump while the TV still switches between Dolby and AAC tracks leaves it stuck (LG C6), so it waits.
   */
  var SETTLE_MS = 3000, audioSwitched = 0, soundTimer = 0;
  function sendSound(now) {
    var args = soundArgs();
    if (window.__mystremioSound) return window.__mystremioShell.send('mpv-set-audio-profile', [args.profile, args.gains]);
    if (!args.profile || !passed) return;
    var r = route, track = soundTrack();
    window.webOS.service.request(SERVICE, {
      method: 'videoSound', parameters: Object.assign({ url: passed, number: track ? track.number : null }, args),
      onSuccess: function () {
        clearTimeout(soundTimer);
        if (now && canSound()) soundTimer = setTimeout(function () {
          if (opened && route === r && !failed && props.time > 0) setProp('time', props.time);
        }, Math.max(0, audioSwitched + SETTLE_MS - Date.now()));
      },
      onFailure: function () { /* the sound stays as it is */ },
    });
  }
  /** A track the profile cannot change is said, not silently left. */
  function warnProfile() {
    if (window.__mystremioSound || !app.hasSound() || sound() === 'original' || canSound()) return;
    app.toast(msT('The sound profile does not work with this stream. It needs Dolby Digital sound in an MKV file.'), WARN_MS);
  }
  /** open: whether the sound profile's pill shows its choices (left out: the panel opens on the track that plays). */
  function audioMenu(open) {
    var tracks = props.audioTracks || [], withSound = app.hasSound();
    if (tracks.length < 2 && !withSound) return app.toast(msT('This stream has one audio track.'));
    var list = tracks.map(function (t) { return { label: trackLabel(t), value: t.id, on: t.id === props.selectedAudioTrackId }; });
    if (withSound) {
      var profile = app.sounds.filter(function (x) { return x[0] === sound(); })[0];
      // Opened, the profiles take the place of the tracks above it: the pill never moves.
      list = (open ? app.soundItems(sound()) : list).concat([{ foot: true }, { heading: msT('Sound profile') }, { label: msT(profile[1]), value: 'sound', open: !!open }]);
    }
    app.openMenu(msT('Audio'), list, function (id) {
      if (id === 'sound') { audioMenu(!open); return true; }
      if (app.sounds.some(function (x) { return x[0] === id; })) {
        soundPicked = { title: route.seg[4], id: id };
        sendSound(true);
        warnProfile();
        audioMenu(false);
        return true;
      }
      audioPicked = true;
      audioWanted = id;
      audioSwitched = Date.now();
      setProp('selectedAudioTrackId', id);
      if (!window.__mystremioSound && sound() !== 'original') { sendSound(true); warnProfile(); }
      warnSound(audioTracks().filter(function (t) { return t.id === id; })[0]);
      remember('audio', tracks.filter(function (t) { return t.id === id; })[0]);
      autoSubtitles();
    }, open === undefined ? undefined : open ? sound() : 'sound');
  }
  // The look of the subtitles (the settings under Settings > Player), changed while watching. Size and position are
  // sliders; OK on another line steps to its next value. `look` holds what was changed here: the settings come back from the core a moment later.
  var look = {};
  function applyBold() { $('pvideo').classList.toggle('bold', !!Object.assign({}, app.settings(), look).subtitlesBold); }
  function setLook(name, value) {
    look[name] = value;
    app.updateSettings(look);
    // For tracks of the file and tracks from addons alike.
    setProp(name, forTv(name, value));
    setProp('extraS' + name.slice(1), value);
    restyle();
  }
  /** An SRT track on the canvas (plainStyle) takes a new look when the player reads it again: picked anew. */
  var restyleTimer = 0;
  function restyle() {
    clearTimeout(restyleTimer);
    // Once the slider rests: each new pick blanks the subtitles for a moment.
    restyleTimer = setTimeout(function () {
      var on = props.selectedSubtitlesTrackId;
      if (!styled || !plainTracks[assSources[on]]) return;
      setProp('selectedSubtitlesTrackId', null);
      setProp('selectedSubtitlesTrackId', on);
    }, 200);
  }
  function stepLook(key) {
    var s = Object.assign({}, app.settings(), look);
    if (key === 'bold') {
      look.subtitlesBold = !s.subtitlesBold;
      app.updateSettings(look);
      restyle();
      return applyBold();
    }
    var colours = app.colours.map(function (c) { return c[0]; });
    if (key === 'colour') setLook('subtitlesTextColor', colours[(colours.indexOf(String(s.subtitlesTextColor).toUpperCase()) + 1) % colours.length]);
    else setLook('subtitlesBackgroundColor', /00$/.test(String(s.subtitlesBackgroundColor)) ? '#000000B3' : '#00000000');
  }
  /**
   * The format of a subtitle track of the file (ASS, SRT, …), from the track list with codecs (fileTracks): the TV's
   * own list has none.
   */
  function subFormat(id) {
    var codec = String((textTrack(id) || {}).codec || '');
    return /ASS/i.test(codec) ? 'ASS' : /SSA/i.test(codec) ? 'SSA' : /UTF8|SUBRIP|SRT/i.test(codec) ? 'SRT' : /VTT/i.test(codec) ? 'WebVTT' : codec.replace(/^TEXT\//i, '').toUpperCase();
  }
  function subtitlesMenu(focus) {
    var wanted = app.settings().subtitlesLanguage;
    var first = function (a, b) { return (sameLang(b, wanted) ? 1 : 0) - (sameLang(a, wanted) ? 1 : 0); };
    var inFile = (props.subtitlesTracks || []).slice().sort(first), fromAddons = (props.extraSubtitlesTracks || []).slice().sort(first).slice(0, 60);
    // Two columns, tracks | look: the look is reached with one press to the right, not under a long list of tracks.
    var s = Object.assign({}, app.settings(), look), colour = String(s.subtitlesTextColor).toUpperCase();
    var top = tvDraws() ? 20 : 40;
    var lookList = [{ heading: msT('Look') },
      { label: msT('Size'), slider: { value: s.subtitlesSize || 100, min: 50, max: 200, step: 25, text: function (n) { return n + ' %'; },
        pick: function (n) { setLook('subtitlesSize', n); } } },
      // The TV draws the tracks of the file no higher than 20 %.
      { label: msT('Position'), slider: { value: Math.min(s.subtitlesOffset || 0, top), min: 0, max: top, step: 5, text: function (n) { return msT('{n} % from the bottom', { n: n }); },
        pick: function (n) { setLook('subtitlesOffset', n); } } },
      { label: msT('Opacity'), slider: { value: app.pref('subsOpacity'), min: 20, max: 100, step: 10, text: function (n) { return n + ' %'; },
        pick: function (n) { app.setPref('subsOpacity', n); setProp('subtitlesOpacity', n); setProp('extraSubtitlesOpacity', n); if (pgsOn) pgsOn.renderer.opacity(n); } } },
      { label: msT('Colour'), note: msT(((app.colours.filter(function (c) { return c[0] === colour; })[0] || [])[1] || msK('Custom'))), value: 'colour' },
      { label: msT('Background'), note: /00$/.test(String(s.subtitlesBackgroundColor)) ? msT('Off') : msT('On'), value: 'background' }];
    // The TV draws the tracks of the file itself and has no bold.
    if (!tvDraws()) lookList.push({ label: msT('Bold'), note: s.subtitlesBold ? msT('On') : msT('Off'), value: 'bold' });
    var list = [{ heading: msT('Track') },
      { label: msT('Off'), value: { off: true }, on: !props.selectedSubtitlesTrackId && !props.selectedExtraSubtitlesTrackId && !pgsOn }];
    var pictures = pgsTracks();
    if (inFile.length || pictures.length) list.push({ heading: msT('In the file') });
    inFile.forEach(function (t) { list.push({ label: trackLabel(t), note: subFormat(t.id), value: { file: t.id }, on: !pgsOn && t.id === props.selectedSubtitlesTrackId }); });
    pictures.forEach(function (t) { list.push({ label: trackLabel(t), note: 'PGS', value: { pgs: t.number }, on: !!pgsOn && pgsOn.number === t.number }); });
    if (fromAddons.length) list.push({ heading: msT('From addons') });
    fromAddons.forEach(function (t) { list.push({ label: trackLabel(t, true), value: { addon: t.id }, on: t.id === props.selectedExtraSubtitlesTrackId }); });
    list.push({ column: true });
    list = list.concat(lookList);
    if (props.selectedExtraSubtitlesTrackId) {
      list.push({ heading: msT('Timing') }, { label: msT('Subtitles 0.25 s earlier'), value: { delay: -250 } }, { label: msT('Subtitles 0.25 s later'), value: { delay: 250 } });
    }
    app.openMenu(msT('Subtitles'), list, function (v) {
      if (typeof v === 'string') {
        stepLook(v);
        subtitlesMenu(v);
        return true;
      }
      if (v.delay) {
        var delay = (props.extraSubtitlesDelay || 0) + v.delay;
        setProp('extraSubtitlesDelay', delay);
        app.toast(msT('Subtitle delay {seconds} s', { seconds: (delay / 1000).toFixed(2) }));
        return true;
      }
      subsPicked = true;
      setProp('selectedSubtitlesTrackId', v.file || null);
      setProp('selectedExtraSubtitlesTrackId', v.addon || null);
      if (v.pgs) pgsStart(v.pgs);
      else pgsStop();
      if (v.file || v.pgs) remember('embedded', byId(fileSubtitles(), v.file || 'PGS_' + v.pgs));
      else if (v.addon) remember('extra', byId(addonSubtitles(), v.addon));
      else remember('off');
    }, focus);
  }

  $('osd').addEventListener('click', function (e) {
    var act = e.target.closest('[data-act]');
    if (!video) return;
    // Pointer click on the picture (the OSD lies over it while shown): pause or play, as on the bare video.
    if (!act) { if (!e.target.closest('button') && $('menu').hidden && !failed) togglePause(); return; }
    act = act.getAttribute('data-act');
    if (act === 'pause') togglePause();
    else if (act === 'rew' || act === 'fwd') seekBy((act === 'fwd' ? 1 : -1) * (app.settings().seekTimeDuration || 10000));
    else if (act === 'audio') audioMenu();
    else if (act === 'subs') subtitlesMenu();
    else if (act === 'next') next();
    else if (act === 'mark') markMenu();
    else if (act === 'picture') pictureMenu();
    else if (act === 'cast') castMenu();
  });
  // Pointer (Magic Remote): a click on the bar jumps there, a click on the picture pauses or plays.
  $('seek').addEventListener('click', function (e) {
    if (!e.detail || !props.duration) return;
    var r = $('seek').getBoundingClientRect();
    seekTarget = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * props.duration;
    commitSeek();
  });
  $('pvideo').addEventListener('click', function () { if (video && !failed) togglePause(); });
  var lastOsdMove = 0;
  $('player').addEventListener('mousemove', function () {
    var now = Date.now();
    if (now - lastOsdMove < 150) return;
    lastOsdMove = now;
    showOsd();
  }, { passive: true });

  window.Player = {
    active: function () { return opened; },
    /** The player is opened by the end of an episode: the page it passes through must not stay in the history. */
    /** A video is loaded and stands still (the screensaver may come). */
    paused: function () { return opened && !!video && !failed && props.paused === true; },
    /** r: the parsed #/player/<stream>/<streamTransportUrl>/<metaTransportUrl>/<type>/<id>/<videoId> route. */
    open: function (r, appApi) {
      opened = true; app = appApi; route = r; state = null;
      video = null; manifest = null; props = {}; started = false; failed = false; replaying = false; look = {};
      seekTarget = null; lastReport = 0; subtitlesSent = 0; subsPicked = false; audioPicked = false; audioWanted = null; subsWanted = undefined; playingSince = 0;
      lifted = 0; formatWarned = false; tracksBase = null; fileTracks = []; fileVideo = null; fileSize = 0; $('pinfo').hidden = true; assLater = null; nativeListed = false; assSources = {}; assEmpty = {}; assAsks = {}; plainTracks = {}; fileFonts = 0; passed = null; clearTimeout(speedTimer); pgsStop();
      segments = []; chapters = []; segment = null; autoSkipped = {}; segmentsAsked = false; tmdbId = null; skipAt = 0; skipGraceUntil = 0; skipped = null; clearTimeout(skipGraceTimer); stillSince = Date.now(); moving = false; clearTimeout(moveTimer); $('pskip').classList.add('still');
      mark = { segment: 'intro', start: null, end: null }; markSet = false;
      $('pskip').hidden = true;
      $('psubmit').hidden = true;
      $('pskips').classList.remove('hide');
      $('pmark').hidden = !app.pref('skipIntro');
      $('ppic').hidden = !app.pref('picture');
      $('pcast').hidden = !app.pref('castOverlay');
      applyDim();
      applyBold();
      // The Seek Buttons plugin: the same jump as left/right, as buttons for the pointer.
      var seconds = (app.settings().seekTimeDuration || 10000) / 1000;
      Array.prototype.forEach.call($('osd').querySelectorAll('.seekbtn'), function (b) {
        b.hidden = !app.pref('seekButtons');
        b.setAttribute('aria-label', b.getAttribute('data-act') === 'fwd' ? msT('Forward {seconds} s', { seconds: seconds }) : msT('Back {seconds} s', { seconds: seconds }));
      });
      sendSound();
      loadSegments(null);
      $('ptitle').textContent = '';
      $('psub').textContent = '';
      // Next episode stays in the bar for every episode; it turns on once the core knows the next one.
      $('pnext').hidden = r.seg[3] !== 'series';
      $('pnext').disabled = true;
      updateBar();
      status(msT('Loading…'));
      loadScreen(true);
      var imdb = /tt\d{7,8}/.exec(r.seg[4] || '');
      if (imdb) loadArt('https://images.metahub.space/background/large/' + imdb[0] + '/img', 'https://images.metahub.space/logo/medium/' + imdb[0] + '/img');
      showOsd();
      N.focus($('seek'));
      var seg = r.seg, path = function (resource, id) { return { resource: resource, type: seg[3], id: id, extra: [] }; };
      C.decodeStream(seg[0]).then(function (stream) {
        if (!opened || route !== r) return;
        if (!stream) throw new Error('no stream');
        C.dispatch({ action: 'Load', args: { model: 'Player', args: {
          stream: stream,
          streamRequest: seg[1] && seg[5] ? { base: seg[1], path: path('stream', seg[5]) } : null,
          metaRequest: seg[2] && seg[4] ? { base: seg[2], path: path('meta', seg[4]) } : null,
          subtitlesPath: seg[3] && seg[5] ? path('subtitles', seg[5]) : null,
        } } }, 'player');
      }).catch(function () {
        if (opened && route === r) onError({ critical: true, message: msT('This stream link is not valid') });
      });
    },
    /** The core's player state: title, next episode, subtitles from addons, where to resume. */
    update: function (st) {
      if (!opened || !st || !st.selected) return;
      var known = JSON.stringify(state && state.streamState), late = known !== JSON.stringify(st.streamState);
      state = st;
      // What this title remembers may arrive after the tracks.
      if (late && video) { autoAudio(); autoSubtitles(); }
      showTitle(st);
      showInfo();
      $('pnext').disabled = !st.nextVideo;
      // The core resolves the stream to play (player.stream); an engine without that field plays the selected one.
      var stream = 'stream' in st ? st.stream : { type: 'Ready', content: st.selected.stream };
      if (isOwnTorrent(st.selected.stream)) { if (!started) { started = true; startTorrent(st.selected.stream); } }
      else if (!started && stream && stream.type === 'Ready') { started = true; start(st, stream.content); }
      else if (!started && !failed && stream && stream.type === 'Err') {
        onError({ critical: true, message: typeof stream.content === 'string' ? stream.content : (stream.content && stream.content.message) || msT('This stream could not be loaded') });
      }
      var meta = L.readyContent(st.metaItem);
      if (meta) loadSegments(meta);
      if (meta && !$('pload').hidden) loadArt(L.screenArt(meta.background), L.screenArt(meta.logo, true) || 'stremio_symbol.png');
      sendSubtitles();
    },
    close: function () {
      if (!opened) return;
      opened = false;
      clearTimeout(seekTimer);
      clearTimeout(hideTimer);
      clearTimeout(restTimer);
      clearTimeout(speedTimer);
      clearTimeout(restyleTimer);
      clearTimeout(skipGraceTimer);
      clearTimeout(moveTimer);
      pgsStop();
      loadScreen(false);
      if (video) {
        report(true);
        try { video.destroy(); } catch (e) { console.warn('[MyStremio] player close', e); }
        video = null;
      }
      if (passSub) { try { passSub.cancel(); } catch (e) { /* the service went away */ } passSub = null; }
      if (torrentSub) { try { torrentSub.cancel(); } catch (e) { /* the service went away */ } torrentSub = null; }
      C.dispatch({ action: 'Unload' }, 'player');
      $('pvideo').innerHTML = '';
      status('');
    },
    /** The file's chapters ([{ start, title }], ms) where they come from mpv (Android TV) instead of the webOS service. */
    chapters: function (list) { if (opened) useChapters(list); },
    /** Remote keys while the player is open; true = handled here. */
    key: function (key) {
      wake();
      if (key === 'Back' && skipAt) { skipAt = 0; $('pskip').textContent = msT('Skip {segment}', { segment: msT(SKIP_LABELS[segment.type]) }); clearGrace(); syncSkips(); return true; }
      // Back always leaves, whatever is on screen (the TV convention), to the title page of what played.
      if (key === 'Back') { app.leave(); return true; }
      if (!video || failed) return true;
      if (key === 'Enter' && document.activeElement === $('pskip')) { skip(); return true; }
      if (key === 'Enter' && document.activeElement === $('psubmit')) { submitChapter(); return true; }
      // Between Submit and Skip, also while the controls are away.
      if ((key === 'Left' || key === 'Right') && document.activeElement && document.activeElement.parentNode === $('pskips')) { if (!skipAt) startGrace(); N.move(key); return true; }
      var step = app.settings().seekTimeDuration || 10000;
      if (key === 'Play' || key === 'Pause') { setProp('paused', key === 'Pause'); return true; }
      if (key === 'Stop') { app.leave(); return true; }
      if (key === 'Rewind' || key === 'Forward') { showOsd(); seekBy(key === 'Forward' ? step : -step); return true; }
      var wasHidden = $('osd').classList.contains('hide');
      showOsd();
      if (wasHidden) {
        N.focus($('seek'));
        if (key === 'Up' || key === 'Down') return true; // the first press only brings the display up
      }
      if (key === 'Up' || key === 'Down') {
        // Past the edge of the controls (up from the top row, down from the bottom row) puts them away.
        var before = document.activeElement;
        // Down from the bar goes to play / pause, even when a button before it is hidden.
        if (key === 'Down' && before === $('seek')) return N.focus($('ppause')) || true;
        N.move(key);
        if (document.activeElement === before && !props.paused) hideOsd();
        return true;
      }
      if (document.activeElement !== $('seek')) return false; // on the buttons: plain focus movement
      // On the bar: left/right seek, OK plays or pauses. That is also what the keys do while the display is hidden.
      if (key === 'Left' || key === 'Right') { seekBy(key === 'Right' ? step : -step); return true; }
      if (key === 'Enter') { togglePause(); return true; }
      return false;
    },
  };
})();
