import { useEffect, useRef, type ReactNode, type PointerEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";

let openDialogs = 0;
let originalOverflow = "";

function lockPage() {
  if (openDialogs++ === 0) {
    originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  return () => {
    if (--openDialogs === 0) document.body.style.overflow = originalOverflow;
  };
}

function outsideDialog(event: PointerEvent<HTMLDialogElement> | MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

export default function ActionDialog({ children, onClose, label }: {
  children: ReactNode; onClose: () => void; label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropDown = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const unlock = lockPage();
    return () => {
      dialog.close();
      unlock();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={ref} className="action-dialog" aria-label={label}
    onCancel={event => { event.preventDefault(); closeRef.current(); }}
    onPointerDown={event => { backdropDown.current = outsideDialog(event); }}
    onClick={event => {
      if (backdropDown.current && outsideDialog(event)) closeRef.current();
      backdropDown.current = false;
    }}>
    <div className="action-dialog-surface">
      <button type="button" className="action-dialog-close" aria-label="Fechar janela" onClick={onClose}>×</button>
      {children}
    </div>
  </dialog>, document.body);
}
