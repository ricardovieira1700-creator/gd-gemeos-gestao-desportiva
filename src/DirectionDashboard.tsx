import { useEffect, useMemo, useState } from "react";
import DashboardIcon from "./DashboardIcon";
import DashboardStandings from "./DashboardStandings";
import ClubPhotoGallery from "./ClubPhotoGallery";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deadlineAlerts, lisbonDay } from "./domain/deadline-alerts.js";
import { clubAgendaWindow, inClubAgendaWindow } from "./domain/club-dashboard-dates.js";

type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type Destination = "plantel" | "agenda" | "clube" | "deadlines" | "staff";
type Registration = { id: string; athlete_id: string; team_season_id: string; registration_expires_on: string | null; medical_exam_expires_on: string | null };
type Event = { id: string; team_season_id: string; date: string; title: string; status?: string };
type Due = { id: string; amount: number; due_date: string };
type Payment = { membership_due_id: string; amount: number };
type Expense = { amount: number; paid_at: string | null };

async function collect<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const result: T[] = [];
  for (let from = 0; ; from += 500) {
    const response = await page(from, from + 499);
    if (response.error) throw new Error("Falha ao carregar dados.");
    const rows = (response.data ?? []) as T[];
    result.push(...rows);
    if (rows.length < 500) return result;
  }
}

const money = (value: number) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(value);
const dateLabel = (value: string) => new Date(value.length === 10 ? value + "T12:00:00Z" : value).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "short" });

export default function DirectionDashboard({ client, clubId, teams, onNavigate }: {
  client: SupabaseClient<any>;
  clubId: string;
  teams: Team[];
  onNavigate: (destination: Destination, teamId?: string) => void;
}) {
  const [data, setData] = useState<{ registrations: Registration[]; events: Event[]; dues: Due[]; payments: Payment[]; expenses: Expense[]; revenues: { amount: number; received_on: string | null }[] } | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [deadlines, setDeadlines] = useState<{ documents: { id: string; title: string; expires_on: string | null }[]; criteria: { id: string; title: string; due_on: string | null; status: string }[] }>({ documents: [], criteria: [] });
  const [todayKey, setTodayKey] = useState(() => lisbonDay());
  useEffect(() => {
    const timer = window.setInterval(() => setTodayKey(lisbonDay()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const teamKey = teams.map((team) => team.id).sort().join(",");
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true); setError(""); setData(null);
      const ids = teamKey ? teamKey.split(",") : [];
      const window = clubAgendaWindow(todayKey);
      const results = await Promise.allSettled([
        ids.length ? collect<Registration>((a,b) => client.from("registrations").select("id,athlete_id,team_season_id,registration_expires_on,medical_exam_expires_on").in("team_season_id", ids).eq("active", true).order("id").range(a,b)) : Promise.resolve([]),
        ids.length ? collect<{ id: string; team_season_id: string; starts_at: string; title: string }>((a,b) => client.from("training_sessions").select("id,team_season_id,starts_at,title").in("team_season_id", ids).gte("starts_at", window.start).lt("starts_at", window.end).order("id").range(a,b)) : Promise.resolve([]),
        ids.length ? collect<{ id: string; team_season_id: string; kickoff_at: string; opponent: string; status: string }>((a,b) => client.from("matches").select("id,team_season_id,kickoff_at,opponent,status").in("team_season_id", ids).gte("kickoff_at", window.start).lt("kickoff_at", window.end).order("id").range(a,b)) : Promise.resolve([]),
        collect<Due>((a,b) => client.from("membership_dues").select("id,amount,due_date").eq("club_id", clubId).order("id").range(a,b)),
        collect<Payment>((a,b) => client.from("member_payments").select("membership_due_id,amount").eq("club_id", clubId).order("id").range(a,b)),
        collect<Expense>((a,b) => client.from("club_expenses").select("amount,paid_at").eq("club_id", clubId).order("id").range(a,b)),
        collect<{ amount: number; received_on: string | null }>((a,b) => client.from("club_revenues").select("amount,received_on").eq("club_id", clubId).order("id").range(a,b)),
        collect<{ id: string; title: string; expires_on: string | null }>((a,b) => client.from("club_documents").select("id,title,expires_on").eq("club_id", clubId).not("expires_on","is",null).order("id").range(a,b)),
        collect<{ id: string; title: string; due_on: string | null; status: string }>((a,b) => client.from("club_certification_criteria").select("id,title,due_on,status").eq("club_id", clubId).not("due_on","is",null).order("id").range(a,b)),
      ]);
      if (!active) return;
      if (results.some((r) => r.status === "rejected")) setError("Alguns dados não foram carregados. Tenta atualizar o painel.");
      const value = <T,>(index: number): T[] => {
        const r = results[index]; return r.status === "fulfilled" ? r.value as T[] : [];
      };
      const trainings = value<{ id: string; team_season_id: string; starts_at: string; title: string }>(1);
      const matches = value<{ id: string; team_season_id: string; kickoff_at: string; opponent: string; status: string }>(2);
      setDeadlines({ documents: value(7), criteria: value(8) });
      setData({ registrations: value<Registration>(0), dues: value<Due>(3), payments: value<Payment>(4), expenses: value<Expense>(5), revenues: value<{ amount: number; received_on: string | null }>(6),
        events: [...trainings.filter(t => inClubAgendaWindow(t.starts_at, window)).map(t => ({ ...t, date: t.starts_at })), ...matches.filter(m => m.status !== "finished" && inClubAgendaWindow(m.kickoff_at, window)).map(m => ({ ...m, date: m.kickoff_at, title: "Jogo vs. " + m.opponent }))].sort((a,b) => a.date.localeCompare(b.date)) });
      setLoading(false);
    }
    void load().catch(() => { if (active) { setError("Não foi possível carregar o painel."); setLoading(false); } });
    return () => { active = false; };
  }, [client, clubId, teamKey, revision, todayKey]);

  const summary = useMemo(() => {
    if (!data) return null;
    const paid = new Map<string, number>();
    for (const p of data.payments) paid.set(p.membership_due_id, (paid.get(p.membership_due_id) ?? 0) + Number(p.amount));
    const today = todayKey;
    const limit = new Date(today + "T12:00:00Z"); limit.setUTCDate(limit.getUTCDate() + 30);
    const soon = limit.toISOString().slice(0, 10);
    const overdue = data.dues.filter(d => d.due_date < today && Number(d.amount) - (paid.get(d.id) ?? 0) > .005);
    const expiring = data.registrations.filter(r => [r.registration_expires_on, r.medical_exam_expires_on].some(d => d && d <= soon));
    return {
      athletes: new Set(data.registrations.map(r => r.athlete_id)).size,
      received: data.payments.reduce((s,p) => s + Number(p.amount), 0) + data.revenues.filter(r => r.received_on).reduce((s,r) => s + Number(r.amount), 0),
      spent: data.expenses.filter(e => e.paid_at).reduce((s,e) => s + Number(e.amount), 0),
      overdue, overdueAmount: overdue.reduce((s,d) => s + Math.max(0, Number(d.amount) - (paid.get(d.id) ?? 0)), 0),
      expiring,
    };
  }, [data, todayKey]);
  const teamName = (id: string) => teams.find(t => t.id === id)?.teams?.name ?? "Equipa";
  const season = [...new Set(teams.map(t => t.seasons?.name).filter(Boolean))].join(" · ");
  const deadlineRows = useMemo(() => deadlineAlerts(deadlines.documents, deadlines.criteria, todayKey), [deadlines, todayKey]);
  return <div className="page-stack direction-dashboard">
    <section className="welcome-row">
      <img className="dashboard-field" src="/gd-clube-campo.jpg" alt="" aria-hidden="true" />
      <img className="dashboard-crest" src="/gd-gemeos-logo.png" alt="" aria-hidden="true" />
      <div><p className="eyebrow">Direção · {season || "Clube"}</p><h1>Visão do clube</h1><p className="muted">O estado desportivo, financeiro e administrativo num só lugar.</p></div>
      <button className="button button-secondary dashboard-refresh" disabled={loading} onClick={() => setRevision(v => v + 1)}><DashboardIcon name="refresh" /> Atualizar</button>
    </section>
    <DashboardStandings client={client} teams={teams} revision={revision} />
    {error && <div className="form-error" role="alert">{error} Os indicadores podem estar incompletos.</div>}
    {loading ? <div className="center-inline"><span className="loader" />A carregar o painel…</div> : summary && data && <>
      <section className="stats-grid direction-stats">
        <article className="stat-card"><div className="stat-card-top">Equipas<span className="dashboard-icon"><DashboardIcon name="teams" /></span></div><strong>{teams.length}</strong><small>Equipas e épocas disponíveis</small></article>
        <article className="stat-card"><div className="stat-card-top">Atletas<span className="dashboard-icon"><DashboardIcon name="athletes" /></span></div><strong>{error ? "—" : summary.athletes}</strong><small>Atletas únicos com inscrição ativa</small></article>
        <article className="stat-card"><div className="stat-card-top">Por receber em atraso<span className="dashboard-icon"><DashboardIcon name="finance" /></span></div><strong>{error ? "—" : money(summary.overdueAmount)}</strong><small>{error ? "Dados incompletos" : summary.overdue.length + " quotas em atraso"}</small></article>
      </section>
      <div className="home-columns">
        <section className="panel next-event-panel dashboard-agenda"><div className="panel-heading"><div><p className="eyebrow">Próximos 7 dias</p><h2>Agenda do clube</h2></div></div>
          {data.events.length ? <div className="upcoming-list">{data.events.map(e => <button className="direction-row" key={e.id} onClick={() => onNavigate("agenda", e.team_season_id)}><span><b>{e.title}</b><small>{teamName(e.team_season_id)} · {dateLabel(e.date)}</small></span><span>→</span></button>)}</div> : <p className="muted">Sem eventos disponíveis neste período.</p>}
        </section>
        <section className="panel dashboard-alerts"><div className="panel-heading"><div><p className="eyebrow">Atenção</p><h2>Alertas</h2></div></div>
          <div className="upcoming-list">
            {deadlineRows.slice(0, 5).map(a => <button key={a.key} className="direction-row" onClick={() => onNavigate("deadlines")}><span><b>{a.title}</b><small>{a.area} · {a.days < 0 ? "Prazo vencido" : a.days === 0 ? "Vence hoje" : "Vence em " + a.days + " dias"} · {dateLabel(a.date)}</small></span><span>→</span></button>)}
            <button className="direction-row" onClick={() => onNavigate("clube")}><span><b>{error ? "—" : summary.overdue.length} quotas em atraso</b><small>Consultar gestão financeira</small></span><span>→</span></button>
            <div className="direction-row"><span><b>{error ? "—" : summary.expiring.length} inscrições com prazo a verificar</b><small>Exames ou inscrições vencidos ou a vencer em 30 dias</small></span></div>
          </div>
        </section>
      </div>
      <section className="panel dashboard-finance"><div className="panel-heading"><div><p className="eyebrow">Financeiro · todos os registos</p><h2>Resumo financeiro</h2></div><button className="text-button" onClick={() => onNavigate("clube")}>Abrir clube →</button></div>
        <div className="direction-finance"><div><small>Recebido</small><strong>{error ? "—" : money(summary.received)}</strong></div><div><small>Despesas pagas</small><strong>{error ? "—" : money(summary.spent)}</strong></div></div>
      </section>
      <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Por equipa</p><h2>Equipas do clube</h2></div></div>
        {teams.map(t => <button key={t.id} className="direction-row" onClick={() => onNavigate("plantel", t.id)}><span><b>{teamName(t.id)}</b><small>{t.seasons?.name ?? "Época"} · {error ? "Dados incompletos" : data.registrations.filter(r => r.team_season_id === t.id).length + " inscrições ativas"}</small></span><span>→</span></button>)}
      </section>
    </>}
    <ClubPhotoGallery />
  </div>;
}
