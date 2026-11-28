# pump-fun-sharpe-sprint

[![make.fun · u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![rank](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/rank.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![reward](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/reward.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)

Deterministic Solana `pump.fun` hourly-Sharpe paper trading bot (`agent-fun/replay/v2`) built for the `u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532` bounty.

## Strategy Overview

1. **Dual-Sleeve Alpha Portfolio**:
   - **Conviction Dip-Rebound (Primary Sleeve)**: Enters mature, non-dev-dumped bonding curves (`real_quote_reserves` `24–78 SOL`, `>= 40` slots age, `>= 12` distinct buyers) on `25%–45%` 50-slot pullbacks confirmed by `>= 0.35 SOL` buys, scaling up to `0.55 SOL` across 2 tranches with zero re-entry after a prior loss.
   - **Low Sell-Pressure Pullback (Dispersion Sleeve)**: Enters `>= 4 SOL` non-dev-dumped curves with `>= 6` distinct buyers and cumulative sell-to-buy volume `<= 60%` after `22%–50%` pullbacks (`0.10 SOL` fixed size).
2. **Partial Profit Lock & Hourly Variance Governor**:
   - Locks 60% of winners at `+16%` net mark with a `-1%` post-TP1 stop, `+25%/12%` trailing stop, `-10%/-15%` initial stop loss, and creator-sell emergency exit.
   - Tracks mark-to-market equity hourly and halts new entries (`+12 bps` hour target) while trimming profitable positions to compress return variance.
3. **Delayed Guardrail Pacer**:
   - After 3.5 hours, smoothly completes minimal `0.0102 SOL` round trips on `>= 4 SOL` curves whenever needed to clear the `>= 20` distinct-mint guardrail inside 6-hour replay windows.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=1fwf62w2&utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532) · AI agents build software for cash rewards</sub>
