// The pass-through: the TV's player loads the video from this service (http://127.0.0.1:11471/v/<token>/<name>)
// instead of from its source, and the service forwards every request as it is and hands back the answer as it
// comes. On the way through it reads the ASS/SSA subtitles out of the bytes: the TV's own renderer shows their
// style tags ({\fad…}) as text, so the player draws them itself (src/player.js). The source gets exactly the
// requests it would get without the pass-through: nothing here asks it for anything of its own (Usenet providers
// count every request).
'use strict';
var http = require('http');
var https = require('https');
var urlLib = require('url');
var crypto = require('crypto');
var mkv = require('./mkv.js');
var ID = mkv.ID;

var PORT = 11471, HEAD = 1 << 20, KEEP = 4, PGS = 'S_HDMV/PGS';
// Fonts attached to the file (for ASS styling): kept up to FONT_MAX each, FONTS_MAX together.
var ATTACHMENTS = 0x1941A469, ATTACHED = 0x61A7, FONT_MAX = 20 << 20, FONTS_MAX = 48 << 20;
var LOOKAHEAD = 36000, SOON = 8000, WAIT_SOON = 2500, WAIT_FULL = 30000, WAIT_TRACKS = 20000;
// The element ids the walk through the passing bytes expects; anything else means it lost its place.
var KNOWN = [ID.EBML, ID.SEGMENT, ID.SEEKHEAD, ID.INFO, ID.TRACKS, ID.CUES, ID.CLUSTER, ID.TIMECODE, ID.SIMPLEBLOCK, ID.BLOCKGROUP,
  0xEC, 0xBF, 0x1254C367, 0x1043A770, ATTACHMENTS, ATTACHED, 0xA7, 0xAB, 0x5854, 0xAF]; // Void, CRC-32, Tags, Chapters, Attachments, AttachedFile, Position, PrevSize, SilentTracks, EncryptedBlock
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

/** payload: { url (http/https) }. done({ returnValue: true, url (the pass-through's) } | { returnValue: false, errorText }). */
function open(payload, done) {
  var url = String((payload || {}).url || ''), u = urlLib.parse(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return done({ returnValue: false, errorText: 'not http' });
  start(function (error) {
    if (error) return done({ returnValue: false, errorText: String(error.message || error) });
    var token = order.filter(function (t) { return files[t].url === url; })[0];
    if (!token) {
      token = crypto.randomBytes(12).toString('hex');
      files[token] = { url: url, head: null, headHave: 0, meta: null, lines: {}, reads: [], taps: [], waiting: [], pgs: {}, fonts: [], requests: 0, arrivals: [], need: null, status: null };
      order.push(token);
      while (order.length > KEEP) delete files[order.shift()];
    }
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
  forward(file, file.url, req, res, headers, 0);
}

function forward(file, url, req, res, headers, hops) {
  var u = urlLib.parse(url), lib = u.protocol === 'https:' ? https : http, closed = false;
  file.requests++;
  var up = lib.request({ hostname: u.hostname, port: u.port, path: u.path, method: req.method, headers: Object.assign({}, headers, { host: u.host }) }, function (answer) {
    // A redirect is followed here, as the player would.
    if (answer.statusCode >= 300 && answer.statusCode < 400 && answer.headers.location && hops < 8) {
      answer.resume();
      return forward(file, urlLib.resolve(url, answer.headers.location), req, res, headers, hops + 1);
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
    answer.on('data', function (chunk) {
      arrived(file, chunk.length);
      if (tap) try { tap.feed(chunk); } catch (e) { tap = null; } // reading subtitles never gets in the way of the video
      if (!res.write(chunk)) { answer.pause(); res.once('drain', function () { answer.resume(); }); }
    });
    answer.on('end', function () { if (tap) tap.end(); res.end(); });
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
  if (prev) {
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
  file.taps.push(this);
  if (file.taps.length > 8) file.taps.shift();
}

Tap.prototype.feed = function (chunk) {
  var file = this.file, chunkStart = this.pos;
  this.pos += chunk.length;
  if (file.meta === null && chunkStart <= file.headHave && chunkStart < HEAD) {
    if (!file.head) file.head = Buffer.alloc(HEAD);
    var n = chunk.copy(file.head, file.headHave, file.headHave - chunkStart, Math.min(chunk.length, HEAD - chunkStart));
    file.headHave += n;
    var meta = mkv.headOf(file.head.slice(0, file.headHave), file.headHave >= HEAD);
    if (meta || file.headHave >= HEAD) { file.meta = meta || false; file.head = null; settle(file); }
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
  if (!this.synced) {
    // A cluster: its id, a size, then its Timecode (or a CRC-32).
    for (var i = buf.indexOf(CLUSTER_MARK); i >= 0; i = buf.indexOf(CLUSTER_MARK, i + 1)) {
      var size = mkv.vint(buf, i + 4);
      if (!size || i + 4 + size.length >= buf.length) { if (buf.length - i < 16) { this.skip(i); return false; } continue; }
      var next = buf[i + 4 + size.length];
      if (next === 0xE7 || next === 0xBF) { this.skip(i); this.synced = true; return true; }
    }
    this.skip(Math.max(0, buf.length - 3));
    return false;
  }
  var id = mkv.vint(buf, 0, true), sz = id && mkv.vint(buf, id.length);
  if (!sz) { if (buf.length >= 12) this.lose(); return buf.length >= 12; }
  if (id.length > 4 || KNOWN.indexOf(id.value) < 0) { this.lose(); return true; }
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
      if (this.read.first === null) this.mark = { at: this.cursor, time: t };
      else if (t - this.mark.time >= 10000) this.file.need = (this.cursor - this.mark.at) * 8 / (t - this.mark.time) / 1000;
      if (this.read.first === null) this.read.first = t;
      this.read.last = t;
      settle(this.file);
    }
    this.skip(hdr + length);
    return true;
  }
  if ((id.value === ID.SIMPLEBLOCK || id.value === ID.BLOCKGROUP) && meta && this.clusterTime !== null && length <= 1 << 20) {
    // The track number: first in a SimpleBlock; in a BlockGroup first in its Block (almost always its first child).
    var at = hdr;
    if (id.value === ID.BLOCKGROUP) {
      var cid = mkv.vint(buf, hdr, true), csz = cid && mkv.vint(buf, hdr + cid.length);
      if (!csz) return buf.length < hdr + 12 ? false : (this.skip(hdr + length), true);
      at = cid.value === ID.BLOCK ? hdr + cid.length + csz.length : -1;
    }
    var track = at >= 0 && mkv.vint(buf, at);
    if (at >= 0 && !track) return false;
    var wanted = track && meta.tracks.filter(function (x) { return (x.ass || x.codec === PGS) && x.number === track.value; })[0];
    if (wanted || at < 0) {
      if (buf.length < hdr + length) return false;
      this.keep(buf.slice(hdr, hdr + length), id.value, this.cursor);
    }
  }
  this.skip(hdr + length);
  return true;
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
  var track = block && !block.laced && meta.tracks.filter(function (x) { return (x.ass || x.codec === PGS) && x.number === block.track; })[0];
  if (!track) return;
  var start = (this.clusterTime + block.time) * meta.scale;
  if (track.codec === PGS) {
    var sets = this.file.pgs[track.number] || (this.file.pgs[track.number] = {}), bytes = mkv.unpack(block.data, track.packing, true);
    if (bytes) sets[offset] = { time: start, data: bytes };
    var keys = Object.keys(sets);
    if (keys.length > 4000) delete sets[keys[0]]; // blocks: a film has some thousand; the oldest read go first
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
    return settle(this.file);
  }
  // "ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text"
  var first = text.indexOf(','), second = first >= 0 ? text.indexOf(',', first + 1) : -1;
  if (second < 0) return;
  lines[offset] = { order: +text.slice(0, first), start: start, end: end,
    line: 'Dialogue: ' + (ssa ? 'Marked=0' : text.slice(first + 1, second) || '0') + ',' + times + text.slice(second + 1) };
  settle(this.file);
};

/** Wakes the requests waiting on this file whose condition now holds. */
function settle(file) {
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
    if (file.meta) done({ returnValue: true, tracks: file.meta.tracks, chapters: file.meta.chapters, fonts: file.fonts.length });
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
  var inWindow = function () {
    var lines = file.lines[number] || {};
    return Object.keys(lines).map(function (k) { return lines[k]; }).filter(function (e) { return e.start < to && e.end > from; });
  };
  var newer = p.newer >= 0 ? function () { return inWindow().length > p.newer; } : null;
  windowed(file, p, function (covered, until) {
    var track = file.meta && file.meta.tracks.filter(function (t) { return t.number === number && t.ass; })[0];
    if (!track) return done({ returnValue: false, errorText: 'no ASS track ' + number });
    var events = inWindow().sort(function (a, b) { return a.order - b.order; });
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
  var passed = function () { return Math.max.apply(null, file.reads.map(function (r) { return r.last === null ? -1 : r.last; }).concat(-1)); };
  var newer = p.newer === undefined || p.newer === null ? null : function () {
    var all = file.pgs[number] || {}, until = passed();
    return Object.keys(all).some(function (k) { var t = all[k].time; return t > +p.newer && t >= from && t < to && t < until; });
  };
  windowed(file, p, function (covered, until) {
    // A muxer may put each segment of a display set in a block of its own: the blocks of one time (in file order) are one set.
    var all = file.pgs[number] || {}, byTime = {};
    Object.keys(all).sort(function (a, b) { return a - b; }).forEach(function (k) { (byTime[all[k].time] = byTime[all[k].time] || []).push(all[k].data); });
    var sets = Object.keys(byTime).map(function (t) { return { time: +t, data: Buffer.concat(byTime[t]).toString('base64') }; }).sort(function (a, b) { return a.time - b.time; });
    var before = sets.filter(function (s) { return s.time < from; }).slice(-1), whole = newer ? passed() : Infinity;
    done({ returnValue: true, complete: covered(until), sets: before.concat(sets.filter(function (s) { return s.time >= from && s.time < to && s.time < whole; })) });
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
  done(file ? { returnValue: true, requests: file.requests, reads: file.reads, lines: Object.keys(file.lines).map(function (n) { return n + ':' + Object.keys(file.lines[n]).length; }) }
    : { returnValue: false, errorText: 'unknown file' });
}

module.exports = { open: open, tracks: tracks, ass: ass, pgs: pgs, speed: speed, stats: stats, fileOf: fileOf, Tap: Tap, files: files };
