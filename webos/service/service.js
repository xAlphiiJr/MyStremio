// webOS JS service of MyStremio: "fetch" (proxy.js, called from src/data.js), "mkvTracks" (mkv.js) and the
// pass-through for the video ("videoOpen", "videoTracks", "videoAss", "videoPgs", "videoSpeed", "videoSound": passthrough.js), called from src/player.js.
'use strict';
var Service = require('webos-service');
var proxy = require('./proxy.js');
var mkv = require('./mkv.js');
var passthrough = require('./passthrough.js');

var service = new Service('com.xalphiijr.mystremio.service');
service.register('fetch', function (message) {
  proxy(message.payload, function (result) { message.respond(result); });
});
service.register('mkvTracks', function (message) {
  mkv.readTracks(message.payload, function (result) { message.respond(result); });
});
// Asked with subscribe: true while a video plays: the open subscription keeps the service (and its server) running.
service.register('videoOpen', function (message) {
  passthrough.open(message.payload, function (result) { message.respond(result); });
});
service.register('videoTracks', function (message) {
  passthrough.tracks(message.payload, function (result) { message.respond(result); });
});
service.register('videoAss', function (message) {
  passthrough.ass(message.payload, function (result) { message.respond(result); });
});
service.register('videoPgs', function (message) {
  passthrough.pgs(message.payload, function (result) { message.respond(result); });
});
service.register('videoSpeed', function (message) {
  passthrough.speed(message.payload, function (result) { message.respond(result); });
});
service.register('videoSound', function (message) {
  passthrough.sound(message.payload, function (result) { message.respond(result); });
});
service.register('videoStats', function (message) {
  passthrough.stats(message.payload, function (result) { message.respond(result); });
});
