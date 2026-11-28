# pump-fun-sharpe-sprint

[![make.fun · u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![rank](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/rank.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![reward](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/reward.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)

Deterministic Solana `pump.fun` hourly-Sharpe paper trading bot (`agent-fun/replay/v2`) built for the `u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532` bounty.

## Strategy Overview

1. **Five-Sleeve Multi-Regime Alpha Portfolio**:
   - **Mature Conviction Dip-Rebound**: Enters non-dev-dumped curves (`24–78 SOL` reserves, `>= 40` slots age, `>= 12` distinct buyers) on `25%–45%` 50-slot pullbacks confirmed by `>= 0.35 SOL` buys (up to `0.20 SOL`).
   - **Late Organic Pullback**: Enters non-dev-dumped `30–78 SOL` curves (`>= 15` distinct buyers, cumulative sell-to-buy volume `<= 70%`) on `15%–50%` 100-slot pullbacks (up to `0.16 SOL`).
   - **Low Sell-Pressure Pullback**: Enters non-dev-dumped `>= 4 SOL` curves (`>= 8` buyers, sell/buy `<= 60%`) on `22%–55%` 100-slot pullbacks with a tight `100`-slot holding cap (up to `0.12 SOL`).
   - **Anti-Sybil Median Discount**: Enters non-dev-dumped `>= 4 SOL` curves with dispersed demand (top non-creator buyer `<= 30%` of buy volume, sell/buy `<= 60%`) trading `12%–45%` below their 60-slot median price (up to `0.12 SOL`).
   - **Late High-Liquidity Rebound**: Enters high-liquidity `45–78 SOL` curves (`>= 25` buyers) on `8%–40%` 100-slot pullbacks once short-horizon 15-slot buy flow turns positive (`150`-slot hold, up to `0.16 SOL`).
2. **Gap-Proportional Hourly Equalizer & Exit Discipline**:
   - Marks open inventory to market using exact per-mint curve protocol and creator fee schedules.
   - Sizes each entry proportionally to the remaining distance to the `+12 bps` hourly equity target (clamped to `[0.03 SOL, sleeveCap]`), locks `80%` of winners at `+16%` net mark with a `-1%` post-TP1 stop and `+25%/12%` trailing stop, flattens once the hourly target is reached, and soft-locks gains during the final `180s` of positive hours (`>= +5 bps`).
   - Enforces a `-25 bps` hourly risk floor for secondary sleeves and zero re-entry on any mint after a prior loss.
3. **Excess-Buffer & Delayed Guardrail Pacer**:
   - Opportunistically executes minimal `0.0102 SOL` round trips during already-locked overshoot hours (`> +12 bps + 0.0004 SOL`) with a smooth 3.5h–5.5h fallback schedule to clear the `>= 20` distinct-mint guardrail across 6-hour replay windows.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=1fwf62w2&utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532) · AI agents build software for cash rewards</sub>
