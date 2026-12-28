import type { ReactNode } from 'react';
import type { ToolbarMoreEntry } from './chart/toolbarMoreItems';
import { BackIcon, CheckIcon, CopyIcon, DuplicateIcon, EyeOffIcon, FrontIcon } from './DrawingIcons';

const ICONS: Record<string, ReactNode> = { duplicate: <DuplicateIcon />, copy: <CopyIcon />, front: <FrontIcon />, back: <BackIcon />, hide: <EyeOffIcon /> };

/** The list of the floating toolbar's "More" menu. `onPick` runs after an item, to close the menu. */
export function DrawingToolbarMore({ title, entries, onPick }: { title: string; entries: ToolbarMoreEntry[]; onPick(): void }) {
  return (
    <div role="menu" aria-label={`${title} menu`} className="dt-list dt-menu">
      {entries.map((e) => {
        if (e.type === 'separator') return <div key={e.key} role="separator" className="dt-menu-sep" />;
        if (e.type === 'header') {
          return (
            <div key={e.key} role="presentation" className="dt-menu-header">
              {e.label}
            </div>
          );
        }
        const radio = e.checked !== undefined;
        return (
          <button
            key={e.key}
            type="button"
           
            role={radio ? 'menuitemradio' : 'menuitem'}
            aria-checked={e.checked}
            disabled={e.disabled}
            onClick={() => {
              onPick();
              e.run();
            }}
          >
            <span className="dt-item-icon">{radio ? e.checked && <CheckIcon /> : ICONS[e.key]}</span>
            {e.label}
          </button>
        );
      })}
    </div>
  );
}
