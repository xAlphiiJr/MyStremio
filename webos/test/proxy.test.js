// npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const https = require('https');
const { EventEmitter } = require('events');
const proxy = require('../service/proxy.js');

const call = (payload) => new Promise((resolve) => proxy(payload, resolve));

test('the service proxy only reaches the hosts the app needs, over https', async () => {
  for (const url of ['http://api.introdb.app/segments', 'https://example.com/x', 'https://api.introdb.app.evil.test/x', 'file:///etc/passwd', '', undefined]) {
    assert.deepStrictEqual(await call({ url }), { returnValue: false, errorText: 'host not allowed' });
  }
});

test('the service proxy passes method, allowed headers and body on and hands the answer back', async (t) => {
  let seen = null;
  t.mock.method(https, 'request', (options, onResponse) => {
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.abort = () => {};
    req.end = (body) => {
      seen = { options, body };
      const res = new EventEmitter();
      res.statusCode = 201;
      onResponse(res);
      res.emit('data', Buffer.from('{"ok":'));
      res.emit('data', Buffer.from('true}'));
      res.emit('end');
    };
    return req;
  });
  const result = await call({ url: 'https://api.introdb.app/submit?x=1', method: 'POST', headers: { 'X-API-Key': 'idb_1', Cookie: 'no' }, body: '{"a":1}' });
  assert.deepStrictEqual(result, { returnValue: true, status: 201, body: '{"ok":true}' });
  assert.strictEqual(seen.options.hostname, 'api.introdb.app');
  assert.strictEqual(seen.options.path, '/submit?x=1');
  assert.strictEqual(seen.options.method, 'POST');
  assert.strictEqual(seen.options.headers['X-API-Key'], 'idb_1');
  assert.strictEqual(seen.options.headers.Cookie, undefined);
  assert.strictEqual(seen.options.headers['Content-Length'], 7);
  assert.strictEqual(seen.body, '{"a":1}');
});
