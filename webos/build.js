#!/usr/bin/env node
// Builds the webOS app folder and, next to it, the service folder.   node build.js [output folder]   (default: build/app)
// The engine (stremio-core: worker script and wasm) is taken from the Windows repo, which is only read.
'use strict';
const fs = require('fs');
const path = require('path');

const APP_ID = 'com.xalphiijr.mystremio';
const root = __dirname;

function fail(message) {
  console.error('build failed: ' + message);
  process.exit(1);
}

// The Windows app: MYSTREMIO_UPSTREAM, else ../windows.
const upstream = [process.env.MYSTREMIO_UPSTREAM, path.join(root, '..', 'windows')]
  .filter(Boolean)
  .map((p) => path.resolve(p))
  .find((p) => fs.existsSync(path.join(p, 'stremio-shell', 'stremio-shell-ng-main', 'webui', 'index.html')));
if (!upstream) fail('Windows app not found in ../windows. Set MYSTREMIO_UPSTREAM.');
const shellDir = path.join(upstream, 'stremio-shell', 'stremio-shell-ng-main');
const out = path.resolve(process.argv[2] || path.join(root, 'build', 'app'));
const read = (file) => fs.readFileSync(file, 'utf8');

// The output folder is deleted first. Only an empty folder or an earlier build of this app is accepted.
if (fs.existsSync(out) && fs.readdirSync(out).length) {
  const info = path.join(out, 'appinfo.json');
  if (!fs.existsSync(info) || JSON.parse(read(info)).id !== APP_ID) fail(out + ' is not an earlier build of this app; refusing to delete it.');
  fs.rmSync(out, { recursive: true, force: true });
}
fs.mkdirSync(out, { recursive: true });

// webOS's own version: "version" in appinfo.json, released under the tag webos-v<version>.
const appinfo = JSON.parse(read(path.join(root, 'appinfo.json')));
const version = appinfo.version;
if (!/^\d+\.\d+\.\d+$/.test(version || '')) fail('no x.y.z version in appinfo.json');

// stremio-core as one script: a packaged TV app cannot fetch or start a worker from its own files, so
// src/transport.js starts the worker from these strings.
const webui = path.join(shellDir, 'webui');
const hash = (/href="([0-9a-f]{40})\/styles\/main\.css"/.exec(read(path.join(webui, 'index.html'))) || [])[1];
if (!hash) fail('webpack hash folder not found in the Windows web UI');
const wasm = fs.readFileSync(path.join(webui, hash, 'binaries', 'stremio_core_web_bg.wasm')).toString('base64');
const worker = read(path.join(webui, hash, 'scripts', 'worker.js'));
fs.writeFileSync(path.join(out, 'core.js'), 'window.__mystremioCore={version:"' + version + '",wasm:"' + wasm + '",worker:' + JSON.stringify(worker) + '};');

fs.cpSync(path.join(root, 'src'), out, { recursive: true }); // with src/locales (one script per interface language)
for (const name of ['vendor/stremio-video.js', 'icon.png', 'largeIcon.png', 'splash.png']) fs.copyFileSync(path.join(root, name), path.join(out, path.basename(name)));
// The font and the logo of MyStremio.
fs.copyFileSync(path.join(webui, 'fonts', 'PlusJakartaSans.ttf'), path.join(out, 'PlusJakartaSans.ttf'));
fs.copyFileSync(path.join(webui, 'images', 'stremio_symbol.png'), path.join(out, 'stremio_symbol.png'));
fs.mkdirSync(path.join(out, 'licenses'));
for (const name of ['LICENSE', 'LICENSE-GPL-3.0', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(root, '..', name), path.join(out, 'licenses', name));
fs.writeFileSync(path.join(out, 'appinfo.json'), JSON.stringify(appinfo, null, 2) + '\n');

// The app's webOS services (service: requests a TV's browser engine refuses; torrent: plays torrents), next to the app
// folder; ares-package takes all three.
for (const dir of ['service', 'torrent']) {
  const serviceOut = path.join(path.dirname(out), dir);
  if (!process.argv[2]) fs.rmSync(serviceOut, { recursive: true, force: true }); // build/<service>: no files of an earlier build in the package
  fs.mkdirSync(serviceOut, { recursive: true });
  for (const name of fs.readdirSync(path.join(root, dir))) fs.copyFileSync(path.join(root, dir, name), path.join(serviceOut, name));
}

// Every script the page names must be in the folder.
for (const [, src] of read(path.join(out, 'index.html')).matchAll(/<script src="([^"]+)"/g)) {
  if (!fs.existsSync(path.join(out, src))) fail('index.html loads ' + src + ', which is not in the build');
}
console.log('MyStremio ' + version + ' for webOS -> ' + out);
