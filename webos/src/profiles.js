// Profiles of a Stremio account: the list, the switch, the lock and the "Who's watching?" layer.
// The core has no profiles model, so the account API is called directly, exactly as the Windows app does
// (stremio-web src/common/Profiles); only the switch itself goes through the core (Ctx/Authenticate).
// The pure helpers at the top are also exported for the unit tests (npm test).
(function (root) {
  'use strict';

  var API_URL = 'https://api.strem.io/api/';
  // Same keys and formats as Windows.
  var STORAGE_KEY = 'mystremio_profiles';         // { masterId, masterKey, max, profiles: { [id]: remote profile } }
  var SETTINGS_KEY = 'mystremio_profile_settings'; // { [profileId]: the core's settings object }
  var LOCK_KEY = 'mystremio_profile_lock';         // { timeout, lastActivity }
  var PREFS_KEY = 'mystremio.tv';
  var AVATAR_COUNT = 12, PIN_LENGTH = 4;
  // null: never ask, 0: ask on every start, otherwise milliseconds without input.
  var LOCK_TIMEOUTS = [0, 300000, 600000, 900000, 1800000, 3600000, 86400000, null];

  // ---------------- pure ----------------

  /**
   * What is kept on the TV from a getUser answer. previous: what was kept before. null when logged in as a
   * member profile without the admin session on this TV (nothing to switch with).
   */
  function parseUser(user, authKey, previous) {
    var masterId = user.parent_id || user._id;
    var masterKey = user.parent_id ? (previous && previous.masterId === masterId && previous.masterKey) || null : authKey;
    if (!masterKey) return null;
    var max = user.features && user.features.profiles;
    return { masterId: masterId, masterKey: masterKey, max: max == null ? 1 : max, profiles: (user.premiumPrefs && user.premiumPrefs.userProfiles) || {} };
  }
  function avatarUrl(profile) {
    if (profile && profile.gravatar) return profile.gravatar;
    if (profile && typeof profile.avatar === 'number' && profile.avatar >= 0 && profile.avatar < AVATAR_COUNT) return 'https://www.stremio.com/images/avatars/avatar-' + profile.avatar + '.png';
    return ''; // the picker shows the initial instead
  }
  /** The stored record as a list, admin first. [] when currentId is not part of that account. */
  function toProfiles(stored, currentId) {
    if (!stored || !currentId || !(currentId === stored.masterId || currentId in stored.profiles)) return [];
    // Accounts that never used profiles have no entry for the admin yet.
    var entries = {};
    entries[stored.masterId] = { name: msT('Master Profile') };
    Object.assign(entries, stored.profiles);
    return Object.keys(entries).map(function (id) {
      var p = entries[id];
      return { id: id, name: p.name, hasPin: p.hasPin === true, canManageAddons: p.canManageAddons !== false, avatarUrl: avatarUrl(p), isAdmin: id === stored.masterId, selected: id === currentId };
    }).sort(function (a, b) { return Number(b.isAdmin) - Number(a.isAdmin); });
  }
  /** The account can have more than one profile. */
  function isAvailable(profiles, max) {
    return profiles.length > 0 && (max > 1 || profiles.length > 1);
  }
  function isUnlocked(lock, now) {
    if (lock.timeout === null) return true;
    if (!lock.timeout || !lock.lastActivity) return false;
    // Both ways: after a clock that jumped back, a use "in the future" must not keep the lock open.
    return Math.abs(now - Date.parse(lock.lastActivity)) < lock.timeout;
  }
  /** unlockedThisStart: a profile was picked (or a login happened) since the app started. */
  function isLocked(lock, now, unlockedThisStart) {
    if (lock.timeout === null) return false;
    if (!lock.timeout) return !unlockedThisStart; // 0: once per start
    return !isUnlocked(lock, now);
  }
  /** The PIN typed so far after one more key: a digit, or 'Delete'. */
  function pinPush(buffer, key) {
    if (key === 'Delete') return buffer.slice(0, -1);
    return /^\d$/.test(key) && buffer.length < PIN_LENGTH ? buffer + key : buffer;
  }
  /** TV prefs are kept per profile; the admin (and an account without profiles) keeps the plain key. */
  function prefsKeyFor(stored, currentId) {
    return stored && currentId && currentId !== stored.masterId && currentId in stored.profiles ? PREFS_KEY + '.' + currentId : PREFS_KEY;
  }

  /** The PIN and its repeat as typed in a profile form: null when fine (both empty = no PIN), else what is wrong. */
  function pinProblem(pin, repeat) {
    if (!pin && !repeat) return null;
    if (!new RegExp('^\\d{' + PIN_LENGTH + '}$').test(pin)) return msT('The PIN must be {n} digits', { n: PIN_LENGTH });
    return pin === repeat ? null : msT('PINs do not match');
  }

  var pure = { LOCK_TIMEOUTS: LOCK_TIMEOUTS, PIN_LENGTH: PIN_LENGTH, AVATAR_COUNT: AVATAR_COUNT, parseUser: parseUser, avatarUrl: avatarUrl, toProfiles: toProfiles, isAvailable: isAvailable,
    isUnlocked: isUnlocked, isLocked: isLocked, pinPush: pinPush, prefsKeyFor: prefsKeyFor, pinProblem: pinProblem };
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  // ---------------- storage and API ----------------

  var jsonCache = {}, jsonRaw = {};
  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      if (key in jsonRaw && jsonRaw[key] === raw) return jsonCache[key];
      jsonRaw[key] = raw;
      return (jsonCache[key] = JSON.parse(raw));
    } catch (e) { return null; }
  }
  function writeJson(key, value) {
    if (value === null) { localStorage.removeItem(key); delete jsonRaw[key]; delete jsonCache[key]; }
    else { var s = JSON.stringify(value); localStorage.setItem(key, s); jsonRaw[key] = s; jsonCache[key] = value; }
  }
  function readStored() { return readJson(STORAGE_KEY); }
  function readLock() { return Object.assign({ timeout: 0, lastActivity: null }, readJson(LOCK_KEY)); }
  function request(path, body) {
    return fetch(API_URL + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (response) { return response.json(); })
      .then(function (answer) {
        if (answer.error) throw new Error(answer.error.message || msT('Request failed'));
        return answer.result;
      });
  }

  // Who is logged in. Before the app has the core's state (prefsKey at start) this is read from the
  // profile the core keeps in localStorage; afterwards the app's auth object is the truth.
  var uid = (function () { var p = readJson('profile'); return (p && p.auth && p.auth.user && p.auth.user._id) || null; })();
  var switching = null;   // { profileId, pin, settings } while the core is switching
  var unlockedThisStart = false;
  function who(auth) {
    if (auth !== undefined) uid = auth ? auth.user._id : null;
    return uid;
  }

  function list(auth) { return toProfiles(readStored(), who(auth)); }
  function available(auth) { var s = readStored(); return isAvailable(list(auth), s ? s.max : 1); }
  function current(auth) { return list(auth).filter(function (p) { return p.selected; })[0] || null; }
  function isAdmin(auth) { var s = readStored(); return !!s && who(auth) === s.masterId; }
  function describe(stored) {
    return stored && { masterId: stored.masterId, masterKey: stored.masterKey, max: stored.max, profiles: toProfiles(stored, uid || stored.masterId) };
  }
  function refresh(authKey) {
    return request('getUser', { type: 'GetUser', authKey: authKey }).then(function (user) {
      var next = parseUser(user, authKey, readStored());
      writeJson(STORAGE_KEY, next);
      return describe(next);
    }, function (error) {
      // Offline: the cached list stays usable.
      console.error('[MyStremio] profiles', error);
      return describe(readStored());
    });
  }

  // ---------------- manage (Windows: Settings > Manage Profiles) ----------------

  function max() { var s = readStored(); return s ? s.max : 1; }
  /** One change to the account with the admin key; then the list is read back. authKey: the session on this TV now. */
  function manage(path, type, fields, authKey) {
    var stored = readStored();
    // Only the admin manages profiles (as on Windows): the kept admin key would let a member take off the admin's PIN.
    if (!stored || uid !== stored.masterId) return Promise.reject(new Error(msT('Not logged in')));
    return request('premiumPrefs/' + path, Object.assign({ type: type, authKey: stored.masterKey }, fields)).then(function () { return refresh(authKey); });
  }
  /** fields: { name, pin?, avatar?, canManageAddons, cloneAddons }. */
  function createProfile(fields, authKey) { return manage('createProfile', 'CreateProfile', fields, authKey); }
  /** fields: any of { name, pin ('' removes it), avatar, gravatarHash, canManageAddons }. */
  function updateProfile(id, fields, authKey) { return manage('updateProfile', 'UpdateProfile', Object.assign({ profileId: id }, fields), authKey); }
  function deleteProfile(id, authKey) { return manage('deleteProfile', 'DeleteProfile', { profileId: id }, authKey); }

  // ---------------- lock ----------------

  var touched = 0;
  function touch(now) {
    if (now - touched < 10000) return; // the lock counts minutes; a held key must not write storage on every repeat
    touched = now;
    writeJson(LOCK_KEY, Object.assign(readLock(), { lastActivity: new Date(now).toISOString() }));
  }
  function unlock() {
    unlockedThisStart = true;
    touched = 0;
    touch(Date.now());
  }
  function shouldAsk(now) {
    var profiles = list(), me = current();
    // One profile without a PIN has nobody to keep out.
    if (!available() || !(profiles.length > 1 || (me && me.hasPin))) return false;
    return isLocked(readLock(), now, unlockedThisStart);
  }
  function setTimeoutChoice(value) {
    if (isAdmin() && LOCK_TIMEOUTS.indexOf(value) >= 0) writeJson(LOCK_KEY, Object.assign(readLock(), { timeout: value }));
  }

  // ---------------- switch ----------------

  function switchTo(profileId, pin) {
    var stored = readStored();
    if (switching || !stored) return Promise.resolve(false);
    switching = { profileId: profileId, pin: !!pin, settings: null };
    return root.Core.getState('ctx').then(function (ctx) {
      var profile = ctx.profile;
      if (!profile.auth) { switching = null; return false; }
      // The core resets the settings to defaults whenever the user changes, so each profile's are kept here.
      var all = readJson(SETTINGS_KEY) || {};
      all[profile.auth.user._id] = profile.settings;
      writeJson(SETTINGS_KEY, all);
      switching.settings = profile.settings;
      var args = { type: 'AuthenticateProfile', authKey: stored.masterKey, profileId: profileId };
      if (pin) args.pin = pin;
      root.Core.dispatch({ action: 'Ctx', args: { action: 'Authenticate', args: args } });
      return true;
    }, function () { switching = null; return false; });
  }
  /** For the app's UserAuthenticated handler. true when this login was a profile switch. */
  function onAuthenticated(ctx) {
    var auth = (ctx && ctx.profile && ctx.profile.auth) || null, s = switching;
    who(auth);
    switching = null;
    unlock();
    if (!s) return false; // a plain login: the app refreshes the list and waits for it
    if (auth) refresh(auth.key);
    var saved = (readJson(SETTINGS_KEY) || {})[s.profileId];
    root.Core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: saved || s.settings } });
    close();
    return true;
  }
  /** For the app's Error handler. true when the picker reported the error itself (a rejected switch). */
  function onError(ev) {
    var source = ev && ev.args && ev.args.source, s = switching;
    if (!s || !source || source.event !== 'UserAuthenticated') return false;
    switching = null;
    if (!isOpen()) return false;
    layer.classList.remove('busy');
    buffer = '';
    paint(s.pin ? msT('Wrong PIN') : msT('Could not switch profile'));
    return true;
  }
  /** Logs out of the core and, as a member profile, also of the admin session kept for switching. */
  function logout() {
    var stored = readStored();
    root.Core.dispatch({ action: 'Ctx', args: { action: 'Logout' } });
    // As the admin the core's own logout already ends that session.
    if (stored && stored.masterKey && uid !== stored.masterId) {
      request('logout', { type: 'Logout', authKey: stored.masterKey }).catch(function (error) { console.error('[MyStremio] profiles', error); });
    }
    onLoggedOut();
  }
  /** For the app's UserLoggedOut handler: the core also logs out by itself (session ended elsewhere), and then nothing of the account may stay on this TV. */
  function onLoggedOut() {
    writeJson(STORAGE_KEY, null);
    writeJson(LOCK_KEY, Object.assign(readLock(), { lastActivity: null }));
    uid = null;
    switching = null;
    unlockedThisStart = false;
    close();
  }

  /** kind: 'add' (addon descriptor) or 'remove' (transport url or descriptor), for every member profile. Admin only. */
  function applyToAll(kind, addon) {
    var stored = readStored();
    if (!stored || uid !== stored.masterId) return Promise.resolve({ done: 0, failed: 0 });
    var change = kind === 'add' ? { addAddon: addon } : { removeAddon: typeof addon === 'string' ? addon : addon.transportUrl };
    return Promise.all(Object.keys(stored.profiles).filter(function (id) { return id !== stored.masterId; }).map(function (id) {
      return request('premiumPrefs/setProfileAddons', Object.assign({ type: 'SetProfileAddons', authKey: stored.masterKey, profileId: id }, change))
        .then(function () { return true; }, function (error) { console.error('[MyStremio] profiles', error); return false; });
    })).then(function (results) {
      var done = results.filter(Boolean).length;
      return { done: done, failed: results.length - done };
    });
  }

  // ---------------- "Who's watching?" ----------------

  var layer = null, dismissable = false, back = null, last = null; // back: focus before opening; last: focus inside the layer
  var pinFor = null, buffer = ''; // PIN view: the profile it is for and the digits so far
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ESC[c]; }); }

  function create() {
    layer = document.createElement('div');
    layer.id = 'profiles';
    layer.hidden = true;
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-label', msT('Who\'s watching?'));
    // Before the toast: same z-index as menu and dialog, later in the page, so above them and under the toast.
    document.body.insertBefore(layer, document.getElementById('toast'));
    layer.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-id')) choose(b.getAttribute('data-id'));
      else digit(b.getAttribute('data-d'));
    });
    // More profiles than fit: the row follows the focus.
    layer.addEventListener('focusin', function (e) {
      last = e.target;
      var row = e.target.closest('.tiles');
      if (row) row.scrollLeft = e.target.offsetLeft - (row.clientWidth - e.target.offsetWidth) / 2;
    });
    // The app puts the focus on its page whenever that is redrawn; while this layer is open it stays here.
    document.addEventListener('focusin', function (e) {
      if (isOpen() && !layer.contains(e.target) && !root.Nav.focus(last && last.isConnected ? last : null)) root.Nav.first(layer);
    });
  }
  function avatar(p) {
    return '<span class="avatar"><b>' + esc(String(p.name || '').charAt(0).toUpperCase()) + '</b>' +
      (p.avatarUrl ? '<img alt="" src="' + esc(p.avatarUrl) + '" onerror="this.remove()">' : '') + '</span>';
  }
  function render() {
    var html;
    if (pinFor) {
      var cells = '', digits = '';
      for (var i = 0; i < PIN_LENGTH; i++) cells += '<i></i>';
      for (var d = 0; d <= 9; d++) digits += '<button data-d="' + d + '">' + d + '</button>';
      html = '<div class="pin">' + avatar(pinFor) + '<span class="name">' + esc(pinFor.name) + '</span><h2>' + msT('Enter 4-digit PIN') + '</h2>' +
        '<div class="cells">' + cells + '</div><p class="msg"></p><div class="digits" data-row>' + digits +
        '<button data-d="Delete" aria-label="' + msT('Delete') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12zM12 9.5l5 5M17 9.5l-5 5"/></svg></button></div></div>';
    } else {
      html = '<h1>' + msT('Who\'s watching?') + '</h1><div class="tiles" data-row>' + list().map(function (p) {
        var role = [p.isAdmin && msT('Admin'), p.hasPin && msT('PIN')].filter(Boolean).join(', ');
        return '<button class="tile' + (p.selected ? ' on' : '') + '" data-id="' + esc(p.id) + '">' + avatar(p) +
          '<span class="name">' + esc(p.name) + '</span><small>' + role + '</small></button>';
      }).join('') + '</div><p class="msg"></p>';
    }
    layer.innerHTML = html;
  }
  /** Shows the digits typed so far and one line of text. */
  function paint(message) {
    Array.prototype.forEach.call(layer.querySelectorAll('.cells i'), function (cell, i) {
      cell.className = i < buffer.length ? 'on' : i === buffer.length ? 'cur' : '';
    });
    layer.querySelector('.msg').textContent = message || '';
  }
  function tile(id) {
    return Array.prototype.filter.call(layer.querySelectorAll('.tile'), function (b) { return b.getAttribute('data-id') === id; })[0];
  }
  function choose(id) {
    var p = list().filter(function (x) { return x.id === id; })[0];
    if (!p || switching) return;
    if (p.hasPin) {
      pinFor = p;
      buffer = '';
      render();
      paint();
      root.Nav.first(layer);
    } else if (p.selected) {
      unlock();
      close();
    } else {
      layer.classList.add('busy');
      switchTo(id);
    }
  }
  function digit(key) {
    if (switching) return;
    buffer = pinPush(buffer, key);
    paint();
    if (buffer.length === PIN_LENGTH) switchTo(pinFor.id, buffer);
  }

  /** options.dismissable: Back closes the picker. options.auth: the core's auth object, when the app has it. */
  function open(options) {
    options = options || {};
    if (!list(options.auth).length) return false;
    if (!layer) create();
    if (layer.hidden) back = document.activeElement;
    dismissable = !!options.dismissable;
    pinFor = null;
    layer.classList.remove('busy');
    render();
    layer.hidden = false;
    if (!root.Nav.focus(layer.querySelector('.tile.on'))) root.Nav.first(layer);
    return true;
  }
  function isOpen() { return !!layer && !layer.hidden; }
  function close() {
    if (!isOpen()) return;
    layer.hidden = true;
    layer.innerHTML = '';
    pinFor = null;
    root.Nav.focus(back && back.isConnected ? back : null);
  }
  /** A remote key by name. true when the picker took it (always while it is open). */
  function key(name) {
    if (!isOpen()) return false;
    if (name === 'Back') {
      if (pinFor) {
        var id = pinFor.id;
        pinFor = null;
        render();
        root.Nav.focus(tile(id));
      } else if (dismissable) close();
      else root.Nav.exit(); // locked: Back leaves the app, as on the start page
      return true;
    }
    if (/^\d$/.test(name)) {
      if (pinFor) digit(name);
      return true;
    }
    // Nav.move would look for neighbours in the page under this layer (Nav.scope does not know it), and
    // every view here is a single row: left and right are the neighbours.
    var cur = document.activeElement;
    if (!layer.contains(cur)) root.Nav.first(layer);
    else if (name === 'Enter') cur.click();
    else if (name === 'Left') root.Nav.focus(cur.previousElementSibling);
    else if (name === 'Right') root.Nav.focus(cur.nextElementSibling);
    return true;
  }

  root.Profiles = Object.assign({}, pure, {
    refresh: refresh, list: list, available: available, current: current, isAdmin: isAdmin, max: max,
    createProfile: createProfile, updateProfile: updateProfile, deleteProfile: deleteProfile,
    switchTo: switchTo, onAuthenticated: onAuthenticated, onError: onError, logout: logout, onLoggedOut: onLoggedOut,
    shouldAsk: shouldAsk, touch: touch, setTimeoutChoice: setTimeoutChoice, lockTimeout: function () { return readLock().timeout; },
    applyToAll: applyToAll, prefsKey: function () { return prefsKeyFor(readStored(), uid); },
    open: open, isOpen: isOpen, close: close, key: key,
  });
})(typeof self !== 'undefined' ? self : this);
