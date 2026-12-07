// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const mkv = require('../service/mkv.js');

// The first 2000 bytes of an MKV made with ffmpeg: H.264, AAC (jpn), AAC (eng), SRT "English Full" (eng), ASS (ger).
const head = fs.readFileSync(path.join(__dirname, 'fixtures', 'head.mkv'));
const TRACKS = [
  { type: 'audio', lang: 'jpn', label: '', codec: 'A_AAC' },
  { type: 'audio', lang: 'eng', label: '', codec: 'A_AAC' },
  { type: 'text', lang: 'eng', label: 'English Full', codec: 'S_TEXT/UTF8' },
  { type: 'text', lang: 'ger', label: '', codec: 'S_TEXT/ASS' },
];

test('the audio and subtitle tracks of an MKV come from its head, in file order', () => {
  assert.deepStrictEqual(mkv.scan(head), { tracks: TRACKS });
});

test('a head cut before the end of the track list points to where the list is (SeekHead)', () => {
  assert.deepStrictEqual(mkv.scan(head.slice(0, 600)), { at: 293 });
});

test('anything but Matroska is no track list', () => {
  assert.strictEqual(mkv.scan(Buffer.from('ftypisom not a matroska file')), null);
  assert.strictEqual(mkv.scan(Buffer.alloc(0)), null);
});

test('readTracks follows a redirect, asks for a byte range and answers with the tracks only', async (t) => {
  const ranges = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/go') { res.writeHead(302, { location: '/file.mkv' }); return res.end(); }
    ranges.push(req.headers.range);
    res.writeHead(206, { 'content-type': 'video/x-matroska' });
    res.end(head);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/go';
  const result = await new Promise((resolve) => mkv.readTracks({ url }, resolve));
  assert.deepStrictEqual(result, { returnValue: true, tracks: TRACKS });
  assert.deepStrictEqual(ranges, ['bytes=0-1048575']);
});

test('readTracks fails cleanly on a bad address', async () => {
  const result = await new Promise((resolve) => mkv.readTracks({ url: 'file:///etc/passwd' }, resolve));
  assert.deepStrictEqual(result, { returnValue: false, errorText: 'not http' });
});
