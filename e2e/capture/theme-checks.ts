import type { Locator } from 'playwright';

/** Computed styles of one element, read in the page. */
export interface Styles {
  background: string;
  border: string;
  radius: string;
  shadow: string;
  color: string;
  outline: string;
  height: number;
  accent: string;
}

export const readStyles = (el: Locator): Promise<Styles> =>
  el.first().evaluate((node) => {
    const cs = getComputedStyle(node);
    return {
      background: cs.backgroundColor,
      border: `${cs.borderTopColor}|${cs.borderRightColor}|${cs.borderBottomColor}|${cs.borderLeftColor}`,
      radius: cs.borderTopLeftRadius,
      shadow: cs.boxShadow,
      color: cs.color,
      outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
      height: node.getBoundingClientRect().height,
      accent: cs.accentColor,
    };
  });

/** Throws when a measured value differs; records every comparison in `notes`. */
export function expectStyle(notes: string[], label: string, got: string | number, want: string | number): void {
  const ok = String(got) === String(want);
  notes.push(`${label}: ${got}${ok ? '' : ` (want ${want})`}`);
  if (!ok) throw new Error(`${label}: got ${got}, want ${want}`);
}

/** The measured OpenMarket values (docs/spikes/openmarket-theme/tokens.md), as the browser prints them. */
export const OM = {
  dialogBg: 'rgb(31, 31, 31)',
  floatingBorder: 'rgb(51, 51, 51)',
  menuBg: 'rgb(24, 24, 24)',
  toastBg: 'rgb(22, 22, 24)',
  dialogShadow: 'rgba(0, 0, 0, 0.48) 0px 8px 24px 0px',
  floatingShadow: 'rgba(0, 0, 0, 0.4) 0px 4px 12px 0px',
  radiusLg: '12px',
  radius: '8px',
  radiusSm: '6px',
  buttonBg: 'rgb(46, 46, 46)',
  buttonHoverBorder: 'rgb(61, 61, 61)',
  white: 'rgb(255, 255, 255)',
  inputBorder: 'rgb(74, 74, 74)',
  inputBorderHover: 'rgb(112, 112, 112)',
  focus: 'rgb(140, 140, 140)',
  primaryBg: 'rgb(242, 242, 242)',
  hover: 'rgba(219, 219, 219, 0.07)',
  tabRule: 'rgb(242, 242, 242)',
  controlH: 34,
  railW: 53,
  railRowH: 38,
  favBarH: 35,
  mobileTriggerH: 32,
};
