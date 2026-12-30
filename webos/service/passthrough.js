// The pass-through: the TV's player loads the video from this service (http://127.0.0.1:11471/v/<token>/<name>)
// instead of from its source, and the service forwards every request as it is and hands back the answer as it
// comes. On the way through it reads the ASS/SSA subtitles out of the bytes: the TV's own renderer shows their
// style tags ({\fad…}) as text, so the player draws them itself (src/player.js). The source gets exactly the
// requests it would get without the pass-through: nothing here asks it for anything of its own (Usenet providers
// count every request).
// With a sound profile on (sound.js) the Dolby Digital frames are changed on the way, each at its old size; without one
// every byte goes on as it came.
'use strict';
var http = require('http');
var https = require('https');
var urlLib = require('url');
var crypto = require('crypto');
var mkv = require('./mkv.js');
var soundOf = require('./sound.js');
var ID = mkv.ID;

var PORT = 11471, HEAD = 1 << 20, KEEP = 2, PGS = 'S_HDMV/PGS', PGS_MAX = 4000; // PGS_MAX: blocks kept per track
var FRAMES = 4000; // changed sound frames kept per file (2 min of one track, some 10 MB): the player may load a stretch twice
// Fonts attached to the file (for ASS styling): kept up to FONT_MAX each, FONTS_MAX together.
var ATTACHMENTS = 0x1941A469, ATTACHED = 0x61A7, FONT_MAX = 20 << 20, FONTS_MAX = 48 << 20;
var LOOKAHEAD = 36000, SOON = 8000, WAIT_SOON = 2500, WAIT_FULL = 30000, WAIT_TRACKS = 20000;
// The element ids the walk through the passing bytes expects; anything else means it lost its place.
var KNOWN_MAP = {};
[ID.EBML, ID.SEGMENT, ID.SEEKHEAD, ID.INFO, ID.TRACKS, ID.CUES, ID.CLUSTER, ID.TIMECODE, ID.SIMPLEBLOCK, ID.BLOCKGROUP,
  0xEC, 0xBF, 0x1254C367, 0x1043A770, ATTACHMENTS, ATTACHED, 0xA7, 0xAB, 0x5854, 0xAF].forEach(function (id) { KNOWN_MAP[id] = true; });
var CLUSTER_MARK = Buffer.from([0x1F, 0x43, 0xB6, 0x75]);

var server = null, port = null, starting = [];
var files = {}; // token -> { url, head, headHave, meta (headOf, false: none), lines: { number: { offset: event } }, reads, waiting, requests }
var order = []; // tokens, oldest first: the last KEEP files are kept

/** Starts the local server once: done(error, port). */
function start(done) {
  if (port) return done(null, port);
  starting.push(done);
  if (server) return;
  server = http.createServer(serve);
  server.on('error', function (error) {
    var waiting = starting; starting = []; server = null;
    waiting.forEach(function (cb) { cb(error); });
  });
  server.listen(PORT, '127.0.0.1', function () {
    port = PORT;
    var waiting = starting; starting = [];
    waiting.forEach(function (cb) { cb(null, port); });
  });
}

/** The file of a pass-through URL (as the app or the player knows it), or null. */
function fileOf(url) {
  var m = /^http:\/\/127\.0\.0\.1:\d+\/v\/([0-9a-f]+)\//.exec(String(url || ''));
  return m ? files[m[1]] || null : null;
}

/** payload: { url (http/https), profile, gains (as sound()) }. done({ returnValue: true, url (the pass-through's) } | { returnValue: false, errorText }). */
function open(payload, done) {
  var url = String((payload || {}).url || ''), u = urlLib.parse(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return done({ returnValue: false, errorText: 'not http' });
  start(function (error) {
    if (error) return done({ returnValue: false, errorText: String(error.message || error) });
    var token = order.filter(function (t) { return files[t].url === url; })[0];
    if (!token) {
      token = crypto.randomBytes(12).toString('hex');
      files[token] = { url: url, head: null, headHave: 0, meta: null, subTracks: null, lines: {}, reads: [], taps: [], waiting: [], pgs: {}, pgsCounts: {}, fonts: [], requests: 0, arrivals: [], need: null, status: null };
      order.push(token);
      while (order.length > KEEP) { var old = order.shift(); if (files[old].sound) dropSound(files[old]); delete files[old]; }
    }
    setSound(files[token], payload);
    var name = (u.pathname || '').split('/').pop() || 'video';
    done({ returnValue: true, url: 'http://127.0.0.1:' + port + '/v/' + token + '/' + name, token: token });
  });
}

// ---- forwarding ----

var HOP = ['host', 'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'];

function serve(req, res) {
  // A font attached to the file: /f/<token>/<index>, for the player's ASS renderer (a fetch from the app's page).
  var f = /^\/f\/([0-9a-f]+)\/(\d+)$/.exec(req.url), font = f && files[f[1]] && files[f[1]].fonts[+f[2]];
  if (f) {
    res.writeHead(font ? 200 : 404, font ? { 'content-type': 'font/ttf', 'content-length': font.data.length, 'access-control-allow-origin': '*' } : {});
    return res.end(font && req.method !== 'HEAD' ? font.data : undefined);
  }
  var m = /^\/v\/([0-9a-f]+)\//.exec(req.url), file = m && files[m[1]];
  // Trust boundary: other apps on the TV can reach this port too; it forwards only to URLs the app opened.
  if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); return res.end(); }
  var headers = {};
  Object.keys(req.headers).forEach(function (name) { if (HOP.indexOf(name) < 0) headers[name] = req.headers[name]; });
  res.on('error', function () { /* the player went away; 'close' follows */ });
  forward(file, file.url, req, res, headers, 0);
}

// This TV itself, however it is written: a source elsewhere must not lead the player to a service in here (the torrent one takes GETs).
var LOCAL = /^(localhost\.?|127\.[\d.]+|0x[\da-f]+|0[\d.]*|\d+|::1?|::ffff:(127\..*|7f.*))$/i;
/** Whether a redirect may be followed: http(s) only, and not from outside into this TV. */
function mayFollow(from, to) {
  return (to.protocol === 'http:' || to.protocol === 'https:') && !!to.hostname && (!LOCAL.test(to.hostname) || LOCAL.test(from.hostname));
}

function forward(file, url, req, res, headers, hops) {
  var u = urlLib.parse(url), lib = u.protocol === 'https:' ? https : http, closed = false;
  file.requests++;
  var up;
  // An address Node refuses throws; the service must outlive it.
  try { up = lib.request({ hostname: u.hostname, port: u.port, auth: u.auth, path: u.path, method: req.method, headers: Object.assign({}, headers, { host: u.host }) }); } catch (e) { file.status = 502; res.writeHead(502); return res.end(); }
  up.on('response', function (answer) {
    // A redirect is followed here, as the player would.
    if (answer.statusCode >= 300 && answer.statusCode < 400 && answer.headers.location && hops < 8) {
      answer.resume();
      var next = urlLib.resolve(url, answer.headers.location), to = urlLib.parse(next);
      if (!mayFollow(u, to)) { file.status = 502; res.writeHead(502); return res.end(); }
      // As a browser does: what belongs to one host (a cookie it set) is not sent to another.
      if (to.host !== u.host) { headers = Object.assign({}, headers); delete headers.cookie; delete headers.authorization; }
      return forward(file, next, req, res, headers, hops + 1);
    }
    file.status = answer.statusCode >= 400 ? answer.statusCode : null; // the app names a refusal (videoSpeed)
    var out = {};
    Object.keys(answer.headers).forEach(function (name) { if (HOP.indexOf(name) < 0) out[name] = answer.headers[name]; });
    res.writeHead(answer.statusCode, out);
    if (req.method === 'HEAD') { answer.resume(); return res.end(); }
    var tap = null;
    if (answer.statusCode === 200 || answer.statusCode === 206) {
      var cr = /bytes (\d+)-\d+\/(\d+|\*)/.exec(answer.headers['content-range'] || '');
      tap = new Tap(file, answer.statusCode === 206 && cr ? +cr[1] : 0, cr && cr[2] !== '*' ? +cr[2] : +answer.headers['content-length'] || null);
    }
    var out = new Out(file, tap);
    answer.on('data', function (chunk) {
      arrived(file, chunk.length);
      if (tap) try { tap.feed(chunk); } catch (e) { tap = out.tap = null; } // reading subtitles never gets in the way of the video
      chunk = out.pass(chunk);
      if (chunk.length && !res.write(chunk)) { answer.pause(); res.once('drain', function () { answer.resume(); }); }
    });
    answer.on('end', function () { if (tap) tap.end(); res.end(out.pass(null)); });
    answer.on('error', function () { res.destroy(); });
  });
  up.on('error', function (error) {
    if (!closed && /ENOTFOUND|EAI_AGAIN|TIMEDOUT|ECONNREFUSED|EHOSTUNREACH/.test((error && error.code) || '')) file.status = 'unreachable';
    if (!res.headersSent) { res.writeHead(502); res.end(); } else res.destroy();
  });
  // The player closing its request (a seek) closes the one to the source too.
  res.on('close', function () { if (!closed) { closed = true; up.abort(); } });
  up.end();
}

// ---- the sound on its way through ----

/**
 * What goes on to the player of one answer. pass(chunk) → the bytes that may go now: with a sound profile on, a sound
 * block that has not come whole yet waits for its rest (some KB), and changed frames replace theirs. pass(null): the rest.
 */
function Out(file, tap) { this.file = file; this.tap = tap; this.at = tap ? tap.pos : 0; this.rest = null; }
Out.prototype.pass = function (chunk) {
  var rest = this.rest, tap = this.tap, last = !chunk;
  if (rest) chunk = chunk ? Buffer.concat([rest, chunk]) : rest;
  if (!chunk) return Buffer.alloc(0);
  this.rest = null;
  if (!tap) return chunk;
  var from = this.at, to = from + chunk.length;
  if (this.file.sound && tap.hold && tap.cursor < to && !last) {
    to = Math.max(from, tap.cursor);
    this.rest = chunk.slice(to - from);
    chunk = chunk.slice(0, to - from);
  }
  this.at = tap.out = to;
  var frames = this.file.frames;
  for (var i = place(frames, from - 8192); i < frames.length && frames[i].at < to; i++) {
    var f = frames[i], start = Math.max(from, f.at);
    if (f.at + f.data.length > start) f.data.copy(chunk, start - from, start - f.at, Math.min(f.data.length, to - f.at));
  }
  return chunk;
};
/** The first of the frames (in the order of the file) at or after an offset. */
function place(frames, at) {
  var low = 0, high = frames.length;
  while (low < high) { var mid = (low + high) >> 1; if (frames[mid].at < at) low = mid + 1; else high = mid; }
  return low;
}

/** p: { profile, gains, number }: the profile (sound.js; none or unknown: the sound as it is) and the track that plays (Matroska's number; none: all). */
function setSound(file, p) {
  var key = JSON.stringify([p.profile, p.gains]), profile = soundOf.profileOf(p.profile, p.gains);
  if (key !== file.soundKey) {
    file.soundKey = key;
    file.frames = [];
    if (file.sound) dropSound(file);
    file.sound = profile && { profile: profile, tracks: {}, spent: 0, count: 0 };
  }
  file.soundTrack = +p.number || null;
}
function dropSound(file) {
  var tracks = file.sound.tracks;
  file.sound = null;
  Object.keys(tracks).forEach(function (n) { tracks[n].close(); });
}
/** payload: { url (the pass-through's), profile, gains, number }: another profile or track while a video plays. It counts for what the player loads from now on. */
function sound(payload, done) {
  var file = fileOf((payload || {}).url);
  if (!file) return done({ returnValue: false, errorText: 'unknown file' });
  setSound(file, payload);
  done({ returnValue: true });
}
/** Whether the frames of a track can be changed. */
function changeable(t) { return /^A_E?AC3/.test(t.codec) && (!t.packing ? t.packing === null : !!t.packing.strip); }

/** The frames of a block's data, as [from, to] in it; null when its sizes make no sense. lacing: 0 none, 1 Xiph, 2 fixed, 3 EBML. */
function framesIn(data, lacing) {
  if (!lacing) return [[0, data.length]];
  var n = data[0], at = 1, sizes = [], sum = 0, i;
  if (lacing === 2) for (i = 0; i < n; i++) sizes.push((data.length - 1) / (n + 1));
  else if (lacing === 1) for (i = 0; i < n; i++) { var size = 0, b; do { b = data[at++]; size += b; } while (b === 255); sizes.push(size); }
  else for (i = 0; i < n; i++) {
    var v = mkv.vint(data, at);
    if (!v) return null;
    at += v.length;
    // The first size as it is, then the difference to the one before, around the middle of what its length can hold.
    sizes.push(i ? sizes[i - 1] + v.value - (Math.pow(2, 7 * v.length - 1) - 1) : v.value);
  }
  for (i = 0; i < n; i++) sum += sizes[i];
  sizes.push(data.length - at - sum);
  return sizes.every(function (s) { return s > 0 && s % 1 === 0; }) ? sizes.map(function (s) { at += s; return [at - s, at]; }) : null;
}

// ---- reading subtitles out of the passing bytes ----

/**
 * One answer of the source, from absolute offset `start`. Walks its Matroska elements as they pass: the head (first
 * megabyte) is kept until the tracks are known; of the clusters only the blocks of text and PGS subtitle tracks are kept.
 */
function Tap(file, start, total) {
  this.file = file;
  if (total) file.size = total;
  this.pos = start;          // absolute offset of the next byte to come
  this.cursor = start;       // absolute offset of the next element header
  this.buf = Buffer.alloc(0); // the bytes from cursor to pos (those still needed)
  this.synced = start === 0;
  this.clusterTime = null;
  this.total = total;
  // The player reconnects mid-cluster (full buffer, chunked loading): an answer that starts where an earlier one
  // stopped goes on from that one's place, or the subtitles up to the next cluster would be lost.
  // (Its cursor may lie past its end, inside a video block it skips.)
  this.from = start;
  var prev = start > 0 && file.taps.filter(function (t) { return t.synced && !t.collect && t.from < start && start <= t.pos; }).pop();
  if (prev && start < prev.pos && start < prev.cursor) {
    // It starts inside what passed (a jump back, the jump after another sound profile): walked again from the next
    // cluster on, or the sound up to the earlier one's place would go by unchanged. No cluster until there: goes on from it.
    this.synced = false;
    this.resume = { at: prev.cursor, clusterTime: prev.clusterTime };
    this.mark = prev.mark;
    this.read = prev.read;
  } else if (prev) {
    this.cursor = prev.cursor;
    this.buf = prev.cursor < start ? prev.buf.slice(0, start - prev.cursor) : Buffer.alloc(0);
    this.synced = true;
    this.clusterTime = prev.clusterTime;
    this.mark = prev.mark;
    this.read = prev.read; // one read on: the window counts as loaded across the reconnect
  } else {
    this.read = { first: null, last: null }; // times (ms) of the first and latest cluster that passed
    file.reads.push(this.read);
    if (file.reads.length > 8) file.reads.shift();
  }
  this.hold = false; // the walk waits for the rest of something that may be sound
  this.out = start;  // absolute offset of the next byte for the player (Out)
  file.taps.push(this);
  if (file.taps.length > 8) file.taps.shift();
}

Tap.prototype.feed = function (chunk) {
  var file = this.file, chunkStart = this.pos;
  this.pos += chunk.length;
  if (file.meta === null && chunkStart <= file.headHave && chunkStart < HEAD) {
    if (!file.head) file.head = Buffer.alloc(HEAD);
    var prevHave = file.headHave;
    var n = chunk.copy(file.head, file.headHave, file.headHave - chunkStart, Math.min(chunk.length, HEAD - chunkStart));
    file.headHave += n;
    // Only run headOf when the head is full or a Cluster marker just arrived (avoids up to 64 full re-parses).
    // From 11 bytes back: the marker and the size after it (4 + 8 bytes) may be split between two chunks.
    var scanFrom = Math.max(0, prevHave - 11);
    if (file.headHave >= HEAD || file.head.indexOf(CLUSTER_MARK, scanFrom) !== -1) {
      var meta = mkv.headOf(file.head.subarray(0, file.headHave), file.headHave >= HEAD);
      if (meta || file.headHave >= HEAD) {
        file.meta = meta || false;
        file.head = null;
        if (meta && meta.tracks) {
          var map = {};
          for (var ti = 0; ti < meta.tracks.length; ti++) {
            var tr = meta.tracks[ti];
            if (tr.ass || tr.codec === PGS) map[tr.number] = tr;
          }
          file.subTracks = map;
        }
        settle(file);
      }
    }
  }
  if (this.pos <= this.cursor) return;
  var keepFrom = Math.max(this.cursor, chunkStart) - chunkStart, piece = chunk.slice(keepFrom);
  if (this.collect) {
    // A big element (an attached font) is gathered in parts and joined once, not copied again with every chunk.
    this.collect.parts.push(piece);
    this.collect.have += piece.length;
    if (this.collect.have < this.collect.need) return;
    this.buf = Buffer.concat(this.collect.parts);
    this.collect = null;
  } else this.buf = this.buf.length ? Buffer.concat([this.buf, piece]) : piece;
  while (this.step()) { /* walk */ }
};

Tap.prototype.end = function () {
  if (this.total && this.pos >= this.total) this.read.last = Infinity;
  settle(this.file);
};

Tap.prototype.skip = function (n) {
  this.cursor += n;
  this.buf = n < this.buf.length ? this.buf.slice(n) : Buffer.alloc(0);
};

Tap.prototype.lose = function () { this.synced = false; this.clusterTime = null; this.skip(1); };

/** One element at cursor; false when it needs more bytes. */
Tap.prototype.step = function () {
  var buf = this.buf;
  this.hold = false;
  if (!this.synced) {
    // A cluster: its id, a size, then its Timecode (or a CRC-32).
    var resume = this.resume, until = resume ? resume.at - this.cursor : Infinity;
    for (var i = buf.indexOf(CLUSTER_MARK); i >= 0 && i < until; i = buf.indexOf(CLUSTER_MARK, i + 1)) {
      var size = mkv.vint(buf, i + 4);
      if (!size || i + 4 + size.length >= buf.length) { if (buf.length - i < 16) { this.skip(i); return false; } continue; }
      var next = buf[i + 4 + size.length];
      if (next === 0xE7 || next === 0xBF) { this.skip(i); this.synced = true; this.resume = null; return true; }
    }
    if (until <= buf.length) { this.skip(until); this.synced = true; this.clusterTime = resume.clusterTime; this.resume = null; return true; }
    this.skip(Math.max(0, buf.length - 3));
    return false;
  }
  var id = mkv.vint(buf, 0, true), sz = id && mkv.vint(buf, id.length);
  if (!sz) { this.hold = buf.length < 12; if (!this.hold) this.lose(); return !this.hold; }
  if (id.length > 4 || !KNOWN_MAP[id.value]) { this.lose(); return true; }
  var hdr = id.length + sz.length, length = sz.value;
  if (id.value === ID.SEGMENT || id.value === ID.CLUSTER) {
    if (id.value === ID.CLUSTER) this.clusterTime = null;
    this.skip(hdr);
    return true;
  }
  if (length < 0) { this.lose(); return true; }
  if (id.value === ATTACHMENTS) { this.skip(hdr); return true; } // walked into: its files are fonts, maybe
  if (id.value === ATTACHED && length <= FONT_MAX) {
    if (buf.length < hdr + length) { this.collect = { parts: [buf], have: buf.length, need: hdr + length }; this.buf = Buffer.alloc(0); return false; }
    keepFont(this.file, buf.slice(hdr, hdr + length));
    this.skip(hdr + length);
    return true;
  }
  var meta = this.file.meta;
  if (id.value === ID.TIMECODE) {
    if (buf.length < hdr + length) return false;
    this.clusterTime = mkv.uint(buf, { start: hdr, end: hdr + length });
    if (meta) {
      var t = this.clusterTime * meta.scale;
      // The video's bit rate: bytes per second of video between two clusters at least 10 s apart.
      if (this.read.first === null || !this.mark) this.mark = { at: this.cursor, time: t };
      else if (t - this.mark.time >= 10000) this.file.need = (this.cursor - this.mark.at) * 8 / (t - this.mark.time) / 1000;
      if (this.read.first === null) this.read.first = t;
      this.read.last = Math.max(this.read.last, t);
      settle(this.file);
    }
    this.skip(hdr + length);
    return true;
  }
  if ((id.value === ID.SIMPLEBLOCK || id.value === ID.BLOCKGROUP) && meta && this.clusterTime !== null && length <= 1 << 20) {
    var subTracks = this.file.subTracks;
    if (!subTracks) {
      subTracks = {};
      for (var sti = 0; sti < meta.tracks.length; sti++) {
        var str = meta.tracks[sti];
        if (str.ass || str.codec === PGS) subTracks[str.number] = str;
      }
      this.file.subTracks = subTracks;
    }
    // The track number: first in a SimpleBlock; in a BlockGroup first in its Block (usually first or second child).
    var at = hdr;
    if (id.value === ID.BLOCKGROUP) {
      var pos = hdr, endBg = Math.min(buf.length, hdr + length);
      at = -1;
      for (var tries = 0; tries < 3 && pos < endBg; tries++) {
        var cid = mkv.vint(buf, pos, true), csz = cid && mkv.vint(buf, pos + cid.length);
        if (!csz) {
          if (buf.length < hdr + length && buf.length < pos + 12) { this.hold = true; return false; }
          break;
        }
        if (cid.value === ID.BLOCK) { at = pos + cid.length + csz.length; break; }
        if (csz.value < 0) break;
        pos += cid.length + csz.length + csz.value;
      }
    }
    var track = at >= 0 && mkv.vint(buf, at);
    if (at >= 0 && !track) { this.hold = true; return false; }
    var heard = track && this.file.sound && (!this.file.soundTrack || this.file.soundTrack === track.value) &&
      meta.tracks.filter(function (t) { return t.number === track.value && changeable(t); })[0];
    if (heard) {
      if (buf.length < hdr + length) { this.hold = true; return false; }
      this.change(buf.subarray(hdr, hdr + length), id.value, this.cursor + hdr, heard);
    }
    var wanted = track && subTracks[track.value];
    if (wanted || at < 0) {
      if (buf.length < hdr + length) return false;
      this.keep(buf.subarray(hdr, hdr + length), id.value, this.cursor);
    }
  }
  this.skip(hdr + length);
  return true;
};

/** A sound block, whole: its frames changed by the sound profile, for Out. Whatever goes wrong, the sound stays as it is. */
Tap.prototype.change = function (data, eid, offset, track) {
  var file = this.file, sound = file.sound, block = mkv.parseBlock(data, eid, file.meta.scale);
  var inside = block && block.data.byteOffset - data.byteOffset, list = block && framesIn(block.data, data[inside - 1] >> 1 & 3), at = offset + inside;
  if (!list || at < this.out) return; // its start is with the player already
  var known = file.frames[place(file.frames, at)];
  if (known && known.at < at + block.data.length) return; // loaded once more
  var time = (this.clusterTime + block.time) * file.meta.scale, strip = track.packing ? track.packing.strip : Buffer.alloc(0), began = Date.now();
  try {
    var coder = sound.tracks[track.number];
    if (!coder) coder = sound.tracks[track.number] = new soundOf.Track(sound.profile);
    if (Math.abs(time - coder.next) > soundOf.FRAME_MS) coder.close(); // a jump: nothing of the old place may sound here
    coder.next = time + list.length * soundOf.FRAME_MS;
    list.forEach(function (f) {
      var changed = coder.frame(Buffer.concat([strip, block.data.subarray(f[0], f[1])]));
      if (!changed || !changed.slice(0, strip.length).equals(strip)) return;
      file.frames.splice(place(file.frames, at + f[0]), 0, { at: at + f[0], data: changed.slice(strip.length) });
      if (file.frames.length > FRAMES) file.frames.splice(at - file.frames[0].at > file.frames[file.frames.length - 1].at - at ? 0 : file.frames.length - 1, 1);
    });
  } catch (e) { return dropSound(file); }
  // A TV too slow for it (over half of the playing time, seen over 10 s of sound) plays the sound as it is.
  sound.spent += Date.now() - began;
  sound.count += list.length;
  if (sound.count > 300 && sound.spent > sound.count * soundOf.FRAME_MS / 2) dropSound(file);
};

/** An AttachedFile element's content: kept when it is a font (by its MIME type or name). */
function keepFont(file, el) {
  var name = '', mime = '', data = null;
  mkv.children(el, 0, el.length, function (x) {
    if (!x.whole) return false;
    if (x.id === 0x466E) name = el.toString('utf8', x.start, x.end);
    else if (x.id === 0x4660) mime = el.toString('utf8', x.start, x.end);
    else if (x.id === 0x465C) data = el.slice(x.start, x.end);
  });
  var size = file.fonts.reduce(function (n, f) { return n + f.data.length; }, 0);
  if (!data || !(/font|truetype|opentype/i.test(mime) || /\.(ttf|otf|ttc)$/i.test(name))) return;
  if (size + data.length > FONTS_MAX || file.fonts.some(function (f) { return f.name === name; })) return;
  file.fonts.push({ name: name, data: Buffer.from(data) });
}

/** A subtitle block: kept as an ASS Dialogue line of its track, or (PGS) as the picture data of one display set. */
Tap.prototype.keep = function (data, eid, offset) {
  var meta = this.file.meta, block = mkv.parseBlock(data, eid, meta.scale);
  var subTracks = this.file.subTracks;
  var track = block && !block.laced && (subTracks ? subTracks[block.track] : meta.tracks.filter(function (x) { return (x.ass || x.codec === PGS) && x.number === block.track; })[0]);
  if (!track) return;
  var start = (this.clusterTime + block.time) * meta.scale;
  if (track.codec === PGS) {
    var sets = this.file.pgs[track.number] || (this.file.pgs[track.number] = {}), bytes = mkv.unpack(block.data, track.packing, true);
    var pgsCounts = this.file.pgsCounts || (this.file.pgsCounts = {});
    if (bytes) {
      if (!(offset in sets)) pgsCounts[track.number] = (pgsCounts[track.number] || 0) + 1;
      sets[offset] = { time: start, data: Buffer.from(bytes) }; // a copy: a slice would keep the whole chunk of video around it in memory
      if (pgsCounts[track.number] > PGS_MAX) {
        // The blocks furthest from the one that just passed go (a tenth at a time), so what is loaded again after a jump back stays.
        Object.keys(sets).sort(function (a, b) { return Math.abs(b - offset) - Math.abs(a - offset); }).slice(0, PGS_MAX / 10).forEach(function (k) { delete sets[k]; pgsCounts[track.number]--; });
      }
    }
    return settle(this.file);
  }
  var text = mkv.unpack(block.data, track.packing);
  if (!text) return;
  var end = start + (block.duration !== null ? block.duration : 5000);
  var ssa = track.codec === 'S_TEXT/SSA', lines = this.file.lines[track.number] || (this.file.lines[track.number] = {}), times = mkv.assTime(start) + ',' + mkv.assTime(end) + ',';
  if (!/^S_TEXT\/(ASS|SSA)$/.test(track.codec)) {
    // SRT/WebVTT: the text itself; its line breaks become ASS's \N, <i> <b> <u> ASS's tags, other markup goes.
    var body = text.trim().replace(/<(\/?)([ibu])>/gi, function (m, close, tag) { return '{\\' + tag.toLowerCase() + (close ? 0 : 1) + '}'; })
      .replace(/<[^>]*>/g, '').replace(/\r?\n/g, '\\N');
    lines[offset] = { order: start, start: start, end: end, line: 'Dialogue: 0,' + times + 'Default,,0,0,0,,' + body };
  } else {
    // "ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text"
    var first = text.indexOf(','), second = first >= 0 ? text.indexOf(',', first + 1) : -1;
    if (second < 0) return;
    lines[offset] = { order: +text.slice(0, first), start: start, end: end,
      line: 'Dialogue: ' + (ssa ? 'Marked=0' : text.slice(first + 1, second) || '0') + ',' + times + text.slice(second + 1) };
  }
  settle(this.file);
};

/** Wakes the requests waiting on this file whose condition now holds. */
function settle(file) {
  if (!file.waiting.length) return;
  file.waiting = file.waiting.filter(function (w) { return !w.check(); });
}
function wait(file, ready, ms, done) {
  var timer = null, w = { check: function () { if (!ready()) return false; clearTimeout(timer); done(true); return true; } };
  if (w.check()) return;
  timer = setTimeout(function () { file.waiting = file.waiting.filter(function (x) { return x !== w; }); done(false); }, ms);
  file.waiting.push(w);
}

/** payload: { url (the pass-through's) }. As mkv.readTracks, from the head the player loads (no request of its own). */
function tracks(payload, done) {
  var file = fileOf((payload || {}).url);
  if (!file) return done({ returnValue: false, errorText: 'unknown file' });
  wait(file, function () { return file.meta !== null; }, WAIT_TRACKS, function () {
    if (file.meta) done({ returnValue: true, tracks: file.meta.tracks, video: file.meta.tracks.video, chapters: file.meta.chapters, fonts: file.fonts.length, size: file.size || 0 });
    else done({ returnValue: false, errorText: file.meta === false ? 'not a Matroska file' : 'the player did not load the head' });
  });
}

/**
 * payload: { url (the pass-through's), number (Matroska track number), from, to (ms), now (the player's time, ms),
 * newer (the number of lines the app has of this window: the answer waits until there are more, or the window is
 * complete) }. done({ returnValue: true, text (an ASS file with the lines of that window), complete } |
 * { returnValue: false, errorText }).
 * The player asks for a window every 30 s and keeps the lines it got until the next: the window is complete once the
 * player has loaded the video up to its end (at most LOOKAHEAD ahead of now). The TV loads only some tens of seconds
 * ahead, so a window is answered as soon as the next seconds are there (WAIT_SOON at most); the app then asks with
 * newer, so the service answers the moment a new line of the window passes (WAIT_FULL at most), and hands the
 * player the rest.
 */
function ass(payload, done) {
  var p = payload || {}, file = fileOf(p.url), number = +p.number, from = +p.from, to = +p.to;
  if (!file) return done({ returnValue: false, errorText: 'unknown file' });
  var countInWindow = function () {
    var lines = file.lines[number], n = 0;
    if (!lines) return 0;
    for (var k in lines) { var e = lines[k]; if (e.start < to && e.end > from) n++; }
    return n;
  };
  var newer = p.newer >= 0 ? function () { return countInWindow() > p.newer; } : null;
  windowed(file, p, function (covered, until) {
    var track = file.meta && (file.subTracks && file.subTracks[number] && file.subTracks[number].ass ? file.subTracks[number] : file.meta.tracks.filter(function (t) { return t.number === number && t.ass; })[0]);
    if (!track) return done({ returnValue: false, errorText: 'no ASS track ' + number });
    var lines = file.lines[number], events = [];
    if (lines) {
      for (var k in lines) { var e = lines[k]; if (e.start < to && e.end > from) events.push(e); }
    }
    events.sort(function (a, b) { return a.order - b.order; });
    var header = track.header.replace(/\[Events\][\s\S]*$/i, '').trim(), ssa = track.codec === 'S_TEXT/SSA';
    done({ returnValue: true, complete: covered(until), text: header + '\n\n[Events]\nFormat: ' + (ssa ? 'Marked' : 'Layer') + ', Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
      events.map(function (e) { return e.line; }).join('\n') + '\n' });
  }, newer);
}

/**
 * Waits as ass() describes for the window p.from-p.to; then(covered (end) → whether the player loaded up to end, until).
 * more: an extra condition that ends the wait (new lines), waiting up to WAIT_FULL; only: it alone ends it.
 */
function windowed(file, p, then, more, only) {
  var here = Math.max(+p.from, +p.now || 0), until = Math.min(+p.to, here + LOOKAHEAD);
  var covered = function (end) {
    return file.meta !== null && file.reads.some(function (r) { return r.first !== null && r.first <= here + 2000 && r.last >= end; });
  };
  var ready = more ? function () { return more() || (!only && covered(until)); } : function () { return covered(p.full ? until : Math.min(until, here + SOON)); };
  wait(file, ready, more || p.full ? WAIT_FULL : WAIT_SOON, function () { then(covered, until); });
}

/**
 * payload: as ass(), for a PGS track. done({ returnValue: true, sets: [{ time (ms), data (base64: the PGS segments of
 * one display set, without the "PG" headers) }] (the window's, and the last before it: it may still be on screen),
 * complete }). The app draws them (src/pgs.js).
 * newer (time of the newest set the app has): the answer waits until a later set of the window has passed whole
 * (a later cluster came), up to WAIT_FULL, so the app hears of each set the moment it can be drawn.
 */
function pgs(payload, done) {
  var p = payload || {}, file = fileOf(p.url), number = +p.number, from = +p.from, to = +p.to;
  if (!file) return done({ returnValue: false, errorText: 'unknown file' });
  // A set is whole once a later cluster passed: the blocks of one set lie in one cluster.
  var passed = function () {
    var max = -1, reads = file.reads;
    for (var i = 0; i < reads.length; i++) if (reads[i].last !== null && reads[i].last > max) max = reads[i].last;
    return max;
  };
  var newer = p.newer === undefined || p.newer === null ? null : function () {
    var all = file.pgs[number];
    if (!all) return false;
    var until = passed(), newerTime = +p.newer;
    for (var k in all) {
      var t = all[k].time;
      if (t > newerTime && t >= from && t < to && t < until) return true;
    }
    return false;
  };
  windowed(file, p, function (covered, until) {
    // Filter to [from, to) plus the single latest set before `from` BEFORE base64-encoding!
    var all = file.pgs[number], whole = newer ? passed() : Infinity;
    if (!all) return done({ returnValue: true, complete: covered(until), sets: [] });
    var bestBefore = -Infinity, inRangeKeys = [], beforeKeys = [];
    for (var k in all) {
      var t = all[k].time;
      if (t < from) {
        if (t > bestBefore) { bestBefore = t; beforeKeys = [+k]; }
        else if (t === bestBefore) beforeKeys.push(+k);
      } else if (t < to && t < whole) {
        inRangeKeys.push(+k);
      }
    }
    var result = [];
    if (beforeKeys.length) {
      beforeKeys.sort(function (a, b) { return a - b; });
      var bParts = beforeKeys.map(function (key) { return all[key].data; });
      result.push({ time: bestBefore, data: (bParts.length === 1 ? bParts[0] : Buffer.concat(bParts)).toString('base64') });
    }
    if (inRangeKeys.length) {
      inRangeKeys.sort(function (a, b) { return a - b; });
      var byTime = {};
      for (var i = 0; i < inRangeKeys.length; i++) {
        var entry = all[inRangeKeys[i]];
        (byTime[entry.time] = byTime[entry.time] || []).push(entry.data);
      }
      var times = Object.keys(byTime).map(Number).sort(function (a, b) { return a - b; });
      for (var j = 0; j < times.length; j++) {
        var parts = byTime[times[j]];
        result.push({ time: times[j], data: (parts.length === 1 ? parts[0] : Buffer.concat(parts)).toString('base64') });
      }
    }
    done({ returnValue: true, complete: covered(until), sets: result });
  }, newer, true);
}

// ---- speed: what the connection delivers against what the video needs ----

/** Counts the bytes the source sent, per second of wall time (the last 10 kept). */
function arrived(file, n) {
  var sec = Math.floor(Date.now() / 1000), last = file.arrivals[file.arrivals.length - 1];
  if (last && last.sec === sec) last.bytes += n; else file.arrivals.push({ sec: sec, bytes: n });
  if (file.arrivals.length > 10) file.arrivals.shift();
}
/**
 * payload: { url (the pass-through's) }. done({ returnValue: true, down, need } (Mbit/s; down over the last 5 whole
 * seconds, null when nothing came; need null until 10 s of video passed)). Meant for while the player buffers:
 * then it reads as fast as the connection allows.
 */
function speed(payload, done) {
  var file = fileOf((payload || {}).url);
  if (!file) return done({ returnValue: false, errorText: 'unknown file' });
  var now = Math.floor(Date.now() / 1000), bytes = 0;
  // Over the last 5 whole seconds, or fewer when the bytes began to come only since.
  var since = Math.max(now - 5, file.arrivals.length ? file.arrivals[0].sec : now), seconds = Math.max(1, now - since);
  file.arrivals.forEach(function (a) { if (a.sec < now && a.sec >= since) bytes += a.bytes; });
  // What the video needs: its size over its length (from the head), else what passed of it (Tap).
  var need = file.size && file.meta && file.meta.duration ? file.size * 8 / file.meta.duration / 1000 : file.need;
  done({ returnValue: true, down: bytes ? bytes * 8 / seconds / 1e6 : null, need: need || null, status: file.status || null });
}

/** How many requests went to the source for a file (for checks on the TV). */
function stats(payload, done) {
  var file = fileOf((payload || {}).url);
  done(file ? { returnValue: true, requests: file.requests, reads: file.reads, sound: file.sound && { frames: file.sound.count, ms: file.sound.spent }, lines: Object.keys(file.lines).map(function (n) { return n + ':' + Object.keys(file.lines[n]).length; }) }
    : { returnValue: false, errorText: 'unknown file' });
}

module.exports = { open: open, tracks: tracks, ass: ass, pgs: pgs, speed: speed, sound: sound, stats: stats, fileOf: fileOf, mayFollow: mayFollow, Tap: Tap, files: files };
