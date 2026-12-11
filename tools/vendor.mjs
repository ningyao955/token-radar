// Copies the kit's vendor/makefun-board.ts into this repository byte for byte and checks its sha256
// against the kit's own kit.json listing, so the scorer's copy and ours are the same file.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const kit = join(root, 'kit', 'token-radar-01-kit');
const src = join(kit, 'starter', 'vendor', 'makefun-board.ts');
const dst = join(root, 'vendor', 'makefun-board.ts');
const listed = JSON.parse(readFileSync(join(kit, 'kit.json'), 'utf8')).files.find((f) => f.path === 'starter/vendor/makefun-board.ts');
mkdirSync(join(root, 'vendor'), { recursive: true });
copyFileSync(src, dst);
const sum = createHash('sha256').update(readFileSync(dst)).digest('hex');
process.stdout.write(`vendor/makefun-board.ts sha256 ${sum}\nkit.json lists      sha256 ${listed.sha256}\n${sum === listed.sha256 ? 'MATCH' : 'MISMATCH'}\n`);
if (sum !== listed.sha256) process.exit(1);
