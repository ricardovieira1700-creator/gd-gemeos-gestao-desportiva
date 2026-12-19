import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

export default function ActionDialog({ children, onClose, label }: {
  children: ReactNode; onClose: () => void; label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = oldOverflow;
      previous?.focus();
    };
  }, []);
  return createPortal(<dialog ref={ref} className="action-dialog" aria-label={label}
    onCancel={event => { event.preventDefault(); closeRef.current(); }}
    onClick={event => { if (event.target === event.currentTarget) closeRef.current(); }}>
    <div className="action-dialog-surface">
      <button type="button" className="action-dialog-close" aria-label="Fechar janela" onClick={onClose}>×</button>
      {children}
    </div>
  </dialog>, document.body);
}
