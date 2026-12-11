// Writes .makefun/owner.json from a solana-keygen keypair file.
// Only the PUBLIC key (bytes 32..63) is read out and printed; the secret half is never printed or written.
// Usage: node tools/owner.mjs <keypair.json>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}

const file = process.argv[2];
if (!file) {
  process.stderr.write('usage: node tools/owner.mjs <keypair.json>\n');
  process.exit(2);
}
const arr = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(arr) || arr.length !== 64) {
  process.stderr.write('keypair file is not a 64-number solana-keygen array\n');
  process.exit(1);
}
const wallet = base58(Uint8Array.from(arr.slice(32, 64)));
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, '.makefun'), { recursive: true });
writeFileSync(join(root, '.makefun', 'owner.json'), `${JSON.stringify({ wallet })}\n`);
process.stdout.write(`owner.json written for wallet ${wallet}\n`);
