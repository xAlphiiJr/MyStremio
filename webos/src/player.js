// The player screen. Playback is stremio-video, the player of the official Stremio apps: on a TV its
// WebOsVideo drives the hardware player and switches audio/subtitle tracks through the TV's media service.
// This file is the on-screen display, the remote keys, and the reports to stremio-core (watch progress).
(function () {
  'use strict';
  var L = window.Logic, C = window.Core, N = window.Nav, D = window.Data;
  var $ = function (id) { return document.getElementById(id); };
  var isTV = /Web0S/i.test(navigator.userAgent);
  var isDesktop = !/arm|aarch/i.test(navigator.platform); // the simulator or a browser, not a TV

  var opened = false, app = null, route = null, state = null;
  var video = null, manifest = null, props = {}, started = false, failed = false;
  var marked = '';
  var seekTarget = null, seekTimer = 0, hideTimer = 0, lastReport = 0, subtitlesSent = 0, subsPicked = false, audioPicked = false, playingSince = 0;
  var restTimer = 0, lifted = false, soundWarned = false;

  // Tracks of the file (languages, codecs): stremio-video's WebOsVideo asks a streaming server on the TV itself
  // for them, and none runs there. With a server set up in the app (the PC's), that one request goes to it;
  // without one, the app's webOS service reads them from the head of the file (service/mkv.js).
  var TRACKS = 'http://127.0.0.1:11470/tracks/', tracksBase = null, fileTracks = [], plainFetch = window.fetch;
  window.fetch = function (input, init) {
    if (typeof input !== 'string' || input.indexOf(TRACKS) !== 0) return plainFetch.apply(window, arguments);
    var r = route;
    if (!tracksBase) return fileTrackList(decodeURIComponent(input.slice(TRACKS.length))).then(function (list) {
      if (opened && route === r) { fileTracks = list; autoAudio(); }
      return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } });
    });
    return plainFetch.call(window, tracksBase + 'tracks/' + input.slice(TRACKS.length), init).then(function (response) {
      // The codecs are kept: the TV's own track list has none, and the audio choice needs them.
      response.clone().json().then(function (list) { if (opened && route === r && Array.isArray(list)) { fileTracks = list; autoAudio(); } }).catch(function () {});
      return response;
    });
  };
  /**
   * The tracks of a file in the shape of a streaming server's /tracks, from the app's webOS service, in file order.
   */
  function fileTrackList(url) {
    return new Promise(function (resolve, reject) {
      if (!window.webOS || !window.webOS.service) return reject(new Error('not a TV'));
      window.webOS.service.request('luna://com.xalphiijr.mystremio.service', {
        method: 'mkvTracks',
        parameters: { url: url },
        onSuccess: function (res) {
          var list = res && res.returnValue !== false && Array.isArray(res.tracks) ? res.tracks : null;
          if (!list) return reject(new Error((res && res.errorText) || 'no track list'));
          // Matroska's codec ids without "S_": picture subtitles become "HDMV/PGS" and "VOBSUB", which WebOsVideo leaves out (the TV cannot draw them).
          resolve(list.map(function (t, i) { return { id: i, type: t.type, lang: t.lang, label: t.label, codec: t.type === 'text' ? t.codec.replace(/^S_/, '') : t.codec }; }));
        },
        onFailure: function (e) { reject(new Error(e && e.errorText)); },
      });
    });
  }

  function status(text) { $('pstatus').textContent = text || ''; }
  function setProp(name, value) { if (video) video.dispatch({ type: 'setProp', propName: name, propValue: value }); }
  function core(action, args) {
    C.dispatch({ action: 'Player', args: args === undefined ? { action: action } : { action: action, args: args } }, 'player');
  }

  // ---- on-screen display ----

  function hideOsd() {
    clearTimeout(hideTimer);
    $('osd').classList.add('hide');
    liftSubtitles();
    // The hidden bar keeps the focus, so the next key press lands in key(); a skip button on screen gets it instead.
    N.focus($('pskip').hidden ? $('seek') : $('pskip'));
  }
  function showOsd() {
    $('osd').classList.remove('hide');
    liftSubtitles();
    wake();
    clearTimeout(hideTimer);
    hideTimer = setTimeout(autoHide, 8000);
  }
  /**
   * Paused (for a minute, see wake) or failed, the display stays; while playing it goes away by itself. A side panel (Cast, Submit timestamp)
   * keeps it up: it waits for the panel to close and then stays the full time again.
   */
  function autoHide() {
    if (!opened || props.paused || failed) return;
    if ($('menu').hidden) return hideOsd();
    hideTimer = setTimeout(function () { if ($('menu').hidden) showOsd(); else autoHide(); }, 500);
  }
  /** Subtitles stand above the display while it is up, not behind its buttons. */
  function liftSubtitles() {
    var up = !$('osd').classList.contains('hide');
    // The TV draws the subtitles itself in five steps of position only, so there they stay put rather than jump.
    if (!manifest || up === lifted || /WebOs/i.test(manifest.name)) return;
    lifted = up;
    setProp('subtitlesOffsetMinimum', !up ? 0 : 25);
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
  function updateBar() {
    var d = props.duration || 0, t = seekTarget !== null ? seekTarget : props.time || 0;
    $('ppos').style.width = (d ? Math.min(100, (t / d) * 100) : 0) + '%';
    $('pbuf').style.width = (d && props.buffered ? Math.min(100, (props.buffered / d) * 100) : 0) + '%';
    // The skip segments, marked on the bar.
    var marks = d ? segments.map(function (s) {
      return '<i class="seg ' + s.type + '" style="left:' + (s.start / d) * 100 + '%;width:' + Math.max(0.3, (((s.end == null ? d : s.end) - s.start) / d) * 100) + '%"></i>';
    }).join('') : '';
    if (marks !== marked) $('psegs').innerHTML = marked = marks;
    $('ptime').textContent = L.formatTime(t);
    $('pdur').textContent = d ? L.formatTime(d) : '';
  }

  // ---- playback ----

  function report(force) {
    if (!manifest || typeof props.time !== 'number' || typeof props.duration !== 'number') return;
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
    setProp('time', seekTarget);
    core('Seek', { time: Math.round(seekTarget), duration: Math.round(props.duration || 0), device: manifest.name });
    seekTarget = null;
  }

  // ---- Skip Intro plugin: intro, recap, credits and preview from IntroDB, TheIntroDB and AniSkip ----

  var segments = [], segment = null, autoSkipped = {}, segmentsAsked = false, tmdbId = null, skipAt = 0;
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
      // A time the user just submitted stays until a service knows that segment itself.
      segments = list.concat(segments.filter(function (s) { return s.mine && !list.some(function (x) { return x.type === s.type; }); }));
      tmdbId = tmdb || tmdbId;
      updateBar();
    });
  }
  function skip() {
    if (!segment || !manifest) return;
    var target = segment.end == null ? Math.max(0, (props.duration || 0) - 1000) : segment.end;
    skipAt = 0;
    setProp('time', target);
    core('Seek', { time: Math.round(target), duration: Math.round(props.duration || 0), device: manifest.name });
  }
  /** Called with every time update: shows "Skip …" while inside a segment, or skips by itself if set so. */
  function checkSkip() {
    var now = L.segmentAt(segments, props.time || 0, props.duration || 0), button = $('pskip');
    if (now === segment) {
      // AutoSkip counts down on the button, as on the desktop: OK skips now, Back keeps watching.
      var left = skipAt && Math.ceil((skipAt - Date.now()) / 1000);
      if (skipAt && left <= 0) skip();
      else if (skipAt) button.textContent = msT('Skipping {segment} in {seconds} s · Back cancels', { segment: msT(SKIP_LABELS[now.type]), seconds: left });
      return;
    }
    segment = now;
    skipAt = 0;
    var hadFocus = document.activeElement === button;
    if (!now) {
      button.hidden = true;
      if (hadFocus) N.focus($('seek'));
      return;
    }
    if (app.pref('autoskip')[now.type] && !autoSkipped[now.type + now.start]) {
      autoSkipped[now.type + now.start] = true; // once: seeking back into it must stay possible
      if (!app.pref('autoskipDelay')) { app.toast(msT('Skipped the {segment}.', { segment: msT(SKIP_LABELS[now.type]) })); return skip(); }
      skipAt = Date.now() + app.pref('autoskipDelay') * 1000;
    }
    button.textContent = skipAt ? msT('Skipping {segment} in {seconds} s · Back cancels', { segment: msT(SKIP_LABELS[now.type]), seconds: app.pref('autoskipDelay') }) : msT('Skip {segment}', { segment: msT(SKIP_LABELS[now.type]) });
    button.hidden = false;
    // With the controls away, OK should skip; with them up, the user is busy there. A countdown always gets the focus: Back must reach it.
    if (skipAt || $('osd').classList.contains('hide')) N.focus(button);
  }
  $('pskip').addEventListener('click', skip);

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

  function sameLang(track, wanted) { return L.lang(track.lang) === L.lang(wanted); }
  /** Saves a track choice made by hand with the title (the core's player.streamState), so the next episode starts with it. */
  function remember(kind, track) {
    core('StreamStateChanged', { state: Object.assign({}, state && state.streamState, L.streamStatePatch(kind, track)) });
  }
  /** What was chosen for this title before, else the language from Settings, else the favourites (Logic.pickSubtitleTrack). */
  function autoSubtitles() {
    if (subsPicked) return;
    var pick = L.pickSubtitleTrack(props.subtitlesTracks, props.extraSubtitlesTracks, state && state.streamState, app.settings().subtitlesLanguage, app.pref('favSubs'));
    if (!pick) return;
    var inFile = pick.off || !pick.embedded ? null : pick.track.id, fromAddon = pick.off || pick.embedded ? null : pick.track.id;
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
    if (track && props.selectedAudioTrackId !== track.id) setProp('selectedAudioTrackId', track.id);
    // What will sound: the pick, else the player's own choice. A format the TV has no decoder for plays silent, so it is said once.
    var playing = track || tracks.filter(function (t) { return t.id === props.selectedAudioTrackId; })[0] || tracks[0];
    var codec = String(playing.codec).toLowerCase().replace(/[^a-z0-9]/g, '');
    var missing = undecodable.filter(function (c) { return codec.indexOf(c) >= 0; })[0];
    if (missing && !soundWarned) {
      soundWarned = true;
      app.toast(msT('This TV cannot decode the audio of this stream ({codec}). Pick another stream', { codec: missing === 'dts' ? 'DTS' : 'TrueHD' }));
    }
  }
  /** Subtitles the addons found for this video are handed to the player as they arrive. */
  function sendSubtitles() {
    var list = (state && state.subtitles) || [];
    if (!manifest || list.length === subtitlesSent) return;
    subtitlesSent = list.length;
    video.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: list.map(function (s) {
      return Object.assign({}, s, { id: String(s.id), lang: String(s.lang), label: s.label || s.url || String(s.id), origin: s.origin || s.name || 'Addon' });
    }) } });
  }

  function onProp(name, value) {
    props[name] = value;
    if (name === 'time' || name === 'duration' || name === 'buffered') {
      updateBar();
      if (name === 'time') { report(false); checkSkip(); checkSound(); }
    } else if (name === 'paused') {
      $('ppause').className = value ? 'paused' : '';
      $('ppause').setAttribute('aria-label', value ? msT('Play') : msT('Pause'));
      if (typeof value === 'boolean') core('PausedChanged', { paused: value });
      showOsd();
    } else if (name === 'videoParams') {
      // File hash and size: with them the core asks the subtitle addons for this exact file.
      if (value) core('VideoParamsChanged', { videoParams: value });
    } else if (name === 'subtitlesTracks' || name === 'extraSubtitlesTracks') autoSubtitles();
    else if (name === 'audioTracks') autoAudio();
    if (!failed && (name === 'loaded' || name === 'buffering')) status(!props.loaded ? msT('Loading…') : props.buffering ? msT('Buffering…') : '');
  }
  /**
   * A desktop browser (the simulator is one) has no decoder for the surround formats most releases carry
   * (AC3, E-AC3, DTS) and plays them silently. Said once, so silence is not taken for a fault. A TV decodes them.
   */
  function checkSound() {
    if (!isDesktop || playingSince < 0 || props.paused || !props.loaded) return;
    if (!playingSince) return void (playingSince = Date.now());
    if (Date.now() - playingSince < 6000) return;
    var v = $('pvideo').querySelector('video');
    playingSince = -1;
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
    console.warn('[MyStremio] player error', error && error.code, error && error.message);
    if (!error || !error.critical) return app.toast((error && error.message) || msT('Playback problem.'));
    failed = true;
    status(msT('{error}. Press Back and pick another stream.', { error: (error && error.message) || msT('This stream cannot be played') }) +
      (isDesktop ? ' ' + msT('(This is a desktop browser: it plays fewer formats than a TV, live TV streams among them.)') : ''));
    showOsd();
  }
  /** Top left: the title; for an episode the series name, with season, episode and its name under it. */
  function showTitle(st) {
    var meta = L.readyContent(st.metaItem), id = route.seg[5] || '', p = id.split(':'), sub = '';
    var video = meta && (meta.videos || []).filter(function (v) { return v.id === id; })[0];
    if (meta && p.length >= 3 && +p[p.length - 2] > 0) {
      sub = 'S' + p[p.length - 2] + ' E' + p[p.length - 1] + (video && (video.title || video.name) ? ' · ' + (video.title || video.name) : '');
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
      sendSubtitles();
    });
    video.dispatch({ type: 'command', commandName: 'load', commandArgs: {
      stream: stream,
      autoplay: true,
      // Resume where this video was left.
      time: lib && req && req.path && lib.state.video_id === req.path.id ? lib.state.timeOffset : 0,
      forceTranscoding: false,
      maxAudioChannels: s.surroundSound ? 32 : 2,
      hardwareDecoding: true,
      assSubtitlesStyling: !!s.assSubtitlesStyling,
      videoMode: null,
      platform: isTV ? 'webOS' : undefined,
      streamingServerURL: serverUrl,
      seriesInfo: st.seriesInfo,
    } }, { containerElement: $('pvideo') });
  }

  // ---- menus ----

  function trackLabel(t, extra) {
    var label = t.label && t.label !== t.lang && !/^https?:/.test(t.label) ? ' · ' + t.label : '';
    return L.langName(t.lang) + label + (extra && t.origin ? ' · ' + t.origin : '');
  }
  function audioMenu() {
    var tracks = props.audioTracks || [];
    if (tracks.length < 2) return app.toast(msT('This stream has one audio track.'));
    app.openMenu(msT('Audio'), tracks.map(function (t) { return { label: trackLabel(t), value: t.id, on: t.id === props.selectedAudioTrackId }; }), function (id) {
      audioPicked = true;
      setProp('selectedAudioTrackId', id);
      remember('audio', tracks.filter(function (t) { return t.id === id; })[0]);
    });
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
  }
  function stepLook(key) {
    var s = Object.assign({}, app.settings(), look);
    if (key === 'bold') {
      look.subtitlesBold = !s.subtitlesBold;
      app.updateSettings(look);
      return applyBold();
    }
    var colours = app.colours.map(function (c) { return c[0]; });
    if (key === 'colour') setLook('subtitlesTextColor', colours[(colours.indexOf(String(s.subtitlesTextColor).toUpperCase()) + 1) % colours.length]);
    else setLook('subtitlesBackgroundColor', /00$/.test(String(s.subtitlesBackgroundColor)) ? '#000000B3' : '#00000000');
  }
  function subtitlesMenu(focus) {
    var wanted = app.settings().subtitlesLanguage;
    var first = function (a, b) { return (sameLang(b, wanted) ? 1 : 0) - (sameLang(a, wanted) ? 1 : 0); };
    var inFile = (props.subtitlesTracks || []).slice().sort(first), fromAddons = (props.extraSubtitlesTracks || []).slice().sort(first).slice(0, 60);
    // Two columns, tracks | look: the look is reached with one press to the right, not under a long list of tracks.
    var s = Object.assign({}, app.settings(), look), colour = String(s.subtitlesTextColor).toUpperCase();
    var top = props.selectedSubtitlesTrackId && manifest && /WebOs/i.test(manifest.name) ? 20 : 40;
    var lookList = [{ heading: msT('Look') },
      { label: msT('Size'), slider: { value: s.subtitlesSize || 100, min: 50, max: 200, step: 25, text: function (n) { return n + ' %'; },
        pick: function (n) { setLook('subtitlesSize', n); } } },
      // The TV draws the tracks of the file no higher than 20 %.
      { label: msT('Position'), slider: { value: Math.min(s.subtitlesOffset || 0, top), min: 0, max: top, step: 5, text: function (n) { return msT('{n} % from the bottom', { n: n }); },
        pick: function (n) { setLook('subtitlesOffset', n); } } },
      { label: msT('Opacity'), slider: { value: app.pref('subsOpacity'), min: 20, max: 100, step: 10, text: function (n) { return n + ' %'; },
        pick: function (n) { app.setPref('subsOpacity', n); setProp('subtitlesOpacity', n); setProp('extraSubtitlesOpacity', n); } } },
      { label: msT('Colour'), note: msT(((app.colours.filter(function (c) { return c[0] === colour; })[0] || [])[1] || msK('Custom'))), value: 'colour' },
      { label: msT('Background'), note: /00$/.test(String(s.subtitlesBackgroundColor)) ? msT('Off') : msT('On'), value: 'background' }];
    // The TV draws the tracks of the file itself and has no bold.
    if (!props.selectedSubtitlesTrackId) lookList.push({ label: msT('Bold'), note: s.subtitlesBold ? msT('On') : msT('Off'), value: 'bold' });
    var list = [{ heading: msT('Track') },
      { label: msT('Off'), value: { off: true }, on: !props.selectedSubtitlesTrackId && !props.selectedExtraSubtitlesTrackId }];
    if (inFile.length) list.push({ heading: msT('In the file') });
    inFile.forEach(function (t) { list.push({ label: trackLabel(t), value: { file: t.id }, on: t.id === props.selectedSubtitlesTrackId }); });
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
      var byId = function (list, id) { return (list || []).filter(function (t) { return t.id === id; })[0]; };
      if (v.file) remember('embedded', byId(props.subtitlesTracks, v.file));
      else if (v.addon) remember('extra', byId(props.extraSubtitlesTracks, v.addon));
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
  $('player').addEventListener('mousemove', showOsd);

  window.Player = {
    active: function () { return opened; },
    /** The player is opened by the end of an episode: the page it passes through must not stay in the history. */
    /** A video is loaded and stands still (the screensaver may come). */
    paused: function () { return opened && !!video && !failed && props.paused === true; },
    /** r: the parsed #/player/<stream>/<streamTransportUrl>/<metaTransportUrl>/<type>/<id>/<videoId> route. */
    open: function (r, appApi) {
      opened = true; app = appApi; route = r; state = null;
      video = null; manifest = null; props = {}; started = false; failed = false; look = {};
      seekTarget = null; lastReport = 0; subtitlesSent = 0; subsPicked = false; audioPicked = false; playingSince = 0;
      lifted = false; soundWarned = false; tracksBase = null; fileTracks = [];
      segments = []; segment = null; autoSkipped = {}; segmentsAsked = false; tmdbId = null; skipAt = 0;
      mark = { segment: 'intro', start: null, end: null }; markSet = false;
      $('pskip').hidden = true;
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
      loadSegments(null);
      $('ptitle').textContent = '';
      $('psub').textContent = '';
      $('pnext').hidden = true;
      updateBar();
      status(msT('Loading…'));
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
      state = st;
      showTitle(st);
      $('pnext').hidden = !st.nextVideo;
      // The core resolves the stream to play (player.stream); an engine without that field plays the selected one.
      var stream = 'stream' in st ? st.stream : { type: 'Ready', content: st.selected.stream };
      if (!started && stream && stream.type === 'Ready') { started = true; start(st, stream.content); }
      else if (!started && !failed && stream && stream.type === 'Err') {
        onError({ critical: true, message: typeof stream.content === 'string' ? stream.content : (stream.content && stream.content.message) || msT('This stream could not be loaded') });
      }
      var meta = L.readyContent(st.metaItem);
      if (meta) loadSegments(meta);
      sendSubtitles();
    },
    close: function () {
      if (!opened) return;
      opened = false;
      clearTimeout(seekTimer);
      clearTimeout(hideTimer);
      clearTimeout(restTimer);
      if (video) {
        report(true);
        try { video.destroy(); } catch (e) { console.warn('[MyStremio] player close', e); }
        video = null;
      }
      C.dispatch({ action: 'Unload' }, 'player');
      $('pvideo').innerHTML = '';
      status('');
    },
    /** Remote keys while the player is open; true = handled here. */
    key: function (key) {
      wake();
      if (key === 'Back' && skipAt) { skipAt = 0; $('pskip').textContent = msT('Skip {segment}', { segment: msT(SKIP_LABELS[segment.type]) }); return true; }
      // Back always leaves, whatever is on screen (the TV convention), to the title page of what played.
      if (key === 'Back') { app.leave(); return true; }
      if (!video || failed) return true;
      if (key === 'Enter' && document.activeElement === $('pskip')) { skip(); return true; }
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
