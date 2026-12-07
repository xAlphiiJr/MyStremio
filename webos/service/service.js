// webOS JS service of MyStremio: "fetch" (proxy.js, called from src/data.js) and "mkvTracks" (mkv.js, called from src/player.js).
'use strict';
var Service = require('webos-service');
var proxy = require('./proxy.js');
var mkv = require('./mkv.js');

var service = new Service('com.xalphiijr.mystremio.service');
service.register('fetch', function (message) {
  proxy(message.payload, function (result) { message.respond(result); });
});
service.register('mkvTracks', function (message) {
  mkv.readTracks(message.payload, function (result) { message.respond(result); });
});
