/** The profile menu's Appearance group: the Look, Mode and Color Theme rows, each opening a submenu, and Shuffle colors. */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from '../state/store';
import { CHART_PALETTES } from '../lib/chartPalettes';
import { PALETTE_IDS, type PaletteId } from '../../../shared/themes.ts';
import { CheckIcon, ContrastIcon, LayoutsIcon, PaletteIcon, ShuffleIcon, UpDownIcon } from './Icons';
import { LOOK_OPTIONS, MODE_OPTIONS, PALETTE_OPTIONS } from './settings/AppearancePage';

type Submenu = 'look' | 'mode' | 'palette';

/** A palette chosen at random among all but `current`. */
export function shufflePalette(current: PaletteId, random: () => number = Math.random): PaletteId {
  const others = PALETTE_IDS.filter((id) => id !== current);
  return others[Math.floor(random() * others.length)];
}

export function AppearanceMenu({
  close,
  random,
}: {
  /** Closes the whole profile menu; `true` gives the focus back to its button. */
  close: (refocus?: boolean) => void;
  random?: () => number;
}) {
  const look = useStore((s) => s.appLook);
  const setLook = useStore((s) => s.setAppLook);
  const mode = useStore((s) => s.mode);
  const palette = useStore((s) => s.palette);
  const setMode = useStore((s) => s.setMode);
  const setPalette = useStore((s) => s.setPalette);
  const [open, setOpen] = useState<Submenu | null>(null);
  const rowRefs = useRef<Partial<Record<Submenu, HTMLButtonElement | null>>>({});
  const panelRef = useRef<HTMLDivElement>(null);

  // The pop-up scrolls its overflow, so the submenu is fixed to the screen under its row, moved up if it would not fit.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const row = open && rowRefs.current[open];
    if (!panel || !row) return;
    const at = row.getBoundingClientRect();
    panel.style.left = `${at.left}px`;
    panel.style.width = `${at.width}px`;
    panel.style.top = `${Math.max(8, Math.min(at.bottom + 6, window.innerHeight - 8 - panel.offsetHeight))}px`;
    panel.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  const closeSubmenu = () => {
    if (open) rowRefs.current[open]?.focus();
    setOpen(null);
  };

  // Escape stops here, so the pop-up's own Escape (on the document) closes the menu only on the next press.
  const onKeyDown = (ev: KeyboardEvent) => {
    if (!open) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeSubmenu();
    } else if (ev.key === 'Tab') {
      // Tab goes on from the row: the next one must not be reached while this submenu covers it.
      closeSubmenu();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
      if (!items.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      const from = items.indexOf(document.activeElement as HTMLElement);
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      items[from < 0 ? 0 : (from + step + items.length) % items.length].focus();
    }
  };

  const item = (checked: boolean, label: string, pick: () => void, dots?: [string, string]) => (
    <button
      key={label}
      className="profile-item"
      role="menuitemradio"
      aria-checked={checked}
      onClick={() => {
        pick();
        close(true);
      }}
    >
      {dots && (
        <span className="profile-dots" aria-hidden="true">
          {dots.map((color, i) => (
            <span key={i} style={{ background: color }} />
          ))}
        </span>
      )}
      <span className="profile-name">{label}</span>
      {checked && <CheckIcon />}
    </button>
  );

  const rows = [
    { id: 'look' as const, name: 'Look', icon: <LayoutsIcon />, value: LOOK_OPTIONS.find((o) => o.value === look)?.label },
    { id: 'mode' as const, name: 'Mode', icon: <ContrastIcon />, value: MODE_OPTIONS.find((o) => o.value === mode)?.label },
    { id: 'palette' as const, name: 'Color Theme', icon: <PaletteIcon />, value: PALETTE_OPTIONS.find((o) => o.value === palette)?.label },
  ];

  return (
    <div className="profile-appearance" onKeyDown={onKeyDown}>
      <div className="profile-heading">Appearance</div>
      {rows.map((row) => (
        <div key={row.id}>
          <button
            ref={(el) => {
              rowRefs.current[row.id] = el;
            }}
            className="profile-item"
            aria-haspopup="menu"
            aria-expanded={open === row.id}
            onClick={() => setOpen(open === row.id ? null : row.id)}
          >
            {row.icon}
            <span className="profile-name">{row.name}</span>
            <span className="profile-value">{row.value}</span>
            <UpDownIcon />
          </button>
          {open === row.id && (
            <div ref={panelRef} className="profile-submenu" role="menu" aria-label={row.name}>
              {row.id === 'look' ? (
                LOOK_OPTIONS.map((o) => item(o.value === look, o.label, () => setLook(o.value)))
              ) : row.id === 'mode' ? (
                MODE_OPTIONS.map((o) => item(o.value === mode, o.label, () => setMode(o.value)))
              ) : (
                <>
                  {/* The menu stays open, so the new check shows and it can be pressed again. */}
                  <button className="profile-item" role="menuitem" onClick={() => setPalette(shufflePalette(palette, random))}>
                    <ShuffleIcon />
                    <span className="profile-name">Shuffle colors</span>
                  </button>
                  <div className="profile-heading" role="presentation">Themes</div>
                  {PALETTE_OPTIONS.map((o) => {
                    const colors = CHART_PALETTES[o.value][mode];
                    return item(o.value === palette, o.label, () => setPalette(o.value), [colors.up, colors.down]);
                  })}
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
