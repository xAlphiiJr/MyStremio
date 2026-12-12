// Pure helpers of the title page, shared by the app and the unit tests: the genre icons of the Windows app
// (Data Enrichment's genre pills) and the cast and crew of a title as TMDB lists them.
(function (root) {
  'use strict';

  // Line icons per genre, the same drawings as data-enrichment.plugin.js (24 x 24, stroke in the text colour).
  var GENRE_ICONS = {
    action: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    adventure: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    animation: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    comedy: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    crime: '<path d="M7.864 4.243A7.5 7.5 0 0 1 19.5 10.5c0 2.92-.556 5.709-1.568 8.268"/><path d="M5.742 6.364A7.465 7.465 0 0 0 4.5 10.5a7.464 7.464 0 0 1-1.15 3.993"/><path d="M6.581 17.916A11.209 11.209 0 0 0 8.25 10.5a3.75 3.75 0 1 1 7.5 0c0 .527-.021 1.049-.064 1.565"/><path d="M12 10.5a14.94 14.94 0 0 1-3.6 9.75"/><path d="M15.033 15.654a18.666 18.666 0 0 1-2.485 5.33"/>',
    documentary: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    drama: '<path d="M10 11h.01"/><path d="M14 6h.01"/><path d="M18 6h.01"/><path d="M6.5 13.1h.01"/><path d="M22 5c0 9-4 12-6 12s-6-3-6-12c0-2 2-3 6-3s6 1 6 3"/><path d="M17.4 9.9c-.8.8-2 .8-2.8 0"/><path d="M10.1 7.1C9 7.2 7.7 7.7 6 8.6c-3.5 2-4.7 3.9-3.7 5.6 4.5 7.8 9.5 8.4 11.2 7.4.9-.5 1.9-2.1 1.9-4.7"/><path d="M9.1 16.5c.3-1.1 1.4-1.7 2.4-1.4"/>',
    family: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    fantasy: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
    history: '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
    horror: '<path d="M12 2c-4.2 0-7.5 2.8-7.5 6.5 0 2.4 1.2 4.2 2.6 5.4V16c0 .6.4 1 1 1h1.2l.6 3h3.2l.6-3H15c.6 0 1-.4 1-1v-2.1c1.4-1.2 2.6-3 2.6-5.4C18.5 4.8 15.2 2 12 2z"/><circle cx="9" cy="9.5" r="1.4"/><circle cx="15" cy="9.5" r="1.4"/><path d="M11.2 12.2h1.6l-.8 1.4z" fill="currentColor" stroke="none"/><path d="M9.5 16.5h5M10.2 19.5h.01M13.8 19.5h.01"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    mystery: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    romance: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    scifi: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
    tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    thriller: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    war: '<circle cx="5" cy="20" r="1.65" fill="currentColor" stroke="none"/><path d="M6.3 18.7 9 15.5"/><path d="M7.5 13.2 11.5 16.6"/><path d="M10 14.6 19 3.5"/><circle cx="19" cy="20" r="1.65" fill="currentColor" stroke="none"/><path d="M17.7 18.7 15 15.5"/><path d="M12.5 16.6 16.5 13.2"/><path d="M14 14.6 5 3.5"/>',
    western: '<path d="M12 3l2.2 4.5 5 .7-3.6 3.5.9 5L12 14.8 7.5 16.7l.9-5L4.8 8.2l5-.7L12 3z"/><circle cx="12" cy="11" r="2"/>',
    talk: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect width="4" height="10" x="10" y="2" rx="2"/>',
    // A tag: genres the list does not know.
    other: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  };
  // Exact names first, then words inside a name, in the order of the desktop (horror before thriller ...).
  var GENRE_NAMES = { 'science fiction': 'scifi', 'sci fi': 'scifi', 'tv movie': 'tv', 'action and adventure': 'action', 'sci fi and fantasy': 'scifi',
    'war and politics': 'war', kids: 'family', news: 'documentary', reality: 'tv', soap: 'drama' };
  var GENRE_WORDS = [['horror', 'horror'], ['thriller', 'thriller'], ['comedy', 'comedy'], ['romance', 'romance'], ['love', 'romance'], ['western', 'western'],
    ['war', 'war'], ['politic', 'war'], ['sci', 'scifi'], ['fantasy', 'scifi'], ['action', 'action'], ['adventure', 'adventure'], ['animat', 'animation'],
    ['anime', 'animation'], ['crime', 'crime'], ['document', 'documentary'], ['news', 'documentary'], ['drama', 'drama'], ['soap', 'drama'], ['family', 'family'],
    ['kids', 'family'], ['histor', 'history'], ['music', 'music'], ['myster', 'mystery'], ['talk', 'talk'], ['tv', 'tv'], ['reality', 'tv']];

  /** The icon of a genre name as addons write it ("Sci-Fi", "Action & Adventure"): a key of GENRE_ICONS. */
  function genreIcon(name) {
    var n = String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (GENRE_ICONS[n] && n !== 'other') return n;
    if (GENRE_NAMES[n]) return GENRE_NAMES[n];
    for (var i = 0; i < GENRE_WORDS.length; i++) if (n.indexOf(GENRE_WORDS[i][0]) >= 0) return GENRE_WORDS[i][1];
    return 'other';
  }

  /** "Ava Stone" -> "AS": what a person's circle shows without a photo. */
  function initials(name) {
    var words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    return (words[0].charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
  }

  /**
   * The people, genres and similar titles of a title page from TMDB's detail answer
   * (append_to_response=credits,aggregate_credits,recommendations,similar), as Windows' Data Enrichment shows them:
   * { genres: [name], directors: [{ name, role, photo }], writers: [...], cast: [...], similar: [{ tmdb, type, name, poster }] }.
   * A series sorts its cast by the episodes a person is in and names its creators where a film names its directors.
   */
  function credits(json, series) {
    var d = json || {}, img = function (size, path) { return path ? 'https://image.tmdb.org/t/p/' + size + path : ''; };
    var photo = function (p) { return img('w185', p.profile_path); };
    var source = series && d.aggregate_credits && (d.aggregate_credits.cast || []).length ? d.aggregate_credits : d.credits || d;
    var cast = ((source && source.cast) || []).filter(function (p) { return p && p.name; }).map(function (p) {
      var roles = (p.roles || []).map(function (r) { return r.character; }).filter(Boolean);
      return { name: p.name, role: p.character || roles[0] || '', photo: photo(p), episodes: p.total_episode_count || 0, order: p.order || 0 };
    });
    if (series) cast.sort(function (a, b) { return b.episodes - a.episodes || a.order - b.order; });
    var crew = ((d.credits || d).crew || []).filter(Boolean), seen = {};
    var once = function (p) { return p && p.name && !seen[p.name] && (seen[p.name] = true); };
    var directors = series ? (d.created_by || []).filter(once).map(function (p) { return { name: p.name, role: msT('Creator'), photo: photo(p) }; })
      : crew.filter(function (p) { return p.job === 'Director' && once(p); }).map(function (p) { return { name: p.name, role: msT('Director'), photo: photo(p) }; });
    var writers = series ? [] : crew.filter(function (p) { return p.department === 'Writing' && once(p); }).map(function (p) { return { name: p.name, role: p.job || msT('Writer'), photo: photo(p) }; });
    var related = ((d.recommendations || {}).results || []).length ? d.recommendations.results : (d.similar || {}).results || [];
    return {
      genres: (d.genres || []).map(function (g) { return g && g.name; }).filter(Boolean),
      directors: directors,
      writers: writers,
      cast: cast.map(function (p) { return { name: p.name, role: p.role, photo: p.photo }; }),
      similar: related.filter(function (t) { return t && t.id && (t.title || t.name); }).slice(0, 15).map(function (t) {
        return { tmdb: t.id, type: series ? 'series' : 'movie', name: t.title || t.name, poster: img('w342', t.poster_path) };
      }),
    };
  }

  var api = { GENRE_ICONS: GENRE_ICONS, genreIcon: genreIcon, initials: initials, credits: credits };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Detail = api;
})(typeof self !== 'undefined' ? self : this);
