import type { ModeId, PaletteId } from '../../../shared/themes.ts';

/** What one palette paints on a chart. The volume colours are `rgba(r,g,b,a)`, so a plot style can scale their alpha. */
export interface PaletteColors {
  up: string; down: string; wickUp: string; wickDown: string; borderUp: string; borderDown: string;
  volumeUp: string; volumeDown: string;
}

const volume = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/** In every still the wicks and borders are the body's colour, and a volume bar is that colour at `alpha`. */
const colors = (up: string, down: string, alpha: number): PaletteColors => ({
  up, down, wickUp: up, wickDown: down, borderUp: up, borderDown: down,
  volumeUp: volume(up, alpha), volumeDown: volume(down, alpha),
});

/**
 * The stills (`docs/spikes/openmarket-video/stills`) show a palette differently on a dark and on a light ground, so
 * each has two sets. Dark and Gray share one, Light and Cream the other. Values are read from video frames, so they
 * carry its compression noise.
 *
 * gap: only Quartz has a Gray chart (0812) and a Light chart (0518), which match its Dark card (0350) and Cream chart
 * (0510). Gray takes the Dark set and Light the Cream set for the others.
 * gap: the Dark volume alpha is measured on Terracotta (0034) and Quartz (0812) only; the other dark sets take it.
 */
const SETS: Record<PaletteId, { dark: PaletteColors; light: PaletteColors }> = {
  volt: {
    dark: colors(
      '#ccff00', // up: still 0350, Volt card
      '#ff003a', // down: still 0350, Volt card
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#06be80', // up: still 0426
      '#fb3c5f', // down: still 0426
      0.35, // volume: still 0426
    ),
  },
  terracotta: {
    dark: colors(
      '#d97755', // up: still 0034 (bars, and the Rising swatch)
      '#cecece', // down: still 0034
      0.2, // volume: still 0034
    ),
    light: colors(
      '#0b9982', // up: still 0408
      '#f03645', // down: still 0408
      0.45, // volume: still 0408
    ),
  },
  seoul: {
    dark: colors(
      '#f2414f', // up: still 0350, Seoul card
      '#3286ff', // down: still 0350, Seoul card
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#e92d30', // up: still 0432
      '#1a7fdb', // down: still 0432
      0.35, // volume: still 0432
    ),
  },
  shanghai: {
    dark: colors(
      '#f9445c', // up: still 0350, Shanghai card
      '#2cbd85', // down: still 0350, Shanghai card
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#d92729', // up: still 0440
      '#16a34c', // down: still 0440
      0.35, // volume: still 0440
    ),
  },
  classic: {
    dark: colors(
      '#23a99a', // up: still 0350, Classic card
      '#f25152', // down: still 0350, Classic card
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#2c99ae', // up: still 0446
      '#be4341', // down: still 0446
      0.35, // volume: still 0446
    ),
  },
  sourgum: {
    dark: colors(
      '#ffc400', // up: stills 0350 (Sourgum card) and 1218
      '#ff6800', // down: stills 0350 (Sourgum card) and 1218
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#ffc500', // up: still 0454
      '#ff6900', // down: still 0454
      0.35, // volume: still 0454
    ),
  },
  carbon: {
    dark: colors(
      '#e0e0e0', // up: still 0350, Carbon card
      '#404040', // down: still 0350, Carbon card
      0.2, // volume: gap, as stills 0034 and 0812
    ),
    light: colors(
      '#8f8b88', // up: still 0504
      '#5c5955', // down: still 0504
      0.35, // volume: still 0504
    ),
  },
  quartz: {
    dark: colors(
      '#a8bc95', // up: stills 0350 (Quartz card) and 0812
      '#ae6671', // down: stills 0350 (Quartz card) and 0812
      0.2, // volume: still 0812
    ),
    light: colors(
      '#0c987e', // up: stills 0510 and 0518
      '#f03649', // down: stills 0510 and 0518
      0.45, // volume: stills 0510 and 0518
    ),
  },
};

/** Every palette in every mode. */
export const CHART_PALETTES = Object.fromEntries(
  Object.entries(SETS).map(([id, { dark, light }]) => [id, { dark, gray: dark, light, cream: light }]),
) as Record<PaletteId, Record<ModeId, PaletteColors>>;
