import { adjustmentLabel } from '../../../shared/cnhk.ts';
import { fmtCompact, fmtPrice, fmtTime } from './format';
import type { MarketBadge } from './marketBadge';

export interface LegendBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}

function signed(v: number): string {
  return `${v > 0 ? '+' : ''}${fmtPrice(v)}`;
}

function marketHtml(market: MarketBadge): string {
  const { currency, badge } = market;
  return (
    (currency ? `<span class="legend-ccy">${escapeHtml(currency)}</span>` : '') +
    (badge ? `<span class="legend-badge" data-state="${badge.state}" title="${escapeHtml(badge.title)}">${escapeHtml(badge.label)}</span>` : '')
  );
}

/** The price adjustment a China or Hong Kong chart's title names; null for any other chart. */
export function legendAdjustment(chart: { providerId: string; symbol: string; dataLabel: string; activeDatasetId: string | null }): string | null {
  return chart.providerId === 'cn-hk' && chart.activeDatasetId === null && chart.dataLabel ? adjustmentLabel(chart.symbol) : null;
}

/** Legend markup: title, the market's currency and badge, coloured OHLC with change on line 1, volume and bar time on line 2. */
export function legendHtml(bar: LegendBar, label: string, timeZone: string, market?: MarketBadge | null, adjustment?: string | null): string {
  const diff = bar.close - bar.open;
  const pct = bar.open !== 0 ? (diff / bar.open) * 100 : 0;
  const cls = bar.close >= bar.open ? 'pos' : 'neg';
  const pctText = `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
  return (
    `<div class="legend-line">` +
    (adjustment
      ? `<span class="legend-title adjusted">${escapeHtml(`${label} · ${adjustment}`)}</span>`
      : `<span class="legend-title">${escapeHtml(label)}</span>`) +
    (market ? marketHtml(market) : '') +
    `<span class="legend-ohlc ${cls}">` +
    `O <b>${fmtPrice(bar.open)}</b> H <b>${fmtPrice(bar.high)}</b> L <b>${fmtPrice(bar.low)}</b> C <b>${fmtPrice(bar.close)}</b> ` +
    `<span class="legend-chg">${escapeHtml(signed(diff))} (${pctText})</span>` +
    `</span></div>` +
    `<div class="legend-sub">V <b>${fmtCompact(bar.volume)}</b> ` +
    `<span>${escapeHtml(fmtTime(bar.time, { timeZone }))}</span></div>`
  );
}

/**
 * Puts `legendHtml` output into `el`. An unchanged badge keeps its node: the
 * legend is rewritten on every tick and crosshair move, and replacing the node
 * under the pointer would close its tooltip.
 */
export function writeLegend(el: HTMLElement, html: string): void {
  const next = el.ownerDocument.createElement('div');
  next.innerHTML = html;
  const badge = el.querySelector('.legend-badge');
  const nextBadge = next.querySelector('.legend-badge');
  if (!badge || !nextBadge || badge.outerHTML !== nextBadge.outerHTML) {
    el.innerHTML = html;
    return;
  }
  const line = badge.parentElement!;
  const nextLine = nextBadge.parentElement!;
  for (const child of [...line.children]) if (child !== badge) child.remove();
  const after = [...nextLine.children];
  const at = after.indexOf(nextBadge);
  badge.before(...after.slice(0, at));
  badge.after(...after.slice(at + 1));
  // The lines below the first.
  while (line.nextSibling) line.nextSibling.remove();
  el.append(...[...next.children].filter((c) => c !== nextLine));
}
