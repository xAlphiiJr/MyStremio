// webOS JS service of MyStremio: one method, "fetch" (see proxy.js). Called from src/data.js.
'use strict';
var Service = require('webos-service');
var proxy = require('./proxy.js');

var service = new Service('com.xalphiijr.mystremio.service');
service.register('fetch', function (message) {
  proxy(message.payload, function (result) { message.respond(result); });
});
