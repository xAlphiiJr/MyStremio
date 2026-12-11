#!/usr/bin/env node
// Writes homebrew/apps.json, the Homebrew Channel repository for MyStremio.
// Runs after `npm run package`; the ipk must be uploaded to the webos-v<version> release.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const app = require('../appinfo.json');
const ipk = `MyStremio-webOS-v${app.version}.ipk`;
const data = fs.readFileSync(path.join(root, 'release', ipk));
const repo = 'https://github.com/xAlphiiJr/MyStremio';
const iconUri = 'https://raw.githubusercontent.com/xAlphiiJr/MyStremio/main/webos/largeIcon.png';
const shortDescription = 'Stremio with extras, built for the TV remote';

const manifest = {
  id: app.id,
  version: app.version,
  type: app.type,
  title: app.title,
  appDescription: shortDescription,
  iconUri,
  sourceUrl: repo,
  rootRequired: false,
  ipkUrl: `${repo}/releases/download/webos-v${app.version}/${ipk}`,
  ipkSize: data.length,
  ipkHash: { sha256: crypto.createHash('sha256').update(data).digest('hex') },
};

const repository = { packages: [{ id: app.id, title: app.title, iconUri, shortDescription, manifest }] };
const json = JSON.stringify(repository, null, 2).replace(/\n/g, '\r\n') + '\r\n';
fs.writeFileSync(path.join(__dirname, 'apps.json'), json);
console.log(`homebrew/apps.json -> ${app.version}`);
