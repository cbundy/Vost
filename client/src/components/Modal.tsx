import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTopKeydown } from '../lib/useDialogKeys';
import { useFloatingDrag } from '../lib/useFloatingDrag';

export function Modal({
  title,
  onClose,
  children,
  footer,
  width,
  onBack,
  headActions,
  className,
  floating,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  /** Shows a back arrow before the title. */
  onBack?: () => void;
  /** Buttons before the close button. */
  headActions?: ReactNode;
  className?: string;
  /**
   * Given (either value), the dialog is rendered in the body and can float: no overlay, not modal, dragged by its header
   * and kept inside the window. Switching keeps the content mounted.
   */
  floating?: boolean;
}) {
  useTopKeydown(true, (ev) => {
    if (ev.key === 'Escape') onClose();
  });

  const drag = useFloatingDrag(floating === true);

  const dialog = (
    <div className={floating ? 'floating-overlay' : 'modal-overlay'} onMouseDown={(ev) => !floating && ev.target === ev.currentTarget && onClose()}>
      <div
        ref={drag.ref}
        className={`modal${className ? ` ${className}` : ''}${floating ? ' floating' : ''}`}
        style={{ ...(width && { width: `min(${width}px, 100%)` }), ...(floating && drag.pos && { position: 'fixed', left: drag.pos.x, top: drag.pos.y }) }}
        role="dialog"
        aria-modal={!floating}
      >
        <div className="modal-head" {...(floating && drag.handle)}>
          {onBack && (
            <button className="ghost icon modal-back" onClick={onBack} title="Back" aria-label="Back">
              ←
            </button>
          )}
          <h2>{title}</h2>
          {headActions}
          <button className="ghost icon" onClick={onClose} title="Close (Esc)">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
  return floating === undefined ? dialog : createPortal(dialog, document.body);
}
