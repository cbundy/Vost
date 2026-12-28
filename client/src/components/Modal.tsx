import type { ReactNode } from 'react';
import { useTopKeydown } from '../lib/useDialogKeys';

export function Modal({
  title,
  onClose,
  children,
  footer,
  width,
  onBack,
  headActions,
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
}) {
  useTopKeydown(true, (ev) => {
    if (ev.key === 'Escape') onClose();
  });

  return (
    <div className="modal-overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal" style={width ? { width: `min(${width}px, 100%)` } : undefined} role="dialog" aria-modal>
        <div className="modal-head">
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
}
