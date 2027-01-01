/**
 * The animated pictures of the Draw by holding box. The motion is all CSS (`.dbh-*` in styles.css), and each element's
 * unanimated style is the finished state, which is what `prefers-reduced-motion` shows.
 */
import type { ReactNode } from 'react';

const Picture = ({ children, width = 124 }: { children: ReactNode; width?: number }) => (
  <svg className="dbh-picture" viewBox={`0 0 ${width} ${width === 124 ? 50 : 40}`} aria-hidden="true" focusable="false">
    {children}
  </svg>
);

/** A rough hand-drawn stroke that draws itself, then gives way to the clean drawing. */
const Shape = ({ rough, children }: { rough: string; children: ReactNode }) => (
  <Picture>
    <path className="dbh-rough" d={rough} pathLength={1} />
    <g className="dbh-clean">{children}</g>
  </Picture>
);

export const TrendLinePicture = () => (
  <Shape rough="M16 39C34 34 47 31 62 25S93 17 108 10">
    <path d="M16 39L108 10" />
  </Shape>
);

/** The faint upright line is the price axis the ray runs into. */
export const RayPicture = () => (
  <Picture>
    <path className="dbh-axis" d="M108 0V50" />
    <path className="dbh-rough" d="M16 39C36 33 54 31 70 26S102 21 118 15" pathLength={1} />
    <g className="dbh-clean">
      <path d="M16 39L124 14" />
    </g>
  </Picture>
);

export const HorizontalLinePicture = () => (
  <Shape rough="M22 26C40 24 58 27 74 25S95 26 104 25">
    <path d="M0 24H124" />
  </Shape>
);

export const VerticalLinePicture = () => (
  <Shape rough="M63 7C61 17 64 25 62 33S63 41 62 44">
    <path d="M62 0V50" />
  </Shape>
);

export const RectanglePicture = () => (
  <Shape rough="M24 11C50 9 76 12 101 10C100 19 102 30 100 39C75 38 50 41 23 39C24 30 22 20 24 12">
    <rect x="23" y="10" width="78" height="30" />
  </Shape>
);

export const EllipsePicture = () => (
  <Shape rough="M66 9C90 8 110 15 109 25S88 42 60 41S14 36 15 25S36 10 58 10">
    <ellipse cx="62" cy="25" rx="47" ry="16" />
  </Shape>
);

export const FibPicture = () => (
  <Shape rough="M25 10C48 8 74 11 99 10C98 19 100 31 98 41C74 40 50 42 27 40">
    {[10, 17, 22, 25, 29, 34, 40].map((y) => (
      <path key={y} d={`M24 ${y}H99`} />
    ))}
  </Shape>
);

export const PathPicture = () => (
  <Shape rough="M11 40C20 31 27 18 35 12C42 19 49 30 58 37C66 29 74 16 83 11C92 21 103 28 113 36">
    <path d="M11 40L35 12L58 37L83 11L113 36" />
  </Shape>
);

export const ArrowPicture = () => (
  <Shape rough="M14 39C36 32 58 29 76 23S99 16 110 12L97 11">
    <path d="M14 39L110 12M98 10L110 12L102 21" />
  </Shape>
);

const SHORT_LINE = 'M14 29L78 13';

/** A drawing that is there, then removed: the dashed ghost stands for the removed line when nothing moves. */
const Doomed = () => (
  <>
    <path className="dbh-ghost" d={SHORT_LINE} />
    <path className="dbh-doomed" d={SHORT_LINE} />
  </>
);

const KeyCap = ({ x, y, label }: { x: number; y: number; label: string }) => (
  <g className="dbh-key">
    <rect x={x} y={y} width="20" height="12" rx="3" />
    <text x={x + 10} y={y + 8.5} textAnchor="middle">
      {label}
    </text>
  </g>
);

export const ScribblePicture = () => (
  <Picture width={92}>
    <Doomed />
    <path className="dbh-zigzag" d="M31 11L37 30L43 12L49 30L55 12L61 29" pathLength={1} />
  </Picture>
);

export const TabPicture = () => (
  <Picture width={92}>
    <rect className="dbh-pill" x="3" y="13" width="60" height="14" rx="4" />
    <text className="dbh-label dbh-label-first" x="9" y="23">
      Trend Line
    </text>
    <text className="dbh-label dbh-label-second" x="9" y="23">
      Ray
    </text>
    <KeyCap x={68} y={14} label="Tab" />
  </Picture>
);

/** Each candle as x, wick top, wick bottom, whether it rose. */
const CANDLES: [number, number, number, boolean][] = [
  [10, 12, 28, true],
  [17, 9, 24, false],
  [24, 13, 30, false],
  [31, 10, 22, true],
  [38, 14, 31, false],
  [45, 8, 27, true],
  [52, 12, 25, false],
  [59, 6, 26, true],
  [66, 11, 29, false],
  [73, 9, 23, true],
  [80, 14, 28, false],
];

export const QuickDragPicture = () => (
  <Picture width={92}>
    <g className="dbh-pan">
      {CANDLES.map(([x, top, bottom, up]) => (
        <g key={x} className={up ? 'dbh-up' : 'dbh-down'}>
          <path d={`M${x} ${top}V${bottom}`} />
          <rect x={x - 1.8} y={top + 3} width="3.6" height={bottom - top - 6} />
        </g>
      ))}
      <circle className="dbh-dot" cx="46" cy="30" r="5" />
    </g>
  </Picture>
);

export const EscPicture = () => (
  <Picture width={92}>
    <Doomed />
    <KeyCap x={66} y={25} label="Esc" />
  </Picture>
);
