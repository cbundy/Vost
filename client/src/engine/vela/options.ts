/** The chart's options as Vela's config. What has no place there is kept and read back, and listed in `README.md`. */
import { CrosshairMode, LineStyle, PriceScaleMode } from 'lightweight-charts';
import type { ChartState, PriceScaleLook, TimeScaleLook } from '../webgl/options';

export type PriceScaleState = ChartState['rightPriceScale'] & Partial<PriceScaleLook> & { autoScale?: boolean };
export type TimeScaleState = ChartState['timeScale'] & Partial<TimeScaleLook>;

const VELA_LINE: Record<LineStyle, 'solid' | 'dotted' | 'dashed'> = {
  [LineStyle.Solid]: 'solid',
  [LineStyle.Dotted]: 'dotted',
  [LineStyle.Dashed]: 'dashed',
  [LineStyle.LargeDashed]: 'dashed',
  [LineStyle.SparseDotted]: 'dotted',
};

/** Vela has one style for both crosshair lines, which is the vertical line's. */
export function velaConfig(options: ChartState) {
  const { layout, grid, crosshair } = options;
  const scale = options.rightPriceScale as PriceScaleState;
  const margins = scale.scaleMargins ?? { top: 0.2, bottom: 0.1 };
  const mode = scale.mode ?? PriceScaleMode.Normal;
  return {
    layout: {
      background: layout.background.color,
      textColor: layout.textColor,
      fontFamily: layout.fontFamily,
      fontSize: layout.fontSize,
    },
    grid: {
      vertLines: { color: grid.vertLines.color, visible: grid.vertLines.visible },
      horzLines: { color: grid.horzLines.color, visible: grid.horzLines.visible },
    },
    crosshair: {
      color: crosshair.vertLine.color,
      width: crosshair.vertLine.width,
      style: VELA_LINE[crosshair.vertLine.style],
      opacity: 1,
      labelBackground: crosshair.vertLine.labelBackgroundColor,
    },
    priceScale: {
      mode: mode === PriceScaleMode.Percentage ? 'percent' : mode === PriceScaleMode.IndexedTo100 ? 'indexed' : 'price',
      log: mode === PriceScaleMode.Logarithmic,
      invert: scale.invertScale ?? false,
      borderColor: scale.borderColor,
    },
    panes: { separatorColor: layout.panes.separatorColor },
    // Vela counts the room right of the last bar from its middle, lightweight-charts from the edge of its slot.
    margins: {
      top: (margins.top ?? 0.2) * 100,
      bottom: (margins.bottom ?? 0.1) * 100,
      right: (options.timeScale.rightOffset ?? 0) + 0.5,
    },
  };
}

export function crosshairLines({ crosshair }: ChartState) {
  const shown = crosshair.mode !== CrosshairMode.Hidden;
  return { vertical: shown && crosshair.vertLine.visible, horizontal: shown && crosshair.horzLine.visible };
}
