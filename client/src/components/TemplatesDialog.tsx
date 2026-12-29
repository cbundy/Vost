import { useState } from 'react';
import { searchTemplates, type LayoutTemplate } from '../lib/layoutTemplates';
import type { LayoutRecord } from '../lib/layouts';
import { activeMarket, search } from '../lib/savedLayouts';
import { leaveLayout } from '../state/layoutUi';
import { useStore } from '../state/store';
import { PencilIcon, SearchIcon, StarIcon, TrashIcon } from './Icons';
import { LayoutNameDialog } from './LayoutNameDialog';
import { Modal } from './Modal';

const SECTIONS = [
  { id: 'layouts', label: 'My layouts', empty: 'No saved layouts yet', noMatch: 'No layout matches.' },
  { id: 'favorites', label: 'Favorite templates', empty: 'No favorite templates yet - star one under Made by you', noMatch: 'No template matches.' },
  { id: 'made', label: 'Made by you', empty: 'No templates yet - use Save as template in the layout menu', noMatch: 'No template matches.' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const details = (layout: LayoutRecord): string => `${activeMarket(layout)}${layout.charts.length > 1 ? ` · ${layout.charts.length} charts` : ''}`;

/** The layout templates, beside the saved layouts: search, favorite, rename, delete and start a new layout from one. */
export function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const saved = useStore((s) => s.savedLayouts);
  const templates = useStore((s) => s.layoutTemplates);
  const openLayout = useStore((s) => s.openLayout);
  const applyTemplate = useStore((s) => s.useTemplate);
  const renameTemplate = useStore((s) => s.renameTemplate);
  const deleteTemplate = useStore((s) => s.deleteTemplate);
  const setFavorite = useStore((s) => s.setTemplateFavorite);
  const [section, setSection] = useState<SectionId>('made');
  const [text, setText] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<LayoutTemplate | null>(null);

  const current = SECTIONS.find((s) => s.id === section)!;
  const layouts = section === 'layouts' ? search(saved, text) : [];
  const rows = section === 'layouts' ? [] : searchTemplates(section === 'favorites' ? templates.filter((t) => t.favorite) : templates, text);

  const templateRow = (t: LayoutTemplate) => (
    <li key={t.id} className="tpl-row">
      {asking === t.id ? (
        <div className="lm-confirm" role="alert">
          <span>Delete "{t.name}"?</span>
          <button onClick={() => setAsking(null)}>Cancel</button>
          <button
            className="danger"
            onClick={() => {
              deleteTemplate(t.id);
              setAsking(null);
            }}
          >
            Delete
          </button>
        </div>
      ) : (
        <>
          <div className="tpl-main">
            <span className="tpl-name" title={t.name}>
              {t.name}
            </span>
            <span className="lm-sub">{details(t.layout)}</span>
          </div>
          <button className="ghost icon tpl-star" aria-label={`Favorite ${t.name}`} title="Favorite" aria-pressed={t.favorite} onClick={() => setFavorite(t.id, !t.favorite)}>
            <StarIcon />
          </button>
          <button className="ghost icon" aria-label={`Rename ${t.name}`} title="Rename" onClick={() => setRenaming(t)}>
            <PencilIcon />
          </button>
          <button className="ghost icon" aria-label={`Delete ${t.name}`} title="Delete" onClick={() => setAsking(t.id)}>
            <TrashIcon />
          </button>
          <button className="tpl-use" aria-label={`Use ${t.name}`} onClick={() => leaveLayout(() => applyTemplate(t.id))}>
            Use
          </button>
        </>
      )}
    </li>
  );

  return (
    <>
      <Modal title="Templates" onClose={onClose} width={820} className="tpl-dialog">
        <div className="tpl-side">
          <label className="lm-search">
            <SearchIcon />
            <input type="search" placeholder="Search templates" aria-label="Search templates" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="lm-heading">Yours</div>
          <nav className="tpl-nav" aria-label="Template sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className="tpl-section"
                aria-current={s.id === section ? 'true' : undefined}
                onClick={() => {
                  setSection(s.id);
                  setAsking(null);
                }}
              >
                {s.label}
              </button>
            ))}
          </nav>
        </div>
        <section className="tpl-content" aria-label={current.label}>
          <h3>{current.label}</h3>
          <ul className="tpl-list">
            {layouts.length + rows.length === 0 && <li className="tpl-empty">{text.trim() ? current.noMatch : current.empty}</li>}
            {layouts.map((l) => {
              const isCurrent = l.id === saved.currentId;
              return (
                <li key={l.id} className="tpl-row">
                  <div className="tpl-main">
                    <span className="tpl-name" title={l.name}>
                      {l.name}
                    </span>
                    <span className="lm-sub">
                      {details(l.layout)}
                      {isCurrent ? ' · current' : ''}
                    </span>
                  </div>
                  <button className="tpl-use" aria-label={`Open ${l.name}`} onClick={() => (isCurrent ? onClose() : leaveLayout(() => openLayout(l.id)))}>
                    Open
                  </button>
                </li>
              );
            })}
            {rows.map(templateRow)}
          </ul>
        </section>
      </Modal>
      {renaming && (
        <LayoutNameDialog
          title="Rename template"
          label="Template name"
          initial={renaming.name}
          okLabel="OK"
          onClose={() => setRenaming(null)}
          onSubmit={(n) => {
            renameTemplate(renaming.id, n);
            setRenaming(null);
          }}
        />
      )}
    </>
  );
}
