import { useState } from "react";
import { fixturesFor, weeklySchedule, type Fixture } from "./domain/club-calendar";
import { lisbonDay } from "./domain/upcoming-matches";
import { nextLisbonTraining, scheduleMatchesTeam } from "./domain/calendar-schedule.js";

type Team = { id: string; teams: { name: string; category?: string } | null; seasons: { name: string } | null };
export default function ClubCalendarReference({ team, global, onPrepareMatch, onPrepareTraining }: { team: Team; global: boolean; onPrepareMatch?: (fixture: Fixture) => void; onPrepareTraining?: (startsAt: string) => void }) {
  const [view, setView] = useState<"fixtures" | "training">("fixtures");
  const fixtures = fixturesFor(team.teams?.name ?? "", team.teams?.category, team.seasons?.name);
  const isReferenceSeason = team.seasons?.name.replace(/\s/g, "") === "2026/2027";
  const today = new Date();
  const todayKey = lisbonDay(today);
  const visible = fixtures.filter(f => f.date >= todayKey);
  const selectedSchedule = weeklySchedule.filter(row => scheduleMatchesTeam(row.name, team.teams?.name ?? ""));
  const shownSchedule = global ? weeklySchedule : selectedSchedule;
  function prepareTraining(weekday: number, time: string) {
    const start = nextLisbonTraining(weekday, time);
    if (start) onPrepareTraining?.(start);
  }
  return <section className="panel calendar-reference">
    <div className="panel-heading"><div><p className="eyebrow">Cartazes do clube · 2026/2027</p><h2>Calendário de referência</h2></div></div>
    <div className="segmented-control">
      <button className={view === "fixtures" ? "selected" : ""} onClick={() => setView("fixtures")}>Jogos</button>
      <button className={view === "training" ? "selected" : ""} onClick={() => setView("training")}>Horário semanal</button>
    </div>
    {view === "fixtures" ? <>
      {fixtures.length ? <>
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
      <tbody>{shownSchedule.map(row => <tr key={row.name}><th>{row.name}</th>{row.days.map((d,i) => <td key={i}>{d}{d !== "—" && onPrepareTraining && scheduleMatchesTeam(row.name, team.teams?.name ?? "") && <button className="text-button" onClick={() => prepareTraining(i, d.split("–")[0])}>Preparar para {team.teams?.name}</button>}</td>)}</tr>)}</tbody></table></div>
      {!shownSchedule.length && <p className="muted">Sem horário no cartaz para esta equipa.</p>}
      {global && !selectedSchedule.length && <p className="privacy-hint">Seleciona uma equipa com horário no cartaz para preparar um treino.</p>}
    </>}
  </section>;
}
