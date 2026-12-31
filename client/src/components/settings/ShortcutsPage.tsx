/** Settings > Keyboard shortcuts: every shortcut Vost handles, as key caps (the list is `lib/shortcuts.ts`). */
import { Fragment } from 'react';
import { IS_MAC } from '../../lib/layoutKeys';
import { keyCap, SHORTCUT_GROUPS, SHORTCUTS } from '../../lib/shortcuts';

export function ShortcutsPage({ mac = IS_MAC }: { mac?: boolean }) {
  return (
    <>
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group} className="settings-group">
          <h3>{group}</h3>
          <ul className="settings-card settings-shortcuts">
            {SHORTCUTS.filter((s) => s.group === group).map((s) => (
              <li key={s.label}>
                <span>{s.label}</span>
                <span className="settings-chords">
                  {(s.caps?.map((cap) => [cap]) ?? s.chords).map((chord, i) => (
                    <Fragment key={chord.join('+')}>
                      {i > 0 && <span className="muted-2">or</span>}
                      <span className="settings-chord">
                        {chord.map((key) => (
                          <kbd key={key}>{keyCap(key, mac)}</kbd>
                        ))}
                      </span>
                    </Fragment>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
