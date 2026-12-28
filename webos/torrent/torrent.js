// Plays torrents with Stremio's own streaming server (server.js, the build Stremio makes for LG TVs). It is not ours to
// ship, so it is downloaded once from Stremio, checked against the pinned checksum and patched in memory, as the Windows
// app does (stremio_server/server_js.rs). This build keeps the video in a 45 MB memory buffer, not on the TV's storage.
'use strict';
var crypto = require('crypto');
var fs = require('fs');
var http = require('http');
var https = require('https');
var Module = require('module');
var os = require('os');
var path = require('path');

var VERSION = 'v4.24.0', SHA256 = '8661d56ccbb1f36df2db21ea910dbe39c9e17c2cc7811b851ec08c90cb691c41';
var URL = 'https://dl.strem.io/server/' + VERSION + '/webos/server.js', NAME = 'stremio-server-' + VERSION + '.js';
// Not Stremio's 11470: its own TV app may be running, and src/player.js uses that address as a marker.
var PORT = 11480, BASE = 'http://127.0.0.1:' + PORT;
var WAIT_START = 30000, WAIT_PEERS = 90000, DOWNLOAD_IDLE = 30000;
// [anchor, replacement]; each anchor must occur exactly once in the official file.
var PATCHES = [
  // Reachable from this TV only, not from the home network, and on our port or not at all.
  ['port=11470;server.listen(port),server.on("error",(function(err){if(0===port)return console.error(err);console.warn(err),port=port<11474?port+1:0,server.listen(port)}))',
    'port=' + PORT + ';server.listen(port,"127.0.0.1"),server.on("error",(function(err){console.error(err)}))'],
  // No download speed cap (Stremio's is about 30 Mbit/s, too little for large 4K files).
  ['DOWNLOAD_SPEED_HARD_LIMIT=isPositiveInteger(settings.btDownloadSpeedHardLimit)?settings.btDownloadSpeedHardLimit:2621440', 'DOWNLOAD_SPEED_HARD_LIMIT=Number.MAX_SAFE_INTEGER'],
];

function isOfficial(data) { return crypto.createHash('sha256').update(data).digest('hex') === SHA256; }

function patch(source) {
  PATCHES.forEach(function (p) {
    var parts = source.split(p[0]);
    if (parts.length !== 2) throw new Error('patch anchor found ' + (parts.length - 1) + ' times: ' + p[0].slice(0, 60));
    source = parts.join(p[1]);
  });
  return source;
}

/** The official file: done(error, Buffer). */
function download(done) {
  var finished = false, finish = function (error, data) { if (!finished) { finished = true; done(error, data); } };
  var req = https.get(URL, function (res) {
    var chunks = [];
    if (res.statusCode !== 200) { req.abort(); return finish(new Error('HTTP ' + res.statusCode)); }
    res.on('data', function (chunk) { chunks.push(chunk); });
    res.on('aborted', function () { finish(new Error('download interrupted')); });
    res.on('end', function () {
      var data = Buffer.concat(chunks);
      if (isOfficial(data)) finish(null, data); else finish(new Error('checksum mismatch'));
    });
  });
  req.setTimeout(DOWNLOAD_IDLE, function () { req.abort(); finish(new Error('timeout')); });
  req.on('error', finish);
}

/** The first folder this service may write to; the temporary one is emptied when the TV restarts. */
function writable() {
  return [__dirname, os.tmpdir()].filter(function (dir) {
    var probe = path.join(dir, '.mystremio-write');
    try { fs.writeFileSync(probe, ''); fs.unlinkSync(probe); return true; } catch (e) { return false; }
  })[0] || os.tmpdir();
}

var running = null; // callbacks while it starts, true once it answers

/** Starts the server once per process: done(error). */
function start(done) {
  if (running === true) return done(null);
  if (running) return void running.push(done);
  running = [done];
  var dir = writable(), file = path.join(dir, NAME);
  var finish = function (error) { var waiting = running; running = error ? null : true; waiting.forEach(function (cb) { cb(error); }); };
  var run = function (data) {
    try {
      process.env.APP_PATH = dir;
      process.env.NO_HTTPS_SERVER = '1';
      var m = new Module(file, null);
      m.filename = file;
      m._compile(patch(data.toString('utf8')), file);
    } catch (e) { return finish(e); }
    var until = Date.now() + WAIT_START;
    (function ask() {
      request('GET', '/heartbeat', null, function (error) {
        if (!error) return finish(null);
        if (Date.now() > until) return finish(new Error('the streaming server did not start'));
        setTimeout(ask, 250);
      });
    })();
  };
  fs.readFile(file, function (error, data) {
    if (!error && isOfficial(data)) return run(data);
    download(function (failed, fresh) {
      if (failed) return finish(failed);
      fs.writeFile(file, fresh, function () { run(fresh); }); // not kept: downloaded again next time
    });
  });
}

/** A JSON request to the server: done(error, answer). */
function request(method, where, body, done) {
  var data = body ? JSON.stringify(body) : '';
  var req = http.request({ hostname: '127.0.0.1', port: PORT, path: where, method: method, headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, function (res) {
    var text = '';
    res.setEncoding('utf8');
    res.on('data', function (chunk) { text += chunk; });
    res.on('end', function () {
      var answer;
      try { answer = JSON.parse(text); } catch (e) { return done(e); }
      done(res.statusCode === 200 ? null : new Error('HTTP ' + res.statusCode), answer);
    });
  });
  req.on('error', done);
  req.end(data);
}

/** What the server is asked to create, as stremio-video asks for it. */
function creation(p) {
  var hash = String(p.infoHash || '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hash)) return null;
  var sources = (Array.isArray(p.sources) ? p.sources : []).map(String).map(function (s) { return /^(tracker|dht):/.test(s) ? s : 'tracker:' + s; });
  var idx = typeof p.fileIdx === 'number' && p.fileIdx >= 0 ? p.fileIdx : null, body = { torrent: { infoHash: hash }, guessFileIdx: false };
  if (sources.length) {
    sources = ['dht:' + hash].concat(sources).filter(function (s, i, all) { return all.indexOf(s) === i; });
    body.peerSearch = { sources: sources, min: 40, max: 200 };
  }
  if (idx === null) {
    body.guessFileIdx = {};
    ['season', 'episode'].forEach(function (k) { if (p[k] > 0) body.guessFileIdx[k] = +p[k]; });
  }
  return { hash: hash, idx: idx, sources: sources, body: body };
}

var wanted = null; // the torrent asked for last

/**
 * payload: { infoHash, fileIdx, sources (as in a Stremio stream), season, episode }. respond is called several times:
 * { returnValue: true, peers } while it connects, then once { returnValue: true, url } or
 * { returnValue: false, errorText: 'peers' (nobody shares it) | 'server' (the server does not run here), detail }.
 */
function open(payload, respond) {
  var c = creation(payload || {}), ended = false, poll = null, limit = null;
  if (!c) return respond({ returnValue: false, errorText: 'server', detail: 'not a torrent' });
  var end = function (result) { if (ended) return; ended = true; clearInterval(poll); clearTimeout(limit); respond(result); };
  wanted = c.hash;
  start(function (error) {
    if (error) return end({ returnValue: false, errorText: 'server', detail: String(error.message || error) });
    if (wanted !== c.hash) return end({ returnValue: false, errorText: 'server', detail: 'replaced by another torrent' });
    // One torrent at a time: each has its own memory buffer.
    request('GET', '/stats.json', null, function (e, all) {
      Object.keys(all || {}).forEach(function (hash) { if (hash !== c.hash) request('GET', '/' + hash + '/remove', null, function () {}); });
      request('POST', '/' + c.hash + '/create', c.body, function (failed, stats) {
        var idx = c.idx !== null ? c.idx : stats && stats.guessedFileIdx;
        if (failed || !(idx >= 0)) return end({ returnValue: false, errorText: 'server', detail: String((failed && failed.message) || 'no video in it') });
        end({ returnValue: true, url: BASE + '/' + c.hash + '/' + idx + (c.sources.length ? '?' + c.sources.map(function (s) { return 'tr=' + encodeURIComponent(s); }).join('&') : '') });
      });
      poll = setInterval(function () {
        request('GET', '/' + c.hash + '/stats.json', null, function (e, stats) { if (!ended && stats) respond({ returnValue: true, peers: stats.peers }); });
      }, 1500);
      limit = setTimeout(function () { end({ returnValue: false, errorText: 'peers' }); }, WAIT_PEERS);
    });
  });
}

module.exports = { open: open, creation: creation, patch: patch };
