import React from "react";
import { createRoot } from "react-dom/client";
import TeamCalendar from "../src/TeamCalendar";
import DirectionDashboard from "../src/DirectionDashboard";
import CoachDashboard from "../src/CoachDashboard";
import "../src/styles.css";

// Isolated fixtures for responsive checks. No connection to the club database.
const rows: Record<string, unknown[]> = {
  registrations: [{ id: "r1", athlete_id: "a1", team_season_id: "t1", registration_expires_on: null, medical_exam_expires_on: null }],
  matches: [{ id: "m1", team_season_id: "t1", opponent: "Equipa de teste", kickoff_at: new Date().toISOString(), status: "scheduled", kickoff_time_confirmed: true }],
  club_documents: [{ id: "d1", title: "Documento de teste", expires_on: "2020-01-01" }],
  club_certification_criteria: [], training_sessions: [], membership_dues: [], member_payments: [], club_expenses: [], club_revenues: [],
};
const client = {
  from(table: string) {
    const q: any = {};
    for (const method of ["select","eq","in","gte","lt","neq","not","order","range"]) q[method] = () => q;
    q.then = (resolve: (v: unknown) => void) => resolve({ data: rows[table] ?? [], error: null });
    q.limit = () => q;
    return q;
  },
  rpc: async () => ({ data: { members: [] }, error: null }),
};
const teams = [{ id: "t1", teams: { name: "Sénior" }, seasons: { name: "2026/2027" } }];
const page = new URLSearchParams(location.search).get("page");
const now = new Date();
const events = [
  { id: "t1", kind: "training" as const, title: "Treino de teste", start: now.toISOString(), venue: "Campo 1" },
  { id: "m1", kind: "match" as const, title: "Jogo de teste", start: now.toISOString(), timeConfirmed: false },
];
createRoot(document.getElementById("root")!).render(
  <main className="page-content">{page === "calendar" ?
    <TeamCalendar events={events} teamName="Sénior" onOpen={() => {}} canOpen={() => true} /> :
    page === "coach" ? <CoachDashboard client={client as any} name="Treinador Teste" teams={teams} areas={["roster","training","matches","evolution"]} onNavigate={() => {}} /> :
    <DirectionDashboard client={client as any} clubId="test" teams={teams} onNavigate={() => {}} />}
  </main>
);
