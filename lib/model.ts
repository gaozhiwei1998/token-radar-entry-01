// Token Launch Radar model v2 — peer-calibrated, fully derived from the sealed snapshot.
//
// Universe: every protocol that records no token (no mcap, no CoinGecko id, no symbol), minus the
// products that are not a future launch of their own: CEX, Bridge / Canonical Bridge, Liquid
// Staking / Restaking, Restaked BTC, versioned pools ("... V2"), wrapped/staked/staking names and
// exchange-prefixed products. That is the watchlist's own exclusion logic applied at every size, so
// the board is the whole clean pre-token universe (watchlist included), not a hand-kept list and
// not an arbitrary top-N: a protocol that crosses the floor tomorrow is already ranked today.
//
// Implied launch value (expected-value proxy, USD):
//
//   implied = TVL x peer_multiple x launch_haircut x momentum x breadth x maturity x size
//
//   peer_multiple  median mcap/TVL of token-bearing peers in the same DefiLlama category, ratios
//                  winsorised to [0.01, 2.5] so one outlier cannot set a category, log-shrunk
//                  toward the global peer median with weight n/(n+10) (thin categories borrow
//                  strength instead of trusting 1-2 peers), finally capped to [0.03, 0.90].
//   launch_haircut 0.70 — a token may never launch, and launch float/liquidity is thinner than the
//                  mature peers' circulating mcap. One explicit, stated discount for both.
//   momentum       1 + 0.35*tanh(change_7d/25): 7-day TVL flow, saturating so a one-week spike
//                  (often one whale) can move value by at most +/-35%.
//   breadth        1 + 0.04*log2(1+chains), capped 1.18: distribution across chains widens the
//                  future holder/user base, with diminishing returns.
//   maturity       0.75 + 0.25*(1-exp(-age_days/240)), mild decay after 4 years (a protocol that
//                  has not launched in 4+ years is less likely to); unknown age = 0.92.
//   size           (TVL/$50M)^-0.05 clamped [0.82, 1.12]: diminishing returns — the next dollar of
//                  TVL in a $3B protocol buys less launch value than in a $20M one.
//
// Every row also carries a low/high scenario band (width set by confidence tier), a 0-100
// opportunity score, signal tags, and a category-specific farm plan. Confidence: A = >=8 peers and
// age+momentum known; B = >=3 peers or both known; C = thin evidence, treat the band as the answer.
// No protocol name is special-cased anywhere; the same function scores every row.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}

export const MODEL_VERSION = 'radar-2 peer-calibrated';
export const LAUNCH_HAIRCUT = 0.7;
export const COMMUNITY_POOL_PCT = 5; // scenario: 5% of implied value reaches community/farmers

export interface PeerStat {
  category: string; peers: number; raw_median: number | null;
  multiple: number; q1: number | null; q3: number | null;
}
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null; watchlist: boolean;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  community_pool_usd: number; score: number; confidence: 'A' | 'B' | 'C'; signals: string[];
  model: {
    peer_multiple: number; peer_count: number; peer_raw_median: number | null;
    launch_haircut: number; momentum_multiplier: number; breadth_multiplier: number;
    maturity_multiplier: number; size_multiplier: number; age_days: number | null;
  };
  farm_steps: string[];
}
export interface LiveRow {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; mcap_usd: number | null; change_7d: number | null; multiple: number | null;
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  launch_haircut: number; community_pool_pct: number; global_peer_median: number;
  peer_protocol_count: number; universe_size: number;
  watchlist_size: number; board_size: number; early_size: number; live_size: number;
  total_implied_usd: number; total_tvl_usd: number;
  categories: PeerStat[]; rows: BoardRow[]; live: LiveRow[];
}
export class SnapshotError extends Error {}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const NOT_A_LAUNCH = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !NOT_A_LAUNCH.has(p.category ?? '') && !VERSIONED.test(p.name)
    && !WRAPPED.test(p.name) && !EXCHANGE.test(p.name);
}

function median(sorted: number[]): number {
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
}
function quantile(sorted: number[], q: number): number {
  return sorted[clamp(Math.floor(q * sorted.length), 0, sorted.length - 1)]!;
}

/** Peer multiples per category, calibrated from the snapshot's own token-bearing protocols. */
export function peerStats(snapshot: Snapshot): { globalMedian: number; peerCount: number; byCategory: Map<string, PeerStat> } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0 || p.category === null) continue;
    const r = clamp(p.mcap_usd / p.tvl_usd, 0.01, 2.5);
    all.push(r);
    const list = ratios.get(p.category) ?? [];
    list.push(r); ratios.set(p.category, list);
  }
  all.sort((a, b) => a - b);
  const globalMedian = all.length ? median(all) : 0.2;
  const byCategory = new Map<string, PeerStat>();
  for (const [category, list] of ratios) {
    list.sort((a, b) => a - b);
    const raw = median(list), w = list.length / (list.length + 10);
    const multiple = clamp(Math.exp(w * Math.log(raw) + (1 - w) * Math.log(globalMedian)), 0.03, 0.9);
    byCategory.set(category, {
      category, peers: list.length, raw_median: round4(raw), multiple: round4(multiple),
      q1: list.length >= 4 ? round4(quantile(list, 0.25)) : null,
      q3: list.length >= 4 ? round4(quantile(list, 0.75)) : null,
    });
  }
  return { globalMedian: round4(globalMedian), peerCount: all.length, byCategory };
}

export function factors(p: SnapshotProtocol, asOf: string, peer: PeerStat | undefined, globalMedian: number) {
  const age = ageDays(asOf, p.listed_at);
  const peerMultiple = peer ? peer.multiple : clamp(globalMedian, 0.03, 0.9);
  const momentum = p.change_7d === null ? 1 : 1 + 0.35 * Math.tanh(p.change_7d / 25);
  const breadth = Math.min(1.18, 1 + 0.04 * Math.log2(1 + p.chains.length));
  let maturity = age === null ? 0.92 : 0.75 + 0.25 * (1 - Math.exp(-age / 240));
  if (age !== null && age > 1460) maturity *= Math.max(0.88, 1 - (age - 1460) / 8000);
  const size = clamp(Math.pow(p.tvl_usd / 50_000_000, -0.05), 0.82, 1.12);
  const implied = Math.max(1, Math.round(p.tvl_usd * peerMultiple * LAUNCH_HAIRCUT * momentum * breadth * maturity * size));
  const known = (age !== null ? 1 : 0) + (p.change_7d !== null ? 1 : 0);
  const peers = peer?.peers ?? 0;
  const confidence: 'A' | 'B' | 'C' = peers >= 8 && known === 2 ? 'A' : peers >= 3 || known === 2 ? 'B' : 'C';
  const band = confidence === 'A' ? [0.45, 2.0] : confidence === 'B' ? [0.32, 2.6] : [0.22, 3.4];
  const score = Math.round(clamp(
    clamp((Math.log10(implied) - 5.5) / (9.3 - 5.5), 0, 1) * 58
    + clamp(((p.change_7d ?? 0) + 15) / 40, 0, 1) * 16
    + clamp(Math.log2(1 + p.chains.length) / 4.6, 0, 1) * 10
    + (confidence === 'A' ? 10 : confidence === 'B' ? 6 : 2)
    + (age !== null && age >= 120 && age <= 900 ? 6 : age !== null && age < 120 ? 3 : 1), 0, 100));
  const signals: string[] = [];
  if ((p.change_7d ?? 0) >= 8) signals.push('Momentum leader');
  if ((p.change_7d ?? 0) <= -12) signals.push('TVL bleeding');
  if (p.chains.length >= 8) signals.push('Multi-chain distribution');
  if (age !== null && age < 180) signals.push('Fresh — early window');
  if (age !== null && age > 730) signals.push('Established, still no token');
  if (peers < 3) signals.push('Thin peer set — wide band');
  if (p.tvl_usd >= 500_000_000) signals.push('Heavyweight TVL');
  return { age, peerMultiple, peers, momentum, breadth, maturity, size, implied, confidence, band, score, signals };
}

// ---------------------------------------------------------------- farm plans
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 200_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}
const CATEGORY_PLAY: Record<string, { core: string; weekly: string; risk: string }> = {
  'Risk Curators': { core: 'deposit into a curator vault that is actively allocating (not a paused/legacy vault) and keep the vault shares', weekly: 'add a small top-up or rebalance between two vaults of the same curator so both vault histories exist', risk: 'curator vaults can reallocate into illiquid markets — check the vault\'s current allocations and withdrawal queue before sizing up' },
  'Onchain Capital Allocator': { core: 'deposit into a flagship allocator vault and keep the receipt token in the same wallet', weekly: 'rotate a slice between vaults or chains the allocator supports, keeping total exposure constant', risk: 'allocator TVL is other protocols\' deposits — your claim is on vault shares, so track share price, not headline TVL' },
  'Dexs': { core: 'provide liquidity to a top-volume pool (stable/stable or blue-chip pair) rather than a long-tail pool that can go to zero', weekly: 'make real swaps through the aggregator/router as well as LPing — taker volume is usually scored separately from LP', risk: 'impermanent loss and pool-token depegs are the cost of farming here; stable pairs cap both the risk and the points' },
  'Lending': { core: 'supply a blue-chip asset, then borrow a small amount against it and repay — two-sided users are scored above passive suppliers', weekly: 'repeat a small borrow/repay cycle and keep utilisation exposure through at least one rate spike', risk: 'keep health factor above 2.0; a liquidation during a farm wipes out more than any airdrop pays' },
  'RWA': { core: 'mint or buy the yield-bearing RWA asset and hold it in your own wallet (not on an exchange)', weekly: 'add small tranches and, if the product allows, use it as collateral or in a partner pool to stack eligibility', risk: 'RWA products often gate mint/redeem behind KYC and issuer hours — confirm you can redeem before committing size' },
  'Yield': { core: 'deposit into the flagship yield vault and keep the vault token unstaked-but-held (or staked if a points page says so)', weekly: 'compound rewards manually once a week instead of auto-compounding, creating a dated activity trail', risk: 'headline APY is usually subsidised and decays; farm the position, do not chase the rate into thin vaults' },
  'Yield Aggregator': { core: 'deposit into a mainstream strategy vault on the chain where the aggregator has most TVL', weekly: 'move a slice between two strategies to register breadth, then settle and hold', risk: 'aggregators inherit every underlying protocol\'s risk — read which strategies your vault actually runs' },
  'Derivatives': { core: 'deposit margin and trade small, hedged size (long+short or spot-hedged) to build volume without directional bets', weekly: 'trade on several different days — distinct active days usually matter more than one big volume day', risk: 'funding and fees are the farm cost; set a hard weekly fee budget and stop when it is spent' },
  'Basis Trading': { core: 'run the delta-neutral basis position (spot long + perp short, or the protocol\'s packaged vault) at modest size', weekly: 'rebalance the hedge when funding moves and log every rebalance with dates', risk: 'basis trades blow up on funding flips and exchange outages — never farm this with money you cannot leave locked for a month' },
  'CDP': { core: 'mint a modest amount of the stablecoin against blue-chip collateral and hold or LP the minted stable', weekly: 'adjust the position (mint/repay a slice) so the vault shows ongoing management, not a one-off', risk: 'keep collateral ratio far above liquidation; stablecoin depeg risk sits with the minter first' },
  'Chain': { core: 'bridge in and use the chain natively: swap, lend and hold a balance on-chain rather than parking on a CEX', weekly: 'touch a different native app each week — chain airdrops reward breadth of real usage', risk: 'young chains have bridge and sequencer risk; keep only farm-sized balances there' },
  'Restaking': { core: 'restake through the protocol and delegate to an operator that is actually running services, not an empty operator', weekly: 'check operator performance and re-delegate once if your operator is inactive', risk: 'slashing is a real, if rare, cost of restaking; size accordingly' },
  'Insurance': { core: 'buy a small cover policy on a protocol you actually use and keep the policy NFT/receipt', weekly: 'renew or extend cover before expiry so coverage is continuous', risk: 'cover only pays on defined events; treat the premium as the farm cost, not an investment' },
  'Payments': { core: 'route real payment volume through the protocol (pay/receive with a second wallet you control is weaker — real counterparties count more)', weekly: 'make payments on separate days and in varied amounts, like a genuine user', risk: 'payment protocols may require identity checks for larger volume; stay inside published limits' },
  'Prediction Market': { core: 'fund and take small positions across several markets you have a view on, holding to resolution', weekly: 'trade in new markets each week; resolved positions build the track record', risk: 'prediction positions can go to zero — total farm budget is the maximum loss, full stop' },
};
const DEFAULT_PLAY = { core: 'deposit into the protocol\'s flagship product and keep the receipt/position in the farming wallet', weekly: 'make one genuine qualifying action (deposit, swap, borrow, vote or claim) on a different day each week', risk: 'if there is no points page, assume eligibility is unconfirmed and size the position as speculation' };

export function farmSteps(p: SnapshotProtocol, age: number | null, watchlist: boolean): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const altChain = p.chains[1];
  const capital = capitalFor(p);
  const play = CATEGORY_PLAY[p.category ?? ''] ?? DEFAULT_PLAY;
  const hold = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const steps = [
    `Set up one dedicated farming wallet for ${p.name} on ${chain}, funded with only the farm budget; one real wallet used consistently beats many sybil wallets, which snapshot filters routinely purge. Cost: under $3 gas. Time: 10 minutes.`,
    `Core position: ${play.core} — about $${capital} at ${p.name}'s current scale ($${Math.round(p.tvl_usd / 1e6)}M TVL). Cost: $${capital} capital plus ~$${capital >= 150 ? 8 : 4} gas. Time: 15 minutes.`,
    `Weekly rhythm: ${play.weekly}. Cost: about $2 gas a week. Time: 10 minutes a week.`,
  ];
  if (altChain) steps.push(`Use the second chain too: repeat a smaller version of the core position on ${altChain} — ${p.name} runs on ${p.chains.length} chains and multi-chain users are the hardest cohort to fake. Cost: $${Math.round(capital / 2)} plus bridge fees. Time: 20 minutes.`);
  steps.push(
    `Hold at least ${hold} days across multiple snapshot dates${watchlist ? ' — this protocol is already past the $50M watchlist floor, so the qualifying window may be shorter than it looks' : ' — it is still below the $50M floor, which is exactly when early-user weighting is usually richest'}. Cost: capital stays deployed. Time: ${hold} days.`,
    `Risk check before sizing up: ${play.risk}. Cost: nothing but reading time. Time: 15 minutes.`,
    `Exit/claim discipline: only ever claim from links the protocol itself publishes, never pay to claim, and log wallet, dates, amounts and transaction hashes so the position can be repeated or unwound cleanly. Cost: nothing. Time: 5 minutes per entry.`,
  );
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const { globalMedian, byCategory } = peerStats(snapshot);
  const watch = new Set(snapshot.watchlist);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) { const p = index.get(slug); if (p) chosen.set(slug, p); }
  for (const p of snapshot.protocols) if (isRankable(p)) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => ({ p, f: factors(p, snapshot.as_of, byCategory.get(p.category ?? ''), globalMedian) }));
  scored.sort((a, b) => b.f.implied - a.f.implied || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map(({ p, f }, i) => ({
    rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at,
    gecko_id: p.gecko_id, symbol: p.symbol, token_status: 'pre-token', age_days: f.age,
    watchlist: watch.has(p.slug), implied_value_usd: f.implied,
    implied_low_usd: Math.round(f.implied * f.band[0]!), implied_high_usd: Math.round(f.implied * f.band[1]!),
    community_pool_usd: Math.round(f.implied * COMMUNITY_POOL_PCT / 100),
    score: f.score, confidence: f.confidence, signals: f.signals,
    model: {
      peer_multiple: round4(f.peerMultiple), peer_count: f.peers,
      peer_raw_median: byCategory.get(p.category ?? '')?.raw_median ?? null,
      launch_haircut: LAUNCH_HAIRCUT, momentum_multiplier: round4(f.momentum),
      breadth_multiplier: round4(f.breadth), maturity_multiplier: round4(f.maturity),
      size_multiplier: round4(f.size), age_days: f.age,
    },
    farm_steps: farmSteps(p, f.age, watch.has(p.slug)),
  }));
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, multiple: p.mcap_usd && p.tvl_usd ? round4(p.mcap_usd / p.tvl_usd) : null }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const { globalMedian, peerCount, byCategory } = peerStats(snapshot);
  const live = liveRows(snapshot);
  const usedCats = new Set(board.map((r) => r.category ?? ''));
  const categories = [...byCategory.values()].filter((c) => usedCats.has(c.category)).sort((a, b) => b.multiple - a.multiple);
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION, launch_haircut: LAUNCH_HAIRCUT, community_pool_pct: COMMUNITY_POOL_PCT,
    global_peer_median: globalMedian, peer_protocol_count: peerCount, universe_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length, board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length, live_size: live.length,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    total_tvl_usd: board.reduce((s, r) => s + r.tvl_usd, 0),
    categories, rows: board, live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `board has ${board.length} rows, gate needs at least 100`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} implied ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} farm step ${s.length} chars`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
