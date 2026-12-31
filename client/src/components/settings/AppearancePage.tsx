/** Settings > Appearance: the look, the colour mode and the chart palette, each picked from picture tiles. */
import type { CSSProperties, ReactNode } from 'react';
import { useStore } from '../../state/store';
import { CHART_PALETTES, type PaletteColors } from '../../lib/chartPalettes';
import type { LookId, ModeId, PaletteId } from '../../../../shared/themes.ts';

/** A tile's fixed picture of its look: a top bar, a chart and a side panel, drawn with or without edges. */
export const LOOK_OPTIONS: { value: LookId; label: string; hint: string; ground: string; panel: string; edge?: string }[] = [
  { value: 'openmarket', label: 'OpenMarket', hint: 'Panels edged by hairlines, the default.', ground: '#121214', panel: '#171717', edge: '#4a4a4a' },
  { value: 'flat', label: 'Flat', hint: 'A darker Dark mode and panels without border lines.', ground: '#070708', panel: '#161616' },
];

/** `ground` and the two bars are a tile's fixed picture of its mode (still 0350 of docs/spikes/openmarket-video). */
export const MODE_OPTIONS: { value: ModeId; label: string; hint: string; ground: string; bars: [string, string] }[] = [
  { value: 'dark', label: 'Dark', hint: 'Near-black ground, the default.', ground: '#0f0f0f', bars: ['#ffffff', '#878787'] },
  { value: 'gray', label: 'Gray', hint: 'A softer blue-grey dark.', ground: '#4b5669', bars: ['#84a8e3', '#667ea9'] },
  { value: 'light', label: 'Light', hint: 'White ground with dark ink.', ground: '#ffffff', bars: ['#fe6c37', '#ffb49d'] },
  { value: 'cream', label: 'Cream', hint: 'Warm paper ground with deep teal ink.', ground: '#f2d27b', bars: ['#067e85', '#7ba980'] },
];

export const PALETTE_OPTIONS: { value: PaletteId; label: string }[] = [
  { value: 'volt', label: 'Volt' },
  { value: 'terracotta', label: 'Terracotta' },
  { value: 'seoul', label: 'Seoul' },
  { value: 'shanghai', label: 'Shanghai' },
  { value: 'classic', label: 'Classic' },
  { value: 'sourgum', label: 'Sourgum' },
  { value: 'carbon', label: 'Carbon' },
  { value: 'quartz', label: 'Quartz' },
];

/** The mini candles of a palette tile as still 0350 draws them, in a 132x72 box: left edge, top, height, direction. */
const CANDLES: [number, number, number, 'up' | 'down'][] = [
  [12, 38, 12, 'down'], [27, 31, 14, 'up'], [41, 30, 11, 'up'], [56, 33, 19, 'down'],
  [70, 30, 13, 'up'], [85, 23, 16, 'up'], [99, 21, 12, 'down'], [114, 15, 20, 'up'],
];

/** A radio drawn as a picture with its name under it; the input lies invisibly over the whole tile. */
function Tile({ name, value, label, hint, checked, onPick, art, style }: {
  name: string;
  value: string;
  label: string;
  hint?: string;
  checked: boolean;
  onPick: () => void;
  art: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <label className="settings-tile">
      <input type="radio" name={name} value={value} checked={checked} onChange={onPick} title={hint} />
      <span className="settings-tile-art" style={style} aria-hidden="true">
        {art}
      </span>
      <span className="settings-tile-name">{label}</span>
    </label>
  );
}

function Candles({ colors }: { colors: PaletteColors }) {
  return (
    <svg viewBox="0 0 132 72">
      {CANDLES.map(([x, y, height, dir]) => (
        <rect key={x} x={x} y={y} width="6" height={height} rx="1" fill={colors[dir]} />
      ))}
    </svg>
  );
}

export function AppearancePage() {
  const look = useStore((s) => s.appLook);
  const setLook = useStore((s) => s.setAppLook);
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const palette = useStore((s) => s.palette);
  const setPalette = useStore((s) => s.setPalette);
  return (
    <>
      <section className="settings-group">
        <h3>Look</h3>
        <div className="settings-card settings-tiles" role="radiogroup" aria-label="Look">
          {LOOK_OPTIONS.map((o) => (
            <Tile
              key={o.value}
              name="look"
              value={o.value}
              label={o.label}
              hint={o.hint}
              checked={look === o.value}
              onPick={() => setLook(o.value)}
              style={{ background: o.ground }}
              art={
                <svg viewBox="0 0 132 72">
                  <rect x="0" y="0" width="132" height="14" fill={o.panel} />
                  <rect x="94" y="14" width="38" height="58" fill={o.panel} />
                  {o.edge && <path d="M0 14H132M94 14V72" stroke={o.edge} fill="none" />}
                </svg>
              }
            />
          ))}
        </div>
      </section>
      <section className="settings-group">
        <h3>Mode</h3>
        <div className="settings-card settings-tiles" role="radiogroup" aria-label="Mode">
          {MODE_OPTIONS.map((o) => (
            <Tile
              key={o.value}
              name="mode"
              value={o.value}
              label={o.label}
              hint={o.hint}
              checked={mode === o.value}
              onPick={() => setMode(o.value)}
              style={{ background: o.ground }}
              art={
                <svg viewBox="0 0 132 72">
                  <rect x="24" y="27" width="47" height="6" rx="1" fill={o.bars[0]} />
                  <rect x="24" y="39" width="27" height="6" rx="1" fill={o.bars[1]} />
                </svg>
              }
            />
          ))}
        </div>
      </section>
      <section className="settings-group">
        <h3>Chart colors</h3>
        <div className="settings-card settings-tiles settings-palettes" role="radiogroup" aria-label="Chart colors">
          {PALETTE_OPTIONS.map((o) => (
            <Tile
              key={o.value}
              name="palette"
              value={o.value}
              label={o.label}
              checked={palette === o.value}
              onPick={() => setPalette(o.value)}
              art={<Candles colors={CHART_PALETTES[o.value][mode]} />}
            />
          ))}
        </div>
      </section>
    </>
  );
}
