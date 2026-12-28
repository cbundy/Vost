import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { helpHref, SETTING_HELP, type SettingId } from '../lib/settingHelp';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';

/** A small "?" button that opens a popover with a title, a sentence or two and, when given, a "Learn more" link. */
export function HelpPopover({ title, text, href }: { title: string; text: string; href?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { style, onKeyDown } = useAnchoredPopover(open, () => setOpen(false), button, pop);
  const placed = style.visibility !== 'hidden';
  useEffect(() => {
    if (open && placed) pop.current?.focus({ preventScroll: true });
  }, [open, placed]);

  return (
    <>
      <button ref={button} type="button" className="help-button" aria-label={`Help: ${title}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ?
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="help-popover" role="dialog" aria-labelledby={titleId} tabIndex={-1} style={style} onKeyDown={onKeyDown}>
            <div id={titleId} className="help-popover-title">
              {title}
            </div>
            <p>{text}</p>
            {href && (
              <a className="help-popover-more" href={href} target="_blank" rel="noopener">
                Learn more
              </a>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** The help of one setting of the table. */
export function SettingHelpButton({ id }: { id: SettingId }) {
  const { title, text, anchor } = SETTING_HELP[id];
  return <HelpPopover title={title} text={text} href={helpHref(anchor)} />;
}
