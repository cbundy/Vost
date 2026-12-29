/** The TradingView indicators the Vost server keeps (`/api/pine/indicators`), and how one gets onto a chart. */
import type { IndicatorKind } from '../indicatorCompute';

export interface StoredIndicator {
  scriptId: string;
  name: string;
  author: string;
  licence: string | null;
  fetchedAt: number;
  pineVersion: number | null;
}

export const STORED_INDICATORS_URL = '/api/pine/indicators';

/** The server's words for a failed call (closed-source, not an indicator, unreachable, not writable). */
export async function errorOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === 'string' ? body.error : `The server answered HTTP ${res.status}`;
}

export const reachError = (err: unknown): string => `Could not reach the Vost server: ${err instanceof Error ? err.message : String(err)}`;

export async function listStoredIndicators(): Promise<StoredIndicator[]> {
  const res = await fetch(STORED_INDICATORS_URL);
  if (!res.ok) throw new Error(await errorOf(res));
  return ((await res.json()) as { indicators: StoredIndicator[] }).indicators;
}

export async function storedIndicatorSource(scriptId: string): Promise<{ source: string } | { error: string }> {
  try {
    const res = await fetch(`${STORED_INDICATORS_URL}/${encodeURIComponent(scriptId)}`);
    if (!res.ok) return { error: await errorOf(res) };
    return { source: ((await res.json()) as { source: string }).source };
  } catch (err) {
    return { error: reachError(err) };
  }
}

export interface PineChartActions {
  addIndicator(kind: IndicatorKind): string;
  setPineDraft(id: string, text: string): void;
  applyPineDraft(id: string): void;
}

/** Puts the script on the chart as a new, running Pine indicator and opens the editor on it. */
export function addPineSource(chart: PineChartActions, openPineEditor: (id: string) => void, source: string): void {
  const id = chart.addIndicator('pine');
  chart.setPineDraft(id, source);
  chart.applyPineDraft(id);
  openPineEditor(id);
}
