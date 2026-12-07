// The tracks of a Matroska (MKV/WebM) file, read from its head over HTTP: the TV plays the subtitles inside the file,
// but neither its browser engine nor its media service tells an app which there are. Only the track list goes back
// to the caller, never file content.
'use strict';
var http = require('http');
var https = require('https');
var parse = require('url').parse;

var HEAD = 1 << 20; // the Tracks element sits in the first kilobytes of almost every file; 1 MB leaves room
var ID = { EBML: 0x1A45DFA3, SEGMENT: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB, SEEKPOS: 0x53AC, TRACKS: 0x1654AE6B,
  CLUSTER: 0x1F43B675, ENTRY: 0xAE, TYPE: 0x83, CODEC: 0x86, LANG: 0x22B59C, BCP47: 0x22B59D, NAME: 0x536E };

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

/** The track entries of a Tracks element: [{ type: 'audio' | 'text', lang, label, codec }] in file order (video left out). */
function tracksOf(buf, tracks) {
  var list = [];
  children(buf, tracks.start, tracks.end, function (entry) {
    if (entry.id !== ID.ENTRY) return;
    var t = { type: null, lang: 'eng', label: '', codec: '' }, bcp47 = null; // Matroska's default language is English
    children(buf, entry.start, entry.end, function (e) {
      if (e.id === ID.TYPE) t.type = { 2: 'audio', 17: 'text' }[uint(buf, e)] || null;
      else if (e.id === ID.CODEC) t.codec = text(buf, e);
      else if (e.id === ID.LANG) t.lang = text(buf, e);
      else if (e.id === ID.BCP47) bcp47 = text(buf, e);
      else if (e.id === ID.NAME) t.label = text(buf, e);
    });
    if (bcp47) t.lang = bcp47;
    if (t.type) list.push(t);
  });
  return list;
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
  var req = lib.get({ hostname: u.hostname, port: u.port, path: u.path, headers: { Range: 'bytes=' + from + '-' + (from + length - 1), 'User-Agent': 'MyStremio-webOS' } }, function (res) {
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

/** payload: { url }. done({ returnValue: true, tracks } | { returnValue: false, errorText }). */
function readTracks(payload, done) {
  var url = String((payload || {}).url || '');
  var fail = function (error) { done({ returnValue: false, errorText: String((error && error.message) || error) }); };
  range(url, 0, HEAD, function (error, buf) {
    if (error) return fail(error);
    var found = scan(buf);
    if (!found) return fail('not a Matroska file');
    if (found.tracks) return done({ returnValue: true, tracks: found.tracks });
    range(url, found.at, 256 * 1024, function (error2, part) {
      var tracks = !error2 && element(part, 0);
      if (!tracks || tracks.id !== ID.TRACKS) return fail(error2 || 'no track list');
      done({ returnValue: true, tracks: tracksOf(part, tracks) });
    });
  });
}

module.exports = { readTracks: readTracks, scan: scan };
