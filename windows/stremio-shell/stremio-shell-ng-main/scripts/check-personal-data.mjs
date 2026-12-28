// Stops a release that contains personal data of the person building it: the user name in a path, the git e-mail
// address (~/.gitconfig) or an address of the home network. What to look for is read from this PC, so nothing of it stands here.
// Usage: node check-personal-data.mjs <file or folder>...   Looks into .apk (zip) and .ipk (ar with .tar.gz) files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const escape = (text) => text.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rules = [
    ['user path', new RegExp(`(?:users|home)[\\\\/]+${escape(os.userInfo().username)}(?![a-z0-9])`)],
    ['source map in the file', /sourcemappingurl=data:application\/json/],
];
const config = path.join(os.homedir(), '.gitconfig');
const email = fs.existsSync(config) && (/^\s*email\s*=\s*"?([^\s"]+)/m.exec(fs.readFileSync(config, 'utf8')) || [])[1];
if (email) rules.push(['e-mail address', new RegExp(escape(email))]);
else console.warn('No e-mail address in ~/.gitconfig: not checked');
for (const net of Object.values(os.networkInterfaces()).flat()) {
    if (net.family !== 'IPv4' || net.internal) continue;
    rules.push(['home network address', new RegExp(`(?<![\\d.])${escape(net.address.replace(/\d+$/, ''))}\\d{1,3}(?![\\d.])`)]);
}

let files = 0;
const problems = [];
function scan(name, data) {
    if (/\.apk$/i.test(name)) return unzip(name, data);
    if (/\.ipk$/i.test(name)) return unpackAr(name, data);
    files += 1;
    if (/\.map$/i.test(name)) problems.push(`${name}: is a source map`);
    // The second pass drops the zero bytes, which turns UTF-16 text into plain text.
    const text = data.toString('latin1').toLowerCase();
    for (const [what, rule] of rules) {
        const hit = rule.exec(text) || rule.exec(text.replaceAll('\0', ''));
        if (hit) problems.push(`${name}: ${what} "${hit[0].slice(0, 80)}"`);
    }
}
function unzip(name, data) {
    const end = data.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (end < 0) throw new Error(`${name} is not a zip file`);
    let at = data.readUInt32LE(end + 16);
    for (let left = data.readUInt16LE(end + 10); left > 0; left -= 1) {
        const method = data.readUInt16LE(at + 10), size = data.readUInt32LE(at + 20), nameLength = data.readUInt16LE(at + 28), local = data.readUInt32LE(at + 42);
        const entry = data.toString('utf8', at + 46, at + 46 + nameLength);
        const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28), raw = data.subarray(start, start + size);
        if (!entry.endsWith('/')) scan(`${name} > ${entry}`, method === 8 ? zlib.inflateRawSync(raw) : raw);
        at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    }
}
function unpackAr(name, data) {
    for (let at = 8; at + 60 <= data.length;) {
        const entry = data.toString('latin1', at, at + 16).trim(), size = parseInt(data.toString('latin1', at + 48, at + 58), 10), raw = data.subarray(at + 60, at + 60 + size);
        if (entry.replace(/\/$/, '').endsWith('.gz')) untar(`${name} > ${entry}`, zlib.gunzipSync(raw));
        else scan(`${name} > ${entry}`, raw);
        at += 60 + size + (size % 2);
    }
}
function untar(name, data) {
    for (let at = 0; at + 512 <= data.length && data[at];) {
        const field = (from, length) => data.toString('utf8', at + from, at + from + length).replace(/\0.*$/s, '');
        const size = parseInt(field(124, 12), 8) || 0;
        // The header also names the owner of the file.
        scan(`${name} > ${field(345, 155)}${field(0, 100)}`, Buffer.concat([data.subarray(at, at + 512), data.subarray(at + 512, at + 512 + size)]));
        at += 512 + Math.ceil(size / 512) * 512;
    }
}
function walk(target) {
    if (fs.statSync(target).isDirectory()) for (const entry of fs.readdirSync(target)) walk(path.join(target, entry));
    else scan(target, fs.readFileSync(target));
}

const targets = process.argv.slice(2);
if (!targets.length) throw new Error('Nothing to check');
targets.forEach(walk);
if (!files) throw new Error('No files found');
if (problems.length) {
    console.error(`PERSONAL DATA FOUND, do not publish:\n  ${problems.join('\n  ')}`);
    process.exit(1);
}
console.log(`No personal data in ${files} files (${targets.map((target) => path.basename(target)).join(', ')})`);
