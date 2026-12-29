/** A small sketch of what each options study draws, in the theme's colours (the classes set them). */
import type { ReactNode } from 'react';
import type { StudyId } from '../../lib/options';

const bar = (cls: string, x: number, y: number, width: number, height = 3) => <rect key={`${cls}-${x}-${y}`} className={cls} x={x} y={y} width={width} height={height} />;
const line = (cls: string, d: string) => <path key={d} className={`${cls} stroke`} d={d} />;
const grid = (classes: string[], columns: number) =>
  classes.map((cls, i) => bar(cls, 6 + (i % columns) * (44 / columns), 6 + Math.floor(i / columns) * 9, 44 / columns - 2, 7));

const SKETCHES: Record<StudyId, ReactNode> = {
  'gex-profile': [line('ink', 'M4 26 L14 18 L22 22 L32 10'), bar('up', 34, 7, 18), bar('up', 42, 13, 10), bar('down', 38, 23, 14), bar('down', 46, 29, 6)],
  'expected-move': [line('accent', 'M6 20 C20 20 30 8 50 7'), line('ink', 'M6 20 L50 20'), line('accent', 'M6 20 C20 20 30 32 50 33')],
  'gex-curve': [line('ink', 'M4 20 L52 20'), line('up', 'M4 30 C16 30 18 20 28 20 C40 20 40 8 52 8')],
  'strike-lanes': [bar('up', 6, 8, 30), bar('warn', 18, 15, 34), bar('down', 4, 22, 22), bar('up', 30, 29, 20)],
  'greek-exposure': [bar('up', 28, 6, 18, 5), bar('up', 28, 13, 8, 5), bar('down', 14, 20, 14, 5), bar('down', 6, 27, 22, 5)],
  'options-heatmap': grid(['down', 'down', 'warn', 'up', 'up', 'down', 'warn', 'up', 'up', 'warn', 'warn', 'up', 'down', 'down', 'warn'], 5),
  'exposure-history': [line('ink', 'M4 22 L52 22'), line('accent', 'M4 16 L14 10 L24 15 L36 7 L52 12'), line('up', 'M4 19 L14 16 L24 19 L36 13 L52 17'), line('down', 'M4 29 L14 33 L24 27 L36 31 L52 26')],
  'options-dashboard': grid(['ink', 'ink', 'up', 'ink', 'ink', 'down', 'ink', 'ink', 'warn'], 3),
  'odds-cloud': [line('accent', 'M4 20 C24 18 36 4 52 4'), line('accent', 'M4 20 C24 19 36 12 52 12'), line('ink', 'M4 20 L52 20'), line('accent', 'M4 20 C24 21 36 28 52 28'), line('accent', 'M4 20 C24 22 36 36 52 36')],
  'spot-exposures': [line('ink', 'M28 4 L28 36'), line('warn', 'M4 32 C18 32 20 8 30 8 C40 8 42 26 52 28')],
  'strike-breakdown': [bar('up', 6, 8, 20, 5), bar('down', 30, 8, 12, 5), bar('up', 14, 18, 12, 5), bar('down', 30, 18, 22, 5), bar('up', 18, 28, 8, 5), bar('down', 30, 28, 8, 5)],
  'strike-matrix': grid(['ink', 'ink', 'ink', 'ink', 'ink', 'up', 'ink', 'ink', 'ink', 'ink', 'down', 'ink'], 4),
  'iv-term-structure': [line('up', 'M6 9 H50 V31 H6 Z'), line('accent', 'M6 26 H50')],
  'risk-reversal-skew': [line('accent', 'M4 34 C10 22 14 22 20 34'), line('warn', 'M14 34 C22 14 30 16 40 34'), line('ink', 'M4 34 L52 34')],
  'implied-volatility': [line('warn', 'M4 27 L9 24 L14 26 L20 22 L25 25 L31 21 L36 23 L42 19 L46 24 L52 14')],
  dvol: [line('down', 'M4 26 L9 23 L13 28 L18 27'), line('up', 'M18 27 L23 30 L28 25'), line('down', 'M28 25 L33 28 L38 24'), line('up', 'M38 24 L43 26 L46 17 L49 21 L52 12')],
  'iv-smile': [line('warn', 'M4 30 C20 29 36 25 52 19')],
  'volatility-surface': [
    line('accent', 'M4 8 C14 6 18 30 52 29'),
    line('accent', 'M4 16 C14 14 18 34 52 33'),
    line('accent', 'M4 24 C14 22 18 37 52 37'),
    line('ink', 'M4 8 L4 24 M11 10 L11 26 M19 20 L19 32 M30 27 L30 36 M42 29 L42 37 M52 29 L52 37'),
  ],
  'iv-rank': [line('ink', 'M14 34 A18 18 0 1 1 42 34'), line('accent', 'M18 31 A13 13 0 0 1 31 9')],
};

export function StudyThumb({ id }: { id: StudyId }) {
  return (
    <svg className="options-thumb" viewBox="0 0 56 40" width="56" height="40" aria-hidden="true">
      {SKETCHES[id]}
    </svg>
  );
}
