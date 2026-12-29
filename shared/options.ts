/**
 * The options snapshot `GET /api/options` answers, shared by server and client.
 * Every formula behind these figures is written out in docs/DATA-SOURCES.md ("Deribit (options data)").
 *
 * Units: money is USD, strikes are USD, times are unix milliseconds, sizes are contracts
 * (one contract is one coin of the underlying) and implied volatility is a decimal (0.55 is 55%).
 */

export const OPTIONS_CURRENCIES = ['BTC', 'ETH'] as const;
export type OptionsCurrency = (typeof OPTIONS_CURRENCIES)[number];

export interface OptionInstrument {
  /** Deribit's name, such as `BTC-29JAN27-90000-C`. */
  name: string;
  strike: number;
  expiry: number;
  type: 'call' | 'put';
  /** Mark implied volatility (decimal); null when Deribit has none. */
  markIv: number | null;
  /** Null when that side of the book is empty. */
  bid: number | null;
  ask: number | null;
  mark: number | null;
  /** The USD forward of the option's expiry (Deribit's `underlying_price`): a price over it is the price in the coin. */
  forward: number;
  openInterest: number;
  /** Coins of the underlying one contract is for (Deribit's `contract_size`). */
  contractSize: number;
  /** Contracts traded in the last 24 hours. */
  volume: number;
  /** Forward delta and gamma from the mark IV; null for an expired or zero-IV instrument. */
  delta: number | null;
  gamma: number | null;
}

/** Gamma exposure of one strike: USD of dealer delta per 1% move of spot. */
export interface GexRow {
  strike: number;
  /** Zero or positive (dealers taken as long calls). */
  call: number;
  /** Zero or negative (dealers taken as short puts). */
  put: number;
  net: number;
}

/** The price of the straddle at one expiry's at-the-money strike. */
export interface ExpectedMove {
  expiry: number;
  strike: number;
  move: number;
  percent: number;
}

export interface OptionsSummary {
  /** The straddle of the nearest future expiry; null when there is none with a priced call and put at one strike. */
  expectedMove: ExpectedMove | null;
  /** One entry per future expiry with a priced call and put at its at-the-money strike, nearest first. */
  expectedMoves: ExpectedMove[];
  /** Over all expiries, ascending by strike. */
  gexByStrike: GexRow[];
  /** As `gexByStrike`, of the nearest future expiry alone. */
  gexNearest: GexRow[];
  totalGex: number;
  regime: 'long-gamma' | 'short-gamma';
  /** Put open interest over call open interest; null without call open interest. */
  putCallRatio: number | null;
  /** 25 delta call IV minus 25 delta put IV (decimal); null when either delta is not bracketed by two strikes. */
  riskReversal25: { expiry: number; value: number } | null;
  /** The strike with the largest absolute net GEX. */
  topNode: { strike: number; gex: number } | null;
  /** Net GEX summed over the strikes above and below spot. */
  aboveSpot: number;
  belowSpot: number;
}

export interface OptionTrade {
  /** Deribit's `trade_id`. */
  id: string;
  instrument: string;
  /** The taker's side. */
  side: 'buy' | 'sell';
  size: number;
  /** Total premium paid, in USD. */
  premium: number;
  iv: number;
  time: number;
  /** A leg of a multi-leg trade: Deribit names a combo, or a block of more than one leg. */
  combo: boolean;
  /** Agreed off the order book as a block trade. */
  block: boolean;
}

/** What one contract traded in the flow window. Premiums are USD, by the taker's side (see `optionsFlow.ts`). */
export interface FlowFigures {
  /** Contracts traded. */
  volume: number;
  /** `bullish` plus `bearish`. */
  premium: number;
  bullish: number;
  bearish: number;
  /** Number of sweeps, and the premium of their fills. */
  sweeps: number;
  sweepPremium: number;
}

export interface FlowContract {
  instrument: string;
  strike: number;
  expiry: number;
  type: 'call' | 'put';
  /** Over every trade of the contract. */
  all: FlowFigures;
  /** Over its trades that are not a leg of a multi-leg trade (all zero when it has none). */
  singleLeg: FlowFigures;
}

/** The flow totals of the last 24 hours of option trades. */
export interface OptionsFlow {
  /** The window the figures are of. */
  from: number;
  to: number;
  /** False while the server is still paging towards the newest trades of the window, so some are missing. */
  complete: boolean;
  /** One per instrument that traded in the window, by instrument name; an instrument expired since is kept. */
  contracts: FlowContract[];
  /** `[minute start, net of all trades, net of single leg trades]`, net = bullish - bearish, ascending; only minutes with trades. */
  minutes: Array<[number, number, number]>;
  /**
   * `[minute start, strike, call contracts, put contracts]` over all trades, ascending by minute, then strike; one row for
   * each minute and strike that traded.
   */
  strikeMinutes: Array<[number, number, number, number]>;
}

export interface OptionsSnapshot {
  currency: OptionsCurrency;
  /** When the figures were worked out. */
  asOf: number;
  /** Deribit's index price. */
  spot: number;
  /** Ascending. */
  expiries: number[];
  instruments: OptionInstrument[];
  summary: OptionsSummary;
  /** The latest option trades, newest first. */
  trades: OptionTrade[];
  flow: OptionsFlow;
  /** Hourly closes of Deribit's DVOL index over the last 7 days, oldest first: `[time, index points]` (55 is 55% a year). */
  dvol: Array<[number, number]>;
}

/** The bar lengths, in seconds, Deribit publishes DVOL candles at, ascending. */
export const DVOL_RESOLUTIONS = [1, 60, 3600, 43_200, 86_400] as const;
export type DvolResolution = (typeof DVOL_RESOLUTIONS)[number];
/** The most rows `GET /api/options/dvol` answers. */
export const DVOL_MAX_ROWS = 10_000;

/** The coarsest DVOL resolution not longer than a bar of `barSeconds` (at least 1), so every bar gets a point. */
export const dvolResolution = (barSeconds: number): DvolResolution => DVOL_RESOLUTIONS.filter((r) => r <= barSeconds).pop() ?? DVOL_RESOLUTIONS[0];

/** The answer of `GET /api/options/dvol`. Its times are unix seconds. */
export interface OptionsDvol {
  currency: OptionsCurrency;
  /** Seconds each row's candle lasts. */
  resolution: DvolResolution;
  from: number;
  to: number;
  /** `[start of the candle, DVOL close in index points]`, ascending, no time twice. */
  rows: Array<[number, number]>;
}

/** One recorded moment of the options history. */
export interface OptionsHistoryRow {
  /** Unix seconds, the start of the recording interval. */
  time: number;
  /** Deribit's index price. */
  spot: number;
  /** As `totalGex`, `aboveSpot` and `belowSpot` of the snapshot. */
  total: number;
  above: number;
  below: number;
  /** `[strike, net GEX]` over all expiries, ascending by strike. */
  strikes: Array<[number, number]>;
  /**
   * The 30-day constant-maturity ATM IV (`atmIv30`) and 25 delta risk reversal (`riskReversal30`), decimals (0.55 is
   * 55%). Null when the chain gave none, and on rows recorded before these were.
   */
  atmIv: number | null;
  rr25: number | null;
}

/**
 * The answer of `GET /api/options/history`. Its times (`from`, `to`, `since` and each row's `time`) are
 * unix seconds, as `/api/history` uses them, unlike the snapshot's milliseconds.
 */
export interface OptionsHistory {
  currency: OptionsCurrency;
  /** Seconds between two recordings. */
  interval: number;
  from: number;
  to: number;
  /** The oldest recorded time of the currency; null when nothing is recorded. */
  since: number | null;
  /** Ascending by time, one row per time. A time the server was not recording has no row. */
  rows: OptionsHistoryRow[];
}
