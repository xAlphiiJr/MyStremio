// Fetches for the app what a TV's browser engine refuses: IntroDB, for one, answers browsers only on its own
// website (CORS). The Windows app does this in Rust, the Android app natively; on webOS it is this service.
'use strict';
var https = require('https');
var parse = require('url').parse;

// Trust boundary: other apps on the TV can call this service too, so it reaches these hosts and nothing else.
var HOSTS = ['api.introdb.app', 'api.theintrodb.org', 'api.aniskip.com', 'api.skipdb.tv', 'kitsu.io', 'api.jikan.moe', 'api.mdblist.com', 'api.themoviedb.org', 'v3-cinemeta.strem.io'];
var HEADERS = ['accept', 'content-type', 'authorization', 'x-api-key'];

/** payload: { url, method: 'GET' | 'POST', headers, body (string) }. done({ returnValue, status, body } | { returnValue: false, errorText }). */
module.exports = function proxy(payload, done) {
  var p = payload || {}, u = parse(String(p.url || '')), finished = false;
  var finish = function (result) { if (!finished) { finished = true; done(result); } };
  if (u.protocol !== 'https:' || HOSTS.indexOf(u.hostname) < 0) return finish({ returnValue: false, errorText: 'host not allowed' });
  var headers = { Accept: 'application/json', 'User-Agent': 'MyStremio-webOS' };
  Object.keys(p.headers || {}).forEach(function (name) {
    if (HEADERS.indexOf(name.toLowerCase()) >= 0) headers[name] = String(p.headers[name]);
  });
  var body = p.method === 'POST' && typeof p.body === 'string' ? p.body : null;
  if (body !== null) headers['Content-Length'] = Buffer.byteLength(body);
  var req;
  // A header or address Node refuses (a key with a character headers cannot carry) throws: that must not end the service, the video runs through it.
  try { req = https.request({ hostname: u.hostname, path: u.path, method: body !== null ? 'POST' : 'GET', headers: headers }, answered); } catch (error) { return finish({ returnValue: false, errorText: String(error && error.message) }); }
  function answered(res) {
    var chunks = [], size = 0;
    res.on('data', function (chunk) {
      size += chunk.length;
      if (size > 2e6) req.abort(); else chunks.push(chunk); // these APIs answer in kilobytes
    });
    // Too big, too slow or broken off: said so, not half an answer or none.
    ['aborted', 'close'].forEach(function (name) { res.on(name, function () { finish({ returnValue: false, errorText: 'answer cut off' }); }); });
    res.on('end', function () { finish({ returnValue: true, status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }); });
  }
  req.setTimeout(8000, function () { req.abort(); });
  req.on('error', function (error) { finish({ returnValue: false, errorText: String(error && error.message) }); });
  req.end(body === null ? undefined : body);
};
