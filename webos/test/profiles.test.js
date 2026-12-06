// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseUser, toProfiles, isAvailable, isUnlocked, isLocked, pinPush, prefsKeyFor, avatarUrl, LOCK_TIMEOUTS } = require('../src/profiles.js');

const admin = { _id: 'A', features: { profiles: 5 }, premiumPrefs: { userProfiles: {
  K: { name: 'Kids', hasPin: false, canManageAddons: false, avatar: 3 },
  A: { name: 'Alex', hasPin: true, gravatar: 'https://gravatar.example/x' },
  T: { name: 'Tom', avatar: 99 },
} } };

test('getUser answer of the admin: its own key is kept, the list comes admin first', () => {
  const stored = parseUser(admin, 'key-a', null);
  assert.deepStrictEqual({ masterId: stored.masterId, masterKey: stored.masterKey, max: stored.max }, { masterId: 'A', masterKey: 'key-a', max: 5 });
  assert.strictEqual(stored.profiles, admin.premiumPrefs.userProfiles); // cached in the format of the API, as on Windows
  assert.deepStrictEqual(toProfiles(stored, 'K'), [
    { id: 'A', name: 'Alex', hasPin: true, canManageAddons: true, avatarUrl: 'https://gravatar.example/x', isAdmin: true, selected: false },
    { id: 'K', name: 'Kids', hasPin: false, canManageAddons: false, avatarUrl: 'https://www.stremio.com/images/avatars/avatar-3.png', isAdmin: false, selected: true },
    { id: 'T', name: 'Tom', hasPin: false, canManageAddons: true, avatarUrl: '', isAdmin: false, selected: false },
  ]);
});

test('getUser answer of a member: admin id is parent_id, the admin key comes from what was kept', () => {
  const member = Object.assign({}, admin, { _id: 'K', parent_id: 'A' });
  assert.strictEqual(parseUser(member, 'key-k', { masterId: 'A', masterKey: 'key-a' }).masterKey, 'key-a');
  assert.strictEqual(parseUser(member, 'key-k', { masterId: 'A', masterKey: 'key-a' }).masterId, 'A');
  assert.strictEqual(parseUser(member, 'key-k', null), null); // no admin session on this TV
  assert.strictEqual(parseUser(member, 'key-k', { masterId: 'other', masterKey: 'key-o' }), null);
});

test('an account that never used profiles: one "Master Profile", not available', () => {
  const stored = parseUser({ _id: 'A' }, 'key-a', null);
  assert.deepStrictEqual({ max: stored.max, profiles: stored.profiles }, { max: 1, profiles: {} });
  const list = toProfiles(stored, 'A');
  assert.deepStrictEqual(list.map((p) => [p.id, p.name, p.isAdmin, p.selected]), [['A', 'Master Profile', true, true]]);
  assert.strictEqual(isAvailable(list, stored.max), false);
  assert.strictEqual(isAvailable(list, 5), true);  // may create more
  assert.strictEqual(isAvailable(toProfiles(parseUser(admin, 'k', null), 'A'), 1), true); // has more
  assert.strictEqual(isAvailable([], 5), false);
  assert.deepStrictEqual(toProfiles(stored, 'stranger'), []); // the cache belongs to another account
  assert.deepStrictEqual(toProfiles(null, 'A'), []);
});

test('lock: 0 asks once per start, a time asks after that long without input, null never', () => {
  const now = Date.parse('2026-01-01T12:00:00Z'), ago = (ms) => new Date(now - ms).toISOString();
  assert.strictEqual(isLocked({ timeout: 0, lastActivity: ago(1000) }, now, false), true);
  assert.strictEqual(isLocked({ timeout: 0, lastActivity: ago(1000) }, now, true), false);
  assert.strictEqual(isLocked({ timeout: 300000, lastActivity: ago(299999) }, now, false), false);
  assert.strictEqual(isLocked({ timeout: 300000, lastActivity: ago(300000) }, now, true), true);
  assert.strictEqual(isLocked({ timeout: 300000, lastActivity: null }, now, false), true); // after a logout
  assert.strictEqual(isLocked({ timeout: null, lastActivity: null }, now, false), false);
  assert.strictEqual(isUnlocked({ timeout: 0, lastActivity: ago(1) }, now), false); // as isUnlocked of Windows
  assert.deepStrictEqual(LOCK_TIMEOUTS, [0, 300000, 600000, 900000, 1800000, 3600000, 86400000, null]);
});

test('PIN buffer: digits only, four at most, Delete takes the last', () => {
  const type = (keys) => keys.reduce(pinPush, '');
  assert.strictEqual(type(['1', '2', 'Delete', '3']), '13');
  assert.strictEqual(type(['1', '2', '3', '4', '5']), '1234');
  assert.strictEqual(type(['Delete', 'Enter', 'x', '10', '0']), '0');
});

test('TV prefs key: per member profile, the plain key for the admin and without profiles', () => {
  const stored = parseUser(admin, 'key-a', null);
  assert.strictEqual(prefsKeyFor(stored, 'K'), 'mystremio.tv.K');
  assert.strictEqual(prefsKeyFor(stored, 'A'), 'mystremio.tv');
  assert.strictEqual(prefsKeyFor(stored, null), 'mystremio.tv');
  assert.strictEqual(prefsKeyFor(null, 'K'), 'mystremio.tv');
  assert.strictEqual(avatarUrl({ avatar: 0 }), 'https://www.stremio.com/images/avatars/avatar-0.png');
  assert.strictEqual(avatarUrl({ avatar: 12 }), '');
});

test('PIN typed in a profile form: none, 4 digits twice, or what is wrong', () => {
  const { pinProblem } = require('../src/profiles.js');
  assert.strictEqual(pinProblem('', ''), null);
  assert.strictEqual(pinProblem('1234', '1234'), null);
  assert.strictEqual(pinProblem('1234', '1243'), 'PINs do not match');
  assert.strictEqual(pinProblem('123', '123'), 'The PIN must be 4 digits');
  assert.strictEqual(pinProblem('12a4', '12a4'), 'The PIN must be 4 digits');
  assert.strictEqual(pinProblem('', '1234'), 'The PIN must be 4 digits');
});
