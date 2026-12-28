// Everything the app asks other services directly (not through stremio-core): ratings for the Meta Hover
// Panel, cast photos for the title page, skip times (IntroDB, TheIntroDB, AniSkip, SkipDB) and submitting them.
(function () {
  'use strict';
  var L = window.Logic;
  var SERVICE = 'luna://com.xalphiijr.mystremio.service';
  var NONE = Promise.resolve(null);
  var enc = encodeURIComponent;

  function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }

  /**
   * One request -> { status, body }: body is the parsed JSON or null, status 0 means no answer.
   * The page asks first. A TV's engine follows the browser rules (CORS) and refuses services that only answer
   * their own website; then the app's webOS service (service/proxy.js) asks instead.
   */
  function http(url, options) {
    var o = options || {}, controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 6000);
    return fetch(url, { method: o.method || 'GET', headers: Object.assign({ Accept: 'application/json' }, o.headers), body: o.body, signal: controller.signal })
      .then(function (res) { return res.text().then(function (text) { return { status: res.status, body: parse(text) }; }); })
      .catch(function (error) {
        // Timed out: the request may have arrived, so it is not sent a second time.
        if ((error && error.name) === 'AbortError' || typeof window.PalmServiceBridge !== 'function') return { status: 0, body: null };
        return new Promise(function (resolve) {
          setTimeout(function () { resolve({ status: 0, body: null }); }, 10000); // the service gives up after 8 s; one that died never answers
          window.webOS.service.request(SERVICE, { method: 'fetch', parameters: { url: url, method: o.method || 'GET', headers: o.headers || {}, body: o.body },
            onSuccess: function (r) { resolve({ status: r.status || 0, body: parse(r.body) }); },
            onFailure: function () { resolve({ status: 0, body: null }); } });
        });
      })
      .then(function (result) { clearTimeout(timer); return result; });
  }
  function get(url, headers) {
    return http(url, { headers: headers }).then(function (r) { return r.status >= 200 && r.status < 300 ? r.body : null; });
  }
  /** fn(key) -> promise, asked once per key (bounded LRU). A failed lookup is asked again next time. */
  function once(fn) {
    var cache = {}, order = [];
    return function (key) {
      var args = arguments;
      if (!cache[key]) {
        order.push(key);
        if (order.length > 80) delete cache[order.shift()];
        cache[key] = fn.apply(null, args).then(function (v) { if (v == null) delete cache[key]; return v; });
      }
      return cache[key];
    };
  }
  var isImdb = function (id) { return /^tt\d+$/.test(id || ''); };

  // TMDB knows a title by its own id; this is the lookup from the IMDb id, with the TMDB score along the way.
  var tmdbFind = once(function (id, type, key) {
    return get('https://api.themoviedb.org/3/find/' + id + '?external_source=imdb_id&api_key=' + enc(key)).then(function (j) {
      return j && ((type === 'series' ? j.tv_results : j.movie_results) || [])[0] || null;
    });
  });
  function tmdbId(id, type, keys) {
    return isImdb(id) && keys.tmdb ? tmdbFind(id, type, keys.tmdb).then(function (t) { return t ? t.id : null; }) : NONE;
  }
  // The other way round, for titles of a TMDB catalog: IntroDB only knows IMDb ids.
  var imdbOfTmdb = once(function (tmdb, type, key) {
    return get('https://api.themoviedb.org/3/' + (type === 'series' ? 'tv' : 'movie') + '/' + tmdb + '/external_ids?api_key=' + enc(key)).then(function (j) {
      return j && isImdb(j.imdb_id) ? j.imdb_id : null;
    });
  });
  function imdbId(ids, type, keys) {
    return ids.imdb || !ids.tmdb || !keys.tmdb ? Promise.resolve(ids.imdb) : imdbOfTmdb(ids.tmdb, type, keys.tmdb);
  }
  /** Rating badges [{ key, label, value }] beyond the IMDb score of the catalog: MDBList and TMDB, with the user's keys. */
  var ratings = once(function (cacheKey, id, type, keys) {
    // Titles of a TMDB catalog (and what was watched from one: Continue watching) carry "tmdb:123" instead of an IMDb id.
    var tm = /^tmdb:(\d+)/.exec(id || ''), series = type === 'series';
    if (!(isImdb(id) || tm) || !(keys.mdblist || keys.tmdb)) return NONE;
    var mdb = keys.mdblist ? get('https://api.mdblist.com/' + (tm ? 'tmdb/' : 'imdb/') + (series ? 'show' : 'movie') + '/' + (tm ? tm[1] : id) + '?apikey=' + enc(keys.mdblist)) : NONE;
    var tmdb = !keys.tmdb ? NONE : tm ? get('https://api.themoviedb.org/3/' + (series ? 'tv' : 'movie') + '/' + tm[1] + '?api_key=' + enc(keys.tmdb)) : tmdbFind(id, type, keys.tmdb);
    return Promise.all([mdb, tmdb]).then(function (r) {
      var badges = L.ratingBadges(r[0]);
      if (r[1] && r[1].vote_average > 0 && !badges.some(function (b) { return b.key === 'tmdb'; })) badges.push({ key: 'tmdb', label: 'TMDb', value: Math.round(r[1].vote_average * 10) + '%' });
      return badges.length ? badges : null;
    });
  });

  // An episode's own scores, Windows' "Episode" chips. IMDb's through the IMDb Ratings addon (the one Windows asks too),
  // which takes the episode's video id ("tt0903747:1:1") and needs no key; TMDB's with the user's key.
  var IMDB_RATINGS = 'https://imdbratings.kgenovz.com';
  var episodeRatings = once(function (cacheKey, seriesId, videoId, season, episode, keys) {
    var tm = /^tmdb:(\d+)/.exec(seriesId || '');
    var imdb = /^(tt|tmdb:|kitsu:)[\w:.-]+$/.test(videoId || '') ? get(IMDB_RATINGS + '/stream/series/' + videoId + '.json') : NONE;
    var series = !keys.tmdb || !(season > 0 && episode > 0) ? NONE : tm ? Promise.resolve(tm[1]) : tmdbId(seriesId, 'series', keys);
    var tmdb = series.then(function (id) {
      return id ? get('https://api.themoviedb.org/3/tv/' + id + '/season/' + season + '/episode/' + episode + '?api_key=' + enc(keys.tmdb)) : null;
    });
    return Promise.all([imdb, tmdb]).then(function (r) {
      var badges = [], score = L.imdbAddonScore(r[0]);
      if (score) badges.push({ key: 'imdb', label: 'IMDb', value: score });
      if (r[1] && r[1].vote_average > 0) badges.push({ key: 'tmdb', label: 'TMDb', value: Math.round(r[1].vote_average * 10) + '%' });
      return badges.length ? badges : null;
    });
  });

  // A title page's genres, cast and crew (with photos) and similar titles, in one answer as Windows asks for them:
  // a film's credits, a series' credits of all seasons and its creators.
  var credits = once(function (cacheKey, id, type, key) {
    var tm = /^tmdb:(\d+)/.exec(id || ''), series = type === 'series';
    return (tm ? Promise.resolve(Number(tm[1])) : tmdbFind(id, type, key).then(function (t) { return t ? t.id : null; })).then(function (tmdb) {
      return tmdb ? get('https://api.themoviedb.org/3/' + (series ? 'tv/' : 'movie/') + tmdb + '?append_to_response=credits,aggregate_credits,recommendations,similar&api_key=' + enc(key)) : null;
    });
  });

  // ---- Skip Intro ----

  function malId(o, ids) {
    if (ids.mal) return Promise.resolve(ids.mal);
    if (ids.kitsu) {
      return get('https://kitsu.io/api/edge/anime/' + ids.kitsu + '/mappings', { Accept: 'application/vnd.api+json' }).then(function (j) {
        var hit = ((j && j.data) || []).filter(function (e) { return /^myanimelist(\/anime)?$/i.test((e.attributes || {}).externalSite || ''); })[0];
        return hit ? Number(hit.attributes.externalId) || null : null;
      });
    }
    // shortcut: a title search on Jikan alone; the desktop also asks Kitsu by title. Only for titles an anime
    // catalog marks as anime, so a western series never gets an anime's skip times.
    if (!o.anime || !o.title) return NONE;
    return get('https://api.jikan.moe/v4/anime?q=' + enc(o.title) + '&limit=8').then(function (j) { return L.pickMal(j && j.data, o.title, o.year); });
  }
  function aniskip(o) {
    var ids = L.animeIds(o.metaId, o.videoId);
    if (!ids.episode) return NONE;
    return malId(o, ids).then(function (mal) {
      // shortcut: AniSkip v1, which needs no episode length; v2 (scaled to the file's length) is the desktop's gap filler.
      return mal ? http('https://api.aniskip.com/v1/skip-times/' + mal + '/' + ids.episode + '?types=op&types=ed&types=recap').then(function (r) { return r.body; }) : null;
    });
  }
  /**
   * Skip times of what is playing. o: { ids (Logic.mediaIds), use, metaId, videoId, type, title, year, anime }.
   * update(segments, tmdbId) runs each time a source has answered, so the first one does not wait for the slowest.
   */
  function segments(o, keys, update) {
    var use = o.use || {}; // the Skip Intro plugin's source switches
    var ids = o.ids, episode = ids.season > 0 && ids.episode > 0, numbers = episode ? '&season=' + ids.season + '&episode=' + ids.episode : '';
    var answers = [null, null, null, null];
    [
      // IntroDB: episodes, by IMDb id.
      episode && use.introdb !== false ? imdbId(ids, o.type, keys).then(function (imdb) { return imdb ? get('https://api.introdb.app/segments?imdb_id=' + imdb + numbers) : null; }) : NONE,
      // TheIntroDB: films and episodes, by IMDb or TMDB id.
      // With the user's key, as on the desktop, TheIntroDB also answers with the user's own submissions that are not public yet.
      (ids.imdb || ids.tmdb) && use.theintrodb !== false ? get('https://api.theintrodb.org/v3/media?' + (ids.imdb ? 'imdb_id=' + ids.imdb : 'tmdb_id=' + ids.tmdb) + numbers,
        keys.theintrodb ? { Authorization: 'Bearer ' + keys.theintrodb } : undefined) : NONE,
      use.aniskip !== false ? aniskip(o) : NONE,
      // SkipDB: films and episodes, by IMDb id.
      (episode || o.type === 'movie') && use.skipdb !== false ? imdbId(ids, o.type, keys).then(function (imdb) { return imdb ? get('https://api.skipdb.tv/api/segments?imdb_id=' + imdb + numbers) : null; }) : NONE,
    ].forEach(function (source, i) {
      source.then(function (answer) {
        if (!answer) return;
        answers[i] = answer;
        update(L.skipSegments(answers[0], answers[1], answers[2], answers[3]), (answers[1] && answers[1].tmdb_id) || null);
      });
    });
  }
  /**
   * Sends a skip time to the services the user has a key for.
   * c: see Logic.submitBodies, plus type ('movie' | 'series'). -> [{ label, ok, message }]
   */
  function submit(c, keys) {
    return Promise.all([c.tmdb ? c.tmdb : tmdbId(c.imdb, c.type, keys), imdbId(c, c.type, keys)]).then(function (found) {
      var bodies = L.submitBodies(Object.assign({}, c, { tmdb: found[0], imdb: found[1] })), jobs = [];
      var post = function (label, url, headers, body, cannot) {
        if (!body) return jobs.push({ label: label, ok: false, message: cannot });
        jobs.push(http(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) }).then(function (r) {
          var ok = r.status >= 200 && r.status < 300, said = r.body && (r.body.message || r.body.error);
          return { label: label, ok: ok, message: ok ? msT('submitted') : said ? String(said) : r.status ? msT('refused ({status})', { status: r.status }) : msT('not reachable') };
        }));
      };
      if (bodies.error) return [{ label: '', ok: false, message: bodies.error }];
      if (keys.theintrodb) post('TheIntroDB', 'https://api.theintrodb.org/v4/submit', { Authorization: 'Bearer ' + keys.theintrodb }, bodies.theintrodb, msT('needs the TMDB id of this title: add a TMDB key'));
      if (keys.introdb) post('IntroDB', 'https://api.introdb.app/submit', { 'X-API-Key': keys.introdb }, bodies.introdb, found[1] ? msT('takes intro, recap and credits of episodes only') : msT('needs the IMDb id of this title'));
      return Promise.all(jobs);
    });
  }

  window.Data = {
    ratings: function (id, type, keys) {
      return ratings(id + '|' + (keys.mdblist || '') + '|' + (keys.tmdb || ''), id, type, keys).then(function (badges) { return badges || []; });
    },
    /** Rating badges of one episode (see episodeRatings); video: { id, season, episode } of the core. */
    episodeRatings: function (seriesId, video, keys) {
      return episodeRatings(video.id + '|' + (keys.tmdb || ''), seriesId, video.id, video.season, video.episode, keys).then(function (badges) { return badges || []; });
    },
    /** TMDB's detail answer of a title (see Detail.credits), or null without a TMDB key or an id TMDB knows. */
    credits: function (id, type, keys) {
      return keys.tmdb && (isImdb(id) || /^tmdb:\d+/.test(id || '')) ? credits(id + '|' + type + '|' + keys.tmdb, id, type, keys.tmdb) : NONE;
    },
    /** The IMDb id of a TMDB title (a "More like this" poster), or null. */
    imdbOf: function (tmdb, type, keys) { return keys.tmdb ? imdbOfTmdb(tmdb, type, keys.tmdb) : NONE; },
    segments: segments,
    submit: submit,
  };
})();
