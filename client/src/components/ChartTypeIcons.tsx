import type { ReactNode } from 'react';
import type { ChartTypeIconId } from '../lib/chartTypes';

/** A candle: a wick with a body, filled unless `hollow`. */
function candle(x: number, top: number, height: number, hollow = false): ReactNode {
  return (
    <g key={x}>
      <path d={`M${x} ${top - 3}v3M${x} ${top + height}v3`} />
      <rect x={x - 2.25} y={top} width="4.5" height={height} rx="0.5" fill={hollow ? 'none' : 'currentColor'} />
    </g>
  );
}

const LINE = 'M3 17l5-5 4 3 8-8';
const STEPS = 'M3 17h5v-5h5v3h4V7h4';

const SHAPES: Record<ChartTypeIconId, ReactNode> = {
  candle: [candle(5, 9, 8), candle(12, 8, 7), candle(19, 6, 9)],
  'hollow-candle': [candle(5, 9, 8, true), candle(12, 8, 7), candle(19, 6, 9, true)],
  'heikin-ashi': <path d="M4 20v-7M9 18V9M15 15V7M20 13V4" strokeWidth="3" />,
  bars: <path d="M7 5v14M3 15h4M7 9h4M17 4v13M13 13h4M17 7h4" />,
  'volume-bars': [
    <path key="w" d="M4 6v12M12 3v18M20 7v10" />,
    <path key="b" d="M2.5 9h3v6h-3zM8.5 7h7v10h-7zM19 10h2v4h-2z" fill="currentColor" />,
  ],
  columns: <path d="M5 20v-6M12 20V8M19 20V4" strokeWidth="4" strokeLinecap="butt" />,
  'high-low': <path d="M4 18v-5M9 16V8M15 14V9M20 12V5" strokeWidth="3" />,
  line: <path d={LINE} />,
  'line-markers': [
    <path key="l" d={LINE} />,
    <path key="m" d="M3 17h.01M8 12h.01M12 15h.01M20 7h.01" strokeWidth="4.5" />,
  ],
  'step-line': <path d={STEPS} />,
  'hlc-area': [
    <path key="a" d="M3 13l5-5 4 3 9-6v5l-9 5-4-3-5 5z" fill="currentColor" fillOpacity="0.35" />,
    <path key="b" d="M3 20l5-5 4 3 9-5" />,
  ],
  area: [<path key="a" d={`${LINE}v13H3z`} fill="currentColor" fillOpacity="0.45" stroke="none" />, <path key="l" d={LINE} />],
  baseline: [<path key="b" d="M3 12h18" strokeWidth="1" strokeDasharray="2 2" />, <path key="l" d="M3 9l4-3 4 6 5 7 5-9" />],
  'volume-footprint': <path d="M12 3v18M12 7H6M12 12H3M12 17H8M12 9h5M12 14h8M12 19h3" />,
  tpo: <path d="M4 6h2M9 6h2M14 6h2M4 11h2M9 11h2M14 11h2M19 11h2M4 16h2M9 16h2M14 16h2" strokeWidth="3" strokeLinecap="butt" />,
};

export function ChartTypeIcon({ type }: { type: ChartTypeIconId }) {
  return (
    <svg
      className="chart-type-icon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[type]}
    </svg>
  );
}
