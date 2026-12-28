import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

type Option = { value: string; label: string };
export default function SelectMenu({ value, options, onChange, label }: {
  value: string; options: Option[]; onChange: (value: string) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const id = useId();
  function show() {
    if (!options.length) return;
    setActive(Math.max(0, options.findIndex(option => option.value === value)));
    setOpen(true);
  }
  function choose(index: number) {
    if (options[index]) onChange(options[index].value);
    setOpen(false);
    trigger.current?.focus();
  }
  function findByTyping(key: string) {
    const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-PT");
    const now = Date.now();
    const previous = now - search.current.time < 700 ? search.current.text : "";
    const text = previous + normalize(key);
    search.current = { text, time: now };
    const start = open ? active : options.findIndex(option => option.value === value);
    const index = options.findIndex((_, offset) => {
      const option = options[(Math.max(0, start) + offset) % options.length];
      return normalize(option.label).startsWith(text);
    });
    if (index >= 0) {
      setActive((Math.max(0, start) + index) % options.length);
      setOpen(true);
    }
  }
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useLayoutEffect(() => {
    const menu = list.current;
    const button = trigger.current;
    if (!open || !menu || !button) return;
    // The top layer keeps the options above adjacent panels and inside dialogs.
    const hasPopover = typeof menu.showPopover === "function";
    if (hasPopover) {
      menu.setAttribute("popover", "manual");
      menu.showPopover();
    }
    function positionMenu() {
      if (!menu || !button) return;
      const rect = button.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      const topbar = !!button.closest(".topbar-context");
      const width = Math.min(viewportWidth - 16, Math.max(rect.width, topbar ? Math.min(320, viewportWidth * .85) : 0));
      const below = viewportHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const useAbove = below < Math.min(menu.scrollHeight, 200) && above > below;
      const maxHeight = Math.max(40, Math.min(320, useAbove ? above : below));
      const height = Math.min(menu.scrollHeight + 2, maxHeight);
      Object.assign(menu.style, {
        position: "fixed", inset: "auto", margin: "0", width: width + "px", maxHeight: maxHeight + "px",
        left: Math.max(8, Math.min(viewportWidth - width - 8, topbar ? rect.right - width : rect.left)) + "px",
        top: (useAbove ? Math.max(8, rect.top - height - 6) : rect.bottom + 6) + "px"
      });
    }
    positionMenu();
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
      if (hasPopover && menu.matches(":popover-open")) menu.hidePopover();
    };
  }, [open]);
  useEffect(() => {
    if (!open || !list.current) return;
    const option = list.current.children[active] as HTMLElement | undefined;
    if (!option) return;
    const container = list.current;
    const optionRect = option.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    if (optionRect.top < containerRect.top) container.scrollTop -= containerRect.top - optionRect.top;
    else if (optionRect.bottom > containerRect.bottom) container.scrollTop += optionRect.bottom - containerRect.bottom;
  }, [open, active]);
  return <div className="select-menu" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="select-menu-trigger" role="combobox"
      aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + "-" + active : undefined}
      onClick={() => open ? setOpen(false) : show()}
      onKeyDown={event => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!open) show();
          else setActive(i => Math.max(0, Math.min(options.length - 1, i + (event.key === "ArrowDown" ? 1 : -1))));
        } else if (open && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); choose(active); }
        else if (open && event.key === "Home") { event.preventDefault(); setActive(0); }
        else if (open && event.key === "End") { event.preventDefault(); setActive(options.length - 1); }
        else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey && options.length) {
          event.preventDefault(); findByTyping(event.key);
        }
      }}>
      <span>{options.find(option => option.value === value)?.label ?? "Selecionar"}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {open && <div ref={list} className="select-menu-list" id={id} role="listbox" aria-label={label}>
      {options.map((option, index) => <div key={option.value} id={id + "-" + index} role="option"
        aria-selected={option.value === value} className={index === active ? "select-menu-option active" : "select-menu-option"}
        onPointerMove={event => { if (event.pointerType === "mouse") setActive(index); }} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
        <span>{option.label}</span>{option.value === value && <span aria-hidden="true">✓</span>}
      </div>)}
    </div>}
  </div>;
}
