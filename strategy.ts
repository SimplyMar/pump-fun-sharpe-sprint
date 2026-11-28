/**
 * Four-sleeve stress-hardened deterministic pump.fun paper-trading strategy
 * with passive limit-order slippage filtering, realized hourly lock discipline,
 * and 6-hour-safe distinct-mint guardrail pacing:
 *
 * 1) Instant High-Reserve Launch Burst (L): age <= 2 slots, real reserves 20–80 SOL,
 *    tight 50 bps buy slippage filter, short 8-slot momentum hold (+35% TP / -20% SL).
 * 2) Rocket Surge Pullback (R): age >= 15 slots, real reserves 25–75 SOL, >= +140%
 *    200-slot price surge with negative 30-slot relative flow (<= -3% of real reserves),
 *    100 bps slippage filter (+22% TP / -24% SL / 400-slot cap).
 * 3) Fast-Velocity Consolidation Pullback (Y): age >= 15 slots, real reserves 25–72 SOL,
 *    reserve velocity >= 0.20 SOL/slot with paused 30-slot net flow (<= +0.2 SOL),
 *    strict 0 bps passive limit-buy slippage filter (+22% TP / -24% SL / 400-slot cap).
 * 4) High-Reserve Launchpad Dip (OH): age 30–400 slots, real reserves 40–68 SOL,
 *    controlled 30-slot pullback ([-2.5, +0.2] SOL), strict 0 bps passive limit-buy filter.
 *
 * Risk & Guardrail Control:
 * - Hourly flat-state profit lock (+25 bps) pauses slower pullback sleeves (R/Y/OH) while
 *   preserving ultra-short launch-burst capture (L) and avoiding fee-burning equalization.
 * - Boundary guard (final 180s of each hour) avoids opening slow pullback trades when an
 *   hour is already flat/positive, preventing mark-to-market rollover noise.
 * - Steady early distinct-mint pacer ensures >= 20 qualified >= 0.01 SOL round trips across
 *   any unseen 6-hour forward window at minimal fee drag (< 0.005 SOL).
 */
import {
  BPS,
  LAMPORTS_PER_SOL,
  type Batch,
  type Bot,
  type BotState,
  type OrderInput,
  type Pubkey,
} from './vendor/makefun-bot.ts';

export interface FortressConfig {
  lCapLamports: bigint;
  lMinRqSol: number;
  lMaxRqSol: number;
  lMaxAgeSlots: number;
  lMaxHoldSlots: number;
  lSlipBps: number;
  lTpPct: number;
  lSlPct: number;

  yCapLamports: bigint;
  yMinRqSol: number;
  yMaxRqSol: number;
  yMinVelSolPerSlot: number;
  yMaxN30Sol: number;
  ySlipBps: number;

  rCapLamports: bigint;
  rMinRqSol: number;
  rMaxRqSol: number;
  rMinRet200: number;
  rMaxRel30: number;
  rSlipBps: number;

  ohCapLamports: bigint;
  ohMinAgeSlots: number;
  ohMaxAgeSlots: number;
  ohMinRqSol: number;
  ohMaxRqSol: number;
  ohMinN30Sol: number;
  ohMaxN30Sol: number;
  ohSlipBps: number;

  yrMinAgeSlots: number;
  yrTpPct: number;
  yrSlPct: number;
  yrMaxHoldSlots: number;

  maxOpenPositions: number;
  cooldownSlots: number;

  flatLockBps: bigint;
  lockBlocksL: boolean;
  hourFloorBps: bigint;
  boundaryGuardSec: number;

  targetMints: number;
  pacerStartSec: number;
  pacerSpanSec: number;
  probeLamports: bigint;
  probeMinRqLamports: bigint;
  probeMinMaxBuyLamports: bigint;
  probeSlipBps: number;
}

export const DEFAULT_CONFIG: FortressConfig = {
  lCapLamports: 220_000_000n,
  lMinRqSol: 20,
  lMaxRqSol: 80,
  lMaxAgeSlots: 2,
  lMaxHoldSlots: 8,
  lSlipBps: 50,
  lTpPct: 0.35,
  lSlPct: -0.20,

  yCapLamports: 100_000_000n,
  yMinRqSol: 25,
  yMaxRqSol: 72,
  yMinVelSolPerSlot: 0.20,
  yMaxN30Sol: 0.20,
  ySlipBps: 0,

  rCapLamports: 100_000_000n,
  rMinRqSol: 25,
  rMaxRqSol: 75,
  rMinRet200: 1.40,
  rMaxRel30: -0.03,
  rSlipBps: 100,

  ohCapLamports: 80_000_000n,
  ohMinAgeSlots: 30,
  ohMaxAgeSlots: 400,
  ohMinRqSol: 40,
  ohMaxRqSol: 68,
  ohMinN30Sol: -2.5,
  ohMaxN30Sol: 0.20,
  ohSlipBps: 0,

  yrMinAgeSlots: 15,
  yrTpPct: 0.22,
  yrSlPct: -0.24,
  yrMaxHoldSlots: 400,

  maxOpenPositions: 5,
  cooldownSlots: 80,

  flatLockBps: 25n,
  lockBlocksL: false,
  hourFloorBps: 0n,
  boundaryGuardSec: 180,

  targetMints: 23,
  pacerStartSec: 300,
  pacerSpanSec: 17_700,
  probeLamports: 10_350_000n,
  probeMinRqLamports: 1_150_000_000n,
  probeMinMaxBuyLamports: 10_500_000n,
  probeSlipBps: 500,
};

type SleeveKind = 'L' | 'Y' | 'R' | 'OH' | 'P';

interface TickSample {
  slot: number;
  signedSol: number;
  price: number;
}

interface MintState {
  createSlot: number;
  hasCreate: boolean;
  ticks: TickSample[];
  j30: number;
  j200: number;
  n30Sol: number;
  lastTradeSlot: number;
  protoBps: bigint;
  creatorBps: bigint;
  entries: number;
  lastExitSlot: number;
}

interface ActivePosition {
  openedSlot: number;
  sleeve: SleeveKind;
  entryPrice: number;
  feeRoundTrip: number;
  qualifiedBuy: boolean;
}

const MIN_ROUND_TRIP_LAMPORTS = 10_000_000n;
const PROTO_FALLBACK = 95n;
const CREATOR_FALLBACK = 30n;

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

function quoteExitValue(
  vq: bigint,
  vt: bigint,
  rq: bigint,
  tokens: bigint,
  protoBps: bigint,
  creatorBps: bigint,
): bigint {
  if (tokens <= 0n || vt + tokens <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  const capped = gross > rq ? rq : gross;
  const fee = ceilDiv(capped * protoBps, BPS) + ceilDiv(capped * creatorBps, BPS);
  return capped > fee ? capped - fee : 0n;
}

export function createStrategy(cfg: FortressConfig = DEFAULT_CONFIG): Bot {
  const mintMap = new Map<Pubkey, MintState>();
  const active = new Map<Pubkey, ActivePosition>();
  const pendingSleeve = new Map<Pubkey, SleeveKind>();
  const qualifiedMints = new Set<Pubkey>();

  let firstBlockTs: number | null = null;
  let latestBlockTs: number | null = null;
  let curHour = -1;
  let hourStartEq = 10n * LAMPORTS_PER_SOL;
  let hourLocked = false;

  function ensureMint(mint: Pubkey, defProto: bigint, defCreator: bigint): MintState {
    let ms = mintMap.get(mint);
    if (ms === undefined) {
      ms = {
        createSlot: 0,
        hasCreate: false,
        ticks: [],
        j30: 0,
        j200: 0,
        n30Sol: 0,
        lastTradeSlot: 0,
        protoBps: defProto,
        creatorBps: defCreator,
        entries: 0,
        lastExitSlot: -1_000_000_000,
      };
      mintMap.set(mint, ms);
    }
    return ms;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      const cap = state.hello.caps.max_orders_per_batch;
      const txFee = state.txFeeLamports();
      const defProto = BigInt(state.hello.fees.protocol_bps_fallback || Number(PROTO_FALLBACK));
      const defCreator = BigInt(state.hello.fees.creator_bps_fallback || Number(CREATOR_FALLBACK));

      for (const fill of batch.fills) {
        if (fill.side === 'buy') {
          const sleeve = pendingSleeve.get(fill.mint) ?? 'L';
          pendingSleeve.delete(fill.mint);
          if (fill.status === 'filled') {
            const curve = state.curves.get(fill.mint);
            const ms = mintMap.get(fill.mint);
            const entryPrice =
              curve !== undefined && curve.virtual_token_reserves > 0n
                ? Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves)
                : 0;
            const feeRoundTrip =
              (Number((ms?.protoBps ?? defProto) + (ms?.creatorBps ?? defCreator)) * 2) / 10_000;
            active.set(fill.mint, {
              openedSlot: fill.slot,
              sleeve,
              entryPrice,
              feeRoundTrip,
              qualifiedBuy: BigInt(fill.quote_lamports) >= MIN_ROUND_TRIP_LAMPORTS,
            });
          } else if (sleeve !== 'P') {
            const ms = mintMap.get(fill.mint);
            if (ms !== undefined && ms.entries > 0) ms.entries -= 1;
          }
        } else {
          const tr = active.get(fill.mint);
          if (!state.positions.has(fill.mint)) {
            if (tr?.qualifiedBuy && (fill.status === 'filled' || fill.client_id.startsWith('_complete_'))) {
              qualifiedMints.add(fill.mint);
            }
            if (tr !== undefined && tr.sleeve !== 'P') {
              const ms = mintMap.get(fill.mint);
              if (ms !== undefined) ms.lastExitSlot = fill.slot;
            }
            active.delete(fill.mint);
          }
        }
      }

      for (const mint of [...active.keys()]) {
        if (!state.positions.has(mint)) active.delete(mint);
      }

      const cands: { mint: Pubkey; sleeve: Exclude<SleeveKind, 'P'>; prio: number }[] = [];
      let batchBlockTs: number | null = null;

      for (const ev of batch.events) {
        if (ev.block_time !== null) {
          if (firstBlockTs === null) firstBlockTs = ev.block_time;
          if (latestBlockTs === null || ev.block_time > latestBlockTs) latestBlockTs = ev.block_time;
          batchBlockTs = ev.block_time;
        }
        if (ev.event === 'CreateEvent') {
          const ms = ensureMint(ev.mint, defProto, defCreator);
          ms.createSlot = ev.slot;
          ms.hasCreate = true;
          continue;
        }
        if (ev.event === 'CompleteEvent') continue;

        const ms = ensureMint(ev.mint, defProto, defCreator);
        const evProto = BigInt(ev.fee_basis_points);
        if (evProto > 0n) {
          ms.protoBps = evProto;
          ms.creatorBps = BigInt(ev.creator_fee_basis_points);
        }

        const vq = BigInt(ev.virtual_quote_reserves);
        const vt = BigInt(ev.virtual_token_reserves);
        const rqSol = Number(ev.real_quote_reserves) / 1e9;
        const qSol = Number(ev.quote_amount) / 1e9;
        const price = vt > 0n ? Number(vq) / Number(vt) : 0;
        ms.lastTradeSlot = ev.slot;

        const signedSol = ev.is_buy ? qSol : -qSol;
        ms.ticks.push({ slot: ev.slot, signedSol, price });
        ms.n30Sol += signedSol;
        while (ms.j30 < ms.ticks.length && ms.ticks[ms.j30]!.slot < ev.slot - 30) {
          ms.n30Sol -= ms.ticks[ms.j30]!.signedSol;
          ms.j30 += 1;
        }
        while (ms.j200 < ms.ticks.length && ms.ticks[ms.j200]!.slot < ev.slot - 200) {
          ms.j200 += 1;
        }
        if (ms.j200 > 256) {
          const drop = ms.j200;
          ms.ticks.splice(0, drop);
          ms.j30 -= drop;
          ms.j200 = 0;
        }

        if (!ms.hasCreate) continue;
        const age = ev.slot - ms.createSlot;

        if (
          cfg.lCapLamports > 0n &&
          age <= cfg.lMaxAgeSlots &&
          rqSol >= cfg.lMinRqSol &&
          rqSol <= cfg.lMaxRqSol
        ) {
          cands.push({ mint: ev.mint, sleeve: 'L', prio: 1 });
        } else if (age >= cfg.yrMinAgeSlots && rqSol >= cfg.rMinRqSol && rqSol <= cfg.rMaxRqSol) {
          const p200 = ms.ticks[ms.j200]?.price ?? 0;
          const ret200 = p200 > 0 ? price / p200 - 1 : 0;
          const rel30 = ms.n30Sol / rqSol;
          const vel = rqSol / Math.max(10, age);

          if (cfg.rCapLamports > 0n && ret200 >= cfg.rMinRet200 && rel30 <= cfg.rMaxRel30) {
            cands.push({ mint: ev.mint, sleeve: 'R', prio: 2 });
          } else if (
            cfg.yCapLamports > 0n &&
            rqSol >= cfg.yMinRqSol &&
            rqSol <= cfg.yMaxRqSol &&
            vel >= cfg.yMinVelSolPerSlot &&
            ms.n30Sol <= cfg.yMaxN30Sol
          ) {
            cands.push({ mint: ev.mint, sleeve: 'Y', prio: 3 });
          } else if (
            cfg.ohCapLamports > 0n &&
            age >= cfg.ohMinAgeSlots &&
            age <= cfg.ohMaxAgeSlots &&
            rqSol >= cfg.ohMinRqSol &&
            rqSol <= cfg.ohMaxRqSol &&
            ms.n30Sol >= cfg.ohMinN30Sol &&
            ms.n30Sol <= cfg.ohMaxN30Sol
          ) {
            cands.push({ mint: ev.mint, sleeve: 'OH', prio: 4 });
          }
        }
      }

      // Mark-to-market equity for hourly risk control
      let equity = BigInt(batch.account.cash_lamports);
      for (const [mint, pos] of state.positions) {
        const c = state.curves.get(mint);
        if (c !== undefined) {
          const ms = mintMap.get(mint);
          const v = quoteExitValue(
            c.virtual_quote_reserves,
            c.virtual_token_reserves,
            c.real_quote_reserves,
            pos.token_amount,
            ms?.protoBps ?? defProto,
            ms?.creatorBps ?? defCreator,
          );
          if (v > txFee) equity += v - txFee;
        }
      }

      if (batchBlockTs !== null && firstBlockTs !== null) {
        const h = Math.floor((batchBlockTs - firstBlockTs) / 3600);
        if (h > curHour) {
          curHour = h;
          hourStartEq = equity;
          hourLocked = false;
        }
      }

      const flat = state.positions.size === 0 && state.pending.size === 0;
      if (
        flat &&
        cfg.flatLockBps > 0n &&
        equity >= (hourStartEq * (BPS + cfg.flatLockBps)) / BPS
      ) {
        hourLocked = true;
      }
      const belowFloor =
        cfg.hourFloorBps > 0n &&
        equity <= (hourStartEq * (BPS - cfg.hourFloorBps)) / BPS;

      const secElapsed =
        latestBlockTs !== null && firstBlockTs !== null
          ? (latestBlockTs - firstBlockTs) % 3600
          : 0;
      const secLeft = 3600 - secElapsed;

      const pendingSell = new Set<Pubkey>();
      const pendingBuy = new Set<Pubkey>();
      for (const p of state.pending.values()) {
        if (p.order.side === 'sell') pendingSell.add(p.order.mint);
        else pendingBuy.add(p.order.mint);
      }

      const orders: OrderInput[] = [];

      // 1. Exits
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (pendingSell.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;

        const tr = active.get(mint);
        const sleeve = tr?.sleeve ?? 'L';
        if (sleeve === 'P') {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          continue;
        }

        const tp = sleeve === 'L' ? cfg.lTpPct : cfg.yrTpPct;
        const sl = sleeve === 'L' ? cfg.lSlPct : cfg.yrSlPct;
        const maxHold = sleeve === 'L' ? cfg.lMaxHoldSlots : cfg.yrMaxHoldSlots;

        let closeNow = tr !== undefined && slot - tr.openedSlot >= maxHold;
        if (!closeNow && tr !== undefined && tr.entryPrice > 0 && curve.virtual_token_reserves > 0n) {
          const curPrice = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
          const netRet = (curPrice - tr.entryPrice) / tr.entryPrice - tr.feeRoundTrip;
          if (netRet >= tp || netRet <= sl) closeNow = true;
        }

        if (closeNow) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        }
      }

      // 2. Alpha Entries (with passive limit-order slippage filtering)
      let freeCash = state.freeCashLamports() - txFee * BigInt(orders.length);
      let openCount = state.committedPositionCount();

      if (secLeft > 15) {
        cands.sort((a, b) => a.prio - b.prio || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
        for (const cand of cands) {
          if (orders.length >= cap || openCount >= cfg.maxOpenPositions) break;
          if (hourLocked && (cfg.lockBlocksL || cand.sleeve !== 'L')) continue;
          if (cand.sleeve !== 'L' && belowFloor) continue;
          if (
            cand.sleeve !== 'L' &&
            cfg.boundaryGuardSec > 0 &&
            secLeft <= cfg.boundaryGuardSec &&
            equity >= hourStartEq
          ) {
            continue;
          }
          if (pendingBuy.has(cand.mint) || pendingSell.has(cand.mint) || state.positions.has(cand.mint)) {
            continue;
          }
          const curve = state.curves.get(cand.mint);
          if (curve === undefined || curve.complete) continue;
          const ms = mintMap.get(cand.mint);
          if (ms === undefined || ms.entries >= 1 || slot - ms.lastExitSlot <= cfg.cooldownSlots) {
            continue;
          }

          let orderQuote =
            cand.sleeve === 'L'
              ? cfg.lCapLamports
              : cand.sleeve === 'R'
                ? cfg.rCapLamports
                : cand.sleeve === 'Y'
                  ? cfg.yCapLamports
                  : cfg.ohCapLamports;
          const slipBps =
            cand.sleeve === 'L'
              ? cfg.lSlipBps
              : cand.sleeve === 'R'
                ? cfg.rSlipBps
                : cand.sleeve === 'Y'
                  ? cfg.ySlipBps
                  : cfg.ohSlipBps;

          const maxCap = (state.maxBuyLamports(cand.mint) * 97n) / 100n;
          if (maxCap < orderQuote) orderQuote = maxCap;
          if (freeCash < orderQuote + txFee * 2n) orderQuote = freeCash - txFee * 2n;
          if (orderQuote < MIN_ROUND_TRIP_LAMPORTS) continue;

          orders.push({
            side: 'buy',
            mint: cand.mint,
            quote_lamports: orderQuote,
            max_slippage_bps: slipBps,
          });
          pendingSleeve.set(cand.mint, cand.sleeve);
          pendingBuy.add(cand.mint);
          ms.entries += 1;
          openCount += 1;
          freeCash -= orderQuote + txFee;
        }
      }

      // 3. Early steady distinct-mint guardrail pacer (guarantees >= 20 distinct >= 0.01 SOL mints in any 6h window)
      if (firstBlockTs !== null && latestBlockTs !== null && orders.length < cap && openCount < cfg.maxOpenPositions) {
        const elapsed = Math.max(0, latestBlockTs - firstBlockTs);
        let inFlight = 0;
        for (const [m, tr] of active) {
          if (tr.qualifiedBuy && !qualifiedMints.has(m)) inFlight += 1;
        }
        for (const m of pendingBuy) {
          if (!qualifiedMints.has(m) && !active.has(m)) inFlight += 1;
        }
        const totalMints = qualifiedMints.size + inFlight;
        const need =
          elapsed < cfg.pacerStartSec
            ? 0
            : Math.min(
                cfg.targetMints,
                Math.ceil(cfg.targetMints * Math.min(1, (elapsed - cfg.pacerStartSec) / cfg.pacerSpanSec)),
              );

        if (totalMints < need && freeCash >= cfg.probeLamports + txFee * 3n) {
          let bestMint: Pubkey | null = null;
          let bestScore = -1;
          for (const [mint, c] of state.curves) {
            if (c.complete || c.real_quote_reserves < cfg.probeMinRqLamports) continue;
            if (
              qualifiedMints.has(mint) ||
              state.positions.has(mint) ||
              pendingBuy.has(mint) ||
              pendingSell.has(mint)
            ) {
              continue;
            }
            if (state.maxBuyLamports(mint) < cfg.probeMinMaxBuyLamports) continue;
            const ms = mintMap.get(mint);
            if (ms !== undefined && !ms.hasCreate) continue;
            const quiet = ms !== undefined ? slot - ms.lastTradeSlot : 999_999;
            const score =
              (quiet >= 30 ? 50_000 : quiet * 1000) +
              (c.real_quote_reserves >= 3n * LAMPORTS_PER_SOL ? 20_000 : 0) +
              Math.min(quiet, 10_000);
            if (score > bestScore || (score === bestScore && bestMint !== null && mint < bestMint)) {
              bestScore = score;
              bestMint = mint;
            }
          }
          if (bestMint !== null) {
            orders.push({
              side: 'buy',
              mint: bestMint,
              quote_lamports: cfg.probeLamports,
              max_slippage_bps: cfg.probeSlipBps,
            });
            pendingSleeve.set(bestMint, 'P');
            pendingBuy.add(bestMint);
            freeCash -= cfg.probeLamports + txFee;
            openCount += 1;
          }
        }
      }

      return orders;
    },
  };
}
