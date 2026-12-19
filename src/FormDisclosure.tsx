import { useState, type ReactNode } from "react";
import ActionDialog from "./ActionDialog";

export default function FormDisclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className="form-disclosure">
    <button type="button" className="disclosure-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span>{title}</span><span className="disclosure-indicator" aria-hidden="true">＋</span>
    </button>
    {open && <ActionDialog label={title} onClose={() => setOpen(false)}>{children}</ActionDialog>}
  </div>;
}
