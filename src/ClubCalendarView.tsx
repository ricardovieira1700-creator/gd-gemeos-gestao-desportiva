import { useState } from "react";
import ClubCalendarReference from "./ClubCalendarReference";
import type { Fixture } from "./domain/club-calendar";
import SelectMenu from "./SelectMenu";

type Team = { id: string; teams: { name: string; category?: string } | null; seasons: { name: string } | null };
export default function ClubCalendarView({ teams, onPrepareMatch, onPrepareTraining }: { teams: Team[]; onPrepareMatch: (teamId: string, fixture: Fixture) => void; onPrepareTraining?: (teamId: string, startsAt: string) => void }) {
  const [selected, setSelected] = useState("");
  const team = teams.find(t => t.id === selected) ?? teams[0];
  return <div className="page-stack">
    <div><p className="eyebrow">Direção</p><h2>Referências do clube</h2><p className="muted">Consulta os cartazes e prepara jogos a partir das datas previstas.</p></div>
    {team && <>
      <div className="calendar-team-select"><span>Equipa e época</span>
        <SelectMenu label="Equipa e época" value={team.id} onChange={setSelected}
          options={teams.map(t => ({ value: t.id, label: `${t.teams?.name ?? "Equipa"} · ${t.seasons?.name ?? "Época"}` }))} />
      </div>
      <ClubCalendarReference key={team.id} team={team} global onPrepareMatch={fixture => onPrepareMatch(team.id, fixture)} onPrepareTraining={onPrepareTraining ? startsAt => onPrepareTraining(team.id, startsAt) : undefined} />
    </>}
  </div>;
}
