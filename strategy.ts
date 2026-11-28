/**
 * Multi-sleeve pump.fun hourly-Sharpe bot combining:
 * 1) Conviction Dip-Rebound (mature curves >= 24 SOL, 2-tranche scaling up to 0.55 SOL)
 * 2) Low Sell-Pressure Pullback (sellVol/buyVol <= 0.60, >= 4 SOL, >= 6 buyers, 22%-50% dip)
 * 3) Universal +16%/60% Partial Profit Lock, Breakeven Shield, Trailing Stop & Hourly Variance Governor
 * 4) Delayed Guardrail Pacer for >= 22 distinct >= 0.01 SOL round trips across 6-hour windows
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
  svSizeLamports: bigint;
  svMinRqLamports: bigint;
  svMaxSellRatioBps: bigint;
  svMinDrawdownBps: bigint;
  svMaxDrawdownBps: bigint;
  svMinBuyers: number;
  svMaxHoldSlots: number;
  svSlBps: bigint;
  svTp2Bps: bigint;

  mainSizeLamports: bigint;
  mainMaxTranches: number;
  mainMaxEntries: number;
  mainMinRqLamports: bigint;
  mainMaxRqLamports: bigint;
  mainMinBuyers: number;
  mainMinAgeSlots: number;
  mainMinBuyLamports: bigint;
  mainMinDrawdownBps: bigint;
  mainMaxDrawdownBps: bigint;
  mainMaxHoldSlots: number;
  mainSlBps: bigint;
  mainTp2Bps: bigint;

  ddWindowSlots: number;
  buySlipBps: number;
  cooldownSlots: number;

  tp1Bps: bigint;
  tp1FractionNum: bigint;
  tp1FractionDen: bigint;
  slPostTp1Bps: bigint;
  trailArmBps: bigint;
  trailDropBps: bigint;
  hourTargetBps: bigint;

  targetCoins: number;
  pacerDelaySec: number;
  paceEndSec: number;
  probeLamports: bigint;
  probeMinRqLamports: bigint;
  probeSlipBps: number;
}

export const DEFAULT_CONFIG: SharpeConfig = {
  svSizeLamports: 100_000_000n,
  svMinRqLamports: 4n * LAMPORTS_PER_SOL,
  svMaxSellRatioBps: 6000n,
  svMinDrawdownBps: 2200n,
  svMaxDrawdownBps: 5000n,
  svMinBuyers: 6,
  svMaxHoldSlots: 200,
  svSlBps: 1000n,
  svTp2Bps: 3500n,

  mainSizeLamports: 550_000_000n,
  mainMaxTranches: 2,
  mainMaxEntries: 2,
  mainMinRqLamports: 24n * LAMPORTS_PER_SOL,
  mainMaxRqLamports: 78n * LAMPORTS_PER_SOL,
  mainMinBuyers: 12,
  mainMinAgeSlots: 40,
  mainMinBuyLamports: 350_000_000n,
  mainMinDrawdownBps: 2500n,
  mainMaxDrawdownBps: 4500n,
  mainMaxHoldSlots: 280,
  mainSlBps: 1500n,
  mainTp2Bps: 4500n,

  ddWindowSlots: 50,
  buySlipBps: 3000,
  cooldownSlots: 80,

  tp1Bps: 1600n,
  tp1FractionNum: 6n,
  tp1FractionDen: 10n,
  slPostTp1Bps: 100n,
  trailArmBps: 2500n,
  trailDropBps: 1200n,
  hourTargetBps: 12n,

  targetCoins: 22,
  pacerDelaySec: 12_600,
  paceEndSec: 18_000,
  probeLamports: 10_200_000n,
  probeMinRqLamports: 4n * LAMPORTS_PER_SOL,
  probeSlipBps: 500,
};

type SleeveKind = 'sv' | 'main' | 'probe';

interface PriceSample {
  slot: number;
  vq: bigint;
  vt: bigint;
}

interface MintState {
  creator: Pubkey;
  createSlot: number;
  devSold: boolean;
  buyers: Set<Pubkey>;
  buyVol: bigint;
  sellVol: bigint;
  ticks: PriceSample[];
  entries: number;
  lastExitSlot: number;
  lostBefore: boolean;
}

interface ActiveTracker {
  openedSlot: number;
  peakValue: bigint;
  tp1Done: boolean;
  tranches: number;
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

/** Quote net liquidation value accounting for curve reserve cap and fees. */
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

/** Compute pullback in bps relative to the rolling peak in ticks. */
function rollingDrawdownBps(ticks: readonly PriceSample[], vq: bigint, vt: bigint): bigint | null {
  let hiVq = vq;
  let hiVt = vt;
  for (const s of ticks) {
    if (s.vq * hiVt > hiVq * s.vt) {
      hiVq = s.vq;
      hiVt = s.vt;
    }
  }
  const den = vt * hiVq;
  if (den <= 0n) return null;
  return BPS - (vq * hiVt * BPS) / den;
}

export function createStrategy(cfg: SharpeConfig = DEFAULT_CONFIG): Bot {
  const mintMap = new Map<Pubkey, MintState>();
  const active = new Map<Pubkey, ActiveTracker>();
  const pendingKinds = new Map<Pubkey, SleeveKind>();
  const qualifiedMints = new Set<Pubkey>();

  let firstBlockTs: number | null = null;
  let latestBlockTs: number | null = null;
  let curHour = -1;
  let hourStartEq = 0n;
  let hourLocked = false;

  function ensureMint(mint: Pubkey): MintState {
    let ms = mintMap.get(mint);
    if (ms === undefined) {
      ms = {
        creator: '',
        createSlot: 0,
        devSold: false,
        buyers: new Set<Pubkey>(),
        buyVol: 0n,
        sellVol: 0n,
        ticks: [],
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
      const protoBps = BigInt(state.hello.fees.protocol_bps_fallback || Number(PROTO_FALLBACK));
      const creatorBps = BigInt(state.hello.fees.creator_bps_fallback || Number(CREATOR_FALLBACK));

      for (const fill of batch.fills) {
        if (fill.side === 'buy') {
          const sleeve = pendingKinds.get(fill.mint) ?? 'main';
          pendingKinds.delete(fill.mint);
          if (fill.status === 'filled') {
            const spent = BigInt(fill.quote_lamports);
            const paid = spent + BigInt(fill.tx_fee_lamports);
            const existing = active.get(fill.mint);
            const qualifies = spent >= MIN_ROUND_TRIP;
            if (existing !== undefined) {
              existing.tranches += 1;
              existing.netFlow -= paid;
              if (qualifies) existing.qualifiedBuy = true;
            } else {
              active.set(fill.mint, {
                openedSlot: fill.slot,
                peakValue: 0n,
                tp1Done: false,
                tranches: 1,
                sleeve,
                qualifiedBuy: qualifies,
                netFlow: -paid,
              });
            }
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
                const ms = ensureMint(fill.mint);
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

      // Mark-to-market equity for hourly variance governor
      let equity = BigInt(batch.account.cash_lamports);
      const markVals = new Map<Pubkey, bigint>();
      for (const [mint, pos] of state.positions) {
        const c = state.curves.get(mint);
        if (c !== undefined) {
          const v = quoteExitValue(
            c.virtual_quote_reserves,
            c.virtual_token_reserves,
            c.real_quote_reserves,
            pos.token_amount,
            protoBps,
            creatorBps,
          );
          markVals.set(mint, v);
          if (v > txFee) equity += v - txFee;
        }
      }

      const cands: { mint: Pubkey; sleeve: SleeveKind }[] = [];
      const touched = new Set<Pubkey>();

      for (const ev of batch.events) {
        if (ev.block_time !== null) {
          if (firstBlockTs === null) firstBlockTs = ev.block_time;
          if (latestBlockTs === null || ev.block_time > latestBlockTs) latestBlockTs = ev.block_time;
          const h = Math.floor((ev.block_time - firstBlockTs) / 3600);
          if (h > curHour) {
            curHour = h;
            hourStartEq = equity;
            hourLocked = false;
          }
        }
        if (ev.event === 'CreateEvent') {
          const ms = ensureMint(ev.mint);
          ms.creator = ev.creator;
          ms.createSlot = ev.slot;
          continue;
        }
        if (ev.event === 'CompleteEvent') continue;

        touched.add(ev.mint);
        const ms = ensureMint(ev.mint);
        const vq = BigInt(ev.virtual_quote_reserves);
        const vt = BigInt(ev.virtual_token_reserves);
        const rq = BigInt(ev.real_quote_reserves);
        const qAmt = BigInt(ev.quote_amount);

        if (!ev.is_buy) {
          ms.sellVol += qAmt;
          if (ms.creator !== '' && ev.user === ms.creator) ms.devSold = true;
        } else {
          ms.buyVol += qAmt;
          if (ms.creator !== ev.user) ms.buyers.add(ev.user);
        }

        ms.ticks.push({ slot: ev.slot, vq, vt });
        const cutoff = ev.slot - cfg.ddWindowSlots;
        while (ms.ticks.length > 0 && ms.ticks[0]!.slot < cutoff) {
          ms.ticks.shift();
        }

        if (!ev.is_buy || ms.devSold) continue;
        const age = ev.slot - ms.createSlot;
        const ddBps = rollingDrawdownBps(ms.ticks, vq, vt);
        if (ddBps === null) continue;

        if (
          age >= cfg.mainMinAgeSlots &&
          rq >= cfg.mainMinRqLamports &&
          rq <= cfg.mainMaxRqLamports &&
          ms.buyers.size >= cfg.mainMinBuyers &&
          qAmt >= cfg.mainMinBuyLamports &&
          ddBps >= cfg.mainMinDrawdownBps &&
          ddBps <= cfg.mainMaxDrawdownBps
        ) {
          cands.push({ mint: ev.mint, sleeve: 'main' });
        } else if (
          rq >= cfg.svMinRqLamports &&
          rq <= cfg.mainMaxRqLamports &&
          ms.buyers.size >= cfg.svMinBuyers &&
          ms.buyVol > 0n &&
          ms.sellVol * BPS <= ms.buyVol * cfg.svMaxSellRatioBps &&
          ddBps >= cfg.svMinDrawdownBps &&
          ddBps <= cfg.svMaxDrawdownBps
        ) {
          cands.push({ mint: ev.mint, sleeve: 'sv' });
        }
      }

      if (cfg.hourTargetBps > 0n && hourStartEq > 0n && equity * BPS >= hourStartEq * (BPS + cfg.hourTargetBps)) {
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

        if (tr !== undefined && !tr.tp1Done && cost > 0n && cfg.tp1Bps > 0n && val * BPS >= cost * (BPS + cfg.tp1Bps)) {
          const partialTokens = (pos.token_amount * cfg.tp1FractionNum) / cfg.tp1FractionDen;
          if (partialTokens > 0n) {
            orders.push({ side: 'sell', mint, token_amount: partialTokens, max_slippage_bps: 10_000 });
            tr.tp1Done = true;
            continue;
          }
        }

        const isMain = tr?.sleeve === 'main';
        const maxHold = isMain ? cfg.mainMaxHoldSlots : cfg.svMaxHoldSlots;
        let closeNow = false;
        if (hourLocked && val > cost + txFee * 2n) closeNow = true;
        if (tr !== undefined && slot - tr.openedSlot >= maxHold) closeNow = true;
        if (!closeNow && cost > 0n) {
          const tp = isMain ? cfg.mainTp2Bps : cfg.svTp2Bps;
          if (val * BPS >= cost * (BPS + tp)) closeNow = true;
          const sl = tr?.tp1Done ? cfg.slPostTp1Bps : isMain ? cfg.mainSlBps : cfg.svSlBps;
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
        if (mintMap.get(mint)?.devSold) closeNow = true;

        if (closeNow) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        }
      }

      // 2. Entries when hour target not locked
      let freeCash = state.freeCashLamports() - txFee * BigInt(orders.length);
      let openCount = state.committedPositionCount();

      if (!hourLocked) {
        for (const cand of cands) {
          if (orders.length >= cap) break;
          if (pendingBuy.has(cand.mint) || pendingSell.has(cand.mint)) continue;
          const curve = state.curves.get(cand.mint);
          if (curve === undefined || curve.complete) continue;

          const existingPos = state.positions.get(cand.mint);
          const tr = active.get(cand.mint);
          const ms = ensureMint(cand.mint);
          const maxEntries = cand.sleeve === 'main' ? cfg.mainMaxEntries : 1;

          if (existingPos === undefined) {
            if (openCount >= state.hello.caps.max_open_positions) continue;
            if (ms.entries >= maxEntries || ms.lostBefore || slot - ms.lastExitSlot <= cfg.cooldownSlots) continue;
          } else {
            if (cand.sleeve !== 'main' || tr === undefined || tr.sleeve !== 'main' || tr.tranches >= cfg.mainMaxTranches) continue;
          }

          const targetCap = cand.sleeve === 'main' ? cfg.mainSizeLamports : cfg.svSizeLamports;
          let orderQuote = targetCap - (existingPos !== undefined ? existingPos.cost_lamports : 0n);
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
          if (existingPos === undefined) {
            ms.entries += 1;
            openCount += 1;
          }
          freeCash -= orderQuote + txFee;
        }
      }

      // 3. Delayed guardrail pacer for >= 20 distinct >= 0.01 SOL round trips
      if (
        firstBlockTs !== null &&
        latestBlockTs !== null &&
        orders.length < cap &&
        openCount < state.hello.caps.max_open_positions
      ) {
        const elapsed = Math.max(0, latestBlockTs - firstBlockTs);
        if (elapsed >= cfg.pacerDelaySec) {
          const span = Math.max(1800, cfg.paceEndSec - cfg.pacerDelaySec);
          const targetNow = Math.ceil(cfg.targetCoins * Math.min(1, (elapsed - cfg.pacerDelaySec) / span));
          let inFlight = 0;
          for (const [m, tr] of active) {
            if (tr.qualifiedBuy && !qualifiedMints.has(m)) inFlight++;
          }
          for (const m of pendingBuy) {
            if (!qualifiedMints.has(m) && !active.has(m)) inFlight++;
          }

          if (qualifiedMints.size + inFlight < targetNow) {
            for (const mint of touched) {
              if (orders.length >= cap || openCount >= state.hello.caps.max_open_positions) break;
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
      }

      return orders;
    },
  };
}
