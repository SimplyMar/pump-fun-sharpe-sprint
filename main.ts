/**
 * Entry point for the stress-hardened 4-sleeve passive-limit pump.fun paper-trading bot.
 */
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_CONFIG } from './strategy.ts';

runBot(createStrategy(DEFAULT_CONFIG));
