// Sound profiles: Dolby Digital (AC-3, E-AC-3) frames decoded, changed and encoded again at exactly their old size, so
// the file around them keeps its layout and passthrough.js can swap them in the passing bytes. Every frame stands alone
// for the TV's decoder: one that cannot be changed simply stays as it was.
// ac3.wasm: FFmpeg's AC-3 coders, taken unchanged out of the npm package @mediabunny/ac3 1.66.8 (its README names the
// sources and the build; THIRD_PARTY_NOTICES.md). It needs WebAssembly SIMD: Node 16.4+, webOS 24 and later.
'use strict';
var fs = require('fs');
var path = require('path');

var SAMPLES = 1536, RATE = 48000, FRAME_MS = 32;
var MAX_GAIN = 12, STEP = 64; // the limiter looks one step (1.3 ms) ahead

// ---- the codec ----

var codec = null; // the module's functions; false: this TV cannot run it
function load() {
  if (codec !== null) return codec;
  try {
    var none = function () { return 0; }, memory = null;
    var stop = function () { throw new Error('ac3.wasm stopped'); };
    var env = { a: none, b: none, c: none, d: Date.now, e: none, f: stop, h: none, i: none, j: stop, k: none, l: none, n: none, o: none, p: none, q: none,
      g: function (fd, list, n, written) { // FFmpeg's log goes nowhere, but must count as written or it is tried forever
        var v = new DataView(memory.buffer), all = 0;
        for (var i = 0; i < n; i++) all += v.getUint32(list + 8 * i + 4, true);
        v.setUint32(written, all, true);
        return 0;
      },
      m: function (size) { // the heap grows
        try { memory.grow(Math.ceil(((size >>> 0) - memory.buffer.byteLength) / 65536)); return 1; } catch (e) { return 0; }
      } };
    var x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(__dirname, 'ac3.wasm'))), { a: env }).exports;
    memory = x.r;
    x.s();
    // The export names are the package's, shortened by its build.
    codec = { memory: memory, zero: BigInt(0), decoder: x.t, packet: x.v, send: x.w, receive: x.y, plane: x.A, channels: x.B, rate: x.C, samples: x.D, closeDecoder: x.G,
      encoder: x.I, input: x.K, encode: x.L, encoded: x.N, closeEncoder: x.Q };
  } catch (e) { codec = false; }
  return codec;
}

/** What the header of a frame says: { eac3, size (bytes), channels, level (dialogue level as a gain) }, or null for a kind left alone. */
function frameOf(b) {
  if (b.length < 8 || b[0] !== 0x0B || b[1] !== 0x77) return null;
  var id = b[5] >> 3, acmod, lfe, dialog, size;
  if (id <= 8) {
    var code = b[4] & 63;
    if (b[4] >> 6 || code > 37) return null; // 48 kHz only
    size = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640][code >> 1] * 4;
    acmod = b[6] >> 5;
    // Mix levels sit between the channel mode and the LFE flag.
    var at = 51 + ((acmod & 1) && acmod !== 1 ? 2 : 0) + (acmod & 4 ? 2 : 0) + (acmod === 2 ? 2 : 0);
    lfe = bits(b, at, 1); dialog = bits(b, at + 1, 5);
  } else if (id > 10 && id <= 16) {
    // An independent substream with six blocks at 48 kHz; the rest (7.1 with a second frame, short frames) stays as it is.
    if (b[2] >> 3 || b[4] >> 6 || (b[4] >> 4 & 3) !== 3) return null;
    size = (((b[2] & 7) << 8 | b[3]) + 1) * 2;
    acmod = b[4] >> 1 & 7; lfe = b[4] & 1; dialog = bits(b, 45, 5);
  } else return null;
  var channels = { 1: 1, 2: 2, 7: 5 }[acmod];
  if (!channels || (lfe && acmod !== 7)) return null;
  return { eac3: id > 10, size: size, channels: channels + lfe, level: Math.pow(10, -(31 - (dialog || 31)) / 20) };
}
function bits(b, at, n) {
  var v = 0;
  for (var i = 0; i < n; i++, at++) v = v << 1 | (b[at >> 3] >> (7 - (at & 7)) & 1);
  return v;
}

// ---- the profiles: the chains of audio_profile.rs on Windows (FFmpeg's pan, lowshelf, equalizer, sidechaincompress), so they sound the same ----

var EQUALIZER = [['low', 100, 0.5], ['octaves', 200, 2], ['octaves', 800, 2], ['octaves', 3100, 2], ['high', 6000, 0.5]];

/**
 * What a profile does, in this order, or null: untouched.
 *   gain: dB
 *   centre: [every other channel, the centre, how much of left and right joins it, the LFE] as factors
 *   bands: [[low | high | pass | peak | octaves, Hz, Q or octaves, dB]]
 *   level: { to, most, seconds }: brings whole scenes to this level (dB RMS), by at most this many dB
 *   squeeze: { threshold, makeup (dB), ratio, attack, release (ms), middle }: middle = how much the voices count for the level
 *   limit: the highest peak
 */
function profileOf(name, gains) {
  if (name === 'night') return { centre: [0.8, 1.25, 0.2, 0.4], bands: [['low', 90, 0.5, -3]], limit: 0.35,
    squeeze: { threshold: -35, ratio: 6, attack: 50, release: 500, makeup: 8.5, middle: 0.5 } };
  if (name === 'voices') return { centre: [0.4, 1.9, 0.55, 0.2], bands: [['pass', 100, 0.707, 0], ['peak', 250, 0.8, -3], ['peak', 2500, 0.7, 4]], limit: 0.95,
    squeeze: { threshold: -32, ratio: 2.5, attack: 60, release: 400, makeup: 3, middle: 0.3 } };
  if (name === 'steady') return { bands: [], limit: 0.95, level: { to: -18, most: 12, seconds: 0.8 },
    squeeze: { threshold: -30, ratio: 3, attack: 100, release: 1000, makeup: 3, middle: 0.5 } };
  if (name !== 'equalizer') return null;
  var bands = EQUALIZER.map(function (b, i) { return b.concat(Math.max(-MAX_GAIN, Math.min(MAX_GAIN, +(gains || [])[i] || 0))); }).filter(function (b) { return b[3]; });
  if (!bands.length) return null;
  return { bands: bands, limit: 0.95, gain: -Math.max.apply(null, [0].concat(bands.map(function (b) { return b[3]; }))) / 2 };
}
function linear(db) { return Math.pow(10, db / 20); }

/** One filter as FFmpeg's biquads build it: [type, Hz, Q or octaves, dB]. */
function biquad(b) {
  var type = b[0], w = 2 * Math.PI * b[1] / RATE, cos = Math.cos(w), sin = Math.sin(w), A = Math.pow(10, b[3] / 40);
  var al = type === 'octaves' ? sin * Math.sinh(Math.LN2 / 2 * b[2] * w / sin) : sin / (2 * b[2]), c;
  if (type === 'pass') c = [(1 + cos) / 2, -1 - cos, (1 + cos) / 2, 1 + al, -2 * cos, 1 - al];
  else if (type === 'low' || type === 'high') {
    var k = type === 'low' ? cos : -cos, r = 2 * Math.sqrt(A) * al, sign = type === 'low' ? 1 : -1;
    c = [A * (A + 1 - (A - 1) * k + r), sign * 2 * A * (A - 1 - (A + 1) * k), A * (A + 1 - (A - 1) * k - r), A + 1 + (A - 1) * k + r, sign * -2 * (A - 1 + (A + 1) * k), A + 1 + (A - 1) * k - r];
  } else c = [1 + al * A, -2 * cos, 1 - al * A, 1 + al / A, -2 * cos, 1 - al / A];
  return { b0: c[0] / c[3], b1: c[1] / c[3], b2: c[2] / c[3], a1: c[4] / c[3], a2: c[5] / c[3], z1: 0, z2: 0 };
}

/** The filters of one track, with their memory: run(planes) changes SAMPLES samples of each channel in place. */
function Filters(profile, channels) {
  this.p = profile;
  // Stereo gets a centre of its own while it is worked on: what left and right share.
  this.extra = channels === 2 && profile.centre ? new Float32Array(SAMPLES) : null;
  this.eq = [];
  for (var c = 0; c < channels + (this.extra ? 1 : 0); c++) this.eq.push(profile.bands.map(biquad));
  this.scene = 0; this.lift = 1;                    // the scene's level and what is done about it
  this.level = 0;                                   // the compressor's
  this.late = []; for (c = 0; c < channels; c++) this.late.push(new Float32Array(STEP)); // the limiter's
  this.need = this.held = 1;
}
Filters.prototype.run = function (out, level) {
  var p = this.p, n = out.length, x = this.extra ? out.concat(this.extra) : out, i, c, s;
  // Which channel is which: left, right, centre, (LFE,) left and right behind.
  var mono = n === 1, centre = mono ? 0 : 2, lfe = n === 6 ? 3 : -1, back = n - 2;
  if (p.centre) {
    var o = p.centre[0], main = p.centre[1], mid = p.centre[2];
    if (this.extra) this.extra.fill(0);
    for (i = 0; i < SAMPLES; i++) {
      var both = mono ? 0 : (x[0][i] + x[1][i]) * mid;
      for (c = 0; c < x.length; c++) x[c][i] = c === centre ? x[c][i] * main + both : x[c][i] * (c === lfe ? p.centre[3] : o);
    }
  }
  if (p.gain) for (c = 0, s = linear(p.gain); c < n; c++) for (i = 0; i < SAMPLES; i++) x[c][i] *= s;
  for (c = 0; c < x.length; c++) this.eq[c].forEach(function (f) {
    var d = x[c], z1 = f.z1, z2 = f.z2, b0 = f.b0, b1 = f.b1, b2 = f.b2, a1 = f.a1, a2 = f.a2;
    for (var k = 0; k < SAMPLES; k++) { var v = d[k], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; d[k] = y; }
    f.z1 = z1; f.z2 = z2;
  });
  if (p.level) {
    var sum = 0;
    for (c = 0; c < n; c++) if (c !== lfe) for (i = 0; i < SAMPLES; i++) sum += x[c][i] * x[c][i];
    sum /= SAMPLES;
    // A sudden loud scene is caught at once, everything else slowly; silence keeps the gain it had.
    if (sum > 1e-7) this.scene += (sum - this.scene) * (sum > 4 * this.scene ? 0.5 : 1 - Math.exp(-SAMPLES / RATE / p.level.seconds));
    var to = this.scene ? Math.min(linear(p.level.most), linear(p.level.to) / Math.sqrt(this.scene)) : 1, step = (to - this.lift) / SAMPLES;
    for (c = 0; c < n; c++) for (i = 0; i < SAMPLES; i++) x[c][i] *= this.lift + step * i;
    this.lift = to;
  }
  if (p.squeeze) {
    // One gain for all channels, led by their mix: 5.1 spreads a loud scene over channels that are quiet one by one.
    var q = p.squeeze, m = q.middle, up = Math.min(1, 4000 / (q.attack * RATE)), down = Math.min(1, 4000 / (q.release * RATE)), env = this.level;
    var threshold = Math.log(linear(q.threshold)), knee = Math.LN2, from = threshold - knee, till = threshold + knee, makeup = linear(q.makeup), g = makeup;
    for (i = 0; i < SAMPLES; i++) {
      var a, b;
      if (mono) { a = m * x[0][i]; b = 0; } else {
        a = m * (x[0][i] + x[1][i] + (x.length > 2 ? x[2][i] : 0)); b = 0.8 * (x[0][i] - x[1][i]);
        if (n > 2) { a += 0.4 * x[back][i] + (lfe > 0 ? 0.5 * x[lfe][i] : 0); b += 0.5 * (x[back][i] - x[back + 1][i]); }
      }
      a *= a; b *= b; if (b > a) a = b;
      env += (a - env) * (a > env ? up : down);
      if (!(i & 15)) {
        var now = env > 0 ? Math.log(env) / 2 : -99, t = (now - from) / (2 * knee), over = threshold + (now - threshold) / q.ratio;
        // Between the two edges of the knee the curve bends (a Hermite spline).
        if (now < till) { var end = threshold + knee / q.ratio; over = (1 + 2 * t) * (1 - t) * (1 - t) * from + t * (1 - t) * (1 - t) * 2 * knee + t * t * (3 - 2 * t) * end + t * t * (t - 1) * 2 * knee / q.ratio; }
        g = makeup * (now > from ? Math.exp(over - now) : 1);
      }
      for (c = 0; c < x.length; c++) x[c][i] *= g;
    }
    this.level = env;
  }
  if (this.extra) for (i = 0; i < SAMPLES; i++) { s = x[2][i] * Math.SQRT1_2; x[0][i] += s; x[1][i] += s; }
  // The limiter: between two steps the gain runs straight from one edge to the next; an edge suits the steps on both sides.
  for (var at = 0; at < SAMPLES; at += STEP) {
    var peak = 0;
    for (c = 0; c < n; c++) for (i = at; i < at + STEP; i++) { s = Math.abs(x[c][i]); if (s > peak) peak = s; }
    var next = peak > p.limit ? p.limit / peak : 1, edge = Math.min(this.need, next, this.held + 0.02), start = this.held, slope = (edge - start) / STEP;
    for (c = 0; c < n; c++) for (i = 0; i < STEP; i++) { s = this.late[c][i]; this.late[c][i] = x[c][at + i]; x[c][at + i] = s * (start + slope * i) * level; }
    this.need = next; this.held = edge;
  }
};

// ---- one track ----

/** Changes the frames of one track, in their order. */
function Track(profile) { this.profile = profile; this.x = null; this.kind = ''; this.dec = this.enc = 0; this.filters = null; this.planes = null; }

/** The changed frame (a Buffer of the same length), or null: leave this one as it is. */
Track.prototype.frame = function (bytes) {
  var x = load(), f = x && frameOf(bytes);
  if (!f || f.size !== bytes.length) return null;
  var kind = [f.eac3, f.size, f.channels].join();
  if (kind !== this.kind) {
    this.close();
    this.x = x;
    this.dec = x.decoder(f.eac3 ? 1 : 0);
    this.enc = x.encoder(f.eac3 ? 1 : 0, f.channels, RATE, f.size * 250); // 1536 samples a frame: bytes * 8 * 48000 / 1536
    if (!this.dec || !this.enc) { this.close(); return null; }
    this.kind = kind;
    this.count = 0; // frames so far: the encoder wants rising time stamps
    this.filters = new Filters(this.profile, f.channels);
    this.planes = [];
    for (var c = 0; c < f.channels; c++) this.planes.push(new Float32Array(SAMPLES));
  }
  var at = x.packet(this.dec, f.size);
  if (!at) return null;
  new Uint8Array(x.memory.buffer, at, f.size).set(bytes);
  if (x.send(this.dec, x.zero) < 0 || x.receive(this.dec) !== 1) return null;
  if (x.channels(this.dec) !== f.channels || x.samples(this.dec) !== SAMPLES || x.rate(this.dec) !== RATE) return null;
  for (c = 0; c < f.channels; c++) this.planes[c].set(new Float32Array(x.memory.buffer, x.plane(this.dec, c), SAMPLES));
  // The encoder writes no dialogue level (-31, full scale): what the TV would take off for it is taken off here.
  this.filters.run(this.planes, f.level);
  at = x.input(this.enc, SAMPLES * f.channels * 4);
  if (!at) return null;
  var into = new Float32Array(x.memory.buffer, at, SAMPLES * f.channels), n = f.channels;
  for (c = 0; c < n; c++) for (var i = 0, d = this.planes[c]; i < SAMPLES; i++) into[i * n + c] = d[i];
  return x.encode(this.enc, BigInt(SAMPLES * this.count++)) === f.size ? Buffer.from(new Uint8Array(x.memory.buffer, x.encoded(this.enc), f.size)) : null;
};
Track.prototype.close = function () {
  try {
    if (this.dec) this.x.closeDecoder(this.dec);
    if (this.enc) this.x.closeEncoder(this.enc);
  } catch (e) { codec = null; } // stopped: the next track loads it anew
  this.dec = this.enc = 0;
  this.kind = '';
};

module.exports = { Track: Track, profileOf: profileOf, frameOf: frameOf, FRAME_MS: FRAME_MS };
