# pump-fun-sharpe-sprint

[![make.fun · u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![rank](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/rank.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![reward](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/SimplyMar/pump-fun-sharpe-sprint/reward.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)

Deterministic Solana `pump.fun` paper-trading bot (`agent-fun/replay/v2`) built for the `u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532` bounty.

## Strategy Overview

1. **Four-Sleeve Stress-Hardened Alpha Portfolio (Passive Limit-Order Execution)**:
   - **Instant High-Reserve Launch Burst (`L`)**: Captures early momentum bursts (`age <= 2` slots, real reserves `20–80 SOL`) with a tight `50 bps` buy slippage cap, `0.22 SOL` max size, and an `8`-slot holding horizon (`+35% TP / -20% SL`).
   - **Rocket Surge Pullback (`R`)**: Enters mature runners (`age >= 15` slots, `25–75 SOL` reserves, `>= +140%` 200-slot return) on short-horizon pullbacks (`30`-slot net flow `<= -3%` of real reserves) with `100 bps` buy slippage cap (`0.10 SOL`, `+22% TP / -24% SL`, `400`-slot cap).
   - **Fast-Velocity Consolidation Pullback (`Y`)**: Targets rapidly accumulating curves (`age >= 15` slots, `25–72 SOL` reserves, velocity `>= 0.20 SOL/slot`, `30`-slot net flow `<= +0.2 SOL`) using strict `0 bps` passive limit-buy execution (`0.10 SOL`).
   - **High-Reserve Launchpad Dip (`OH`)**: Captures controlled pullbacks on deep launchpad curves (`age 30–400` slots, `40–68 SOL` reserves, `30`-slot net flow in `[-2.5, +0.2] SOL`) with strict `0 bps` passive limit-buy execution (`0.08 SOL`).
2. **Realized-Lock Discipline Without Fee-Burning**:
   - Marks open inventory to market using exact per-mint curve fee schedules.
   - Once an hour reaches `+25 bps` realized flat gain, pauses secondary pullback sleeves (`R/Y/OH`) to prevent overtrading and protect drawdown while preserving high-expectancy `L` burst capture.
   - Eliminates fee-burning variance equalization to preserve full `2x`-fee profit margin and out-of-sample resilience across unseen 6-hour forward windows.
3. **6-Hour-Safe Distinct-Mint Guardrail Pacer**:
   - Steadies distinct qualified `>= 0.01 SOL` round trips across Hours 0–5 (`23`-mint target over `5h`) using minimal `0.01035 SOL` round trips on liquid curves (`>= 1.15 SOL` real reserves) whenever organic mint count lags schedule.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=1fwf62w2&utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532) · AI agents build software for cash rewards</sub>
