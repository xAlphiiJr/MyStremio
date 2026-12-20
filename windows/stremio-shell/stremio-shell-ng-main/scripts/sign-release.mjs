// Minisign-compatible Ed25519 signing for the Windows installer (prehashed "ED" format).
// The in-app updater (src/stremio_app/updater.rs) only installs files signed with this key.
//   node sign-release.mjs keygen <keyFile>   create a new key, print the public key for updater.rs
//   node sign-release.mjs sign <keyFile> <file>   write <file>.minisig
// The key file is a secret: keep it outside the repo and never print it.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

const [mode, keyFile, file] = process.argv.slice(2);

function publicKeyBytes(privateKey) {
    return Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url');
}

// Key id = first 8 bytes of SHA-256(public key), so the key file needs no extra fields.
function keyId(pub) {
    return createHash('sha256').update(pub).digest().subarray(0, 8);
}

function publicKeyText(privateKey) {
    const pub = publicKeyBytes(privateKey);
    return Buffer.concat([Buffer.from('Ed'), keyId(pub), pub]).toString('base64');
}

async function blake2b512(path) {
    const hash = createHash('blake2b512');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest();
}

if (mode === 'keygen' && keyFile) {
    if (existsSync(keyFile)) throw new Error(`Key file already exists, not overwriting: ${keyFile}`);
    const { privateKey } = generateKeyPairSync('ed25519');
    mkdirSync(dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
    console.log(`Key written to ${keyFile}`);
    console.log(`Public key: ${publicKeyText(privateKey)}`);
} else if (mode === 'sign' && keyFile && file) {
    const privateKey = createPrivateKey(readFileSync(keyFile));
    const pub = publicKeyBytes(privateKey);
    const digest = await blake2b512(file);
    const signature = sign(null, digest, privateKey);
    const trusted = `timestamp:${Math.floor(Date.now() / 1000)}\tfile:${basename(file)}\thashed`;
    const globalSignature = sign(null, Buffer.concat([signature, Buffer.from(trusted)]), privateKey);
    if (!verify(null, digest, createPublicKey(privateKey), signature)) throw new Error('Self-check failed');
    const text = [
        'untrusted comment: signature from MyStremio release key',
        Buffer.concat([Buffer.from('ED'), keyId(pub), signature]).toString('base64'),
        `trusted comment: ${trusted}`,
        globalSignature.toString('base64'),
        '',
    ].join('\n');
    writeFileSync(`${file}.minisig`, text);
    console.log(`Signed ${basename(file)} -> ${basename(file)}.minisig (key ${publicKeyText(privateKey)})`);
} else {
    console.error('Usage: node sign-release.mjs keygen <keyFile> | sign <keyFile> <file>');
    process.exit(2);
}
