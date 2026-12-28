import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ActionDialog from "./ActionDialog";

export type CalendarEvent = {
  id: string; kind: "training" | "match"; title: string; start: string;
  end?: string | null; venue?: string | null; timeConfirmed?: boolean; detail?: string;
};
type View = "week" | "month" | "day" | "list";
const dayNames = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const shortDays = ["seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."];
const addDays = (date: Date, count: number) => { const d = new Date(date); d.setDate(d.getDate() + count); return d; };
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const monday = (date: Date) => addDays(midnight(date), -((date.getDay() + 6) % 7));
const key = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
const format = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString("pt-PT", opts);
const clock = (d: Date) => d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const minutes = (d: Date) => d.getHours()*60+d.getMinutes();
// Clip a session at midnight when drawing it in the day's time grid.
const eventEndMinute = (e: CalendarEvent) => {
  const start = new Date(e.start);
  const end = e.end ? new Date(e.end) : null;
  if (!end || !Number.isFinite(end.getTime()) || end <= start) return Math.min(1440, minutes(start) + 60);
  return key(end) === key(start) ? minutes(end) : 1440;
};
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const timeText = (e: CalendarEvent) => {
  if (e.timeConfirmed === false) return "Hora por confirmar";
  const start = new Date(e.start), end = e.end ? new Date(e.end) : null;
  return clock(start) + (end && Number.isFinite(end.getTime()) && end > start
    ? " – " + clock(end) + (key(end) !== key(start) ? " (+1 dia ou mais)" : "") : "");
};

function exportCalendar(events: CalendarEvent[], team: string) {
  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//GD Gemeos//Agenda//PT","CALSCALE:GREGORIAN","X-WR-CALNAME:"+escape(team)];
  for (const e of events) {
    const start = new Date(e.start);
    if (!Number.isFinite(start.getTime())) continue;
    lines.push("BEGIN:VEVENT","UID:"+e.kind+"-"+e.id+"@gd-gemeos","DTSTAMP:"+stamp(new Date()));
    if (e.timeConfirmed === false) {
      lines.push("DTSTART;VALUE=DATE:"+key(start).replace(/-/g,""),"DTEND;VALUE=DATE:"+key(addDays(start,1)).replace(/-/g,""));
    } else {
      lines.push("DTSTART:"+stamp(start));
      const end = e.end ? new Date(e.end) : null;
      if (end && end > start) lines.push("DTEND:"+stamp(end));
    }
    lines.push("SUMMARY:"+escape(e.title));
    if (e.venue) lines.push("LOCATION:"+escape(e.venue));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")+"\r\n"], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = "gd-gemeos-agenda.ics"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TeamCalendar({ events, teamName, onOpen, canOpen }: {
  events: CalendarEvent[]; teamName: string; onOpen: (event: CalendarEvent) => void; canOpen: (event: CalendarEvent) => boolean;
}) {
  const [date, setDate] = useState(() => midnight(new Date()));
  const [view, setView] = useState<View>(() => window.matchMedia("(max-width: 720px)").matches ? "list" : "week");
  const [training, setTraining] = useState(true);
  const [matches, setMatches] = useState(true);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const first = view === "month" ? monday(startOfMonth(date)) : view === "day" ? date : monday(date);
  const days = Array.from({length: view === "month" ? 42 : view === "day" ? 1 : 7}, (_, i) => addDays(first,i));
  const filtered = useMemo(() => events.filter(e => (e.kind === "training" ? training : matches) && Number.isFinite(new Date(e.start).getTime()))
    .sort((a,b) => new Date(a.start).getTime() - new Date(b.start).getTime() || a.title.localeCompare(b.title, "pt-PT")), [events,training,matches]);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of filtered) {
    const k = key(new Date(e.start)); byDay.set(k,[...(byDay.get(k) ?? []),e]);
  }
  function move(n: number) {
    if (view === "month") setDate(new Date(date.getFullYear(),date.getMonth()+n,1));
    else setDate(addDays(date, n*(view === "day" ? 1 : 7)));
  }
  const last = days[days.length-1];
  const visibleEvents = filtered.filter(e => days.some(d => key(d) === key(new Date(e.start))));
  const nextEvent = filtered.find(e => key(new Date(e.start)) > key(last));
  const heading = view === "month" ? format(date,{month:"long",year:"numeric"}) :
    view === "day" ? format(date,{weekday:"long",day:"numeric",month:"long",year:"numeric"}) :
    format(first,{day:"numeric",month:"short"}) + " – " + format(last,{day:"numeric",month:"short",year:"numeric"});
  const timed = filtered.filter(e => e.timeConfirmed !== false && days.some(d => key(d) === key(new Date(e.start))));
  const minHour = timed.length ? Math.max(0, Math.min(...timed.map(e => new Date(e.start).getHours())) - 1) : 8;
  const maxHour = Math.min(24, Math.max(minHour + 4, ...timed.map(e => Math.ceil(eventEndMinute(e)/60) + 1)));
  const hours = Array.from({length: Math.max(1,maxHour-minHour)},(_,i)=>minHour+i);
  function printCalendar() {
    setPrintOpen(true);
    const reset = () => setPrintOpen(false);
    window.addEventListener("afterprint", reset, { once: true });
    window.setTimeout(() => {
      try { window.print(); } finally { window.setTimeout(reset, 120000); }
    }, 100);
  }
  function card(e: CalendarEvent, style?: React.CSSProperties) {
    return <button key={e.kind+e.id} type="button" className={"tc-event tc-"+e.kind} style={style} onClick={() => setSelected(e)}>
      <b>{timeText(e)}</b><span>{e.title}</span>{e.venue && <small>{e.venue}</small>}
    </button>;
  }
  return <section className="panel team-calendar" aria-label="Calendário da equipa">
    <div className="tc-heading"><div><p className="eyebrow">{teamName}</p><h2>Calendário</h2></div>
      <div className="tc-actions"><button className="button button-secondary button-small" onClick={printCalendar}>Imprimir</button>
      <button className="button button-secondary button-small" onClick={() => exportCalendar(filtered,teamName)}>Exportar iCalendar</button></div></div>
    <div className="tc-filters"><span>Mostrar</span>
      <label><input type="checkbox" checked={training} onChange={e => setTraining(e.target.checked)} /> Treinos</label>
      <label><input type="checkbox" checked={matches} onChange={e => setMatches(e.target.checked)} /> Jogos</label>
    </div>
    <div className="tc-toolbar">
      <div className="tc-actions"><button onClick={() => setDate(midnight(new Date()))}>Hoje</button><button aria-label="Período anterior" onClick={() => move(-1)}>‹</button><button aria-label="Período seguinte" onClick={() => move(1)}>›</button></div>
      <h3 aria-live="polite">{heading}</h3>
      <div className="tc-actions">{([["month","Mês"],["week","Semana"],["day","Dia"],["list","Lista"]] as const).map(([v,label]) =>
        <button key={v} aria-pressed={view===v} onClick={() => setView(v)}>{label}</button>)}</div>
    </div>
    {view !== "list" && !visibleEvents.length && <div className="tc-empty"><p className="muted">Sem eventos neste período.</p>
      {nextEvent && <button className="button button-secondary button-small" onClick={() => setDate(midnight(new Date(nextEvent.start)))}>Ir para o próximo evento</button>}</div>}
    {view === "list" ? <div className="tc-list">{days.flatMap(d => (byDay.get(key(d)) ?? []).map(e => <div className="tc-list-entry" key={e.kind+e.id}><strong>{format(d,{weekday:"short",day:"numeric",month:"short"})}</strong>{card(e)}</div>))}
      {!visibleEvents.length && <div className="tc-empty"><p className="muted">Sem eventos neste período.</p>
        {nextEvent && <button className="button button-secondary button-small" onClick={() => setDate(midnight(new Date(nextEvent.start)))}>Ir para o próximo evento</button>}</div>}</div> :
      view === "month" ? <div className="tc-month">{shortDays.map(d => <b className="tc-day-label" key={d}>{d}</b>)}
        {days.map(d => <div className={"tc-month-day"+(d.getMonth()!==date.getMonth()?" outside":"")} key={key(d)}>
          <button className="tc-date-button" onClick={() => {setDate(d);setView("day");}}>{d.getDate()}</button>
          {(byDay.get(key(d)) ?? []).map(e => card(e))}
        </div>)}</div> :
      <div className="tc-scroll"><div className="tc-grid" style={{ "--tc-days": days.length, "--tc-hours": hours.length } as React.CSSProperties}>
        <div className="tc-grid-head"></div>{days.map((d,i) => <div className="tc-grid-head" key={key(d)}>{view === "day" ? dayNames[(d.getDay()+6)%7] : shortDays[i]} {format(d,{day:"2-digit",month:"2-digit"})}</div>)}
        <div className="tc-all-label">Sem hora</div>{days.map(d => <div className="tc-all-day" key={key(d)}>{(byDay.get(key(d)) ?? []).filter(e => e.timeConfirmed===false).map(e => card(e))}</div>)}
        <div className="tc-hours">{hours.map(h => <span key={h}>{String(h).padStart(2,"0")}:00</span>)}</div>
        {days.map(d => {
          const entries = (byDay.get(key(d)) ?? []).filter(e => e.timeConfirmed!==false);
          const slots: number[] = [];
          const layout = entries.map(e => {
            const start = minutes(new Date(e.start));
            const end = Math.min(1440, Math.max(start+30, eventEndMinute(e)));
            let col = slots.findIndex(t => t <= start);
            if (col < 0) col = slots.length;
            slots[col] = end;
            return {e,start,end,col};
          });
          return <div className="tc-day-column" key={key(d)}>{layout.map(({e,start,end,col}) => card(e,{
            top: ((start-minHour*60)/60)*54+"px", height: Math.max(28,(end-start)/60*54-2)+"px",
            left: "calc("+col*100/Math.max(1,slots.length)+"% + 2px)", width: "calc("+100/Math.max(1,slots.length)+"% - 4px)"
          }))}</div>;
        })}
      </div></div>}
    {printOpen && createPortal(<div className="calendar-print-root" aria-hidden="true">
      <header><img src="/gd-gemeos-logo.png" alt="" /><div><small>Grupo Desportivo de Gémeos</small><h1>Calendário</h1><p>{teamName}</p></div></header>
      <h2>{heading}</h2>
      {visibleEvents.length ? days.map(d => {
        const entries = byDay.get(key(d)) ?? [];
        return entries.length > 0 && <section key={key(d)}><h3>{format(d, { weekday: "long", day: "numeric", month: "long" })}</h3>
          <table><thead><tr><th>Hora</th><th>Atividade</th><th>Local</th></tr></thead><tbody>
            {entries.map(e => <tr key={e.kind+e.id}><td>{timeText(e)}</td><td>{e.kind === "training" ? "Treino" : "Jogo"} · {e.title}</td><td>{e.venue || "Por definir"}</td></tr>)}
          </tbody></table></section>;
      }) : <p>Sem eventos neste período.</p>}
    </div>, document.body)}
    {selected && <ActionDialog label={selected.title} onClose={() => setSelected(null)}><div className="tc-detail">
      <p className="eyebrow">{selected.kind === "training" ? "Treino" : "Jogo"}</p><h2>{selected.title}</h2>
      <p>{format(new Date(selected.start),{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</p>
      <p>{timeText(selected)}</p><p>{selected.venue || "Local por definir"}</p>
      {selected.detail && <p>{selected.detail}</p>}
      {canOpen(selected) && <button className="button button-primary" onClick={() => {onOpen(selected);setSelected(null);}}>Abrir ficha</button>}
    </div></ActionDialog>}
  </section>;
}
