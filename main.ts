/**
 * Entry point for the pump-fun-sharpe-sprint deterministic paper-trading bot.
 */
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_CONFIG } from './strategy.ts';

runBot(createStrategy(DEFAULT_CONFIG));
