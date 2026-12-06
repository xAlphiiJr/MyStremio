// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/logic.js');
const { resolution, streamKind, pickStream, isPerfect, explain, formatTime, lang, langName, parseRoute } = L;

test('resolution is read from the texts addons write', () => {
  assert.strictEqual(resolution({ name: 'Torrentio\n4k HDR' }), 2160);
  assert.strictEqual(resolution({ name: 'X', description: 'Movie.2019.1080p.BluRay.x264' }), 1080);
  assert.strictEqual(resolution({ name: 'X', behaviorHints: { filename: 'show.s01e02.720p.mkv' } }), 720);
  assert.strictEqual(resolution({ name: 'X 8K' }), 4320);
  assert.strictEqual(resolution({ name: 'Plain stream' }), 0);
});

test('quick play: chosen resolution and quality, then the next better; lower, unlabelled and unplayable never', () => {
  const s = (name, extra) => Object.assign({ name, url: 'http://x/' + name }, extra);
  const list = [s('a 2160p WEB-DL'), s('b 720p BluRay'), s('c 1080p WEBRip'), s('d 1080p BluRay'), s('e 1080p Remux CAM'), s('f'),
    { name: 'torrent 1080p Remux', infoHash: 'x' }, { name: 'ext 1080p', externalUrl: 'http://y' }, { name: 'trailer 1080p', ytId: 'q' }];
  const pick = (res, qual, langs, server) => { const p = pickStream(list, langs || [], res, qual, !!server); return p && p.stream.name; };
  assert.strictEqual(pick(['1080p'], []), 'c 1080p WEBRip'); // first 1080p that is not a CAM
  assert.strictEqual(pick(['1080p'], ['bluray']), 'd 1080p BluRay');
  assert.strictEqual(pick(['1080p'], ['remux', 'bluray']), 'e 1080p Remux CAM'); // the better chosen quality first
  assert.strictEqual(pick(['1080p'], ['remux'], [], true), 'torrent 1080p Remux'); // with a streaming server the torrent counts, and it is no CAM
  assert.strictEqual(pick(['1080p', '2160p'], []), 'a 2160p WEB-DL');
  assert.strictEqual(pick(['1440p'], []), 'a 2160p WEB-DL'); // next better
  assert.strictEqual(pick(['4320p'], []), null); // nothing as good as asked
  assert.strictEqual(pick(['1080p'], ['hdtv']), 'c 1080p WEBRip'); // next better quality
  assert.strictEqual(pick([], []), 'a 2160p WEB-DL'); // nothing chosen: the highest
  assert.strictEqual(pickStream([s('f')], [], ['1080p'], [], false), null);
  assert.strictEqual(pickStream([{ name: 't 1080p', infoHash: 'x' }], [], ['1080p'], [], true).stream.name, 't 1080p');
  assert.strictEqual(streamKind({ infoHash: 'x' }, false), 'server');
  assert.strictEqual(streamKind({ externalUrl: 'http://y' }, true), 'external');
  // Audio language: a release that names none counts as English.
  const langs = [s('x 1080p'), s('y 1080p German DL'), s('z 1080p FRENCH')];
  assert.strictEqual(pickStream(langs, ['ger', 'eng'], ['1080p'], [], false).stream.name, 'y 1080p German DL');
  assert.strictEqual(pickStream(langs, ['eng'], ['1080p'], [], false).stream.name, 'x 1080p');
  assert.strictEqual(pickStream(langs, ['ita'], ['1080p'], [], false), null);
  const second = pickStream(langs, ['ita', 'fre'], ['720p'], ['remux'], false);
  assert.strictEqual(second, null); // no quality named at all
  const stepped = pickStream(langs, ['ita', 'fre'], ['720p'], [], false);
  assert.deepStrictEqual(explain(stepped, ['ita', 'fre'], ['720p'], []), ['No Italian audio, using French', 'No 720p, playing 1080p']);
  assert.strictEqual(isPerfect(stepped, ['720p'], []), false);
  assert.strictEqual(isPerfect(pickStream(list, [], ['1080p'], ['bluray'], false), ['1080p'], ['bluray']), true);
  assert.strictEqual(isPerfect(pickStream(list, [], ['1080p', '2160p'], [], false), ['1080p', '2160p'], []), true);
  assert.strictEqual(isPerfect(pickStream(list, [], [], [], false), [], []), false); // "the highest" can always be topped
});

test('time, languages, routes', () => {
  assert.strictEqual(formatTime(3723000), '1:02:03');
  assert.strictEqual(formatTime(59000), '0:59');
  assert.strictEqual(lang('de'), 'ger');
  assert.strictEqual(lang('deu'), 'ger');
  assert.strictEqual(lang('en-US'), 'eng');
  assert.strictEqual(langName('fra'), 'French');
  assert.strictEqual(langName('xyz'), 'xyz');
  assert.deepStrictEqual(parseRoute('#/detail/series/tt1/tt1%3A1%3A2'), { name: 'detail', seg: ['series', 'tt1', 'tt1:1:2'], query: '' });
  assert.deepStrictEqual(parseRoute('#/search?search=a%20b'), { name: 'search', seg: [], query: 'search=a%20b' });
  assert.deepStrictEqual(parseRoute(''), { name: 'home', seg: [], query: '' });
});

test('skip segments: IntroDB before TheIntroDB before AniSkip per type, and the one under the playhead', () => {
  const { skipSegments, segmentAt } = L;
  const tidb = { intro: [{ start_ms: null, end_ms: 62000 }], recap: [], credits: [{ start_ms: 2400000, end_ms: null }], tmdb_id: 1 };
  const introdb = { intro: { start_sec: 5, end_sec: 65.5 }, recap: null, outro: { start_ms: 1000, end_ms: null } };
  const aniskip = { found: true, results: [{ interval: { startTime: 10, endTime: 100 }, skipType: 'op' }, { interval: { start_time: 1300, end_time: 1390 }, skip_type: 'ed' },
    { interval: { startTime: 0, endTime: 30.5 }, skipType: 'recap' }, { interval: { startTime: 9, endTime: 3 }, skipType: 'mixed-op' }] };
  assert.deepStrictEqual(skipSegments(null, tidb, null), [{ type: 'intro', start: 0, end: 62000 }, { type: 'credits', start: 2400000, end: null }]);
  assert.deepStrictEqual(skipSegments(introdb, tidb, aniskip), [
    { type: 'intro', start: 5000, end: 65500 }, { type: 'recap', start: 0, end: 30500 }, { type: 'credits', start: 1000, end: null },
  ]);
  assert.deepStrictEqual(skipSegments(null, { intro: [] }, aniskip), [
    { type: 'intro', start: 10000, end: 100000 }, { type: 'recap', start: 0, end: 30500 }, { type: 'credits', start: 1300000, end: 1390000 },
  ]);
  assert.deepStrictEqual(skipSegments(null, null, { found: false, results: [] }), []);
  const segs = skipSegments(null, tidb, null);
  assert.strictEqual(segmentAt(segs, 30000, 2500000).type, 'intro');
  assert.strictEqual(segmentAt(segs, 61500, 2500000), null);
  assert.strictEqual(segmentAt(segs, 2450000, 2500000).type, 'credits');
  assert.strictEqual(segmentAt(segs, 2499500, 2500000), null);
  assert.strictEqual(segmentAt(segs, 100000, 2500000), null);
});

test('anime ids and the MyAnimeList pick', () => {
  const { animeIds, pickMal } = L;
  assert.deepStrictEqual(animeIds('kitsu:7442', 'kitsu:7442:3'), { kitsu: 7442, mal: null, episode: 3 });
  assert.deepStrictEqual(animeIds('mal:21', 'mal:21:1050'), { kitsu: null, mal: 21, episode: 1050 });
  assert.deepStrictEqual(animeIds('tt0388629', 'tt0388629:1:3'), { kitsu: null, mal: null, episode: 3 });
  assert.strictEqual(animeIds('tt0388629', 'tt0388629:2:3').episode, null);
  assert.strictEqual(animeIds('kitsu:99', 'kitsu:99').episode, 1);
  const entries = [{ mal_id: 1735, title: 'Naruto: Shippuuden', year: 2007 }, { mal_id: 20, title: 'Naruto', titles: [{ title: 'NARUTO' }], aired: { prop: { from: { year: 2002 } } } }, { mal_id: 0, title: 'Naruto' }];
  assert.strictEqual(pickMal(entries, 'Naruto', 2002), 20);
  assert.strictEqual(pickMal(entries, 'naruto', null), 20);
  assert.strictEqual(pickMal(entries, 'Something else', 2007), 1735);
  assert.strictEqual(pickMal(entries, 'Something else', null), 1735);
  assert.strictEqual(pickMal([], 'x', 1), null);
});

test('submitting a skip time: what each service gets', () => {
  const { submitBodies } = L;
  const base = { imdb: 'tt1', tmdb: 9, season: 1, episode: 2, duration: 1440000 };
  assert.deepStrictEqual(submitBodies(Object.assign({ segment: 'intro', start: null, end: 90000 }, base)), {
    theintrodb: { type: 'tv', segment: 'intro', video_duration_ms: 1440000, tmdb_id: 9, imdb_id: 'tt1', season: 1, episode: 2, end_ms: 90000 },
    introdb: { segment_type: 'intro', imdb_id: 'tt1', season: 1, episode: 2, start_sec: 0, end_sec: 90, tmdb_id: 9 },
  });
  assert.deepStrictEqual(submitBodies(Object.assign({ segment: 'credits', start: 1380500, end: null }, base, { tmdb: null })), {
    theintrodb: null, introdb: { segment_type: 'outro', imdb_id: 'tt1', season: 1, episode: 2, start_sec: 1380.5, end_sec: 1440 },
  });
  const film = submitBodies({ segment: 'preview', start: 1000, end: 2000, imdb: 'tt2', tmdb: 4, duration: 5000 });
  assert.deepStrictEqual(film, { theintrodb: { type: 'movie', segment: 'preview', video_duration_ms: 5000, tmdb_id: 4, imdb_id: 'tt2', start_ms: 1000, end_ms: 2000 }, introdb: null });
  // A title known by its TMDB id only: TheIntroDB takes it, IntroDB needs the IMDb id.
  assert.deepStrictEqual(submitBodies({ segment: 'intro', start: null, end: 90000, imdb: null, tmdb: 9, season: 1, episode: 2, duration: 1440000 }), {
    theintrodb: { type: 'tv', segment: 'intro', video_duration_ms: 1440000, tmdb_id: 9, season: 1, episode: 2, end_ms: 90000 }, introdb: null,
  });
  assert.ok(submitBodies(Object.assign({ segment: 'intro', start: 5000, end: null }, base)).error);
  assert.ok(submitBodies(Object.assign({ segment: 'credits', start: null, end: 5000 }, base)).error);
  assert.ok(submitBodies(Object.assign({ segment: 'intro', start: 5000, end: 4000 }, base)).error);
});

test('rating badges', () => {
  const { ratingBadges } = L;
  assert.deepStrictEqual(ratingBadges({ ratings: [{ source: 'tomatoes', value: 91, score: 91 }, { source: 'imdb', value: 8.25, score: 83 }, { source: 'tmdb', value: 7.9, score: null },
    { source: 'metacritic', value: 0, score: null }, { source: 'IMDB', value: 1 }, { source: 'unknown', value: 5 }] }), [
    { key: 'imdb', label: 'IMDb', value: '8.3' }, { key: 'tomatoes', label: 'RT', value: '91%' }, { key: 'tmdb', label: 'TMDb', value: '79%' },
  ]);
  assert.deepStrictEqual(ratingBadges(null), []);
});

test('IMDb scores: catalog placeholders are no score', () => {
  const { imdbScore, imdbAddonScore } = L;
  assert.strictEqual(imdbScore('7.4'), '7.4');
  assert.strictEqual(imdbScore('8'), '8.0');
  assert.strictEqual(imdbScore('N/A'), null);
  assert.strictEqual(imdbScore(''), null);
  assert.strictEqual(imdbScore(undefined), null);
  assert.strictEqual(imdbScore('0'), null);
  // The IMDb Ratings addon answers with a stream whose text carries the score.
  assert.strictEqual(imdbAddonScore({ streams: [{ name: 'IMDb Rating', description: '────\n⭐ IMDb: 9.1/10\n (88,340 votes)' }] }), '9.1');
  assert.strictEqual(imdbAddonScore({ streams: [{ description: '⭐ TMDb : 8.7/10' }] }), null);
  assert.strictEqual(imdbAddonScore({ streams: [] }), null);
  assert.strictEqual(imdbAddonScore(null), null);
});

test('who a video is: IMDb and TMDB ids from the title id, the video id or the meta', () => {
  const { mediaIds } = L;
  assert.deepStrictEqual(mediaIds('tt0903747', 'tt0903747:1:2'), { imdb: 'tt0903747', tmdb: null, season: 1, episode: 2 });
  assert.deepStrictEqual(mediaIds('tt0111161', 'tt0111161'), { imdb: 'tt0111161', tmdb: null, season: 0, episode: 0 });
  assert.deepStrictEqual(mediaIds('tmdb:1399', 'tt0944947:1:2'), { imdb: 'tt0944947', tmdb: 1399, season: 1, episode: 2 });
  assert.deepStrictEqual(mediaIds('tmdb:1399', 'tmdb:1399:3:4'), { imdb: null, tmdb: 1399, season: 3, episode: 4 });
  assert.deepStrictEqual(mediaIds('tmdb:1399', 'tmdb:1399:3:4', { id: 'tmdb:1399', links: [{ category: 'Cast', url: 'x tt0000001' }, { category: 'imdb', name: '9.2', url: 'https://imdb.com/title/tt0944947' }] }),
    { imdb: 'tt0944947', tmdb: 1399, season: 3, episode: 4 });
  assert.deepStrictEqual(mediaIds('kitsu:7442', 'kitsu:7442:3'), { imdb: null, tmdb: null, season: 0, episode: 0 });
  assert.deepStrictEqual(mediaIds('custom:abc', undefined), { imdb: null, tmdb: null, season: 0, episode: 0 });
});

test('content prefs: read, order with unplaced items, move, hide', () => {
  const { contentPrefs, catalogKey, arrange, moveContent, toggleContent } = L;
  const empty = { board: { order: [], hidden: [] }, discover: { order: [], hidden: [] }, search: { order: [], hidden: [] }, streams: { order: [], hidden: [] } };
  assert.deepStrictEqual(contentPrefs(null), empty);
  assert.deepStrictEqual(contentPrefs('{not json'), empty);
  assert.deepStrictEqual(contentPrefs('[1]'), empty);
  const raw = '{"board":{"order":["b","a"],"hidden":["c"]},"discover":{"order":[],"hidden":[]},"search":{"order":[],"hidden":[]},"streams":{"order":[],"hidden":[]}}';
  const prefs = contentPrefs(raw);
  assert.strictEqual(JSON.stringify(prefs), raw); // the desktop reads the same bytes
  assert.deepStrictEqual(contentPrefs('{"board":{"order":["a",1,null],"hidden":"x"},"extra":1}').board, { order: ['a'], hidden: [] });
  assert.strictEqual(catalogKey('https://a/manifest.json', 'movie', 'top'), 'https://a/manifest.json|movie|top');
  // Saved keys first (also one that is no longer there), the rest as the addons list them; hidden ones stay in.
  const rows = arrange(['a', 'c', 'd', 'b'], (x) => x, prefs.board);
  assert.deepStrictEqual(rows.map((r) => r.key + (r.hidden ? '-' : '') + r.index), ['b3', 'a0', 'c-1', 'd2']);
  assert.strictEqual(rows[0].item, 'b');
  const moved = moveContent(prefs, 'board', ['b', 'a', 'c', 'd'], 'd', -1);
  assert.deepStrictEqual(moved.board, { order: ['b', 'a', 'd', 'c'], hidden: ['c'] });
  assert.deepStrictEqual(prefs.board.order, ['b', 'a']); // the old object is left alone
  assert.strictEqual(moved.streams, prefs.streams);
  assert.strictEqual(moveContent(prefs, 'board', ['b', 'a'], 'b', -1), prefs); // already first
  assert.strictEqual(moveContent(prefs, 'board', ['b', 'a'], 'a', 1), prefs);
  assert.strictEqual(moveContent(prefs, 'board', ['b', 'a'], 'zz', 1), prefs);
  const hid = toggleContent(prefs, 'streams', 'https://t/manifest.json');
  assert.deepStrictEqual(hid.streams, { order: [], hidden: ['https://t/manifest.json'] });
  assert.deepStrictEqual(toggleContent(hid, 'streams', 'https://t/manifest.json').streams.hidden, []);
  assert.deepStrictEqual(prefs.streams.hidden, []);
});

test('content: which catalogs a page shows, the first Discover catalog, import of the old board rows', () => {
  const { showsOn, firstDiscoverRequest, migrateBoardRows, contentPrefs, toggleContent } = L;
  const plain = { type: 'movie', id: 'top', extra: [{ name: 'genre', options: ['Action'] }, { name: 'search' }, { name: 'skip' }] };
  const genreOnly = { type: 'movie', id: 'year', extra: [{ name: 'genre', isRequired: true, options: ['2024', '2023'] }] };
  const searchOnly = { type: 'series', id: 'find', extraRequired: ['search'], extraSupported: ['search'] };
  const calendar = { type: 'series', id: 'cal', extra: [{ name: 'calendarVideosIds', optionsLimit: 100 }] };
  const noOptions = { type: 'tv', id: 'x', extra: [{ name: 'genre', isRequired: true }] };
  const on = (c) => ['board', 'discover', 'search', 'streams'].filter((tab) => showsOn(tab, c)).join();
  assert.strictEqual(on(plain), 'board,discover,search');
  assert.strictEqual(on(genreOnly), 'discover');
  assert.strictEqual(on(searchOnly), 'search');
  assert.strictEqual(on(calendar), 'discover');
  assert.strictEqual(on(noOptions), '');
  assert.strictEqual(on({ type: 'movie', id: 'bare' }), 'board,discover');

  const addons = [{ transportUrl: 'https://a/manifest.json', manifest: { catalogs: [searchOnly, plain, genreOnly] } }, { transportUrl: 'https://b/manifest.json', manifest: {} }];
  const none = contentPrefs(null);
  assert.deepStrictEqual(firstDiscoverRequest(addons, none), { base: 'https://a/manifest.json', path: { resource: 'catalog', type: 'movie', id: 'top', extra: [] } });
  const hidden = toggleContent(none, 'discover', 'https://a/manifest.json|movie|top');
  const second = { base: 'https://a/manifest.json', path: { resource: 'catalog', type: 'movie', id: 'year', extra: [['genre', '2024']] } };
  assert.deepStrictEqual(firstDiscoverRequest(addons, hidden), second);
  assert.deepStrictEqual(firstDiscoverRequest(addons, hidden.discover), second); // the tab's part alone works too
  assert.strictEqual(firstDiscoverRequest(addons, toggleContent(hidden, 'discover', 'https://a/manifest.json|movie|year')), null);
  assert.strictEqual(firstDiscoverRequest([], none), null);

  const rows = [{ oldKey: 'cine/movie/top', key: 'https://c|movie|top' }, { oldKey: 'cine/series/top', key: 'https://c|series|top' }, { oldKey: 'x/movie/y', key: 'https://x|movie|y' }];
  const migrated = migrateBoardRows(none, rows, ['x/movie/y', 'gone/movie/z'], ['cine/series/top', 'cine/movie/top']);
  assert.deepStrictEqual(migrated.board, { order: ['https://c|series|top', 'https://c|movie|top'], hidden: ['https://x|movie|y'] });
  assert.deepStrictEqual(none.board, { order: [], hidden: [] });
  // What Settings > Content already holds stays: hides are added once, a saved order is kept.
  const again = migrateBoardRows(Object.assign({}, migrated, { board: { order: ['https://x|movie|y'], hidden: ['https://x|movie|y'] } }), rows, ['x/movie/y', 'cine/movie/top'], ['cine/movie/top']);
  assert.deepStrictEqual(again.board, { order: ['https://x|movie|y'], hidden: ['https://x|movie|y', 'https://c|movie|top'] });
});

test('stream groups: the saved state wins, else open when alone or holding the last used stream', () => {
  const { groupOpen } = L;
  assert.strictEqual(groupOpen({ Torrentio: false }, 'Torrentio', 1, true), false);
  assert.strictEqual(groupOpen({ Torrentio: true }, 'Torrentio', 3, false), true);
  assert.strictEqual(groupOpen({ Torrentio: true }, 'Comet', 3, false), false);
  assert.strictEqual(groupOpen({}, 'Comet', 3, true), true);
  assert.strictEqual(groupOpen(null, 'Comet', 1, false), true);
  assert.strictEqual(groupOpen({ Comet: 'yes' }, 'Comet', 2, false), false); // garbage in storage
  assert.strictEqual(groupOpen({}, 'constructor', 2, false), false);
});

test('audio track: remembered track, remembered language, settings, favourites; never one the TV cannot decode while another plays', () => {
  const { pickAudioTrack, streamStatePatch } = L;
  const tracks = [{ id: '1', lang: 'eng', codec: 'DTS-HD MA' }, { id: '2', lang: 'de', codec: 'eac3' }, { id: '3', lang: 'ger', codec: 'truehd' }, { id: '4', lang: 'fra' }, { id: '5', lang: 'en', codec: 'ac3' }];
  const id = (t) => t && t.id;
  assert.strictEqual(id(pickAudioTrack(tracks, { audioTrack: { id: '3', language: 'deu' } }, 'eng', [], [])), '3'); // the saved track wins
  assert.strictEqual(id(pickAudioTrack(tracks, { audioTrack: { id: '4', language: 'ger' } }, 'eng', [], [])), '2'); // other file: id 4 is French here
  assert.strictEqual(id(pickAudioTrack(tracks, { audioTrack: { id: '4' } }, 'eng', [], [])), '4'); // no language saved: the id is all there is
  assert.strictEqual(id(pickAudioTrack(tracks, { audioTrack: { id: '9', language: 'ita' } }, 'fre', ['ger'], [])), '4');
  assert.strictEqual(id(pickAudioTrack(tracks, null, 'ita', ['spa', 'de', 'eng'], [])), '2'); // favourites in their order
  assert.strictEqual(pickAudioTrack(tracks, {}, null, [], []), null);
  assert.strictEqual(pickAudioTrack(tracks, null, 'ita', [], []), null);
  assert.strictEqual(pickAudioTrack([], null, 'eng', [], ['dts']), null);
  // A TV without DTS and TrueHD.
  const no = ['dts', 'truehd'];
  assert.strictEqual(id(pickAudioTrack(tracks, { audioTrack: { id: '3', language: 'ger' } }, 'eng', [], no)), '2'); // saved TrueHD track: the DD+ one in that language
  assert.strictEqual(id(pickAudioTrack(tracks, null, 'eng', [], no)), '5');
  assert.strictEqual(id(pickAudioTrack(tracks, null, 'ita', [], no)), '2'); // no language fits: still a track with sound
  assert.strictEqual(id(pickAudioTrack(tracks.slice(0, 1).concat(tracks[2]), null, 'ger', [], no)), '3'); // nothing else is left
  assert.strictEqual(pickAudioTrack(tracks.slice(0, 1), null, 'ger', [], no), null);
  assert.deepStrictEqual(streamStatePatch('audio', { id: '2', lang: 'de' }), { audioTrack: { id: '2', language: 'ger' } });
  assert.deepStrictEqual(streamStatePatch('audio', { id: '7' }), { audioTrack: { id: '7' } });
});

test('subtitles: off is remembered, then the remembered track and language, the settings, the favourites', () => {
  const { pickSubtitleTrack, streamStatePatch } = L;
  const inFile = [{ id: 'e1', lang: 'eng' }, { id: 'e2', lang: 'ger' }], addon = [{ id: 'a1', lang: 'deu' }, { id: 'a2', lang: 'spa' }, { id: 'a3', lang: 'en' }];
  const pick = (st, wanted, fav) => { const p = pickSubtitleTrack(inFile, addon, st, wanted, fav || []); return p && (p.off ? 'off' : (p.embedded ? 'file:' : 'addon:') + p.track.id); };
  assert.strictEqual(pick({ subtitlesEnabled: false, subtitleTrack: { id: 'e1', embedded: true, language: 'eng' } }, 'eng'), 'off');
  assert.strictEqual(pick({ subtitleTrack: { id: 'a2', embedded: false, language: 'spa' }, subtitlesEnabled: true }, 'eng'), 'addon:a2');
  assert.strictEqual(pick({ subtitleTrack: { id: 'e1', embedded: true, language: 'ger' } }, 'eng'), 'file:e2'); // id e1 is English in this file
  assert.strictEqual(pick({ subtitleTrack: { id: 'zz', embedded: false, language: 'ger' } }, 'eng'), 'addon:a1'); // an addon track was picked: addons first
  assert.strictEqual(pick({ subtitleTrack: { id: 'zz', embedded: false, language: 'ita' } }, 'en'), 'addon:a3');
  assert.strictEqual(pick(null, 'ger'), 'file:e2'); // the file's track beats the addon's
  assert.strictEqual(pick(null, 'spa'), 'addon:a2');
  assert.strictEqual(pick(null, 'ita', ['none', 'spa', 'eng']), 'addon:a2');
  assert.strictEqual(pick(null, 'ita'), null);
  assert.strictEqual(pick(null, null, ['eng']), null); // no subtitle language in Settings: favourites switch nothing on
  assert.strictEqual(pick({ subtitleTrack: { id: 'q', embedded: true, language: 'spa' } }, null, ['eng']), 'addon:a2');
  assert.strictEqual(pickSubtitleTrack(null, null, null, 'eng', null), null);
  assert.deepStrictEqual(streamStatePatch('embedded', { id: 'e2', lang: 'ger' }), { subtitleTrack: { id: 'e2', embedded: true, language: 'ger' }, subtitlesEnabled: true });
  assert.deepStrictEqual(streamStatePatch('extra', { id: 'a1', lang: 'deu' }), { subtitleTrack: { id: 'a1', embedded: false, language: 'ger' }, subtitlesEnabled: true });
  assert.deepStrictEqual(streamStatePatch('off'), { subtitlesEnabled: false });
  assert.deepStrictEqual(streamStatePatch('extra', null), { subtitlesEnabled: false });
});

test('stream labels and what the TV decodes', () => {
  const { streamTags, audioCaps, readyContent } = L;
  assert.deepStrictEqual(streamTags({ name: 'Addon\n4k DV | HDR10', description: 'Film.2160p.DV.HDR.DDP5.1.Atmos.mkv' }), ['4K', 'DV', 'Atmos', 'DD+']);
  assert.deepStrictEqual(streamTags({ name: 'X 1080p', title: 'Film HDR10+ TrueHD 7.1 Atmos / DD 5.1' }), ['1080p', 'HDR10+', 'Atmos', 'DD', 'TrueHD']);
  assert.deepStrictEqual(streamTags({ name: 'X', behaviorHints: { filename: 'Film.2019.HDR.DTS-HD.MA.5.1-GRP.mkv' } }).slice(-2), ['HDR', 'DTS']);
  assert.deepStrictEqual(streamTags({ name: 'X 720p E-AC-3 AAC2.0' }), ['720p', 'DD+', 'AAC']);
  assert.deepStrictEqual(streamTags({ name: 'X 480p AC3 EAC3' }), ['480p', 'DD+', 'DD']);
  assert.deepStrictEqual(streamTags({ name: 'X 1080p Dolby Digital Plus, Dolby Vision' }), ['1080p', 'DV', 'DD+']);
  assert.deepStrictEqual(streamTags({ name: 'Plain stream' }), []);
  assert.deepStrictEqual(audioCaps('HD_ARC_DTS_TRUEHD'), { undecodable: [] });
  assert.deepStrictEqual(audioCaps('hd_earc_truehd'), { undecodable: ['dts'] });
  assert.deepStrictEqual(audioCaps('HD_ARC'), { undecodable: ['dts', 'truehd'] });
  assert.deepStrictEqual(audioCaps(''), { undecodable: [] });
  assert.deepStrictEqual(audioCaps(undefined), { undecodable: [] });
  assert.deepStrictEqual(readyContent({ type: 'Ready', content: { id: 'tt1' } }), { id: 'tt1' });
  assert.strictEqual(readyContent({ type: 'Loading' }), null);
  assert.strictEqual(readyContent({ type: 'Err', content: 'x' }), null);
  assert.strictEqual(readyContent(null), null);
});

test('quick play on a TV: audio it decodes and Dolby Vision it shows win between equal streams', () => {
  const s = (name) => ({ name, url: 'http://x/' + encodeURIComponent(name) });
  const tv = { undecodable: ['dts', 'truehd'], chrome: 120 };
  const pick = (list, qual, t) => { const p = pickStream(list, [], ['2160p'], qual || [], false, t); return p && p.stream.name; };
  const audio = [s('a 2160p DTS-HD MA'), s('b 2160p TrueHD Atmos'), s('c 2160p DD+ Atmos'), s('d 2160p DTS / AC3')];
  assert.strictEqual(pick(audio), 'a 2160p DTS-HD MA'); // without the TV: as before
  assert.strictEqual(pick(audio, [], tv), 'c 2160p DD+ Atmos');
  assert.strictEqual(pick([audio[0], audio[3]], [], tv), 'd 2160p DTS / AC3'); // a second, playable track is named
  assert.strictEqual(pick(audio, [], { undecodable: [], chrome: 120 }), 'a 2160p DTS-HD MA');
  assert.strictEqual(pick([s('a 2160p DTS CAM'), s('b 2160p DTS')], [], tv), 'b 2160p DTS'); // only a tie-break: the CAM stays behind
  const lone = pickStream(audio.slice(0, 2), [], ['2160p'], [], false, tv);
  assert.strictEqual(lone.stream.name, 'a 2160p DTS-HD MA');
  assert.deepStrictEqual(explain(lone, [], ['2160p'], []), ['Only audio this TV cannot play']);
  assert.strictEqual(isPerfect(lone, ['2160p'], []), false); // a slower addon may have one with sound
  assert.strictEqual(isPerfect(pickStream(audio, [], ['2160p'], [], false, tv), ['2160p'], []), true);
  // Dolby Vision profile 7 behind every other release of the same rank.
  const dv = [s('a 2160p DV FEL Remux'), s('b 2160p DoVi P7'), s('c 2160p Remux BL+EL+RPU'), s('d 2160p DV HDR10'), s('e 2160p HDR')];
  assert.strictEqual(pick(dv, ['dv']), 'a 2160p DV FEL Remux');
  assert.strictEqual(pick(dv, ['dv'], tv), 'd 2160p DV HDR10');
  assert.strictEqual(pick(dv, [], tv), 'd 2160p DV HDR10');
  const p7 = pickStream(dv.slice(0, 2), [], ['2160p'], ['dv'], false, tv);
  assert.strictEqual(p7.stream.name, 'a 2160p DV FEL Remux');
  assert.deepStrictEqual(explain(p7, [], ['2160p'], ['dv']), ['Only Dolby Vision profile 7, may play as HDR or fail']);
  assert.strictEqual(pick([s('a 2160p P7 release group'), s('b 2160p')], [], tv), 'a 2160p P7 release group'); // "P7" without Dolby Vision says nothing
  // Before webOS 25 Dolby Vision in MKV is HDR10: it no longer answers a wish for Dolby Vision.
  const old = { undecodable: [], chrome: 108 };
  const mkv = Object.assign(s('m 2160p DV'), { behaviorHints: { filename: 'Film.2160p.DV.mkv' } }), mp4 = Object.assign(s('n 2160p DV'), { behaviorHints: { filename: 'Film.2160p.DV.mp4' } });
  assert.strictEqual(pick([mkv, mp4], ['dv'], old), 'n 2160p DV');
  assert.strictEqual(pick([mkv], ['dv'], old), null);
  assert.strictEqual(pick([mkv], ['dv'], tv), 'm 2160p DV');
  assert.strictEqual(pick([mkv], ['dv'], { undecodable: [], chrome: 0 }), 'm 2160p DV'); // unknown engine: nothing assumed
  const asHdr = pickStream([mkv], [], ['2160p'], ['dv', 'hdr'], false, old);
  assert.strictEqual(asHdr.qualityIndex, 1);
  assert.deepStrictEqual(explain(asHdr, [], ['2160p'], ['dv', 'hdr']), ['Dolby Vision in MKV plays as HDR on this TV']);
  assert.strictEqual(pickStream([Object.assign(s('u 2160p DV'), { url: 'http://x/film.mkv?t=1' })], [], ['2160p'], ['dv'], false, old), null);
});

test('Stream UI: Debrid Search addons merge into one group where the first stands; off, every addon keeps its own', () => {
  assert.ok(L.isDebridSearch('Intelligent Debrid Search') && L.isDebridSearch('Debrid Search') && L.isDebridSearch('Store | RD') && L.isDebridSearch('StoreTB'));
  assert.ok(!L.isDebridSearch('Torrentio') && !L.isDebridSearch('Debrid Search Pro') && !L.isDebridSearch('Storage'));
  const rows = [{ name: 'Torrentio', key: 't', list: ['a'] }, { name: 'Store | TB', key: 's', list: ['b', 'c'] }, { name: 'Comet', key: 'c', list: ['d'] }, { name: 'Debrid Search', key: 'd', list: ['e'] }];
  const merged = L.streamGroups(rows, true);
  assert.deepStrictEqual(merged.map((g) => g.name), ['Torrentio', 'Debrid Search', 'Comet']);
  assert.deepStrictEqual(merged[1].items.map((x) => x.stream + x.i + x.row.key), ['b0s', 'c1s', 'e0d']);
  assert.deepStrictEqual(L.streamGroups(rows, false).map((g) => g.name), ['Torrentio', 'Store | TB', 'Comet', 'Debrid Search']);
});

