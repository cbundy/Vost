import type { ReactNode } from 'react';
import { MANUAL_URL } from '../lib/helpKey';
import { APP_VERSION, PROVIDER_GITHUB_URL } from '../lib/constants';
import { liveIndicator } from '../lib/liveIndicator';
import { topbarTier } from '../lib/paneSizes';
import { useViewportSize } from '../lib/useViewportSize';
import { getProvider, providers } from '../lib/providers';
import { pickerTimeframes } from '../lib/customTimeframes';
import { unreadCount } from '../lib/messages';
import { useAlerts } from '../state/alerts';
import { useStore } from '../state/store';
import { HelpIcon, RedoIcon, ReplayIcon, StarIcon, UndoIcon, UploadIcon } from './Icons';
import type { Interval } from '../types';
import { useActiveDrawings } from './chart/activeDrawings';
import { useChart, useChartStore } from '../state/chartContext';

export const ADD_INTERVAL = '__add-interval';

export const HELP_TITLE = 'Help: the Vost manual, built in and working offline (F1)';

export const BRAND_TITLE = `Vost v${APP_VERSION} — self-hosted charts & backtesting`;

export interface TopBarControlsProps {
  onImportCsv: () => void;
  onOpenInbox: () => void;
  /** Opens the Add interval dialog (its state lives in TopBar). */
  onAddInterval: () => void;
}

/** The brand's logo mark; `size` is its pixel height. */
export function BrandMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect x="5" y="9" width="4" height="14" rx="1" fill="#22c55e" />
      <rect x="6.4" y="5" width="1.2" height="22" fill="#22c55e" />
      <rect x="14" y="12" width="4" height="10" rx="1" fill="#ef4444" />
      <rect x="15.4" y="8" width="1.2" height="18" fill="#ef4444" />
      <rect x="23" y="7" width="4" height="12" rx="1" fill="#22c55e" />
      <rect x="24.4" y="4" width="1.2" height="19" fill="#22c55e" />
    </svg>
  );
}

/** Undo and Redo for the active chart's drawings, the same as Ctrl+Z and Ctrl+Shift+Z. */
export function UndoRedoButtons() {
  const drawingsEntry = useActiveDrawings();
  return (
    <>
      <button className="ghost icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!drawingsEntry?.canUndo} onClick={() => drawingsEntry?.actions.undo()}>
        <UndoIcon />
      </button>
      <button className="ghost icon" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!drawingsEntry?.canRedo} onClick={() => drawingsEntry?.actions.redo()}>
        <RedoIcon />
      </button>
    </>
  );
}

/** `iconOnly` hides the word (the footer's community button) and keeps it as the accessible name. */
export function GitHubLink({ iconOnly = false }: { iconOnly?: boolean }) {
  return (
    <a
      className={iconOnly ? 'footer-community' : 'badge'}
      href={PROVIDER_GITHUB_URL}
      target="_blank"
      rel="noreferrer"
      title="Star Vost on GitHub"
      aria-label={iconOnly ? 'GitHub' : undefined}
    >
      <StarIcon />
      {!iconOnly && 'GitHub'}
    </a>
  );
}

export function HelpLink() {
  return (
    <a className="help-link" href={MANUAL_URL} target="_blank" rel="noopener" title={HELP_TITLE} aria-label="Help">
      <HelpIcon />
    </a>
  );
}

/**
 * The top bar's shared controls and the state they read, built once for both layouts (Classic and OpenMarket), so a
 * control is the same element wherever a layout puts it.
 */
export function useTopBarControls({ onImportCsv, onOpenInbox, onAddInterval }: TopBarControlsProps) {
  const viewportW = useViewportSize().width;
  const tier = topbarTier(viewportW);
  const chartStore = useChartStore();

  const providerId = useChart((s) => s.providerId);
  const timeframe = useChart((s) => s.timeframe);
  const activeAlerts = useAlerts((s) => s.alerts.filter((a) => a.status === 'active').length);
  const unread = useStore((s) => unreadCount(s.messages));
  const pineOpen = useStore((s) => s.pineOpen);
  const pineCount = useChart((s) => s.indicators.filter((i) => i.kind === 'pine').length);
  const pineRunning = useChart((s) => Object.values(s.pineRuns).some((r) => r.running));
  const togglePineEditor = useStore((s) => s.togglePineEditor);
  const live = useChart((s) => s.live);
  const replayOn = useChart((s) => s.replay != null);
  const hasBars = useChart((s) => s.candles.length >= 3);
  const liveStatus = useChart((s) => s.liveStatus);
  const liveDetail = useChart((s) => s.liveDetail);
  const setProvider = useChart((s) => s.setProvider);
  const setTimeframe = useChart((s) => s.setTimeframe);
  const buildTimeframes = useStore((s) => s.buildTimeframes);
  const customTimeframes = useStore((s) => s.customTimeframes);
  const setLive = useChart((s) => s.setLive);

  const provider = getProvider(providerId);
  const source = buildTimeframes && !provider.offline ? ('built' as const) : ('native' as const);
  const pickerEntries = pickerTimeframes(provider, customTimeframes, source);

  const providerSelect = (
    <div className="field">
      <select value={providerId} onChange={(e) => setProvider(e.target.value)} title={provider.description} aria-label="Provider">
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
  const timeframeSelect = (
    <div className="field">
      <select
        value={timeframe}
        onChange={(e) => (e.target.value === ADD_INTERVAL ? onAddInterval() : setTimeframe(e.target.value as Interval))}
        title="Timeframe"
      >
        {pickerEntries.map(({ interval, base }) => (
          <option key={interval} value={interval} title={base ? `Built from ${base}` : undefined}>
            {base ? `${interval} *` : interval}
          </option>
        ))}
        <option disabled>──────────</option>
        <option value={ADD_INTERVAL}>Add interval...</option>
      </select>
    </div>
  );
  const liveInfo = liveIndicator(liveStatus, liveDetail);
  const liveButton: ReactNode = provider.supportsLive && (
    <button
      className={`badge live-btn${live ? ' green' : ''}`}
      style={{ cursor: 'pointer' }}
      data-live-status={liveStatus}
      aria-label={liveInfo.label}
      title={liveInfo.label}
      onClick={() => (liveStatus === 'error' ? onOpenInbox() : setLive(!live))}
    >
      <span className={`live-dot ${liveInfo.dotClass}`} />
    </button>
  );
  /** `iconOnly` hides the word (the OpenMarket toolbar's 32px square) and keeps it as the accessible name. */
  const replayButton = (after?: () => void, iconOnly = false) => (
    <button
      className={replayOn ? 'badge blue' : 'badge'}
      style={{ cursor: 'pointer' }}
      disabled={!hasBars && !replayOn}
      aria-pressed={replayOn}
      aria-label={iconOnly ? 'Replay' : undefined}
      title={replayOn ? 'Leave bar replay' : 'Replay the chart bar by bar from a bar you pick'}
      onClick={() => {
        after?.();
        const st = chartStore.getState();
        if (st.replay) st.exitReplay();
        else st.startReplayPick();
      }}
    >
      <ReplayIcon />
      {!iconOnly && 'Replay'}
    </button>
  );
  const importButton = (after?: () => void) => (
    <button
      onClick={() => {
        after?.();
        onImportCsv();
      }}
      title="Import OHLCV CSV — works fully offline"
    >
      <UploadIcon />
      Import CSV
    </button>
  );
  /** The Help row of the More menu. */
  const helpMoreLink = (
    <a className="help-more" href={MANUAL_URL} target="_blank" rel="noopener" title={HELP_TITLE} aria-label="Help">
      <HelpIcon />
      Help
    </a>
  );

  return {
    viewportW,
    tier,
    provider,
    source,
    pickerEntries,
    providerSelect,
    timeframeSelect,
    liveButton,
    replayButton,
    undoButtons: <UndoRedoButtons />,
    importButton,
    githubLink: <GitHubLink />,
    helpLink: <HelpLink />,
    helpMoreLink,
    unread,
    activeAlerts,
    pineOpen,
    pineCount,
    pineRunning,
    togglePineEditor,
  };
}

export type TopBarControls = ReturnType<typeof useTopBarControls>;
