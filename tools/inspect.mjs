// Prints a short summary of out/board.json: row count, top rows, tiers, data notes and gate-shape checks.
import { readFileSync } from 'node:fs';

const dir = process.argv[2] ?? 'out';
const board = JSON.parse(readFileSync(`${dir}/board.json`, 'utf8'));
const rows = board.rows;
const snap = JSON.parse(readFileSync('kit/token-radar-01-kit/input/snapshot.json', 'utf8'));
const known = new Set(snap.protocols.map((p) => p.slug));
const slugs = new Set(rows.map((r) => r.slug));
const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');

console.log(`rows ${rows.length}  watchlist ${rows.filter((r) => r.tier === 'watchlist').length}/${snap.watchlist.length}  early ${rows.filter((r) => r.tier === 'early').length}`);
console.log('top 12:');
for (const r of rows.slice(0, 12)) console.log(`  ${String(r.rank).padStart(3)} ${r.slug.padEnd(30)} ${(r.category ?? '-').padEnd(18)} tvl ${usd(r.tvl_usd).padStart(15)}  implied ${usd(r.implied_value_usd).padStart(15)}  m=${r.factors.multiple} g=${r.factors.growth} a=${r.factors.age} c=${r.factors.chain}`);
const last = rows.at(-1);
console.log(`last: ${last.rank} ${last.slug} ${usd(last.implied_value_usd)}`);
console.log(`rows with data notes: ${rows.filter((r) => r.data_notes.length > 0).length}`);
console.log('checks:');
console.log(`  every slug in snapshot: ${rows.every((r) => known.has(r.slug))}`);
console.log(`  slugs unique: ${slugs.size === rows.length}`);
console.log(`  watchlist covered: ${snap.watchlist.every((s) => slugs.has(s))}`);
console.log(`  ranks 1..N: ${rows.every((r, i) => r.rank === i + 1)}`);
console.log(`  value non-increasing: ${rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd)}`);
console.log(`  values positive whole: ${rows.every((r) => Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0)}`);
console.log(`  farm steps 3..12, 20..600 chars: ${rows.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600))}`);
console.log(`  no row records a token: ${rows.every((r) => { const p = snap.protocols.find((q) => q.slug === r.slug); return p.gecko_id === null && p.symbol === null && p.mcap_usd === null; })}`);
console.log('sample farm plan (rank 1):');
for (const s of rows[0].farm_steps) console.log(`  - ${s}`);
