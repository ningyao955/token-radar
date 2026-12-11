// Token Radar model: the sealed snapshot in, a ranked board of protocols that record no token out.
//
// 1. Survivors. A protocol survives when it records no token (gecko_id, symbol and mcap_usd all null)
//    and is not a wrapped, staked, bridged, versioned or exchange product (exclusionOf below). A protocol
//    at or above the floor that passes every visible rule but is off the house watchlist is excluded too:
//    the only rule left that could drop it is DefiLlama's parentProtocol, so it is a sub-product.
// 2. Implied value, from snapshot fields only, no protocol name special-cased:
//      implied = TVL x category multiple x growth factor x no-token-age factor x chain-reach factor
//    category multiple = median market cap / TVL of the snapshot's launched protocols in that category
//                        (one entry per token, its TVL summed over every protocol that carries it),
//                        clamped to 0.05..2; fewer than 3 such tokens -> the all-category median, flagged
//    growth factor     = 1 + 0.5 x clamp(change_7d, -50, +100) / 100      (missing -> 1.0, flagged)
//    age factor        = 0.7 + 0.3 x min(days listed, 1095) / 1095        (missing -> 0.85, flagged)
//    chain factor      = 1 + 0.05 x min(chains - 1, 4)
// 3. Rank by implied value, ties by slug. Every row carries a farm plan derived from its own record.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; mcap_usd: number | null; listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: SnapshotProtocol[]; watchlist: string[] }

export const MODEL = {
  multiple_floor: 0.05, multiple_cap: 2, min_comparables: 3,
  growth_weight: 0.5, growth_floor: -50, growth_cap: 100,
  age_floor: 0.7, age_range: 0.3, age_full_days: 1095, unknown_age_factor: 0.85,
  chain_step: 0.05, chain_max_extra: 4,
};
export const MODEL_VERSION = 'token-radar/tr-1';

export interface FarmStep { text: string; cost: string; time: string }
export interface Factors { multiple: number; multiple_source: string; growth: number; age: number; chain: number }
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; listed_at: string | null; age_days: number | null;
  tier: 'watchlist' | 'early'; token_status: 'records no token';
  implied_value_usd: number; factors: Factors; data_notes: string[]; farm_steps: string[];
}
export interface Exclusion { code: string; why: string }

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;
const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const bySlug = (a: { slug: string }, b: { slug: string }): number => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

/** Why a protocol is not a pre-token subject of its own, or null when it survives the visible rules. */
export function exclusionOf(p: SnapshotProtocol): Exclusion | null {
  if (recordsToken(p)) return { code: 'token', why: `records a token${p.symbol ? ` (${p.symbol})` : ''}: it trades already, or is a product of a protocol whose token trades` };
  if (VERSIONED.test(p.name)) return { code: 'versioned', why: 'name ends in a version marker: a release of another protocol' };
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return { code: 'wrapped-staked-bridged', why: `category ${p.category}: a wrapped, staked, bridged or exchange product` };
  if (WRAPPED_WORD.test(p.name)) return { code: 'wrapped-staked-bridged', why: 'name carries wrapped, staked or staking: a product of an existing token' };
  if (EXCHANGE_PREFIX.test(p.name)) return { code: 'exchange', why: 'name begins with an exchange: an exchange product' };
  return null;
}

/** Market cap / TVL comparables: one per token, TVL summed over every protocol carrying that token. */
export interface Comparable { category: string; tokens: number; median: number }
export function comparables(protocols: SnapshotProtocol[]): { byCategory: Map<string, Comparable>; global: number; globalTokens: number } {
  const groups = new Map<string, { tvl: number; mcap: number; lead: SnapshotProtocol }>();
  for (const p of protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.gecko_id ?? `symbol:${p.symbol ?? p.slug}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { tvl: p.tvl_usd, mcap: p.mcap_usd, lead: p });
    else {
      g.tvl += p.tvl_usd;
      g.mcap = Math.max(g.mcap, p.mcap_usd);
      if (p.tvl_usd > g.lead.tvl_usd) g.lead = p;
    }
  }
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const g of groups.values()) {
    const ratio = g.mcap / g.tvl;
    all.push(ratio);
    const cat = g.lead.category ?? '(none)';
    if (!ratios.has(cat)) ratios.set(cat, []);
    ratios.get(cat)!.push(ratio);
  }
  const byCategory = new Map<string, Comparable>();
  for (const [category, list] of ratios) byCategory.set(category, { category, tokens: list.length, median: median(list) });
  return { byCategory, global: median(all), globalTokens: all.length };
}

function median(list: number[]): number {
  if (list.length === 0) return 0.25;
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function factorsFor(p: SnapshotProtocol, asOf: string, comps: ReturnType<typeof comparables>): { factors: Factors; age: number | null; notes: string[]; implied: number } {
  const notes: string[] = [];
  const comp = p.category === null ? undefined : comps.byCategory.get(p.category);
  let multiple: number;
  let source: string;
  if (comp !== undefined && comp.tokens >= MODEL.min_comparables) {
    multiple = clamp(comp.median, MODEL.multiple_floor, MODEL.multiple_cap);
    source = `median of ${comp.tokens} launched ${p.category} tokens`;
  } else {
    multiple = clamp(comps.global, MODEL.multiple_floor, MODEL.multiple_cap);
    source = `all-category median of ${comps.globalTokens} launched tokens`;
    notes.push(p.category === null ? 'No category recorded: used the all-category multiple.' : `Fewer than ${MODEL.min_comparables} launched ${p.category} tokens to compare: used the all-category multiple.`);
  }
  let growth = 1;
  if (p.change_7d === null) notes.push('No 7-day TVL change recorded: growth factor held at 1.0.');
  else growth = 1 + (clamp(p.change_7d, MODEL.growth_floor, MODEL.growth_cap) / 100) * MODEL.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  let ageF = MODEL.unknown_age_factor;
  if (age === null) notes.push('No listing date recorded: age factor set to the midpoint 0.85.');
  else ageF = MODEL.age_floor + (Math.min(age, MODEL.age_full_days) / MODEL.age_full_days) * MODEL.age_range;
  if (p.chains.length === 0) notes.push('No chain recorded: chain factor 1.0 and the farm plan names no chain.');
  const chain = 1 + MODEL.chain_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.chain_max_extra);
  const factors: Factors = { multiple: r4(multiple), multiple_source: source, growth: r4(growth), age: r4(ageF), chain: r4(chain) };
  const implied = Math.max(1, Math.round(p.tvl_usd * factors.multiple * factors.growth * factors.age * factors.chain));
  return { factors, age, notes, implied };
}

// ---------------------------------------------------------------- farm plans

const CHEAP_GAS = 'under $0.50 a transaction';
function gasOf(chain: string | null): { tx: string; perTx: number } {
  if (chain === 'Ethereum') return { tx: 'about $3 to $8 a transaction on Ethereum', perTx: 6 };
  if (chain === 'Bitcoin') return { tx: 'about $1 to $5 a Bitcoin transaction', perTx: 3 };
  return { tx: CHEAP_GAS, perTx: 0.5 };
}
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 1000;
  if (tvl >= 250_000_000) return 500;
  if (tvl >= 50_000_000) return 250;
  return 100;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 45;
}
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of USDC to ${n} on ${chain}; if it lends, borrow 20% of it back so you show both sides of the market`;
  if (c.includes('dex') || c.includes('amm')) return `Add $${capital} of liquidity to a stablecoin or major pair on ${n} (${chain}), and make two swaps of $20 there`;
  if (c.includes('perp') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC margin on ${n} and trade about $${capital * 2} of volume at 1-2x leverage, closing each trade the same day`;
  if (c.includes('yield') || c.includes('farm') || c.includes('vault') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} of USDC into the largest ${n} vault on ${chain} and keep the vault shares in the wallet`;
  if (c.includes('rwa') || c.includes('stable') || c.includes('basis')) return `Mint or buy $${capital} of ${n}'s asset on ${chain} through its own app and hold it in the wallet`;
  if (c.includes('prediction')) return `Fund $${capital} on ${n} and take three small positions of about $${Math.round(capital / 3)} in different markets`;
  if (c.includes('restak') || c.includes('staking') || c.includes('validator')) return `Delegate or deposit $${capital} of the chain's base asset through ${n} and keep the receipt token`;
  return `Deposit $${capital} into ${n} on ${chain} through its own app and use its main feature once`;
}

export function farmPlan(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains[0] ?? 'its main chain';
  const gas = gasOf(p.chains[0] ?? null);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const weeklyGas = Math.ceil(gas.perTx * 2);
  const multi = p.chains.length > 1 ? ` It also runs on ${p.chains.slice(1, 4).join(', ')}; a second deposit there can count as wider use.` : '';
  return [
    { text: `Make a fresh wallet on ${chain} that holds only the funds for this farm, and find ${p.name}'s app through DefiLlama's protocol page rather than a search ad.`, cost: 'nothing', time: '10 minutes' },
    { text: `Move $${capital} of USDC plus a little ${chain} gas token to the wallet, bridging only through the chain's canonical bridge or a large exchange withdrawal.`, cost: `the $${capital} principal plus $1 to $10 in fees`, time: '15 to 30 minutes' },
    { text: `${actionFor(p, capital, chain)}.${multi}`, cost: `$${capital} at risk plus ${gas.tx}`, time: '20 minutes' },
    { text: `Come back once a week and make one more real action (a top-up, a claim, a rebalance or a vote), so the wallet shows use over many weeks, not one day.`, cost: `about $${weeklyGas} of gas a week, about $${weeklyGas * weeks} over the hold`, time: `10 minutes a week for ${weeks} weeks` },
    { text: `Keep the position at least ${hold} days. Exit early if the protocol's TVL falls more than 25% in a week on DefiLlama or its app pauses withdrawals.`, cost: `the $${capital} stays locked and exposed to contract risk`, time: `${hold} days` },
    { text: `If ${p.name} announces points or a token, claim only from the link on its own app or official account; never sign a message that asks to approve unlimited spending.`, cost: 'gas for one claim; never a fee to a third party', time: '10 minutes when it happens' },
  ];
}
export function stepText(s: FarmStep): string {
  const t = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
  return t.length > 600 ? `${t.slice(0, 597)}...` : t;
}

// ---------------------------------------------------------------- the board

export interface Radar {
  board: BoardRow[];
  plans: Record<string, FarmStep[]>;
  excluded: { slug: string; name: string; tvl_usd: number; category: string | null; code: string; why: string }[];
  exclusionCounts: Record<string, number>;
  live: { slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number; symbol: string | null }[];
  comparables: Comparable[];
  globalMultiple: number;
  survivors: number;
}

export function buildRadar(snap: Snapshot): Radar {
  const comps = comparables(snap.protocols);
  const watch = new Set(snap.watchlist);
  const excluded: Radar['excluded'] = [];
  const counts: Record<string, number> = {};
  const chosen: SnapshotProtocol[] = [];
  for (const p of snap.protocols) {
    let ex = exclusionOf(p);
    if (ex === null && !watch.has(p.slug) && p.tvl_usd >= snap.floor_usd) {
      ex = { code: 'parent-protocol', why: 'passes every visible rule yet the house watchlist leaves it out: DefiLlama records a parent protocol for it, so it is a sub-product' };
    }
    if (watch.has(p.slug) || ex === null) chosen.push(p);
    else {
      counts[ex.code] = (counts[ex.code] ?? 0) + 1;
      excluded.push({ slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, category: p.category, code: ex.code, why: ex.why });
    }
  }
  const plans: Record<string, FarmStep[]> = {};
  const scored = chosen.map((p) => {
    const f = factorsFor(p, snap.as_of, comps);
    if (watch.has(p.slug) && exclusionOf(p) !== null) f.notes.push(`On the house watchlist, though this model's filter flags it: ${exclusionOf(p)!.why}.`);
    plans[p.slug] = farmPlan(p, f.age);
    return { p, ...f };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlug(a.p, b.p));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains, tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d, listed_at: s.p.listed_at, age_days: s.age,
    tier: watch.has(s.p.slug) ? 'watchlist' : 'early', token_status: 'records no token',
    implied_value_usd: s.implied, factors: s.factors, data_notes: s.notes, farm_steps: plans[s.p.slug]!.map(stepText),
  }));
  const live = snap.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || bySlug(a, b))
    .slice(0, 30)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, symbol: p.symbol }));
  excluded.sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a, b));
  const comparableList = [...comps.byCategory.values()].sort((a, b) => b.tokens - a.tokens || (a.category < b.category ? -1 : 1));
  return { board, plans, excluded, exclusionCounts: counts, live, comparables: comparableList, globalMultiple: r4(comps.global), survivors: chosen.length };
}

/** Why the gate would refuse this board, or null. */
export function boardIssue(board: BoardRow[], snap: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `${board.length} rows, not 100 to 4000`;
  const known = new Set(snap.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
  }
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `missing watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `rank ${i + 1} is worth more than rank ${i}`;
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row has the same implied value';
  return null;
}
