// The tracks of a Matroska (MKV/WebM) file, read from its head over HTTP: the TV plays the subtitles inside the file,
// but neither its browser engine nor its media service tells an app which there are.
// readTracks reads them itself (a request for the first megabyte) when the video is not played through the
// pass-through (passthrough.js); the rest of this file is the parsing both use.
'use strict';
var http = require('http');
var https = require('https');
var zlib = require('zlib');
var parse = require('url').parse;

var HEAD = 1 << 20; // the Tracks element sits in the first kilobytes of almost every file; 1 MB leaves room
var ID = { EBML: 0x1A45DFA3, SEGMENT: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB, SEEKPOS: 0x53AC, TRACKS: 0x1654AE6B,
  CLUSTER: 0x1F43B675, ENTRY: 0xAE, TYPE: 0x83, CODEC: 0x86, LANG: 0x22B59C, BCP47: 0x22B59D, NAME: 0x536E,
  VIDEO: 0xE0, WIDTH: 0xB0, HEIGHT: 0xBA, COLOUR: 0x55B0, TRANSFER: 0x55BA, FRAMETIME: 0x23E383, ADDITION: 0x41E4, ADDITIONTYPE: 0x41E7, AUDIO: 0xE1, CHANNELS: 0x9F,
  NUMBER: 0xD7, FORCED: 0x55AA, HEARING: 0x55AB, COMMENTARY: 0x55AF, PRIVATE: 0x63A2, ENCODINGS: 0x6D80, ENCODING: 0x6240, COMPRESSION: 0x5034, ALGO: 0x4254, COMPSETTINGS: 0x4255, ENCRYPTION: 0x5035,
  INFO: 0x1549A966, SCALE: 0x2AD7B1, DURATION: 0x4489, CUES: 0x1C53BB6B, CUEPOINT: 0xBB, CUETIME: 0xB3, CUEPOS: 0xB7, CUETRACK: 0xF7, CUECLUSTER: 0xF1,
  CUERELATIVE: 0xF0, CHAPTERS: 0x1043A770, EDITION: 0x45B9, ATOM: 0xB6, CHAPSTART: 0x91, CHAPEND: 0x92, CHAPHIDDEN: 0x98, CHAPDISPLAY: 0x80, CHAPSTRING: 0x85, CUEDURATION: 0xB2, TIMECODE: 0xE7, SIMPLEBLOCK: 0xA3, BLOCKGROUP: 0xA0, BLOCK: 0xA1, BLOCKDURATION: 0x9B };

/** An EBML variable-length number at buf[pos]: { value, length }, value -1 for "unknown size"; null past the end. */
function vint(buf, pos, keepMarker) {
  if (pos >= buf.length) return null;
  var first = buf[pos], length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || pos + length > buf.length) return null;
  var value = keepMarker ? first : first & (0xFF >> length), allOnes = value === (0xFF >> length);
  for (var i = 1; i < length; i++) { value = value * 256 + buf[pos + i]; if (buf[pos + i] !== 0xFF) allOnes = false; }
  return { value: !keepMarker && allOnes ? -1 : value, length: length };
}
/** The element at buf[pos]: { id, start (of its data), end (of its data, or buf.length when unknown or cut off) }. */
function element(buf, pos) {
  var id = vint(buf, pos, true), size = id && vint(buf, pos + id.length);
  if (!size) return null;
  var start = pos + id.length + size.length;
  return { id: id.value, start: start, end: size.value < 0 ? buf.length : Math.min(buf.length, start + size.value), whole: size.value >= 0 && start + size.value <= buf.length };
}
function children(buf, from, to, each) {
  for (var pos = from, e; pos < to && (e = element(buf, pos)); pos = e.end) if (each(e) === false) break;
}
function uint(buf, e) { var v = 0; for (var i = e.start; i < e.end; i++) v = v * 256 + buf[i]; return v; }
function text(buf, e) { return buf.toString('utf8', e.start, e.end).replace(/\0+$/, ''); }

/**
 * How the frames of a track are packed (ContentEncodings): null = as they are, { zlib } or { strip: Buffer } (header
 * stripping), false = encrypted or unknown.
 */
function packingOf(buf, encodings) {
  var packing = null;
  children(buf, encodings.start, encodings.end, function (encoding) {
    if (encoding.id !== ID.ENCODING) return;
    children(buf, encoding.start, encoding.end, function (e) {
      if (e.id === ID.ENCRYPTION) packing = false;
      if (e.id !== ID.COMPRESSION || packing === false) return;
      var algo = 0, settings = Buffer.alloc(0); // zlib is Matroska's default
      children(buf, e.start, e.end, function (c) {
        if (c.id === ID.ALGO) algo = uint(buf, c);
        else if (c.id === ID.COMPSETTINGS) settings = Buffer.from(buf.slice(c.start, c.end)); // a copy: a slice keeps the whole head in memory
      });
      packing = packing === null && algo === 0 ? { zlib: true } : packing === null && algo === 3 ? { strip: settings } : false;
    });
  });
  return packing;
}

var PLAIN_HEADER = '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' +
  'Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1\n';

/**
 * The track entries of a Tracks element: [{ type: 'audio' | 'text', lang, label, codec, number, ass }] in file order
 * (video left out). ass: a text track the player draws itself as ASS (ASS/SSA, and SRT/WebVTT with PLAIN_HEADER,
 * through passthrough.js). Text tracks also carry the ASS
 * header (CodecPrivate) and their packing, not enumerable so they stay out of the list sent to the app.
 * forced / hearing / commentary: true when the file marks the track so (left out otherwise).
 * channels: of an audio track, 0 when the file does not say.
 * list.video: the first video track as { codec, profile (H.264/HEVC profile number, else null), fourcc, width, height, fps
 * (0 = not said), range ('Dolby Vision', 'HDR', 'HLG', 'SDR', '' = not said) }, or null.
 */
function tracksOf(buf, tracks) {
  var list = [], video = null;
  children(buf, tracks.start, tracks.end, function (entry) {
    if (entry.id !== ID.ENTRY) return;
    var t = { type: null, lang: 'eng', label: '', codec: '', number: 0, ass: false }, bcp47 = null, header = '', packing = null, isVideo = false, raw = null, look = { width: 0, height: 0, fps: 0, range: '' }; // Matroska's default language is English
    children(buf, entry.start, entry.end, function (e) {
      if (e.id === ID.TYPE) { t.type = { 2: 'audio', 17: 'text' }[uint(buf, e)] || null; isVideo = uint(buf, e) === 1; }
      else if (e.id === ID.CODEC) t.codec = text(buf, e);
      else if (e.id === ID.LANG) t.lang = text(buf, e);
      else if (e.id === ID.BCP47) bcp47 = text(buf, e);
      else if (e.id === ID.NAME) t.label = text(buf, e);
      else if (e.id === ID.NUMBER) t.number = uint(buf, e);
      else if (e.id === ID.FORCED) { if (uint(buf, e)) t.forced = true; }
      else if (e.id === ID.HEARING) { if (uint(buf, e)) t.hearing = true; }
      else if (e.id === ID.COMMENTARY) { if (uint(buf, e)) t.commentary = true; }
      else if (e.id === ID.PRIVATE) { header = text(buf, e); raw = buf.slice(e.start, e.end); }
      else if (e.id === ID.ENCODINGS) packing = packingOf(buf, e);
      else if (e.id === ID.FRAMETIME) { if (uint(buf, e)) look.fps = Math.round(1e12 / uint(buf, e)) / 1000; } // ns per frame
      else if (e.id === ID.AUDIO) children(buf, e.start, e.end, function (a) { if (a.id === ID.CHANNELS) t.channels = uint(buf, a); });
      else if (e.id === ID.VIDEO) pictureOf(buf, e, look);
      else if (e.id === ID.ADDITION) children(buf, e.start, e.end, function (a) { if (a.id === ID.ADDITIONTYPE && /^dv[cvw]C$/.test(buf.toString('latin1', a.start, a.end))) look.range = 'Dolby Vision'; });
    });
    if (bcp47) t.lang = bcp47;
    // Plain text tracks (SRT, WebVTT) are handed over as ASS too, with a header of their own.
    if (/^S_TEXT\/(UTF8|ASCII|WEBVTT)$/.test(t.codec)) header = PLAIN_HEADER;
    t.ass = /^S_TEXT\/(ASS|SSA|UTF8|ASCII|WEBVTT)$/.test(t.codec) && !!header && packing !== false;
    Object.defineProperty(t, 'header', { value: header });
    Object.defineProperty(t, 'packing', { value: packing });
    if (t.type) list.push(t);
    if (isVideo && !video) video = Object.assign(videoOf(t.codec, raw || Buffer.alloc(0)), look);
  });
  Object.defineProperty(list, 'video', { value: video });
  return list;
}

/** Size and dynamic range (by the transfer function) of a Video element, into look. */
function pictureOf(buf, el, look) {
  children(buf, el.start, el.end, function (e) {
    if (e.id === ID.WIDTH) look.width = uint(buf, e);
    else if (e.id === ID.HEIGHT) look.height = uint(buf, e);
    else if (e.id === ID.COLOUR) children(buf, e.start, e.end, function (c) {
      if (c.id === ID.TRANSFER && !look.range) look.range = { 1: 'SDR', 6: 'SDR', 13: 'SDR', 14: 'SDR', 15: 'SDR', 16: 'HDR', 18: 'HLG' }[uint(buf, c)] || '';
    });
  });
}

/** A video track's format, from its codec id and CodecPrivate (avcC, hvcC, or BITMAPINFOHEADER for a FourCC). */
function videoOf(codec, raw) {
  var profile = raw.length < 2 ? null : codec === 'V_MPEG4/ISO/AVC' ? raw[1] : codec === 'V_MPEGH/ISO/HEVC' ? raw[1] & 31 : null;
  return { codec: codec, profile: profile, fourcc: codec === 'V_MS/VFW/FOURCC' ? raw.toString('latin1', 16, 20) : '' };
}

/**
 * Reads the head of a Matroska file: { tracks } when its Tracks element is in buf, { at } (absolute offset of the
 * Tracks element, from the SeekHead) when it lies further on, or null when buf is no Matroska file.
 */
function scan(buf) {
  var head = element(buf, 0);
  if (!head || head.id !== ID.EBML) return null;
  var segment = element(buf, head.end);
  if (!segment || segment.id !== ID.SEGMENT) return null;
  var found = null, at = null;
  children(buf, segment.start, buf.length, function (e) {
    if (e.id === ID.TRACKS && e.whole) { found = tracksOf(buf, e); return false; }
    if (e.id === ID.CLUSTER) return false; // past the header part
    if (e.id === ID.SEEKHEAD) children(buf, e.start, e.end, function (seek) {
      var id = null, pos = null;
      children(buf, seek.start, seek.end, function (x) {
        if (x.id === ID.SEEKID) id = uint(buf, x);
        else if (x.id === ID.SEEKPOS) pos = uint(buf, x);
      });
      if (id === ID.TRACKS && pos !== null) at = segment.start + pos;
    });
  });
  return found ? { tracks: found } : at !== null ? { at: at } : null;
}

/** GET bytes [from, from + length) of url, following redirects; done(error, buffer). */
function range(url, from, length, done, hops) {
  var u = parse(url), lib = u.protocol === 'https:' ? https : u.protocol === 'http:' ? http : null, chunks = [], size = 0, finished = false;
  var finish = function (error, buf) { if (!finished) { finished = true; done(error, buf); } };
  if (!lib) return finish(new Error('not http'));
  var req = lib.get({ hostname: u.hostname, port: u.port, auth: u.auth, path: u.path, headers: { Range: 'bytes=' + from + '-' + (from + length - 1), 'User-Agent': 'MyStremio-webOS' } }, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
      res.resume();
      return range(require('url').resolve(url, res.headers.location), from, length, finish, (hops || 0) + 1);
    }
    if (res.statusCode !== 206 && !(res.statusCode === 200 && from === 0)) { res.resume(); return finish(new Error('HTTP ' + res.statusCode)); }
    res.on('data', function (chunk) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= length) { req.abort(); finish(null, Buffer.concat(chunks).slice(0, length)); } // a server that ignores Range sends it all
    });
    res.on('end', function () { finish(null, Buffer.concat(chunks)); });
  });
  req.setTimeout(10000, function () { req.abort(); finish(new Error('timeout')); });
  req.on('error', function (error) { finish(error); });
}

/** payload: { url }. done({ returnValue: true, tracks, video (tracksOf) } | { returnValue: false, errorText }). */
function readTracks(payload, done) {
  var url = String((payload || {}).url || '');
  var fail = function (error) { done({ returnValue: false, errorText: String((error && error.message) || error) }); };
  range(url, 0, HEAD, function (error, buf) {
    if (error) return fail(error);
    var found = scan(buf);
    if (!found) return fail('not a Matroska file');
    if (found.tracks) return done({ returnValue: true, tracks: found.tracks, video: found.tracks.video });
    range(url, found.at, 256 * 1024, function (error2, part) {
      var tracks = !error2 && element(part, 0);
      if (!tracks || tracks.id !== ID.TRACKS) return fail(error2 || 'no track list');
      var list = tracksOf(part, tracks);
      done({ returnValue: true, tracks: list, video: list.video });
    });
  });
}

// ---- What the pass-through (passthrough.js) needs to read subtitles out of the bytes the player loads ----

/**
 * The head of a file, from its first bytes: { scale (ms per tick), duration (ms or null), tracks (tracksOf), chapters
 * (chaptersOf) }, or null until buf reaches the first cluster (final: buf is all there will be) with whole Tracks
 * (never: not a Matroska file).
 */
function headOf(buf, final) {
  var head = element(buf, 0), segment = head && head.id === ID.EBML && element(buf, head.end);
  if (!segment || segment.id !== ID.SEGMENT) return null;
  var scale = 1, duration = null, tracks = null, chapters = [], reached = false;
  children(buf, segment.start, buf.length, function (e) {
    if (e.id === ID.CLUSTER) reached = true;
    if (e.id === ID.CLUSTER || !e.whole) return false;
    if (e.id === ID.CHAPTERS && !chapters.length) chapters = chaptersOf(buf, e);
    if (e.id === ID.INFO) children(buf, e.start, e.end, function (x) {
      if (x.id === ID.SCALE) scale = uint(buf, x) / 1e6;
      if (x.id === ID.DURATION) duration = x.end - x.start === 4 ? buf.readFloatBE(x.start) : x.end - x.start === 8 ? buf.readDoubleBE(x.start) : null;
    });
    if (e.id === ID.TRACKS) tracks = tracksOf(buf, e);
  });
  // Chapters usually follow the tracks: the head is read up to the first cluster (or as far as it goes: final).
  return tracks && (reached || final) ? { scale: scale, duration: duration !== null ? duration * scale : null, tracks: tracks, chapters: chapters } : null;
}
/** The chapters of the first edition that has visible ones: [{ start, end (ms, null if not given), title }]. */
function chaptersOf(buf, el) {
  var list = [];
  children(buf, el.start, el.end, function (ed) {
    if (ed.id !== ID.EDITION || list.length) return;
    children(buf, ed.start, ed.end, function (a) {
      if (a.id !== ID.ATOM) return;
      var c = { start: null, end: null, title: '' }, hidden = false;
      children(buf, a.start, a.end, function (x) {
        if (x.id === ID.CHAPSTART) c.start = uint(buf, x) / 1e6;
        else if (x.id === ID.CHAPEND) c.end = uint(buf, x) / 1e6;
        else if (x.id === ID.CHAPHIDDEN) hidden = uint(buf, x) === 1;
        else if (x.id === ID.CHAPDISPLAY && !c.title) children(buf, x.start, x.end, function (d) { if (d.id === ID.CHAPSTRING) c.title = buf.toString('utf8', d.start, d.end); });
      });
      if (c.start !== null && !hidden) list.push(c);
    });
  });
  return list;
}

/** The Block inside a SimpleBlock or BlockGroup: { track, time (ticks from its cluster), laced, duration (ms or null), data } or null. */
function parseBlock(b, eid, scale) {
  var data = eid === ID.SIMPLEBLOCK ? b : null, duration = null;
  if (eid === ID.BLOCKGROUP) children(b, 0, b.length, function (e) {
    if (e.id === ID.BLOCK && e.whole) data = b.slice(e.start, e.end);
    else if (e.id === ID.BLOCKDURATION) duration = uint(b, e) * scale;
  });
  var track = data && vint(data, 0);
  if (!track || data.length < track.length + 3) return null;
  return { track: track.value, time: data.readInt16BE(track.length), laced: !!(data[track.length + 2] & 6), duration: duration, data: data.slice(track.length + 3) };
}
/** A frame of a packed track as text (as bytes with raw), or null. */
function unpack(data, packing, raw) {
  try { if (packing && packing.zlib) data = zlib.inflateSync(data, { maxOutputLength: 8 << 20 }); } catch (e) { return null; }
  if (packing && packing.strip) data = Buffer.concat([packing.strip, data]);
  return raw ? data : data.toString('utf8');
}
function assTime(ms) {
  var cs = Math.max(0, Math.floor(ms / 10)), two = function (n) { return ('0' + n).slice(-2); };
  return Math.floor(cs / 360000) + ':' + two(Math.floor(cs / 6000) % 60) + ':' + two(Math.floor(cs / 100) % 60) + '.' + two(cs % 100);
}

module.exports = { readTracks: readTracks, scan: scan, headOf: headOf, children: children, parseBlock: parseBlock, unpack: unpack, assTime: assTime, vint: vint, uint: uint, ID: ID };
