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

/** The label, its trailing ` · <interval>` made the chip that opens the interval list. The text is the label's either way. */
function labelHtml(label: string, interval?: string): string {
  const tail = ` · ${interval}`;
  if (!interval || !label.endsWith(tail)) return escapeHtml(label);
  return (
    `${escapeHtml(label.slice(0, -interval.length))}` +
    `<button type="button" class="legend-interval" aria-haspopup="dialog" title="Change interval">${escapeHtml(interval)}</button>`
  );
}

/** Legend markup: title, the market's currency and badge, coloured OHLC with change on line 1, volume and bar time on line 2. */
export function legendHtml(bar: LegendBar, label: string, timeZone: string, market?: MarketBadge | null, adjustment?: string | null, interval?: string): string {
  const diff = bar.close - bar.open;
  const pct = bar.open !== 0 ? (diff / bar.open) * 100 : 0;
  const cls = bar.close >= bar.open ? 'pos' : 'neg';
  const pctText = `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
  return (
    `<div class="legend-line">` +
    (adjustment
      ? `<span class="legend-title adjusted">${labelHtml(label, interval)}${escapeHtml(` · ${adjustment}`)}</span>`
      : `<span class="legend-title">${labelHtml(label, interval)}</span>`) +
    (market ? marketHtml(market) : '') +
    `<span class="legend-ohlc ${cls}">` +
    `O <b>${fmtPrice(bar.open)}</b> H <b>${fmtPrice(bar.high)}</b> L <b>${fmtPrice(bar.low)}</b> C <b>${fmtPrice(bar.close)}</b> ` +
    `<span class="legend-chg">${escapeHtml(signed(diff))} (${pctText})</span>` +
    `</span></div>` +
    `<div class="legend-sub">V <b>${fmtCompact(bar.volume)}</b> ` +
    `<span>${escapeHtml(fmtTime(bar.time, { timeZone }))}</span></div>`
  );
}

/** The legend's nodes that take the pointer: they stay in the page while they are unchanged. */
const KEPT = ['.legend-badge', '.legend-interval'];

/** Makes `from` hold what `to` holds, leaving the `same` nodes (new to old) in place and updating inside them. */
function reconcile(from: Element, to: Element, same: Map<Node, Element>): void {
  const incoming = [...to.childNodes];
  const wanted = incoming.map((n) => same.get(n) ?? n);
  for (const child of [...from.childNodes]) if (!wanted.includes(child)) child.remove();
  let at = from.firstChild;
  for (const node of wanted) {
    if (node === at) at = at.nextSibling;
    else from.insertBefore(node, at);
  }
  for (const next of incoming) {
    const old = same.get(next);
    // A kept node itself is unchanged; a node around one is updated in place.
    if (!old || old.outerHTML === (next as Element).outerHTML) continue;
    old.className = (next as Element).className;
    reconcile(old, next as Element, same);
  }
}

/**
 * Puts `legendHtml` output into `el`. An unchanged badge or interval chip keeps
 * its node: the legend is rewritten on every tick and crosshair move, and
 * replacing the node under the pointer would close its tooltip or lose a click.
 */
export function writeLegend(el: HTMLElement, html: string): void {
  const next = el.ownerDocument.createElement('div');
  next.innerHTML = html;
  // Each kept node and the elements around it, new to old.
  const same = new Map<Node, Element>();
  for (const selector of KEPT) {
    let old: Element | null = el.querySelector(selector);
    let fresh: Element | null = next.querySelector(selector);
    if (!old || !fresh || old.outerHTML !== fresh.outerHTML) continue;
    while (old && fresh && old !== el) {
      same.set(fresh, old);
      old = old.parentElement;
      fresh = fresh.parentElement;
    }
  }
  if (same.size === 0) el.innerHTML = html;
  else reconcile(el, next, same);
}
