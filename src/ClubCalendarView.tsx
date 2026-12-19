import { useState } from "react";
import ClubCalendarReference from "./ClubCalendarReference";
import type { Fixture } from "./domain/club-calendar";

type Team = { id: string; teams: { name: string; category?: string } | null; seasons: { name: string } | null };
export default function ClubCalendarView({ teams, onPrepareMatch }: { teams: Team[]; onPrepareMatch: (teamId: string, fixture: Fixture) => void }) {
  const [selected, setSelected] = useState("");
  const team = teams.find(t => t.id === selected) ?? teams[0];
  return <div className="page-stack">
    <div><p className="eyebrow">Direção · Época 2026/2027</p><h1>Calendário do clube</h1></div>
    {team && <>
      <label className="calendar-team-select">Equipa e época
        <select value={team.id} onChange={e => setSelected(e.target.value)}>
          {teams.map(t => <option key={t.id} value={t.id}>{t.teams?.name ?? "Equipa"} · {t.seasons?.name ?? "Época"}</option>)}
        </select>
      </label>
      <ClubCalendarReference key={team.id} team={team} global onPrepareMatch={fixture => onPrepareMatch(team.id, fixture)} />
    </>}
  </div>;
}
