/**
 * The built-in strategies a server backtest may run, and the config of such a run. The server cannot import
 * `client/`, so the client's registry and backtest defaults are copied here; `strategies.test.ts` pins them.
 */
import { InputError } from '../providers/errors.ts';
import { isRecord, text } from './args.ts';

export interface ParamSpec {
  key: string;
  type: 'int' | 'float' | 'select';
  default: number;
  min?: number;
  max?: number;
  options?: Array<{ value: number; label: string }>;
}

export interface StrategyEntry {
  id: string;
  name: string;
  description: string;
  params: ParamSpec[];
}

const int = (key: string, fallback: number, min: number, max: number): ParamSpec => ({ key, type: 'int', default: fallback, min, max });
const float = (key: string, fallback: number, min: number, max: number): ParamSpec => ({ key, type: 'float', default: fallback, min, max });
const select = (key: string, fallback: number, options: Array<[number, string]>): ParamSpec => ({ key, type: 'select', default: fallback, options: options.map(([value, label]) => ({ value, label })) });
const direction = select('direction', 1, [[1, 'Long only'], [2, 'Short only'], [3, 'Both']]);

export const PINE_ID = 'pine';

export const STRATEGY_CATALOG: readonly StrategyEntry[] = [
  {
    id: 'sma_cross',
    name: 'SMA crossover',
    description: 'Classic golden/death cross: long while the fast SMA is above the slow SMA.',
    params: [int('fast', 10, 1, 500), int('slow', 30, 2, 1000), direction],
  },
  {
    id: 'ema_cross',
    name: 'EMA crossover',
    description: 'Fast EMA vs slow EMA crossover - reacts sooner than SMAs.',
    params: [int('fast', 12, 1, 500), int('slow', 26, 2, 1000), direction],
  },
  {
    id: 'macd_cross',
    name: 'MACD',
    description: 'Long while the MACD line is above its signal line (histogram > 0).',
    params: [int('fast', 12, 1, 200), int('slow', 26, 2, 400), int('signal', 9, 1, 200), direction],
  },
  {
    id: 'rsi_reversion',
    name: 'RSI mean reversion',
    description: 'Enter long when RSI crosses back up through oversold; exit when it crosses above the overbought level (mirrored for shorts).',
    params: [int('length', 14, 2, 200), float('oversold', 30, 1, 49), float('overbought', 70, 51, 99), direction],
  },
  {
    id: 'bollinger',
    name: 'Bollinger Bands',
    description: 'Breakout (buy the upper-band break) or mean reversion (buy the lower band touch), exits at the middle band.',
    params: [int('length', 20, 2, 400), float('mult', 2, 0.1, 6), select('mode', 0, [[0, 'Breakout'], [1, 'Mean reversion']]), direction],
  },
  {
    id: 'donchian',
    name: 'Donchian breakout',
    description: 'Turtle-style channel breakout: buy a new N-bar high, exit on a new M-bar low.',
    params: [int('entry', 20, 2, 400), int('exit', 10, 1, 400), direction],
  },
  {
    id: 'pullback',
    name: 'Pullback in trend',
    description: 'Buy a dip inside an uptrend: close above the trend EMA and RSI crossing back up through the dip level; exit above the target or when the trend breaks (mirrored for shorts).',
    params: [int('trend', 200, 2, 1000), int('length', 14, 2, 200), float('dip', 40, 1, 49), float('target', 70, 51, 99), direction],
  },
  {
    id: 'reversal',
    name: 'Reversal',
    description: 'Buy when price closes back inside the lower Bollinger band after closing below it; exit at the middle band (mirrored for shorts with the upper band).',
    params: [int('length', 20, 2, 400), float('mult', 2, 0.1, 6), direction],
  },
  {
    id: 'momentum_breakout',
    name: 'Momentum breakout',
    description: 'Buy a new N-bar high only when volume is well above its recent average; exit on a new M-bar low (mirrored for shorts).',
    params: [int('entry', 20, 2, 400), int('exit', 10, 1, 400), int('volLen', 20, 2, 400), float('volMult', 1.5, 1, 10), direction],
  },
  {
    id: 'buy_hold',
    name: 'Buy & hold',
    description: 'Buys at the first bar open and holds until the end. The benchmark every strategy must beat.',
    params: [],
  },
  {
    id: PINE_ID,
    name: 'Pine Script',
    description: 'Run your own Pine Script v6 strategy() script: give it as source, without strategyId or params.',
    params: [],
  },
];

export const CONFIG_DEFAULTS = {
  initialCapital: 10000,
  positionSizePct: 100,
  feeBps: 10,
  slippageBps: 5,
  allowShort: false,
  stopLossPct: null as number | null,
  takeProfitPct: null as number | null,
};

export type RunConfig = typeof CONFIG_DEFAULTS & {
  strategyId: string;
  params: Record<string, number>;
  pineCode?: string;
  market?: { providerId: string; symbol: string; interval: string };
};

/** A finite number, also when a model wrote it as a string. */
export function toNumber(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

function param(spec: ParamSpec, value: unknown): number {
  const n = toNumber(value);
  if (spec.options) {
    if (n === undefined || !spec.options.some((o) => o.value === n)) {
      throw new InputError(`params.${spec.key} must be one of: ${spec.options.map((o) => `${o.value} (${o.label})`).join(', ')}`);
    }
    return n;
  }
  if (n === undefined || n < spec.min! || n > spec.max! || (spec.type === 'int' && !Number.isInteger(n))) {
    throw new InputError(`params.${spec.key} must be ${spec.type === 'int' ? 'a whole number' : 'a number'} from ${spec.min} to ${spec.max}`);
  }
  return n;
}

function mergeParams(strategy: StrategyEntry, given: Record<string, unknown>): Record<string, number> {
  const out = Object.fromEntries(strategy.params.map((p) => [p.key, p.default]));
  for (const [key, value] of Object.entries(given)) {
    const spec = strategy.params.find((p) => p.key === key);
    if (!spec) {
      const known = strategy.params.map((p) => p.key).join(', ') || 'none';
      throw new InputError(`Unknown param "${key}" of ${strategy.id}. Its params: ${known}.`);
    }
    out[key] = param(spec, value);
  }
  return out;
}

const given = (args: Record<string, unknown>, name: string): boolean => args[name] !== undefined && args[name] !== null && args[name] !== '';

function amount(args: Record<string, unknown>, name: string, rule: string, ok: (n: number) => boolean): number | undefined {
  if (!given(args, name)) return undefined;
  const n = toNumber(args[name]);
  if (n === undefined || !ok(n)) throw new InputError(`${name} must be ${rule}`);
  return n;
}

function flag(args: Record<string, unknown>, name: string): boolean | undefined {
  if (!given(args, name)) return undefined;
  const v = args[name];
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  throw new InputError(`${name} must be true or false`);
}

/** The `BacktestConfig` of a `run_backtest` call. Throws InputError: the engine would silently run another strategy. */
export function buildRunConfig(args: Record<string, unknown>): RunConfig {
  const id = text(args, 'strategyId');
  const source = text(args, 'source');
  const hasSource = source.trim() !== '';
  if (hasSource === (id !== '')) throw new InputError('Give either strategyId (see list_strategies) or a Pine script as source, not both');
  const raw = args.params ?? {};
  if (!isRecord(raw)) throw new InputError('params must be an object');

  const config: RunConfig = { ...CONFIG_DEFAULTS, strategyId: id, params: {} };
  const set = <K extends keyof typeof CONFIG_DEFAULTS>(key: K, value: RunConfig[K] | undefined): void => {
    if (value !== undefined) config[key] = value;
  };
  set('initialCapital', amount(args, 'initialCapital', 'a number above 0', (n) => n > 0));
  set('positionSizePct', amount(args, 'positionSizePct', 'a number above 0, at most 100', (n) => n > 0 && n <= 100));
  set('feeBps', amount(args, 'feeBps', 'a number of 0 or more', (n) => n >= 0));
  set('slippageBps', amount(args, 'slippageBps', 'a number of 0 or more', (n) => n >= 0));
  set('allowShort', flag(args, 'allowShort'));
  set('stopLossPct', amount(args, 'stopLossPct', 'a number above 0', (n) => n > 0));
  set('takeProfitPct', amount(args, 'takeProfitPct', 'a number above 0', (n) => n > 0));

  if (hasSource) {
    if (Object.keys(raw).length > 0) throw new InputError('params are for a strategyId; a Pine script runs with its own input defaults');
    config.strategyId = PINE_ID;
    config.pineCode = source;
    config.market = { providerId: text(args, 'provider'), symbol: text(args, 'symbol').trim(), interval: text(args, 'timeframe') };
    return config;
  }
  if (id === PINE_ID) throw new InputError('For a Pine script give source and leave strategyId out');
  const strategy = STRATEGY_CATALOG.find((s) => s.id === id);
  if (!strategy) {
    const ids = STRATEGY_CATALOG.filter((s) => s.id !== PINE_ID).map((s) => s.id);
    throw new InputError(`Unknown strategy "${id}". Use one of: ${ids.join(', ')}, or give a Pine script as source.`);
  }
  config.params = mergeParams(strategy, raw);
  return config;
}
