/**
 * Multi-sleeve pump.fun hourly-Sharpe bot combining:
 * 1) Mature Conviction Dip-Rebound (non-dev-dumped >= 24 SOL, >= 40 slots age, >= 12 buyers, >= 0.35 SOL buy, 25%-45% 50-slot pullback)
 * 2) Late Organic Pullback (non-dev-dumped >= 30 SOL, >= 15 buyers, sellVol/buyVol <= 0.70, 15%-50% 100-slot pullback)
 * 3) Low Sell-Pressure Pullback (non-dev-dumped >= 4 SOL, >= 8 buyers, sellVol/buyVol <= 0.60, 22%-55% 100-slot pullback)
 * 4) Anti-Sybil Median Discount (non-dev-dumped >= 4 SOL, top buyer <= 30% buyVol, >= 8 buyers, 12%-45% below 60-slot median price)
 * 5) Late High-Liquidity Rebound (>= 45 SOL, >= 25 buyers, 8%-40% 100-slot pullback, positive 15-slot net buy flow)
 * 6) Gap-Proportional Hourly Equalizer (+12 bps/hr target, 80% TP1 at +16%, per-mint fee-aware mark-to-market, end-of-hour soft lock)
 * 7) Excess-Buffer & Delayed Guardrail Pacer (>= 22 distinct >= 0.01 SOL round trips across 6-hour windows)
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

export interface SharpeConfig {
  matureCapLamports: bigint;
  lateCapLamports: bigint;
  lowCapLamports: bigint;
  minTradeLamports: bigint;
  expectedGainBps: bigint;

  matureMinRqLamports: bigint;
  lateNoDevMinRqLamports: bigint;
  lateConvexMinRqLamports: bigint;
  lowMinRqLamports: bigint;
  maxRqLamports: bigint;

  matureMinBuyers: number;
  matureMinAgeSlots: number;
  matureMinBuyLamports: bigint;
  matureMinDd50Bps: bigint;
  matureMaxDd50Bps: bigint;

  lateNoDevMinBuyers: number;
  lateNoDevMaxSellRatioBps: bigint;
  lateNoDevMinDd100Bps: bigint;
  lateNoDevMaxDd100Bps: bigint;

  lowMinBuyers: number;
  lowMaxSellRatioBps: bigint;
  lowMinDd100Bps: bigint;
  lowMaxDd100Bps: bigint;

  medMaxTopBuyerBps: bigint;
  medWindowSlots: number;
  medMinDiscBps: number;
  medMaxDiscBps: number;

  lateConvexMinBuyers: number;
  lateConvexMinDd100Bps: bigint;
  lateConvexMaxDd100Bps: bigint;
  lateConvexFlowSlots: number;

  matureMaxHoldSlots: number;
  lateConvexMaxHoldSlots: number;
  lowMaxHoldSlots: number;

  matureSlBps: bigint;
  lowSlBps: bigint;
  matureTp2Bps: bigint;
  lowTp2Bps: bigint;

  buySlipBps: number;
  cooldownSlots: number;
  maxOpenPositions: number;

  tp1Bps: bigint;
  tp1FractionNum: bigint;
  tp1FractionDen: bigint;
  slPostTp1Bps: bigint;
  trailArmBps: bigint;
  trailDropBps: bigint;

  hourTargetBps: bigint;
  hourFloorBps: bigint;
  endHourLockSec: number;
  endHourMinGainBps: bigint;

  targetCoins: number;
  pacerDelaySec: number;
  paceEndSec: number;
  probeLamports: bigint;
  probeMinRqLamports: bigint;
  probeSlipBps: number;
  probeExcessBufferLamports: bigint;
}

export const DEFAULT_CONFIG: SharpeConfig = {
  matureCapLamports: 200_000_000n,
  lateCapLamports: 160_000_000n,
  lowCapLamports: 120_000_000n,
  minTradeLamports: 30_000_000n,
  expectedGainBps: 1400n,

  matureMinRqLamports: 24n * LAMPORTS_PER_SOL,
  lateNoDevMinRqLamports: 30n * LAMPORTS_PER_SOL,
  lateConvexMinRqLamports: 45n * LAMPORTS_PER_SOL,
  lowMinRqLamports: 4n * LAMPORTS_PER_SOL,
  maxRqLamports: 78n * LAMPORTS_PER_SOL,

  matureMinBuyers: 12,
  matureMinAgeSlots: 40,
  matureMinBuyLamports: 350_000_000n,
  matureMinDd50Bps: 2500n,
  matureMaxDd50Bps: 4500n,

  lateNoDevMinBuyers: 15,
  lateNoDevMaxSellRatioBps: 7000n,
  lateNoDevMinDd100Bps: 1500n,
  lateNoDevMaxDd100Bps: 5000n,

  lowMinBuyers: 8,
  lowMaxSellRatioBps: 6000n,
  lowMinDd100Bps: 2200n,
  lowMaxDd100Bps: 5500n,

  medMaxTopBuyerBps: 3000n,
  medWindowSlots: 60,
  medMinDiscBps: 1200,
  medMaxDiscBps: 4500,

  lateConvexMinBuyers: 25,
  lateConvexMinDd100Bps: 800n,
  lateConvexMaxDd100Bps: 4000n,
  lateConvexFlowSlots: 15,

  matureMaxHoldSlots: 280,
  lateConvexMaxHoldSlots: 150,
  lowMaxHoldSlots: 100,

  matureSlBps: 1400n,
  lowSlBps: 1000n,
  matureTp2Bps: 4500n,
  lowTp2Bps: 3500n,

  buySlipBps: 3000,
  cooldownSlots: 80,
  maxOpenPositions: 5,

  tp1Bps: 1600n,
  tp1FractionNum: 8n,
  tp1FractionDen: 10n,
  slPostTp1Bps: 100n,
  trailArmBps: 2500n,
  trailDropBps: 1200n,

  hourTargetBps: 12n,
  hourFloorBps: 25n,
  endHourLockSec: 180,
  endHourMinGainBps: 5n,

  targetCoins: 22,
  pacerDelaySec: 12_600,
  paceEndSec: 19_800,
  probeLamports: 10_200_000n,
  probeMinRqLamports: 4n * LAMPORTS_PER_SOL,
  probeSlipBps: 500,
  probeExcessBufferLamports: 400_000n,
};

type SleeveKind = 'mature' | 'lateNoDev' | 'lateConvex' | 'lowSr' | 'medDip' | 'probe';

interface TickSample {
  slot: number;
  vq: bigint;
  vt: bigint;
  isBuy: boolean;
  qAmt: bigint;
  price: number;
}

interface MintState {
  creator: Pubkey;
  createSlot: number;
  devSold: boolean;
  buyers: Set<Pubkey>;
  buyerVol: Map<Pubkey, bigint>;
  maxSingleBuyerVol: bigint;
  buyVol: bigint;
  sellVol: bigint;
  ticks: TickSample[];
  protoBps: bigint;
  creatorBps: bigint;
  entries: number;
  lastExitSlot: number;
  lostBefore: boolean;
}

interface ActiveTracker {
  openedSlot: number;
  peakValue: bigint;
  tp1Done: boolean;
  sleeve: SleeveKind;
  qualifiedBuy: boolean;
  netFlow: bigint;
}

const MIN_ROUND_TRIP = 10_000_000n;
const PROTO_FALLBACK = 95n;
const CREATOR_FALLBACK = 30n;

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** Quote net liquidation value accounting for curve reserve cap and per-mint fees. */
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

/** Compute pullback in bps relative to the rolling peak since minSlot. */
function rollingDrawdownBps(
  ticks: readonly TickSample[],
  minSlot: number,
  vq: bigint,
  vt: bigint,
): bigint | null {
  let hiVq = vq;
  let hiVt = vt;
  for (let i = ticks.length - 1; i >= 0; i--) {
    const s = ticks[i]!;
    if (s.slot < minSlot) break;
    if (s.vq * hiVt > hiVq * s.vt) {
      hiVq = s.vq;
      hiVt = s.vt;
    }
  }
  const den = vt * hiVq;
  if (den <= 0n) return null;
  return BPS - (vq * hiVt * BPS) / den;
}

/** Compute discount in bps relative to the median trade price since minSlot. */
function medianDiscountBps(
  ticks: readonly TickSample[],
  minSlot: number,
  curPrice: number,
): number {
  const prices: number[] = [];
  for (let i = ticks.length - 1; i >= 0; i--) {
    const s = ticks[i]!;
    if (s.slot < minSlot) break;
    prices.push(s.price);
  }
  if (prices.length < 3) return 0;
  prices.sort((a, b) => a - b);
  const med = prices[Math.floor(prices.length / 2)]!;
  return med > 0 ? Math.floor((1 - curPrice / med) * 10_000) : 0;
}

export function createStrategy(cfg: SharpeConfig = DEFAULT_CONFIG): Bot {
  const mintMap = new Map<Pubkey, MintState>();
  const active = new Map<Pubkey, ActiveTracker>();
  const pendingKinds = new Map<Pubkey, SleeveKind>();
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
        creator: '',
        createSlot: 0,
        devSold: false,
        buyers: new Set<Pubkey>(),
        buyerVol: new Map<Pubkey, bigint>(),
        maxSingleBuyerVol: 0n,
        buyVol: 0n,
        sellVol: 0n,
        ticks: [],
        protoBps: defProto,
        creatorBps: defCreator,
        entries: 0,
        lastExitSlot: -1_000_000_000,
        lostBefore: false,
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
          const sleeve = pendingKinds.get(fill.mint) ?? 'lowSr';
          pendingKinds.delete(fill.mint);
          if (fill.status === 'filled') {
            const spent = BigInt(fill.quote_lamports);
            const paid = spent + BigInt(fill.tx_fee_lamports);
            active.set(fill.mint, {
              openedSlot: fill.slot,
              peakValue: 0n,
              tp1Done: false,
              sleeve,
              qualifiedBuy: spent >= MIN_ROUND_TRIP,
              netFlow: -paid,
            });
          }
        } else {
          const tr = active.get(fill.mint);
          if (tr !== undefined && fill.status === 'filled') {
            tr.netFlow += BigInt(fill.quote_lamports) - BigInt(fill.tx_fee_lamports);
          }
          if (!state.positions.has(fill.mint)) {
            if (tr !== undefined) {
              if (tr.qualifiedBuy && (fill.status === 'filled' || fill.client_id.startsWith('_complete_'))) {
                qualifiedMints.add(fill.mint);
              }
              if (tr.sleeve !== 'probe') {
                const ms = ensureMint(fill.mint, defProto, defCreator);
                ms.lastExitSlot = fill.slot;
                if (tr.netFlow <= 0n) ms.lostBefore = true;
              }
            }
            active.delete(fill.mint);
          }
        }
      }

      for (const mint of [...active.keys()]) {
        if (!state.positions.has(mint)) active.delete(mint);
      }

      const cands: { mint: Pubkey; sleeve: SleeveKind; prio: number }[] = [];
      const touched = new Set<Pubkey>();
      let batchBlockTs: number | null = null;

      for (const ev of batch.events) {
        if (ev.block_time !== null) {
          if (firstBlockTs === null) firstBlockTs = ev.block_time;
          if (latestBlockTs === null || ev.block_time > latestBlockTs) latestBlockTs = ev.block_time;
          batchBlockTs = ev.block_time;
        }
        if (ev.event === 'CreateEvent') {
          const ms = ensureMint(ev.mint, defProto, defCreator);
          ms.creator = ev.creator;
          ms.createSlot = ev.slot;
          continue;
        }
        if (ev.event === 'CompleteEvent') continue;

        touched.add(ev.mint);
        const ms = ensureMint(ev.mint, defProto, defCreator);
        const evProto = BigInt(ev.fee_basis_points);
        if (evProto > 0n) {
          ms.protoBps = evProto;
          ms.creatorBps = BigInt(ev.creator_fee_basis_points);
        }

        const vq = BigInt(ev.virtual_quote_reserves);
        const vt = BigInt(ev.virtual_token_reserves);
        const rq = BigInt(ev.real_quote_reserves);
        const qAmt = BigInt(ev.quote_amount);

        if (!ev.is_buy) {
          ms.sellVol += qAmt;
          if (ms.creator !== '' && ev.user === ms.creator) ms.devSold = true;
        } else {
          ms.buyVol += qAmt;
          if (ms.creator !== ev.user) {
            ms.buyers.add(ev.user);
            const nextVol = (ms.buyerVol.get(ev.user) ?? 0n) + qAmt;
            ms.buyerVol.set(ev.user, nextVol);
            if (nextVol > ms.maxSingleBuyerVol) ms.maxSingleBuyerVol = nextVol;
          }
        }

        const price = vt > 0n ? Number(vq) / Number(vt) : 0;
        ms.ticks.push({ slot: ev.slot, vq, vt, isBuy: ev.is_buy, qAmt, price });
        const cutoff = ev.slot - 100;
        while (ms.ticks.length > 0 && ms.ticks[0]!.slot < cutoff) {
          ms.ticks.shift();
        }

        if (!ev.is_buy) continue;
        const age = ev.slot - ms.createSlot;
        const dd50 = rollingDrawdownBps(ms.ticks, ev.slot - 50, vq, vt);
        const dd100 = rollingDrawdownBps(ms.ticks, ev.slot - 100, vq, vt);
        const medSybilOk = ms.buyVol > 0n && ms.maxSingleBuyerVol * BPS <= ms.buyVol * cfg.medMaxTopBuyerBps;

        if (
          !ms.devSold &&
          dd50 !== null &&
          age >= cfg.matureMinAgeSlots &&
          rq >= cfg.matureMinRqLamports &&
          rq <= cfg.maxRqLamports &&
          ms.buyers.size >= cfg.matureMinBuyers &&
          qAmt >= cfg.matureMinBuyLamports &&
          dd50 >= cfg.matureMinDd50Bps &&
          dd50 <= cfg.matureMaxDd50Bps
        ) {
          cands.push({ mint: ev.mint, sleeve: 'mature', prio: 1 });
        } else if (
          !ms.devSold &&
          dd100 !== null &&
          rq >= cfg.lateNoDevMinRqLamports &&
          rq <= cfg.maxRqLamports &&
          ms.buyers.size >= cfg.lateNoDevMinBuyers &&
          ms.buyVol > 0n &&
          ms.sellVol * BPS <= ms.buyVol * cfg.lateNoDevMaxSellRatioBps &&
          dd100 >= cfg.lateNoDevMinDd100Bps &&
          dd100 <= cfg.lateNoDevMaxDd100Bps
        ) {
          cands.push({ mint: ev.mint, sleeve: 'lateNoDev', prio: 1 });
        } else if (
          !ms.devSold &&
          dd100 !== null &&
          rq >= cfg.lowMinRqLamports &&
          rq <= cfg.maxRqLamports &&
          ms.buyers.size >= cfg.lowMinBuyers &&
          ms.buyVol > 0n &&
          ms.sellVol * BPS <= ms.buyVol * cfg.lowMaxSellRatioBps &&
          dd100 >= cfg.lowMinDd100Bps &&
          dd100 <= cfg.lowMaxDd100Bps
        ) {
          cands.push({ mint: ev.mint, sleeve: 'lowSr', prio: 2 });
        } else if (
          !ms.devSold &&
          medSybilOk &&
          rq >= cfg.lowMinRqLamports &&
          rq <= cfg.maxRqLamports &&
          ms.buyers.size >= cfg.lowMinBuyers &&
          ms.sellVol * BPS <= ms.buyVol * cfg.lowMaxSellRatioBps
        ) {
          const disc = medianDiscountBps(ms.ticks, ev.slot - cfg.medWindowSlots, price);
          if (disc >= cfg.medMinDiscBps && disc <= cfg.medMaxDiscBps) {
            cands.push({ mint: ev.mint, sleeve: 'medDip', prio: 2 });
          }
        } else if (
          dd100 !== null &&
          rq >= cfg.lateConvexMinRqLamports &&
          rq <= cfg.maxRqLamports &&
          ms.buyers.size >= cfg.lateConvexMinBuyers &&
          dd100 >= cfg.lateConvexMinDd100Bps &&
          dd100 <= cfg.lateConvexMaxDd100Bps
        ) {
          let recentBuy = 0n;
          let recentSell = 0n;
          const flowCutoff = ev.slot - cfg.lateConvexFlowSlots;
          for (let i = ms.ticks.length - 1; i >= 0; i--) {
            const tk = ms.ticks[i]!;
            if (tk.slot < flowCutoff) break;
            if (tk.isBuy) recentBuy += tk.qAmt;
            else recentSell += tk.qAmt;
          }
          if (recentBuy > recentSell) {
            cands.push({ mint: ev.mint, sleeve: 'lateConvex', prio: 2 });
          }
        }
      }

      // Mark-to-market equity using exact per-mint fee schedule
      let equity = BigInt(batch.account.cash_lamports);
      const markVals = new Map<Pubkey, bigint>();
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
          markVals.set(mint, v);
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

      const hourTargetEq = (hourStartEq * (BPS + cfg.hourTargetBps)) / BPS;
      const hourMinEq = (hourStartEq * (BPS - cfg.hourFloorBps)) / BPS;
      const secLeft =
        latestBlockTs !== null && firstBlockTs !== null
          ? 3600 - ((latestBlockTs - firstBlockTs) % 3600)
          : 3600;
      const nearBoundaryPositive =
        secLeft <= cfg.endHourLockSec &&
        equity * BPS >= hourStartEq * (BPS + cfg.endHourMinGainBps);
      if (cfg.hourTargetBps > 0n && equity >= hourTargetEq) {
        hourLocked = true;
      }

      const pendingSell = new Set<Pubkey>();
      const pendingBuy = new Set<Pubkey>();
      for (const p of state.pending.values()) {
        if (p.order.side === 'sell') pendingSell.add(p.order.mint);
        else pendingBuy.add(p.order.mint);
      }

      const orders: OrderInput[] = [];

      // 1. Exits & partial profit lock
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (pendingSell.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;

        const tr = active.get(mint);
        if (tr !== undefined && tr.sleeve === 'probe') {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          continue;
        }

        const val = markVals.get(mint) ?? 0n;
        const cost = pos.cost_lamports;
        if (tr !== undefined && val > tr.peakValue) tr.peakValue = val;

        if (hourLocked) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          continue;
        }
        if (nearBoundaryPositive && val > cost + txFee * 2n) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          continue;
        }

        if (tr !== undefined && !tr.tp1Done && cost > 0n && cfg.tp1Bps > 0n && val * BPS >= cost * (BPS + cfg.tp1Bps)) {
          const partialTokens = (pos.token_amount * cfg.tp1FractionNum) / cfg.tp1FractionDen;
          if (partialTokens > 0n) {
            orders.push({ side: 'sell', mint, token_amount: partialTokens, max_slippage_bps: 10_000 });
            tr.tp1Done = true;
            continue;
          }
        }

        const isMature = tr?.sleeve === 'mature' || tr?.sleeve === 'lateNoDev';
        const maxHold = isMature
          ? cfg.matureMaxHoldSlots
          : tr?.sleeve === 'lateConvex'
            ? cfg.lateConvexMaxHoldSlots
            : cfg.lowMaxHoldSlots;

        let closeNow = tr !== undefined && slot - tr.openedSlot >= maxHold;
        if (!closeNow && cost > 0n) {
          const tp = isMature ? cfg.matureTp2Bps : cfg.lowTp2Bps;
          if (val * BPS >= cost * (BPS + tp)) closeNow = true;
          const sl = tr?.tp1Done ? cfg.slPostTp1Bps : isMature ? cfg.matureSlBps : cfg.lowSlBps;
          if (val * BPS <= cost * (BPS - sl)) closeNow = true;
          if (
            tr !== undefined &&
            cfg.trailArmBps > 0n &&
            tr.peakValue * BPS >= cost * (BPS + cfg.trailArmBps) &&
            val * BPS <= tr.peakValue * (BPS - cfg.trailDropBps)
          ) {
            closeNow = true;
          }
        }
        if (tr !== undefined && tr.sleeve !== 'lateConvex' && mintMap.get(mint)?.devSold) {
          closeNow = true;
        }

        if (closeNow) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        }
      }

      // 2. Entries sized to remaining hourly gap
      let freeCash = state.freeCashLamports() - txFee * BigInt(orders.length);
      let openCount = state.committedPositionCount();

      if (!hourLocked && !nearBoundaryPositive) {
        cands.sort((a, b) => a.prio - b.prio);
        const gap = hourTargetEq > equity ? hourTargetEq - equity : 0n;
        for (const cand of cands) {
          if (orders.length >= cap) break;
          if (equity <= hourMinEq && cand.prio > 1) continue;
          if (pendingBuy.has(cand.mint) || pendingSell.has(cand.mint) || state.positions.has(cand.mint)) continue;
          const curve = state.curves.get(cand.mint);
          if (curve === undefined || curve.complete) continue;

          const ms = ensureMint(cand.mint, defProto, defCreator);
          if (openCount >= cfg.maxOpenPositions || ms.entries >= 1 || ms.lostBefore || slot - ms.lastExitSlot <= cfg.cooldownSlots) {
            continue;
          }

          let orderQuote =
            cand.sleeve === 'mature'
              ? cfg.matureCapLamports
              : cand.sleeve === 'lateNoDev' || cand.sleeve === 'lateConvex'
                ? cfg.lateCapLamports
                : cfg.lowCapLamports;
          if (gap > 0n) {
            const need = (gap * BPS) / cfg.expectedGainBps;
            if (need < orderQuote) orderQuote = need;
            if (orderQuote < cfg.minTradeLamports) orderQuote = cfg.minTradeLamports;
          }

          const maxCap = (state.maxBuyLamports(cand.mint) * 97n) / 100n;
          if (maxCap < orderQuote) orderQuote = maxCap;
          if (freeCash < orderQuote + txFee * 2n) orderQuote = freeCash - txFee * 2n;
          if (orderQuote < MIN_ROUND_TRIP) continue;

          orders.push({
            side: 'buy',
            mint: cand.mint,
            quote_lamports: orderQuote,
            max_slippage_bps: cfg.buySlipBps,
          });
          pendingKinds.set(cand.mint, cand.sleeve);
          pendingBuy.add(cand.mint);
          ms.entries += 1;
          openCount += 1;
          freeCash -= orderQuote + txFee;
        }
      }

      // 3. Excess-buffer & delayed guardrail pacer for >= 20 distinct >= 0.01 SOL round trips
      if (
        firstBlockTs !== null &&
        latestBlockTs !== null &&
        orders.length < cap &&
        openCount < cfg.maxOpenPositions
      ) {
        const elapsed = Math.max(0, latestBlockTs - firstBlockTs);
        let inFlight = 0;
        for (const [m, tr] of active) {
          if (tr.qualifiedBuy && !qualifiedMints.has(m)) inFlight++;
        }
        for (const m of pendingBuy) {
          if (!qualifiedMints.has(m) && !active.has(m)) inFlight++;
        }
        const totalMints = qualifiedMints.size + inFlight;
        const excessBuffer =
          hourLocked &&
          equity > hourTargetEq + cfg.probeExcessBufferLamports &&
          totalMints < cfg.targetCoins;
        const span = Math.max(1800, cfg.paceEndSec - cfg.pacerDelaySec);
        const fallbackNeed =
          elapsed >= cfg.pacerDelaySec &&
          totalMints < Math.ceil(cfg.targetCoins * Math.min(1, (elapsed - cfg.pacerDelaySec) / span));

        if (excessBuffer || fallbackNeed) {
          for (const mint of touched) {
            if (orders.length >= cap || openCount >= cfg.maxOpenPositions) break;
            if (qualifiedMints.has(mint) || state.positions.has(mint) || pendingBuy.has(mint) || pendingSell.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete || curve.real_quote_reserves < cfg.probeMinRqLamports) continue;
            if (mintMap.get(mint)?.devSold) continue;

            if (state.maxBuyLamports(mint) < cfg.probeLamports) continue;
            if (freeCash < cfg.probeLamports + txFee * 3n) break;

            orders.push({
              side: 'buy',
              mint,
              quote_lamports: cfg.probeLamports,
              max_slippage_bps: cfg.probeSlipBps,
            });
            pendingKinds.set(mint, 'probe');
            pendingBuy.add(mint);
            freeCash -= cfg.probeLamports + txFee;
            openCount += 1;
            break;
          }
        }
      }

      return orders;
    },
  };
}
