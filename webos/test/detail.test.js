// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { genreIcon, initials, credits, GENRE_ICONS } = require('../src/detail.js');

test('genre names as addons write them get the icon of the Windows app', () => {
  assert.strictEqual(genreIcon('Sci-Fi'), 'scifi');
  assert.strictEqual(genreIcon('Science Fiction'), 'scifi');
  assert.strictEqual(genreIcon('Action & Adventure'), 'action');
  assert.strictEqual(genreIcon('War & Politics'), 'war');
  assert.strictEqual(genreIcon('Drama'), 'drama');
  assert.strictEqual(genreIcon('Romantic Comedy'), 'comedy');
  assert.strictEqual(genreIcon('Anime'), 'animation');
  assert.strictEqual(genreIcon('Reality-TV'), 'tv');
  assert.strictEqual(genreIcon('Biography'), 'other');
  assert.strictEqual(genreIcon(''), 'other');
  Object.keys(GENRE_ICONS).forEach((k) => assert.ok(/^<(path|circle|rect|line|polygon|polyline)/.test(GENRE_ICONS[k]), k));
});

test('initials of a person without a photo', () => {
  assert.strictEqual(initials('Ava Stone'), 'AS');
  assert.strictEqual(initials('Zendaya'), 'Z');
  assert.strictEqual(initials('  jean claude van damme '), 'JD');
  assert.strictEqual(initials(''), '');
});

test('TMDB detail: a film keeps its cast order, names directors once and its writers, genres and similar titles', () => {
  const c = credits({
    genres: [{ id: 18, name: 'Drama' }],
    credits: {
      cast: [{ name: 'A', character: 'Hero', profile_path: '/a.jpg', order: 0 }, { name: 'B', character: '', order: 1 }],
      crew: [{ name: 'D', job: 'Director', profile_path: '/d.jpg' }, { name: 'D', job: 'Director' }, { name: 'W', job: 'Screenplay', department: 'Writing' }, { name: 'X', job: 'Editor', department: 'Editing' }],
    },
    recommendations: { results: [{ id: 7, title: 'Seven', poster_path: '/s.jpg' }, { id: 8 }] },
  }, false);
  assert.deepStrictEqual(c.cast, [{ name: 'A', role: 'Hero', photo: 'https://image.tmdb.org/t/p/w185/a.jpg' }, { name: 'B', role: '', photo: '' }]);
  assert.deepStrictEqual(c.directors, [{ name: 'D', role: 'Director', photo: 'https://image.tmdb.org/t/p/w185/d.jpg' }]);
  assert.deepStrictEqual(c.writers, [{ name: 'W', role: 'Screenplay', photo: '' }]);
  assert.deepStrictEqual(c.genres, ['Drama']);
  assert.deepStrictEqual(c.similar, [{ tmdb: 7, type: 'movie', name: 'Seven', poster: 'https://image.tmdb.org/t/p/w342/s.jpg' }]);
});

test('TMDB detail: a series sorts by episodes, takes the role from roles and names its creators', () => {
  const c = credits({
    created_by: [{ name: 'C', profile_path: '/c.jpg' }],
    aggregate_credits: { cast: [{ name: 'Guest', roles: [{ character: 'Cop' }], total_episode_count: 1, order: 0 }, { name: 'Lead', roles: [{ character: 'Boss' }], total_episode_count: 40, order: 5 }] },
    credits: { cast: [{ name: 'Only this season' }], crew: [{ name: 'D', job: 'Director' }] },
    similar: { results: [{ id: 9, name: 'Nine' }] },
  }, true);
  assert.deepStrictEqual(c.cast.map((p) => p.name + ':' + p.role), ['Lead:Boss', 'Guest:Cop']);
  assert.deepStrictEqual(c.directors, [{ name: 'C', role: 'Creator', photo: 'https://image.tmdb.org/t/p/w185/c.jpg' }]);
  assert.deepStrictEqual(c.writers, []);
  assert.deepStrictEqual(c.similar, [{ tmdb: 9, type: 'series', name: 'Nine', poster: '' }]);
  assert.deepStrictEqual(credits(null, true), { genres: [], directors: [], writers: [], cast: [], similar: [] });
});
