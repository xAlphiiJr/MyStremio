// webOS JS service of MyStremio for torrents (torrent.js), called from src/player.js. A service of its own, apart from
// service/: Stremio's streaming server cannot be stopped from inside, so this whole process ends with the video.
'use strict';
var Service = require('webos-service');
var torrent = require('./torrent.js');

var LINGER = 5000; // the next episode often comes from the same torrent
var service = new Service('com.xalphiijr.mystremio.torrent'), open = 0, ending = null;
// Asked with subscribe: true for as long as the player is open; the TV cancels it too when the app is closed.
service.register('open', function (message) {
  open++;
  clearTimeout(ending);
  torrent.open(message.payload, function (result) { message.respond(result); });
}, function () {
  open--;
  if (open <= 0) ending = setTimeout(function () { process.exit(0); }, LINGER);
});
