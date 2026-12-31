/**
 * The Settings dialog: the pages listed on the left, the chosen page on the right (stills 0350 and 0328 of
 * docs/spikes/openmarket-video). A later setting goes on a page under `settings/`; a later page goes in `SETTINGS_PAGES`.
 */
import { useState, type ReactNode } from 'react';
import { MANUAL_URL } from '../lib/helpKey';
import { PROVIDER_GITHUB_URL } from '../lib/constants';
import { useTopKeydown } from '../lib/useDialogKeys';
import { ChartsIcon, DatabaseIcon, HelpIcon, KeyboardIcon, ModeIcon, NotesIcon, PerformanceIcon } from './Icons';
import { AppearancePage } from './settings/AppearancePage';
import { BackupPage } from './settings/BackupPage';
import { ChartsPage } from './settings/ChartsPage';
import { PerformancePage } from './settings/PerformancePage';
import { ShortcutsPage } from './settings/ShortcutsPage';

export type SettingsPageId = 'appearance' | 'charts' | 'shortcuts' | 'performance' | 'backup';

type Entry = { label: string; icon: ReactNode } & (
  | { group: 'App'; id: SettingsPageId }
  /** A Help entry is a link that opens in a new tab, not a page of the dialog. */
  | { group: 'Help'; id: 'manual' | 'releases'; href: string }
);

export const SETTINGS_PAGES: Entry[] = [
  { group: 'App', id: 'appearance', label: 'Appearance', icon: <ModeIcon /> },
  { group: 'App', id: 'charts', label: 'Charts', icon: <ChartsIcon /> },
  { group: 'App', id: 'shortcuts', label: 'Keyboard shortcuts', icon: <KeyboardIcon /> },
  { group: 'App', id: 'performance', label: 'Performance', icon: <PerformanceIcon /> },
  { group: 'App', id: 'backup', label: 'Backup', icon: <DatabaseIcon /> },
  { group: 'Help', id: 'manual', label: 'Manual', icon: <HelpIcon />, href: MANUAL_URL },
  { group: 'Help', id: 'releases', label: 'Release notes', icon: <NotesIcon />, href: `${PROVIDER_GITHUB_URL}/releases` },
];

/** `request` changes each time the dialog is asked for again while open: it then goes to `initialPage`, when one is named. */
export function SettingsDialog({ onClose, initialPage, request }: { onClose: () => void; initialPage?: SettingsPageId; request?: object }) {
  const [page, setPage] = useState<SettingsPageId>(initialPage ?? 'appearance');
  // Performance stays mounted once opened, so looking at another page does not cancel a running benchmark.
  const [performanceOpened, setPerformanceOpened] = useState(initialPage === 'performance');
  useTopKeydown(true, (ev) => {
    if (ev.key === 'Escape') onClose();
  });
  const pick = (id: SettingsPageId) => {
    setPage(id);
    if (id === 'performance') setPerformanceOpened(true);
  };
  // Asked for again while open: adjusted during the render, as React advises for state that follows a prop.
  const [seen, setSeen] = useState(request);
  if (request !== seen) {
    setSeen(request);
    if (initialPage) pick(initialPage);
  }

  return (
    <div className="modal-overlay settings-overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal settings-dialog" role="dialog" aria-modal="true" aria-label="Settings">
        <nav className="settings-nav" aria-label="Settings pages">
          {(['App', 'Help'] as const).map((group) => (
            <div key={group} className="settings-nav-group">
              <span className="settings-nav-label">{group}</span>
              {SETTINGS_PAGES.filter((e) => e.group === group).map((e) =>
                e.group === 'Help' ? (
                  <a key={e.id} className="settings-nav-item" href={e.href} target="_blank" rel="noopener noreferrer">
                    {e.icon}
                    {e.label}
                  </a>
                ) : (
                  <button key={e.id} type="button" className="settings-nav-item" aria-current={page === e.id ? 'page' : undefined} onClick={() => pick(e.id)}>
                    {e.icon}
                    {e.label}
                  </button>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="settings-page">
          <div className="settings-page-head">
            <h2>{SETTINGS_PAGES.find((e) => e.id === page)?.label}</h2>
            <button type="button" className="ghost icon" onClick={onClose} title="Close (Esc)">
              ✕
            </button>
          </div>
          {page !== 'performance' && (
            // Keyed by page, so each page starts scrolled to its top.
            <div key={page} className="settings-page-body">
              {page === 'appearance' && <AppearancePage />}
              {page === 'charts' && <ChartsPage />}
              {page === 'shortcuts' && <ShortcutsPage />}
              {page === 'backup' && <BackupPage />}
            </div>
          )}
          {performanceOpened && (
            <div className="settings-page-body" hidden={page !== 'performance'}>
              <PerformancePage />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
