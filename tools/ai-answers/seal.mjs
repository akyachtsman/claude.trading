/* The results leave a public repository's runner only sealed: gzip, then AES-256-GCM under a fresh key, itself wrapped with an RSA public key
   given to the run. The private key never leaves the machine that asked for the run.

     node tools/ai-answers/seal.mjs keygen <dir>              writes private.pem (mode 600) and pub, the public key to pass as `seal_to`, and prints pub
     node tools/ai-answers/seal.mjs open <private.pem> <file>  prints the report sealed in <file> (the parts' text, joined in order) */
import { gzipSync, gunzipSync } from 'node:zlib';
import { constants, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };
const VERSION = 1;

export function readPublicKey(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]{300,1200}={0,2}$/.test(b64)) throw new Error('seal_to is not a public key');
  const key = createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 3072) throw new Error('seal_to is not an RSA key of 3072 bits or more');
  return key;
}
export function seal(value, publicKey) {
  const key = randomBytes(32), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(value), 'utf8'))), c.final()]);
  const wrapped = publicEncrypt({ key: publicKey, ...OAEP }, key);
  const len = Buffer.alloc(3); len.writeUInt8(VERSION, 0); len.writeUInt16BE(wrapped.length, 1);
  return Buffer.concat([len, wrapped, iv, c.getAuthTag(), data]).toString('base64');
}
export function open(text, privateKey) {
  const b = Buffer.from(text.replace(/\s+/g, ''), 'base64');
  if (b.readUInt8(0) !== VERSION) throw new Error('unknown seal version');
  const at = 3 + b.readUInt16BE(1);
  const key = privateDecrypt({ key: privateKey, ...OAEP }, b.subarray(3, at));
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(at, at + 12));
  d.setAuthTag(b.subarray(at + 12, at + 28));
  return JSON.parse(gunzipSync(Buffer.concat([d.update(b.subarray(at + 28)), d.final()])).toString('utf8'));
}
export function newKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  return { publicB64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'keygen' && a) {
    const k = newKeys();
    writeFileSync(path.join(a, 'private.pem'), k.privatePem, { mode: 0o600, flag: 'wx' });
    writeFileSync(path.join(a, 'pub'), k.publicB64);   // always the partner of the private key beside it: a stale pub seals results nobody can open
    console.log(k.publicB64);
  } else if (cmd === 'open' && a && b) {
    console.log(JSON.stringify(open(readFileSync(b, 'utf8'), createPrivateKey(readFileSync(a))), null, 1));
  } else { console.error('usage: seal.mjs keygen <dir> | open <private.pem> <file>'); process.exit(2); }
}
