import { useState } from "react";
import { fixturesFor, weeklySchedule, type Fixture } from "./domain/club-calendar";
import SelectMenu from "./SelectMenu";

type Team = { id: string; teams: { name: string; category?: string } | null; seasons: { name: string } | null };
export default function ClubCalendarReference({ team, global, onPrepareMatch, onPrepareTraining }: { team: Team; global: boolean; onPrepareMatch?: (fixture: Fixture) => void; onPrepareTraining?: (startsAt: string) => void }) {
  const [view, setView] = useState<"fixtures" | "training">("fixtures");
  const [filter, setFilter] = useState<"all" | "upcoming">("all");
  const fixtures = fixturesFor(team.teams?.name ?? "", team.teams?.category, team.seasons?.name);
  const isReferenceSeason = team.seasons?.name.replace(/\s/g, "") === "2026/2027";
  const today = new Date();
  const todayKey = [today.getFullYear(), String(today.getMonth()+1).padStart(2,"0"), String(today.getDate()).padStart(2,"0")].join("-");
  const visible = fixtures.filter(f => filter === "all" || f.date >= todayKey);
  function prepareTraining(weekday: number, time: string) {
    const date = new Date();
    const offset = (weekday + 1 - date.getDay() + 7) % 7;
    date.setDate(date.getDate() + offset);
    const [hours, minutes] = time.split(":").map(Number);
    date.setHours(hours, minutes, 0, 0);
    if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 7);
    onPrepareTraining?.(date.toISOString());
  }
  return <section className="panel calendar-reference">
    <div className="panel-heading"><div><p className="eyebrow">Cartazes do clube · 2026/2027</p><h2>Calendário de referência</h2></div></div>
    <div className="segmented-control">
      <button className={view === "fixtures" ? "selected" : ""} onClick={() => setView("fixtures")}>Jogos</button>
      <button className={view === "training" ? "selected" : ""} onClick={() => setView("training")}>Horário semanal</button>
    </div>
    {view === "fixtures" ? <>
      {fixtures.length ? <>
        <div className="calendar-filter"><span>Mostrar</span><SelectMenu label="Mostrar jogos" value={filter} onChange={value => setFilter(value as "all" | "upcoming")}
          options={[{ value: "all", label: "Toda a época" }, { value: "upcoming", label: "A partir de hoje" }]} /></div>
        <p className="privacy-hint">Datas e casa/fora conforme o cartaz. Horários e locais por confirmar. Estes dados são de referência e não criam convocatórias.</p>
        <div className="calendar-reference-list">{visible.map(f => <div key={f.date} className="direction-row">
          <span><b>{f.opponent}</b><small>{new Date(f.date + "T12:00:00").toLocaleDateString("pt-PT")} · {f.home ? "Casa" : "Fora"}</small></span>
          {onPrepareMatch && <button className="button button-secondary button-small" onClick={() => onPrepareMatch(f)}>Preparar jogo</button>}
        </div>)}</div>
        {!visible.length && <p className="muted">Sem jogos neste período.</p>}
      </> : <p className="muted">Não há calendário de jogos neste cartaz para a equipa selecionada.</p>}
    </> : !isReferenceSeason ? <p className="muted">Sem horário de referência para esta época.</p> : <>
      <p className="privacy-hint">Horários semanais do cartaz. Confirma eventuais alterações antes de cada treino.</p>
      <div className="calendar-table-wrap"><table className="ops-table"><thead><tr><th>Escalão</th>{["Segunda","Terça","Quarta","Quinta","Sexta"].map(d => <th key={d}>{d}</th>)}</tr></thead>
      <tbody>{weeklySchedule.filter(row => global || (team.teams?.name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(row.name.toLowerCase().replace(/[^a-z0-9]/g, ""))).map(row => <tr key={row.name}><th>{row.name}</th>{row.days.map((d,i) => <td key={i}>{d}{d !== "—" && onPrepareTraining && <button className="text-button" onClick={() => prepareTraining(i, d.split("–")[0])}>Preparar</button>}</td>)}</tr>)}</tbody></table></div>
      {!global && !weeklySchedule.some(row => (team.teams?.name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(row.name.toLowerCase().replace(/[^a-z0-9]/g, ""))) && <p className="muted">Sem horário no cartaz para esta equipa.</p>}
    </>}
    {!global && view === "training" && <p className="privacy-hint">Horário geral do cartaz do clube.</p>}
  </section>;
}
