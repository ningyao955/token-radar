// Token Radar entry for make.fun token-radar-01. Node 22, standard library only, no network.
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), runs the model in lib/model.ts,
// and writes to /output (or MAKEFUN_OUTPUT_DIR / --output):
//   board.json    the ranked board the gate checks: every row a snapshot protocol, rank, implied value, farm steps
//   data.js       the dashboard's data, one script (window.RADAR), loaded by dashboard/index.html as ../data.js
//   dashboard/    the static page, copied from this repository
//   screenshots/  the three screenshots, copied from this repository
//   dossier.json  buildDossier's bytes from vendor/makefun-board.ts, written last
// Every output is a pure function of the snapshot, so two runs write the same bytes.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input kit/token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, MODEL_VERSION, boardIssue, buildRadar, type Snapshot, type SnapshotProtocol } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
function fail(msg: string, code = 1): never {
  process.stderr.write(`token radar: ${msg}\n`);
  process.exit(code);
}

/** The snapshot, refused unless every protocol carries the ten fields the README names. */
function readSnapshot(file: string): Snapshot {
  let raw: any;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    fail(`${file} is not JSON`, 2);
  }
  if (typeof raw?.as_of !== 'string' || typeof raw.source !== 'string' || typeof raw.floor_usd !== 'number') fail('snapshot lacks as_of, source or floor_usd', 2);
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) fail('snapshot lacks protocols or watchlist', 2);
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const protocols: SnapshotProtocol[] = raw.protocols.map((p: any, i: number) => {
    if (typeof p?.slug !== 'string' || typeof p.name !== 'string' || num(p.tvl_usd) === null) fail(`protocol ${i} lacks a slug, a name or a TVL`, 2);
    return {
      slug: p.slug, name: p.name, category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c: unknown) => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd, change_7d: num(p.change_7d), mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at), gecko_id: str(p.gecko_id), symbol: str(p.symbol),
    };
  });
  return { as_of: raw.as_of, source: raw.source, floor_usd: raw.floor_usd, protocols, watchlist: raw.watchlist.filter((s: unknown) => typeof s === 'string') };
}

function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const out: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    const st = statSync(src);
    if (st.isDirectory()) out.push(...copyTree(src, join(to, name)).map((n) => `${name}/${n}`));
    else if (st.isFile()) {
      copyFileSync(src, join(to, name));
      out.push(name);
    }
  }
  return out;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|dir>`, 2);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = readSnapshot(inputFile);
const radar = buildRadar(snap);
const issue = boardIssue(radar.board, snap);
if (issue !== null) fail(`the board would be refused: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({
  schema: 'token-radar/board/v1',
  model_version: MODEL_VERSION,
  as_of: snap.as_of,
  source: snap.source,
  formula: 'implied_value_usd = tvl_usd x category multiple x growth factor x age factor x chain factor',
  rows: radar.board,
}, null, 1)}\n`);

const data = {
  as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd, model: MODEL, model_version: MODEL_VERSION,
  counts: {
    protocols: snap.protocols.length, watchlist: snap.watchlist.length, survivors: radar.survivors,
    board: radar.board.length, excluded: radar.excluded.length, by_reason: radar.exclusionCounts,
  },
  global_multiple: radar.globalMultiple,
  comparables: radar.comparables.map((c) => ({ c: c.category, n: c.tokens, m: Math.round(c.median * 1e4) / 1e4 })),
  rows: radar.board.map((r) => ({
    k: r.rank, s: r.slug, n: r.name, c: r.category, ch: r.chains, tvl: r.tvl_usd, d7: r.change_7d, li: r.listed_at,
    age: r.age_days, t: r.tier, v: r.implied_value_usd, f: r.factors, no: r.data_notes, p: radar.plans[r.slug],
  })),
  excluded: radar.excluded.slice(0, 120).map((e) => ({ s: e.slug, n: e.name, tvl: e.tvl_usd, c: e.category, code: e.code, why: e.why })),
  live: radar.live,
};
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);

const dash = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots')).filter((n) => /\.(png|jpe?g)$/i.test(n));
const summary = `token radar: ${snap.protocols.length} protocols, ${radar.survivors} survive the no-token and not-wrapped filters, ${radar.board.length} rows (${snap.watchlist.length} watchlist), ${radar.excluded.length} excluded\n`;
if (shots.length < 3) {
  process.stdout.write(summary);
  fail(`screenshots/ holds ${shots.length} images: take 3 (board, detail, filtered), then run again for dossier.json`);
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES }));
process.stdout.write(`${summary}token radar: wrote board.json, data.js, dashboard/ (${dash.length} files), screenshots/ (${shots.length}) and dossier.json to ${out}\n`);
