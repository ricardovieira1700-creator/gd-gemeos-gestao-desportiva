import { useEffect, useId, useRef, useState } from "react";

type Option = { value: string; label: string };
export default function SelectMenu({ value, options, onChange, label }: {
  value: string; options: Option[]; onChange: (value: string) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  function show() {
    setActive(Math.max(0, options.findIndex(option => option.value === value)));
    setOpen(true);
  }
  function choose(index: number) {
    if (options[index]) onChange(options[index].value);
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (!open || !list.current) return;
    const option = list.current.children[active] as HTMLElement | undefined;
    if (!option) return;
    const container = list.current;
    if (option.offsetTop < container.scrollTop) container.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > container.scrollTop + container.clientHeight)
      container.scrollTop = option.offsetTop + option.offsetHeight - container.clientHeight;
  }, [open, active]);
  return <div className="select-menu" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="select-menu-trigger" role="combobox"
      aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + "-" + active : undefined}
      onClick={() => open ? setOpen(false) : show()}
      onKeyDown={event => {
        if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!open) show();
          else setActive(i => Math.max(0, Math.min(options.length - 1, i + (event.key === "ArrowDown" ? 1 : -1))));
        } else if (open && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); choose(active); }
        else if (open && event.key === "Home") { event.preventDefault(); setActive(0); }
        else if (open && event.key === "End") { event.preventDefault(); setActive(options.length - 1); }
      }}>
      <span>{options.find(option => option.value === value)?.label ?? "Selecionar"}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {open && <div ref={list} className="select-menu-list" id={id} role="listbox" aria-label={label}>
      {options.map((option, index) => <div key={option.value} id={id + "-" + index} role="option"
        aria-selected={option.value === value} className={index === active ? "select-menu-option active" : "select-menu-option"}
        onPointerMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
        <span>{option.label}</span>{option.value === value && <span aria-hidden="true">✓</span>}
      </div>)}
    </div>}
  </div>;
}
