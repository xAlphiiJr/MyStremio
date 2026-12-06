// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { position, slides, LOW, HIGH, MIN_JUMP, LEFT, SHIFT } = require('../src/screensaver.js');

test('screensaver copy: height 6-50 %, at least 18 away from the last one, left edge inside the left third', () => {
  for (let run = 0; run < 1000; run++) {
    let prev = null;
    for (let n = 0; n < 20; n++) {
      const p = position(prev, Math.random);
      assert.ok(Number.isInteger(p.bottom) && p.bottom >= LOW && p.bottom <= HIGH, 'bottom ' + p.bottom);
      assert.ok(Number.isInteger(p.left) && p.left >= LEFT && p.left <= LEFT + SHIFT, 'left ' + p.left);
      if (prev) assert.ok(Math.abs(p.bottom - prev.bottom) >= MIN_JUMP, prev.bottom + ' -> ' + p.bottom);
      prev = p;
    }
  }
  assert.strictEqual(LEFT, 96);
  assert.ok(LEFT + SHIFT <= 1920 / 3);
});

test('screensaver copy: the extremes of the random source stay in range, from every previous height', () => {
  for (let bottom = LOW; bottom <= HIGH; bottom++) {
    for (const r of [0, 0.5, 0.999999]) {
      const p = position({ bottom, left: LEFT }, () => r);
      assert.ok(p.bottom >= LOW && p.bottom <= HIGH && Math.abs(p.bottom - bottom) >= MIN_JUMP, bottom + ' -> ' + p.bottom);
    }
  }
  assert.deepStrictEqual(position(null, () => 0), { bottom: LOW, left: LEFT });
});

test('screensaver slides: only titles with a backdrop; hero items and the Windows cache format read the same', () => {
  const list = slides([
    { id: 'tt1', type: 'movie', name: 'One', background: 'http://x/1.jpg', logo: 'http://x/1.png', description: 'Plot', releaseInfo: '2019', runtime: '120 min' },
    { id: 'tt2', title: 'Two', background: 'http://x/2.jpg', year: 2021, duration: 'Unknown' },
    { id: 'tt3', name: 'No backdrop' }, { background: '' }, { background: 5 }, null,
  ]);
  assert.deepStrictEqual(list, [
    { name: 'One', background: 'http://x/1.jpg', logo: 'http://x/1.png', description: 'Plot', facts: ['2019', '120 min'] },
    { name: 'Two', background: 'http://x/2.jpg', logo: '', description: '', facts: ['2021'] },
  ]);
  assert.deepStrictEqual(slides(null), []);
  assert.deepStrictEqual(slides({ background: 'x' }), []);
});
