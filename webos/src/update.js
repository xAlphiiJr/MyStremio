// Update notice: a TV app cannot install its own updates, so on start the app asks GitHub for the newest webOS
// release (tags webos-v<version>; the release marked "latest" is the Windows one) and names a newer version once.
(function (root) {
  'use strict';

  var RELEASES = 'https://api.github.com/repos/xAlphiiJr/MyStremio/releases?per_page=100';
  var SEEN_KEY = 'mystremio_update_seen_v1'; // the version whose notice was closed

  function parts(v) { return String(v).split('.').map(Number); }
  /** a > b for x.y.z versions. */
  function newer(a, b) {
    var x = parts(a), y = parts(b);
    for (var i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  }
  /** GitHub's release list -> the newest published webOS version above `current`, or null. */
  function newest(releases, current) {
    var best = null;
    (Array.isArray(releases) ? releases : []).forEach(function (r) {
      var m = r && !r.draft && !r.prerelease && /^webos-v(\d+\.\d+\.\d+)$/.exec(r.tag_name || '');
      if (m && newer(m[1], best || current)) best = m[1];
    });
    return best;
  }

  if (typeof module === 'object' && module.exports) { module.exports = { newer: newer, newest: newest }; return; }

  root.Update = {
    /** Calls found(version) when a newer release exists whose notice was not closed yet. Offline: nothing. */
    check: function (current, found) {
      fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (list) {
          var v = newest(list, current);
          if (v && v !== localStorage.getItem(SEEN_KEY)) found(v);
        })
        .catch(function () {});
    },
    /** The notice of `version` was closed: it does not come back for that version. */
    seen: function (version) { localStorage.setItem(SEEN_KEY, version); },
  };
})(this);
