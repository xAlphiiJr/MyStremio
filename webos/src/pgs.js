// PGS (Blu-ray picture) subtitles of a file, drawn by the app: the TV cannot draw them at all. The webOS service
// picks their display sets out of the video passing its pass-through (service/passthrough.js, "videoPgs"); this
// decodes them and paints the one on screen at the player's time onto a canvas over the video.
(function () {
  'use strict';

  /** The segments of one display set (Matroska keeps them without the "PG" headers): [{ type, data }]. */
  function segments(bytes) {
    var list = [];
    for (var pos = 0; pos + 3 <= bytes.length;) {
      var size = (bytes[pos + 1] << 8) | bytes[pos + 2];
      list.push({ type: bytes[pos], data: bytes.subarray(pos + 3, pos + 3 + size) });
      pos += 3 + size;
    }
    return list;
  }
  var MAX = 4096; // widest and highest picture drawn (4K); a damaged file can claim 65535 x 65535, 4 GB
  function u16(d, i) { return (d[i] << 8) | d[i + 1]; }

  /** A palette entry (Y, Cr, Cb, alpha; BT.709) as RGBA packed for a Uint32Array (little-endian ABGR). */
  function rgba(y, cr, cb, a) {
    var clamp = function (v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); };
    var r = clamp(y + 1.5748 * (cr - 128)), g = clamp(y - 0.1873 * (cb - 128) - 0.4681 * (cr - 128)), b = clamp(y + 1.8556 * (cb - 128));
    return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }

  /** Run-length coded object pixels to palette indexes. */
  function decodeRle(data, width, height) {
    var out = new Uint8Array(width * height), i = 0, p = 0, x = 0, y = 0;
    while (i < data.length && y < height) {
      var b = data[i++], len = 1, color = b;
      if (b === 0) {
        var f = data[i++];
        if (f === 0) { x = 0; y++; p = y * width; continue; } // end of line
        len = f & 0x3F;
        if (f & 0x40) len = (len << 8) | data[i++];
        color = f & 0x80 ? data[i++] : 0;
      }
      for (var k = 0; k < len && x < width; k++, x++) out[p++] = color;
    }
    return out;
  }

  /**
   * The screen a display set makes, given the state (palettes and objects) the sets before it left: { width, height,
   * objects: [{ x, y, width, height, pixels, palette }] } (no objects: nothing on screen). Updates state.
   */
  function compose(set, state) {
    var screen = null;
    segments(set.bytes).forEach(function (s) {
      var d = s.data;
      if (s.type === 0x16) { // presentation composition
        var compState = d[7];
        if (compState & 0x80) { state.palettes = {}; state.objects = {}; } // epoch start
        screen = { width: u16(d, 0), height: u16(d, 2), paletteId: d[9], objects: [] };
        for (var n = d[10], i = 11; n > 0; n--) {
          var o = { id: u16(d, i), x: u16(d, i + 4), y: u16(d, i + 6), crop: null };
          if (d[i + 3] & 0x40) { o.crop = { x: u16(d, i + 8), y: u16(d, i + 10), width: u16(d, i + 12), height: u16(d, i + 14) }; i += 8; }
          screen.objects.push(o);
          i += 8;
        }
      } else if (s.type === 0x14) { // palette
        var palette = state.palettes[d[0]] || (state.palettes[d[0]] = new Uint32Array(256));
        for (var j = 2; j + 5 <= d.length; j += 5) palette[d[j]] = rgba(d[j + 1], d[j + 2], d[j + 3], d[j + 4]);
      } else if (s.type === 0x15) { // object, maybe in parts
        var id = u16(d, 0), seq = d[3], part = d.subarray(4);
        if (seq & 0x80) { state.objects[id] = { width: u16(part, 3), height: u16(part, 5), chunks: [part.subarray(7)], pixels: null }; }
        else if (state.objects[id]) state.objects[id].chunks.push(part);
        if (state.objects[id]) state.objects[id].pixels = null;
      }
    });
    return screen;
  }

  /** A renderer on a canvas inside container. */
  function create(container) {
    var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    canvas.className = 'pgs';
    container.appendChild(canvas);
    var sets = [], shown; // sets: sorted by time, { time, bytes }; shown: the one drawn (null: none yet at this time, undefined: draw anew)

    var byTime = {};
    function add(list) {
      var changed = false;
      for (var li = 0; li < list.length; li++) {
        var s = list[li], had = byTime[s.time];
        // Estimate decoded length before running atob() to skip known sets in O(1).
        var estLen = Math.floor(s.data.length * 3 / 4);
        if (had && had.bytes.length >= estLen) continue;
        var raw = atob(s.data);
        if (had && had.bytes.length >= raw.length) continue;
        var bytes = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        if (had) { had.bytes = bytes; }
        else { var entry = { time: s.time, bytes: bytes }; byTime[s.time] = entry; sets.push(entry); }
        changed = true;
        // Only a set up to the one on screen can change it; the ones to come must not have it decoded again.
        if (!shown || s.time <= shown.time) shown = undefined;
      }
      if (!changed) return;
      sets.sort(function (a, b) { return a.time - b.time; });
      if (sets.length > 1500) {
        var dropped = sets.slice(0, sets.length - 1500);
        for (var d = 0; d < dropped.length; d++) delete byTime[dropped[d].time];
        sets = sets.slice(-1500);
      }
    }

    /** Paints the set on screen at time (ms). */
    function draw(time) {
      // Binary search for latest set with set.time <= time.
      var lo = 0, hi = sets.length - 1, index = -1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (sets[mid].time <= time) { index = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      var set = index < 0 ? null : sets[index];
      if (set === shown) return;
      shown = set;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (index < 0) return;
      // The state at this set: replayed from the last epoch start (or acquisition point) before it.
      var from = index;
      while (from > 0 && !(segments(sets[from].bytes).some(function (s) { return s.type === 0x16 && (s.data[7] & 0xC0); }))) from--;
      var state = { palettes: {}, objects: {} }, screen = null;
      for (var k = from; k <= index; k++) screen = compose(sets[k], state) || screen;
      if (!screen || !screen.objects.length || screen.width > MAX || screen.height > MAX) return;
      if (canvas.width !== screen.width || canvas.height !== screen.height) { canvas.width = screen.width; canvas.height = screen.height; }
      var palette = state.palettes[screen.paletteId];
      if (!palette) return;
      screen.objects.forEach(function (o) {
        var obj = state.objects[o.id];
        if (!obj || !obj.width || !obj.height || obj.width > MAX || obj.height > MAX) return;
        var rle = obj.chunks.length === 1 ? obj.chunks[0] : concat(obj.chunks);
        var pixels = decodeRle(rle, obj.width, obj.height), image = ctx.createImageData(obj.width, obj.height);
        var out = new Uint32Array(image.data.buffer);
        for (var p = 0; p < pixels.length; p++) out[p] = palette[pixels[p]];
        var c = o.crop || { x: 0, y: 0, width: obj.width, height: obj.height };
        ctx.putImageData(image, o.x - c.x, o.y - c.y, c.x, c.y, c.width, c.height);
      });
    }

    return {
      add: add,
      draw: draw,
      count: function () { return sets.length; },
      opacity: function (percent) { canvas.style.opacity = percent / 100; },
      clear: function () { sets = []; byTime = {}; shown = undefined; ctx.clearRect(0, 0, canvas.width, canvas.height); },
      destroy: function () { canvas.remove(); },
    };
  }
  function concat(chunks) {
    var size = chunks.reduce(function (n, c) { return n + c.length; }, 0), out = new Uint8Array(size), at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  window.Pgs = { create: create, decodeRle: decodeRle, compose: compose };
})();
