import FormDisclosure from "./FormDisclosure";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvolutionTeamSeason } from "./EvolutionView";
import ClubOperationsView from "./ClubOperationsView";
import WhatsAppAutomationView from "./WhatsAppAutomationView";
import WhatsAppLocalView from "./WhatsAppLocalView";
import ProductionCheckView from "./ProductionCheckView";

type MemberType = "associate" | "athlete" | "guardian" | "coach" | "other";
type Member = { id: string; member_number: number; full_name: string; member_type: MemberType; email: string | null; phone: string | null; team_season_id: string | null; athlete_id: string | null; active: boolean; date_of_birth: string | null; membership_renewal_date: string | null; whatsapp_opt_in_at: string | null; whatsapp_opt_out_at: string | null; whatsapp_opt_in_source: string | null; whatsapp_opt_in_purpose: string | null };
type ClubAthlete = { id: string; full_name: string; date_of_birth: string | null };
type YouthRegistration = { athlete_id: string; team_season_id: string; athlete: { full_name: string } | null };
type YouthTarget = { athleteId: string; fullName: string; teamSeasonId: string; member: Member | undefined };
type Due = { id: string; member_id: string; season_id: string | null; description: string; amount: number; due_date: string; payment_url: string | null };
type Payment = { id: string; membership_due_id: string; amount: number; paid_at: string; method: string; reference: string | null };
type Communication = { id: string; title: string; body: string; audience_member_type: MemberType | null; audience_filter: string; active_only: boolean; created_at: string };

function hasCurrentWhatsAppConsent(member: Pick<Member, "whatsapp_opt_in_at" | "whatsapp_opt_out_at" | "whatsapp_opt_in_source" | "whatsapp_opt_in_purpose">) {
  return Boolean(member.whatsapp_opt_in_at)
    && Boolean(member.whatsapp_opt_in_source)
    && member.whatsapp_opt_in_source !== "legacy_unverified"
    && Boolean(member.whatsapp_opt_in_purpose)
    && (!member.whatsapp_opt_out_at
      || Date.parse(member.whatsapp_opt_in_at!) > Date.parse(member.whatsapp_opt_out_at));
}

const memberTypes: { value: MemberType; label: string }[] = [
  { value: "associate", label: "Sócio" }, { value: "athlete", label: "Atleta" },
  { value: "guardian", label: "Encarregado de educação" }, { value: "coach", label: "Treinador" }, { value: "other", label: "Outro" },
];
const paymentMethods = [
  { value: "cash", label: "Dinheiro" }, { value: "transfer", label: "Transferência" },
  { value: "mbway", label: "MB WAY" }, { value: "other", label: "Outro" },
];

export default function ClubManagementView({ client, clubId, profileId, teamSeasons, onTeamSeasonCreated, onTeamSeasonDeleted, accessMode = "admin", openDeadlines = false, onDeadlinesOpened }: {
  client: SupabaseClient<any>; clubId: string; profileId: string; teamSeasons: EvolutionTeamSeason[];
  onTeamSeasonCreated: (teamSeason: EvolutionTeamSeason) => void;
  onTeamSeasonDeleted?: (teamId: string) => void;
  accessMode?: "admin" | "secretary";
  openDeadlines?: boolean;
  onDeadlinesOpened?: () => void;
}) {
  const [section, setSection] = useState<"equipas" | "socios" | "quotas" | "formacao" | "pagamentos" | "comunicacao" | "whatsapp" | "operacoes" | "verificacao">(openDeadlines && accessMode === "admin" ? "operacoes" : accessMode === "secretary" ? "socios" : "equipas");
  const [whatsappMode, setWhatsappMode] = useState<"business" | "web">("business");
  const [showDeadlines, setShowDeadlines] = useState(openDeadlines);
  useEffect(() => {
    if (openDeadlines && accessMode === "admin") {
      setSection("operacoes"); setShowDeadlines(true); onDeadlinesOpened?.();
    }
  }, [openDeadlines, accessMode, onDeadlinesOpened]);
  const [members, setMembers] = useState<Member[]>([]);
  const [athletes, setAthletes] = useState<ClubAthlete[]>([]);
  const [dues, setDues] = useState<Due[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [communications, setCommunications] = useState<Communication[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);

  const [teamName, setTeamName] = useState("");
  const [teamCategory, setTeamCategory] = useState("");
  const [teamSeasonId, setTeamSeasonId] = useState("");

  const [memberName, setMemberName] = useState("");
  const [memberNumber, setMemberNumber] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [memberDateOfBirth, setMemberDateOfBirth] = useState("");
  const [memberRenewalDate, setMemberRenewalDate] = useState("");
  const [memberWhatsappOptIn, setMemberWhatsappOptIn] = useState(false);
  const [memberWhatsappSource, setMemberWhatsappSource] = useState("");
  const [memberWhatsappPurpose, setMemberWhatsappPurpose] = useState("Informações e avisos do Grupo Desportivo de Gémeos");
  const [dueMember, setDueMember] = useState("");
  const [dueSeason, setDueSeason] = useState("");
  const [dueDescription, setDueDescription] = useState("Quota");
  const [dueAmount, setDueAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [duePaymentUrl, setDuePaymentUrl] = useState("");
  const [youthFeeMonth, setYouthFeeMonth] = useState(localDate().slice(0, 7));
  const [youthSeasonId, setYouthSeasonId] = useState("");
  const [youthRegistrations, setYouthRegistrations] = useState<YouthRegistration[]>([]);
  const [youthRosterError, setYouthRosterError] = useState("");
  const [youthRosterLoading, setYouthRosterLoading] = useState(false);
  const [loadedYouthSeason, setLoadedYouthSeason] = useState("");

  const [paymentDue, setPaymentDue] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(localDate());
  const [paymentMethod, setPaymentMethod] = useState("transfer");
  const [paymentReference, setPaymentReference] = useState("");

  const [communicationTitle, setCommunicationTitle] = useState("");
  const [communicationBody, setCommunicationBody] = useState("");
  const [audienceType, setAudienceType] = useState<MemberType | "" | "arrears">("");
  const [activeOnly, setActiveOnly] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setMessage("");
      const [memberResult, dueResult, paymentResult, communicationResult, athleteResult] = await Promise.all([
        client.from("club_members").select("id, member_number, full_name, member_type, email, phone, team_season_id, athlete_id, active, date_of_birth, membership_renewal_date, whatsapp_opt_in_at, whatsapp_opt_out_at, whatsapp_opt_in_source, whatsapp_opt_in_purpose")
          .eq("club_id", clubId).order("full_name"),
        client.from("membership_dues").select("id, member_id, season_id, description, amount, due_date, payment_url")
          .eq("club_id", clubId).order("due_date", { ascending: false }),
        client.from("member_payments").select("id, membership_due_id, amount, paid_at, method, reference")
          .eq("club_id", clubId).order("paid_at", { ascending: false }),
        client.from("club_communications").select("id, title, body, audience_member_type, audience_filter, active_only, created_at")
          .eq("club_id", clubId).eq("status", "draft").order("created_at", { ascending: false }),
        client.from("athletes").select("id, full_name, date_of_birth").eq("club_id", clubId).order("full_name"),
      ]);
      if (!active) return;
      if (memberResult.error || dueResult.error || paymentResult.error || communicationResult.error || athleteResult.error) {
        setMessage("Não foi possível carregar todos os dados do clube. Os dados já apresentados foram mantidos. Atualiza antes de fazer alterações.");
      }
      if (!memberResult.error) setMembers((memberResult.data ?? []) as Member[]);
      if (!athleteResult.error) setAthletes((athleteResult.data ?? []) as ClubAthlete[]);
      if (!dueResult.error) setDues(((dueResult.data ?? []) as Due[]).map((due) => ({ ...due, amount: Number(due.amount) })));
      if (!paymentResult.error) setPayments(((paymentResult.data ?? []) as Payment[]).map((payment) => ({ ...payment, amount: Number(payment.amount) })));
      if (!communicationResult.error) setCommunications((communicationResult.data ?? []) as Communication[]);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [client, clubId, reloadCounter]);

  const paymentsByDue = useMemo(() => {
    const totals = new Map<string, number>();
    for (const payment of payments) totals.set(payment.membership_due_id, (totals.get(payment.membership_due_id) ?? 0) + payment.amount);
    return totals;
  }, [payments]);
  const seasonOptions = useMemo(() => {
    const seen = new Set<string>();
    return teamSeasons.flatMap((item) => {
      if (seen.has(item.season_id)) return [];
      seen.add(item.season_id);
      return [{ id: item.season_id, name: item.seasons?.name ?? "Época" }];
    }).sort((a, b) => b.name.localeCompare(a.name));
  }, [teamSeasons]);
  const selectedPaymentDue = dues.find((due) => due.id === paymentDue);
  const selectedPaymentBalance = selectedPaymentDue ? Math.max(0, selectedPaymentDue.amount - (paymentsByDue.get(selectedPaymentDue.id) ?? 0)) : 0;
  const paymentDueOptions = dues.filter((due) => due.amount - (paymentsByDue.get(due.id) ?? 0) > 0);
  const today = localDate();
  const selectedYouthSeason = youthSeasonId || seasonOptions[0]?.id || "";
  const youthTeamIds = useMemo(() => teamSeasons
    .filter((team) => team.season_id === selectedYouthSeason && isYouthTeam(team))
    .map((team) => team.id), [teamSeasons, selectedYouthSeason]);
  useEffect(() => {
    let active = true;
    setYouthRegistrations([]);
    setLoadedYouthSeason("");
    setYouthRosterError("");
    if (section !== "formacao" || !youthTeamIds.length) {
      setYouthRosterLoading(false);
      return () => { active = false; };
    }
    setYouthRosterLoading(true);
    async function loadYouthRoster() {
      const { data, error } = await client.from("registrations")
        .select("athlete_id, team_season_id, athlete:athletes(full_name)")
        .in("team_season_id", youthTeamIds).eq("active", true);
      if (!active) return;
      if (error) setYouthRosterError("Não foi possível carregar os plantéis da formação. Tenta novamente.");
      else {
        setYouthRegistrations((data ?? []) as unknown as YouthRegistration[]);
        setLoadedYouthSeason(selectedYouthSeason);
      }
      setYouthRosterLoading(false);
    }
    void loadYouthRoster();
    return () => { active = false; };
  }, [client, section, youthTeamIds, selectedYouthSeason, reloadCounter]);
  const youthMembers = useMemo(() => {
    const targets = new Map<string, YouthTarget>();
    for (const registration of youthRegistrations) {
      if (targets.has(registration.athlete_id)) continue;
      const member = members.find((item) => item.athlete_id === registration.athlete_id);
      targets.set(registration.athlete_id, {
        athleteId: registration.athlete_id,
        fullName: registration.athlete?.full_name ?? athletes.find((item) => item.id === registration.athlete_id)?.full_name ?? "Atleta",
        teamSeasonId: registration.team_season_id,
        member,
      });
    }
    return [...targets.values()].sort((a, b) => a.fullName.localeCompare(b.fullName, "pt-PT"));
  }, [youthRegistrations, members, athletes]);
  const youthMonthDescription = `Mensalidade · ${youthFeeMonth}`;
  const youthFeeRows = useMemo(() => youthMembers.map((target) => {
    const memberDues = dues.filter((due) => due.member_id === target.member?.id && due.description === youthMonthDescription && due.season_id === selectedYouthSeason);
    const amount = memberDues.reduce((sum, due) => sum + due.amount, 0);
    const paid = memberDues.reduce((sum, due) => sum + (paymentsByDue.get(due.id) ?? 0), 0);
    const balance = Math.max(0, amount - paid);
    const status = memberDues.length === 0 ? "Não emitida" : balance <= 0 ? "Paga" : memberDues.some((due) => due.due_date < today) ? "Em atraso" : paid > 0 ? "Parcial" : "Pendente";
    return { ...target, memberDues, amount, paid, balance, status };
  }), [youthMembers, dues, youthMonthDescription, selectedYouthSeason, paymentsByDue, today]);
  const youthFeeSummary = useMemo(() => ({
    paid: youthFeeRows.filter((row) => row.status === "Paga").length,
    overdue: youthFeeRows.filter((row) => row.status === "Em atraso").length,
    outstanding: youthFeeRows.filter((row) => row.balance > 0 && row.status !== "Não emitida").length,
  }), [youthFeeRows]);
  const groupedTeams = useMemo(() => {
    const groups = new Map<string, { id: string; name: string; category: string; seasons: string[] }>();
    for (const item of teamSeasons) {
      const current = groups.get(item.team_id) ?? {
        id: item.team_id,
        name: item.teams?.name ?? "Equipa",
        category: item.teams?.category ?? "",
        seasons: [],
      };
      const seasonName = item.seasons?.name ?? "Época";
      if (!current.seasons.includes(seasonName)) current.seasons.push(seasonName);
      groups.set(item.team_id, current);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [teamSeasons]);
  const membersWithOverdueDues = useMemo(() => new Set(
    dues.filter((due) => due.due_date < today && due.amount - (paymentsByDue.get(due.id) ?? 0) > 0)
      .map((due) => due.member_id),
  ), [dues, paymentsByDue, today]);
  const targetMembers = useMemo(() => members.filter((member) => {
    if (activeOnly && !member.active) return false;
    if (audienceType === "arrears") {
      if (member.member_type !== "associate" || !membersWithOverdueDues.has(member.id)) return false;
    } else if (audienceType && member.member_type !== audienceType) return false;
    return true;
  }), [members, activeOnly, audienceType, membersWithOverdueDues]);

  async function addTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = teamName.trim();
    const category = teamCategory.trim();
    if (!name || !category) { setMessage("Preenche o nome e o escalão da equipa."); return; }
    const season = teamSeasons.find((item) => item.season_id === teamSeasonId);
    if (!season) { setMessage("Seleciona uma época válida para a nova equipa."); return; }
    setBusy(true); setMessage("");

    const { data: team, error: teamError } = await client.from("teams")
      .insert({ club_id: clubId, name, category })
      .select("id, name")
      .single();
    if (teamError || !team) {
      setBusy(false);
      setMessage(teamError?.code === "23505"
        ? "Já existe uma equipa com esse nome neste clube. Escolhe outro nome."
        : `Não foi possível criar a equipa: ${teamError?.message ?? "resposta vazia do Supabase"}`);
      return;
    }

    // Keep INSERT and SELECT separate: the RLS SELECT helper evaluates the
    // newly created association after the insert transaction has committed.
    const { error: teamSeasonError } = await client.from("team_seasons")
      .insert({ team_id: team.id, season_id: teamSeasonId });
    if (teamSeasonError) {
      await client.from("teams").delete().eq("id", team.id);
      setBusy(false);
      setMessage(`A equipa não ficou associada à época: ${teamSeasonError.message}`);
      return;
    }

    const { data: teamSeason, error: teamSeasonReadError } = await client.from("team_seasons")
      .select("id, team_id, season_id")
      .eq("team_id", team.id)
      .eq("season_id", teamSeasonId)
      .single();
    if (teamSeasonReadError || !teamSeason) {
      setBusy(false);
      setReloadCounter((current) => current + 1);
      setMessage(`A equipa ficou associada, mas não consegui atualizar a lista: ${teamSeasonReadError?.message ?? "resposta vazia do Supabase"}`);
      return;
    }

    const created: EvolutionTeamSeason = {
      id: teamSeason.id,
      team_id: teamSeason.team_id,
      season_id: teamSeason.season_id,
      teams: { name: team.name, category },
      seasons: season.seasons,
    };
    onTeamSeasonCreated(created);
    setTeamName(""); setTeamCategory("");
    setBusy(false);
    setMessage(`${name} foi criada e associada à época ${season.seasons?.name ?? "selecionada"}.`);
  }

  async function deleteTeam(team: { id: string; name: string; seasons: string[] }) {
    const seasons = team.seasons.join(", ");
    const confirmed = window.confirm(
      `Apagar a equipa ${team.name}${seasons ? ` (${seasons})` : ""}? Esta ação elimina permanentemente as épocas da equipa, plantéis, jogos, treinos, convocatórias, avaliações e estatísticas associadas. Não pode ser anulada.`,
    );
    if (!confirmed) return;
    setBusy(true); setMessage("");
    const { data, error } = await client.from("teams").delete().eq("id", team.id).eq("club_id", clubId).select("id");
    setBusy(false);
    if (error || !data?.length) {
      setMessage(error ? `Não foi possível apagar a equipa: ${error.message}` : "A equipa não foi apagada. Confirma as permissões e tenta novamente.");
      return;
    }
    onTeamSeasonDeleted?.(team.id);
    setReloadCounter((value) => value + 1);
    setMessage(`A equipa ${team.name} e os dados associados foram apagados.`);
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const { error } = await client.from("club_members").insert({
      club_id: clubId, member_number: memberNumber.trim() ? Number(memberNumber) : null,
      full_name: memberName.trim(), member_type: "associate",
      email: memberEmail.trim() || null, phone: memberPhone.trim() || null,
      date_of_birth: memberDateOfBirth || null,
      membership_renewal_date: memberRenewalDate || null,
      whatsapp_opt_in_at: memberWhatsappOptIn ? new Date().toISOString() : null,
      whatsapp_opt_in_source: memberWhatsappOptIn ? memberWhatsappSource.trim() : null,
      whatsapp_opt_in_purpose: memberWhatsappOptIn ? memberWhatsappPurpose.trim() : null,
      team_season_id: null, athlete_id: null,
    });
    setBusy(false);
    if (error) { setMessage(error.code === "23505" ? "Este número de sócio já está atribuído." : "Não foi possível guardar o sócio. Confirma os dados e tenta novamente."); return; }
    setMemberName(""); setMemberNumber(""); setMemberEmail(""); setMemberPhone(""); setMemberDateOfBirth(""); setMemberRenewalDate(""); setMemberWhatsappOptIn(false); setMemberWhatsappSource(""); setMemberWhatsappPurpose("Informações e avisos do Grupo Desportivo de Gémeos");
    setMessage("Sócio registado."); setReloadCounter((value) => value + 1);
  }

  async function linkMemberAthlete(member: Member, athleteId: string) {
    const athlete = athletes.find((item) => item.id === athleteId);
    const { error } = await client.from("club_members").update({ athlete_id: athleteId || null }).eq("id", member.id);
    if (error) { setMessage(error.code === "23505" ? "Este atleta já está ligado a outro registo de sócio." : "Não foi possível ligar os registos."); return; }
    setMembers((current) => current.map((item) => item.id === member.id ? { ...item, athlete_id: athleteId || null, full_name: athlete?.full_name ?? item.full_name } : item));
    setMessage(athleteId ? "Registos ligados. As alterações futuras ao nome do atleta ficam sincronizadas." : "Ligação ao atleta removida.");
  }

  async function toggleMember(member: Member) {
    const { error } = await client.from("club_members").update({ active: !member.active }).eq("id", member.id);
    if (error) { setMessage("Não foi possível atualizar o estado do sócio."); return; }
    setMembers((current) => current.map((item) => item.id === member.id ? { ...item, active: !member.active } : item));
    setMessage(member.active ? "Sócio marcado como inativo." : "Sócio reativado.");
  }

  async function updateMemberWhatsAppConsent(member: Member, optedIn: boolean) {
    let source = "pedido do sócio";
    let purpose = "Cancelamento de mensagens WhatsApp";
    if (optedIn) {
      if (!window.confirm(`Confirmas que ${member.full_name} deu autorização explícita para mensagens WhatsApp?`)) return;
      source = window.prompt("Onde foi dada a autorização? Ex.: formulário, presencial, email.", "presencial")?.trim() ?? "";
      if (!source) return;
      purpose = window.prompt("Para que finalidade?", "Informações e avisos do Grupo Desportivo de Gémeos")?.trim() ?? "";
      if (!purpose) return;
    } else if (!window.confirm(`Remover ${member.full_name} dos envios automáticos por WhatsApp?`)) return;
    setBusy(true); setMessage("");
    const { error } = await client.rpc("record_whatsapp_consent", {
      p_member_id: member.id, p_opted_in: optedIn, p_source: source, p_purpose: purpose,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível atualizar a autorização de WhatsApp."); return; }
    setReloadCounter((value) => value + 1);
    setMessage(optedIn ? "Autorização de WhatsApp registada." : "O sócio foi removido dos envios automáticos.");
  }

  async function addDue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const { error } = await client.from("membership_dues").insert({
      club_id: clubId, member_id: dueMember, season_id: dueSeason || null,
      description: dueDescription.trim(), amount: Number(dueAmount), due_date: dueDate,
      payment_url: duePaymentUrl.trim() || null, created_by: profileId,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível criar a quota. Confirma o valor e a data."); return; }
    setDueDescription("Quota"); setDueAmount(""); setDueDate(""); setDuePaymentUrl("");
    setMessage("Quota registada."); setReloadCounter((value) => value + 1);
  }

  async function addBulkDues(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    const description = String(data.get("description") ?? "").trim();
    const amount = Number(data.get("amount")); const dueDateValue = String(data.get("due_date") ?? "");
    const seasonId = String(data.get("season_id") ?? "") || null;
    const activeMembers = members.filter((member) => member.active);
    if (!activeMembers.length) { setMessage("Não há sócios ativos para emitir quotas."); return; }
    const newRows = activeMembers.filter((member) => !dues.some((due) => due.member_id === member.id && due.description === description && due.due_date === dueDateValue && due.season_id === seasonId));
    if (!newRows.length) { setMessage("Já existem quotas com estes dados para todos os sócios ativos."); return; }
    setBusy(true); setMessage("");
    const { error } = await client.from("membership_dues").insert(newRows.map((member) => ({ club_id: clubId, member_id: member.id, season_id: seasonId, description, amount, due_date: dueDateValue, created_by: profileId })));
    setBusy(false);
    if (error) { setMessage("Não foi possível emitir as quotas: " + error.message); return; }
    form.reset(); setMessage(`${newRows.length} quotas emitidas${newRows.length < activeMembers.length ? ` · ${activeMembers.length - newRows.length} duplicadas ignoradas` : ""}.`); setReloadCounter((value) => value + 1);
  }

  async function addYouthMonthlyDues(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = Number(data.get("amount"));
    const dueDateValue = String(data.get("due_date") ?? "");
    const seasonId = String(data.get("season_id") ?? "") || null;
    const activeYouth = youthMembers.filter((target) => !target.member || target.member.active);
    if (!/^\d{4}-\d{2}$/.test(youthFeeMonth)) { setMessage("Seleciona o mês da mensalidade."); return; }
    if (!Number.isFinite(amount) || amount <= 0 || !dueDateValue) { setMessage("Indica um valor e uma data limite válidos."); return; }
    if (!seasonId || seasonId !== selectedYouthSeason) { setMessage("Seleciona uma época válida."); return; }
    if (youthRosterLoading || youthRosterError || loadedYouthSeason !== selectedYouthSeason) { setMessage("Os plantéis da formação ainda não estão disponíveis."); return; }
    if (!activeYouth.length) { setMessage("Não há atletas ativos nos plantéis da formação desta época."); return; }
    const newRows = activeYouth.filter((target) => !youthFeeRows.some((row) => row.athleteId === target.athleteId && row.memberDues.length));
    if (!newRows.length) { setMessage(`A mensalidade de ${formatMonth(youthFeeMonth)} já foi emitida para todos os atletas ativos da formação.`); return; }
    setBusy(true); setMessage("");
    let issued = 0;
    try {
      for (const target of newRows) {
        let memberId = target.member?.id;
        if (!memberId) {
          const { data: member, error: memberError } = await client.from("club_members").insert({
            club_id: clubId, full_name: target.fullName, member_type: "athlete",
            athlete_id: target.athleteId, team_season_id: target.teamSeasonId,
          }).select("id").single();
          if (memberError || !member) throw new Error(memberError?.message ?? "Não foi possível associar o atleta.");
          memberId = member.id as string;
        }
        const { error } = await client.from("membership_dues").insert({
          club_id: clubId, member_id: memberId, season_id: seasonId, description: youthMonthDescription,
          amount, due_date: dueDateValue, created_by: profileId,
        });
        if (error) throw new Error(error.message);
        issued++;
      }
    } catch (error) {
      setMessage(`Foram emitidas ${issued} mensalidades antes de ocorrer um erro. ${error instanceof Error ? error.message : "Atualiza a lista e tenta novamente."}`);
      setReloadCounter((value) => value + 1);
      return;
    } finally { setBusy(false); }
    form.reset();
    setMessage(`${issued} mensalidades de ${formatMonth(youthFeeMonth)} emitidas${issued < activeYouth.length ? ` · ${activeYouth.length - issued} já existentes` : ""}.`);
    setReloadCounter((value) => value + 1);
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPaymentDue) return;
    setBusy(true); setMessage("");
    const { error } = await client.from("member_payments").insert({
      club_id: clubId, membership_due_id: selectedPaymentDue.id, amount: Number(paymentAmount),
      paid_at: paymentDate, method: paymentMethod, reference: paymentReference.trim() || null, received_by: profileId,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível registar o pagamento. Confirma o valor em dívida e tenta novamente."); return; }
    setPaymentDue(""); setPaymentAmount(""); setPaymentDate(localDate()); setPaymentReference("");
    setMessage("Pagamento registado."); setReloadCounter((value) => value + 1);
  }

  async function saveCommunication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const { error } = await client.from("club_communications").insert({
      club_id: clubId, title: communicationTitle.trim(), body: communicationBody.trim(),
      audience_member_type: audienceType === "arrears" ? "associate" : audienceType || null,
      audience_filter: audienceType === "arrears" ? "arrears" : "all",
      team_season_id: null,
      active_only: activeOnly, status: "draft", created_by: profileId,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível guardar o rascunho da comunicação."); return; }
    const count = targetMembers.length;
    setCommunicationTitle(""); setCommunicationBody("");
    setMessage(`Rascunho guardado para uma audiência prevista de ${count} ${count === 1 ? "destinatário" : "destinatários"}.`);
    setReloadCounter((value) => value + 1);
  }

  return (
    <div className="page-stack">
      <div className="page-title-row"><div><p className="eyebrow">{accessMode === "secretary" ? "Secretaria · Gestão administrativa" : "Direção · Gestão do clube"}</p><h1>{accessMode === "secretary" ? "Gestão administrativa" : "Gestão do clube"}</h1><p className="muted">{accessMode === "secretary" ? "Sócios, quotas, pagamentos e rascunhos de comunicação." : "Equipas, sócios, quotas, pagamentos e comunicações."}</p></div></div>
      {message && <div className="notice-banner" role="status">{message}</div>}
      <div className="segmented-control evolution-tabs club-tabs" role="tablist" aria-label="Áreas de gestão do clube">
        {accessMode === "admin" && <button type="button" className={section === "equipas" ? "selected" : ""} onClick={() => setSection("equipas")}>Equipas</button>}
        <button type="button" className={section === "socios" ? "selected" : ""} onClick={() => setSection("socios")}>Sócios</button>
        <button type="button" className={section === "quotas" ? "selected" : ""} onClick={() => setSection("quotas")}>Quotas</button>
        <button type="button" className={section === "formacao" ? "selected" : ""} onClick={() => setSection("formacao")}>Mensalidades jovens</button>
        <button type="button" className={section === "pagamentos" ? "selected" : ""} onClick={() => setSection("pagamentos")}>Pagamentos</button>
        <button type="button" className={section === "comunicacao" ? "selected" : ""} onClick={() => setSection("comunicacao")}>Comunicação</button>
        <button type="button" className={section === "whatsapp" ? "selected" : ""} onClick={() => setSection("whatsapp")}>WhatsApp</button>
        {accessMode === "admin" && <button type="button" className={section === "operacoes" ? "selected" : ""} onClick={() => setSection("operacoes")}>Outras áreas</button>}
        {accessMode === "admin" && <button type="button" className={section === "verificacao" ? "selected" : ""} onClick={() => setSection("verificacao")}>Estado do sistema</button>}
      </div>
      {loading ? <div className="center-inline"><span className="loader" />A carregar sócios e finanças…</div> : (
        <>
          {accessMode === "admin" && section === "equipas" && (
            <div className="page-stack">
              <FormDisclosure title="Adicionar equipa ao clube"><form className="panel form-panel" onSubmit={(event) => void addTeam(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Nova equipa</p><h2>Adicionar equipa ao clube</h2></div></div>
                <div className="form-grid">
                  <label className="field-wide">Nome da equipa<input value={teamName} onChange={(event) => setTeamName(event.target.value)} required maxLength={80} placeholder="Ex.: Sub-19" /></label>
                  <label>Escalão ou categoria<input value={teamCategory} onChange={(event) => setTeamCategory(event.target.value)} required maxLength={50} placeholder="Ex.: Juniores" /></label>
                  <label>Época<select value={teamSeasonId} onChange={(event) => setTeamSeasonId(event.target.value)} required><option value="">Seleciona uma época</option>{seasonOptions.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label>
                </div>
                <p className="privacy-hint">A equipa fica com o seu plantel, agenda, jogos e planeamento separados. Depois podes associar-lhe treinadores na área “Equipa técnica”.</p>
                <button className="button button-primary" disabled={busy || seasonOptions.length === 0}>{busy ? "A criar…" : "Criar equipa"}</button>
                {seasonOptions.length === 0 && <p className="privacy-hint">Cria primeiro uma época na área Evolução para poderes adicionar uma equipa.</p>}
              </form></FormDisclosure>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Equipas registadas</p><h2>Equipas e épocas</h2></div><span className="count-pill">{groupedTeams.length}</span></div>
                {teamSeasons.length === 0 ? <EmptyState title="Ainda sem equipas" detail="As equipas associadas a uma época vão aparecer aqui." /> : (
                  <div className="club-due-list">{groupedTeams.map((team) => <article className="club-due-row" key={team.id}><div className="club-member-copy"><strong>{team.name}</strong><small>{[team.category, team.seasons.join(", ")].filter(Boolean).join(" · ") || "Sem época associada"}</small></div><button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void deleteTeam(team)}>Apagar equipa</button></article>)}</div>
                )}
              </section>
            </div>
          )}
          {section === "socios" && (
            <div className="page-stack">
              <FormDisclosure title="Adicionar sócio"><form className="panel form-panel" onSubmit={(event) => void addMember(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Novo registo</p><h2>Adicionar sócio</h2></div></div>
                <div className="form-grid">
                  <label className="field-wide">Nome completo<input value={memberName} onChange={(event) => setMemberName(event.target.value)} required maxLength={120} /></label>
                  <label>Número de sócio<input type="number" min="1" step="1" inputMode="numeric" value={memberNumber} onChange={(event) => setMemberNumber(event.target.value)} placeholder="Automático se ficar vazio" /></label>
                  <label>Email<input type="email" autoComplete="email" value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)} maxLength={254} /></label>
                  <label>Telefone<input type="tel" autoComplete="tel" value={memberPhone} onChange={(event) => setMemberPhone(event.target.value)} maxLength={40} /></label>
                  <label>Data de nascimento<input type="date" value={memberDateOfBirth} onChange={(event) => setMemberDateOfBirth(event.target.value)} /></label>
                  <label>Data de renovação anual<input type="date" value={memberRenewalDate} onChange={(event) => setMemberRenewalDate(event.target.value)} /></label>
                  <label className="checkbox-field field-wide"><input type="checkbox" checked={memberWhatsappOptIn} onChange={(event) => setMemberWhatsappOptIn(event.target.checked)} />Registar autorização explícita para mensagens automáticas por WhatsApp</label>
                  {memberWhatsappOptIn && <><label>Origem da autorização<input value={memberWhatsappSource} onChange={(event) => setMemberWhatsappSource(event.target.value)} required maxLength={120} placeholder="Ex.: formulário, presencial, email" /></label><label>Finalidade da autorização<input value={memberWhatsappPurpose} onChange={(event) => setMemberWhatsappPurpose(event.target.value)} required maxLength={240} /></label></>}
                </div>
                <p className="privacy-hint">Podes indicar o número que o sócio já tem. Se deixares em branco, é atribuído automaticamente o próximo número disponível. Só regista a autorização para WhatsApp se o sócio a tiver dado.</p>
                <p className="privacy-hint">Guarda apenas contactos necessários para a gestão do clube. Não introduzas dados médicos ou de menores sem autorização adequada.</p>
                <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar sócio"}</button>
              </form></FormDisclosure>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Diretório</p><h2>Sócios registados</h2></div><span className="count-pill">{members.length}</span></div>
                {members.length === 0 ? <EmptyState title="Ainda sem sócios registados" detail="Adiciona os primeiros sócios e contactos do clube." /> : (
                  <div className="club-member-list">{members.map((member) => (
                    <article className="club-member-row" key={member.id}>
                      <span className="shirt-number">{member.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                      <div className="club-member-copy"><strong>{member.full_name}</strong><small>N.º de sócio {member.member_number} · {typeLabel(member.member_type)}{member.team_season_id ? ` · ${teamLabel(teamSeasons, member.team_season_id)}` : ""}</small><small>{[member.email, member.phone].filter(Boolean).join(" · ") || "Sem contacto registado"}{member.date_of_birth ? ` · Nascimento: ${formatDate(member.date_of_birth)}` : ""}</small><label className="member-athlete-link">Atleta ligado<select value={member.athlete_id ?? ""} onChange={(event) => void linkMemberAthlete(member, event.target.value)}><option value="">Sem ligação</option>{athletes.filter((athlete) => !members.some((item) => item.athlete_id === athlete.id && item.id !== member.id)).map((athlete) => <option key={athlete.id} value={athlete.id}>{athlete.full_name}</option>)}</select></label></div>
                      <div className="member-communication-actions"><span className={hasCurrentWhatsAppConsent(member) ? "season-open-pill" : "member-inactive-pill"}>{hasCurrentWhatsAppConsent(member) ? "WhatsApp autorizado" : "Sem autorização WhatsApp"}</span><button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void updateMemberWhatsAppConsent(member, !hasCurrentWhatsAppConsent(member))}>{hasCurrentWhatsAppConsent(member) ? "Remover autorização" : "Registar autorização"}</button></div>
                      <span className={member.active ? "season-open-pill" : "member-inactive-pill"}>{member.active ? "Ativo" : "Inativo"}</span>
                      <button type="button" className="button button-secondary button-small" onClick={() => void toggleMember(member)}>{member.active ? "Desativar" : "Reativar"}</button>
                    </article>
                  ))}</div>
                )}
              </section>
            </div>
          )}

          {section === "quotas" && (
            <div className="page-stack">
              <FormDisclosure title="Emitir quota para sócios ativos"><form className="panel form-panel" onSubmit={(event) => void addBulkDues(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Mensalidades</p><h2>Emitir quota para sócios ativos</h2></div><span className="count-pill">{members.filter((item) => item.active).length}</span></div>
                <div className="form-grid"><label>Descrição<input name="description" defaultValue="Mensalidade" required maxLength={100} /></label><label>Época<select name="season_id" defaultValue=""><option value="">Sem época</option>{seasonOptions.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label><label>Valor (€)<input name="amount" type="number" min="0.01" step="0.01" required /></label><label>Data limite<input name="due_date" type="date" required /></label></div>
                <p className="privacy-hint">Emite uma quota por cada sócio ativo; duplicados com a mesma descrição, época e data são ignorados.</p>
                <button className="button button-primary" disabled={busy || members.every((item) => !item.active)}>{busy ? "A emitir…" : "Emitir para todos os ativos"}</button>
              </form></FormDisclosure>
              <FormDisclosure title="Registar quota"><form className="panel form-panel" onSubmit={(event) => void addDue(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Contas a receber</p><h2>Registar quota</h2></div></div>
                <div className="form-grid">
                  <label className="field-wide">Sócio<select value={dueMember} onChange={(event) => setDueMember(event.target.value)} required><option value="">Seleciona um sócio</option>{members.map((member) => <option key={member.id} value={member.id}>{member.full_name}{!member.active ? " · Inativo" : ""}</option>)}</select></label>
                  <label>Descrição<input value={dueDescription} onChange={(event) => setDueDescription(event.target.value)} required maxLength={100} placeholder="Quota mensal" /></label>
                  <label>Época<select value={dueSeason} onChange={(event) => setDueSeason(event.target.value)}><option value="">Sem época</option>{seasonOptions.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label>
                  <label>Valor (€)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={dueAmount} onChange={(event) => setDueAmount(event.target.value)} required /></label>
                  <label>Data limite<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} required /></label>
                  <label className="field-wide">Link de pagamento online (opcional)<input type="url" value={duePaymentUrl} onChange={(event) => setDuePaymentUrl(event.target.value)} placeholder="Link criado no banco ou fornecedor de pagamentos" /></label>
                </div>
                <button className="button button-primary" disabled={busy || members.length === 0}>{busy ? "A guardar…" : "Registar quota"}</button>
              </form></FormDisclosure>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Estado das quotas</p><h2>Quotas emitidas</h2></div><span className="count-pill">{dues.length}</span></div>
                {dues.length === 0 ? <EmptyState title="Ainda sem quotas" detail="Regista uma quota para começar a acompanhar valores pagos e em dívida." /> : (
                  <div className="club-due-list">{dues.map((due) => {
                    const member = members.find((item) => item.id === due.member_id);
                    const paid = paymentsByDue.get(due.id) ?? 0;
                    const balance = Math.max(0, due.amount - paid);
                    const status = balance <= 0 ? "Paga" : paid > 0 ? "Parcial" : due.due_date < localDate() ? "Vencida" : "Pendente";
                    return <article className="club-due-row" key={due.id}><div className="club-member-copy"><strong>{member?.full_name ?? "Sócio"} · {due.description}</strong><small>{due.season_id ? seasonOptions.find((season) => season.id === due.season_id)?.name ?? "Época" : "Sem época"} · Limite: {formatDate(due.due_date)}</small><small>Valor {formatMoney(due.amount)} · Pago {formatMoney(paid)} · Em dívida {formatMoney(balance)}</small>{due.payment_url && <div className="payment-link-actions"><a href={due.payment_url} target="_blank" rel="noreferrer" className="text-button">Abrir link de pagamento ↗</a><button type="button" className="text-button" onClick={() => void sharePaymentLink(due, member, setMessage)}>Partilhar link</button></div>}</div><span className={balance === 0 ? "season-open-pill" : status === "Vencida" ? "member-overdue-pill" : "member-inactive-pill"}>{status}</span></article>;
                  })}</div>
                )}
              </section>
            </div>
          )}

          {section === "formacao" && (
            <div className="page-stack">
              <section className="panel form-panel">
                <div className="panel-heading"><div><p className="eyebrow">Camadas jovens</p><h2>Mensalidades da formação</h2></div><span className="count-pill">{youthFeeRows.length} atletas</span></div>
                <div className="form-grid">
                  <label>Época<select value={selectedYouthSeason} onChange={(event) => setYouthSeasonId(event.target.value)}><option value="" disabled>Seleciona uma época</option>{seasonOptions.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label>
                  <label>Mês da mensalidade<input type="month" value={youthFeeMonth} onChange={(event) => setYouthFeeMonth(event.target.value)} /></label>
                  <div className="field-wide stats-grid"><article className="stat-card"><div className="stat-card-top">Pagas</div><strong>{youthFeeSummary.paid}</strong></article><article className="stat-card"><div className="stat-card-top">Por pagar</div><strong>{youthFeeSummary.outstanding}</strong></article><article className="stat-card"><div className="stat-card-top">Em atraso</div><strong>{youthFeeSummary.overdue}</strong></article></div>
                </div>
                <p className="privacy-hint">A lista usa os plantéis ativos das equipas de formação da época selecionada. A equipa Sénior fica excluída.</p>
              </section>
              <form className="panel form-panel" onSubmit={(event) => void addYouthMonthlyDues(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Emitir mensalidades</p><h2>{formatMonth(youthFeeMonth)}</h2></div><span className="count-pill">{youthFeeRows.filter((row) => (!row.member || row.member.active) && !row.memberDues.length).length} por emitir</span></div>
                <div className="form-grid"><input type="hidden" name="season_id" value={selectedYouthSeason} /><label>Valor (€)<input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" required /></label><label>Data limite<input name="due_date" type="date" required /></label></div>
                <p className="privacy-hint">Emite uma mensalidade por atleta ativo. As mensalidades já emitidas para este mês não são duplicadas.</p>
                <button className="button button-primary" disabled={busy || youthRosterLoading || Boolean(youthRosterError) || loadedYouthSeason !== selectedYouthSeason || !/^\d{4}-\d{2}$/.test(youthFeeMonth) || !youthFeeRows.some((row) => (!row.member || row.member.active) && !row.memberDues.length)}>{busy ? "A emitir…" : `Emitir mensalidades de ${formatMonth(youthFeeMonth)}`}</button>
              </form>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Acompanhamento mensal</p><h2>Estado dos pagamentos · {formatMonth(youthFeeMonth)}</h2></div><span className="count-pill">{youthFeeRows.length}</span></div>
                {youthRosterLoading ? <p>A carregar os plantéis…</p> : youthRosterError ? <p role="alert">{youthRosterError} <button type="button" className="button button-secondary" onClick={() => setReloadCounter((value) => value + 1)}>Tentar novamente</button></p> : youthFeeRows.length === 0 ? <EmptyState title="Ainda sem atletas jovens" detail="Adiciona atletas aos plantéis das equipas de formação na época selecionada." /> : (
                  <div className="club-due-list">{youthFeeRows.map((row) => <article className="club-due-row" key={row.athleteId}><div className="club-member-copy"><strong>{row.fullName}</strong><small>{teamLabel(teamSeasons, row.teamSeasonId)}</small>{row.memberDues.length > 0 && <small>Pago {formatMoney(row.paid)} · Em dívida {formatMoney(row.balance)} · Limite: {formatDate(row.memberDues[0].due_date)}</small>}</div><div className="member-communication-actions"><span className={row.status === "Paga" ? "season-open-pill" : row.status === "Em atraso" ? "member-overdue-pill" : "member-inactive-pill"}>{row.status}</span>{row.balance > 0 && row.memberDues[0] && <button type="button" className="button button-secondary button-small" onClick={() => { const due = row.memberDues.find((item) => item.amount - (paymentsByDue.get(item.id) ?? 0) > 0) ?? row.memberDues[0]; setPaymentDue(due.id); setPaymentAmount(Math.max(0, due.amount - (paymentsByDue.get(due.id) ?? 0)).toFixed(2)); setSection("pagamentos"); }}>Registar pagamento</button>}</div></article>)}</div>
                )}
              </section>
            </div>
          )}

          {section === "pagamentos" && (
            <div className="page-stack">
              <FormDisclosure title="Registar pagamento"><form className="panel form-panel" onSubmit={(event) => void recordPayment(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Recebimentos</p><h2>Registar pagamento</h2></div></div>
                <div className="form-grid">
                  <label className="field-wide">Quota<select value={paymentDue} onChange={(event) => { const id = event.target.value; setPaymentDue(id); const due = dues.find((item) => item.id === id); if (due) setPaymentAmount(Math.max(0, due.amount - (paymentsByDue.get(id) ?? 0)).toFixed(2)); }} required><option value="">Seleciona uma quota por pagar</option>{paymentDueOptions.map((due) => <option key={due.id} value={due.id}>{members.find((member) => member.id === due.member_id)?.full_name ?? "Sócio"} · {due.description} · em dívida {formatMoney(Math.max(0, due.amount - (paymentsByDue.get(due.id) ?? 0)))}</option>)}</select></label>
                  <label>Valor recebido (€)<input type="number" min="0.01" max={selectedPaymentBalance || undefined} step="0.01" inputMode="decimal" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required /></label>
                  <label>Data<input type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} required /></label>
                  <label>Meio de pagamento<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>{paymentMethods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></label>
                  <label>Referência<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} maxLength={120} placeholder="Opcional" /></label>
                </div>
                <p className="privacy-hint">Os pagamentos ficam registados para consulta. O valor não pode exceder o saldo da quota.</p>
                <button className="button button-primary" disabled={busy || paymentDueOptions.length === 0}>{busy ? "A registar…" : "Registar pagamento"}</button>
                {paymentDueOptions.length === 0 && <p className="privacy-hint">Não há quotas com saldo em dívida.</p>}
              </form></FormDisclosure>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Histórico financeiro</p><h2>Pagamentos registados</h2></div><span className="count-pill">{payments.length}</span></div>
                {payments.length === 0 ? <EmptyState title="Ainda sem pagamentos" detail="Os pagamentos recebidos aparecem aqui com a respetiva quota e referência." /> : (
                  <div className="club-due-list">{payments.map((payment) => {
                    const due = dues.find((item) => item.id === payment.membership_due_id);
                    const member = due ? members.find((item) => item.id === due.member_id) : null;
                    return <article className="club-due-row" key={payment.id}><div className="club-member-copy"><strong>{member?.full_name ?? "Sócio"} · {formatMoney(payment.amount)}</strong><small>{due?.description ?? "Quota"} · {formatDate(payment.paid_at)} · {methodLabel(payment.method)}</small>{payment.reference && <small>Referência: {payment.reference}</small>}</div></article>;
                  })}</div>
                )}
              </section>
            </div>
          )}

          {section === "comunicacao" && (
            <div className="page-stack">
              <FormDisclosure title="Novo rascunho"><form className="panel form-panel" onSubmit={(event) => void saveCommunication(event)}>
                <div className="panel-heading"><div><p className="eyebrow">Comunicação segmentada</p><h2>Novo rascunho</h2></div><span className="count-pill">{targetMembers.length} destinatários</span></div>
                <div className="form-grid">
                  <label className="field-wide">Assunto<input value={communicationTitle} onChange={(event) => setCommunicationTitle(event.target.value)} required maxLength={140} /></label>
                  <label className="field-wide">Destinatários<select value={audienceType} onChange={(event) => setAudienceType(event.target.value as MemberType | "" | "arrears")}><option value="">Todos os tipos</option>{memberTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}<option value="arrears">Sócios com quotas em atraso</option></select></label>
                  <label className="field-wide">Mensagem<textarea value={communicationBody} onChange={(event) => setCommunicationBody(event.target.value)} required rows={6} maxLength={5000} /></label>
                  <label className="checkbox-field field-wide"><input type="checkbox" checked={activeOnly} onChange={(event) => setActiveOnly(event.target.checked)} />Incluir apenas sócios ativos</label>
                </div>
                <p className="privacy-hint">O rascunho guarda o segmento e a mensagem. O envio por email, SMS ou WhatsApp ainda não está ligado.</p>
                <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar rascunho"}</button>
              </form></FormDisclosure>
              <section className="panel form-panel table-panel">
                <div className="panel-heading"><div><p className="eyebrow">Mensagens preparadas</p><h2>Rascunhos guardados</h2></div><span className="count-pill">{communications.length}</span></div>
                {communications.length === 0 ? <EmptyState title="Ainda sem rascunhos" detail="As mensagens guardadas e os respetivos segmentos aparecem aqui." /> : (
                  <div className="club-due-list">{communications.map((item) => <article className="club-due-row" key={item.id}><div className="club-member-copy"><span className="event-type">Rascunho · {item.audience_filter === "arrears" ? "Sócios com quotas em atraso" : typeLabel(item.audience_member_type)}{item.active_only ? " · só ativos" : " · inclui inativos"}</span><strong>{item.title}</strong><small>{item.body}</small><small>Criado em {formatDate(item.created_at.slice(0, 10))}</small><button type="button" className="button button-secondary button-small" onClick={() => shareCommunication(item, setMessage)}>Preparar no WhatsApp</button></div></article>)}</div>
                )}
              </section>
            </div>
          )}

          {section === "whatsapp" && (
            <div className="page-stack">
              <div className="segmented-control evolution-tabs club-tabs" aria-label="Tipo de WhatsApp">
                <button type="button" className={whatsappMode === "business" ? "selected" : ""} onClick={() => setWhatsappMode("business")}>WhatsApp Business</button>
                <button type="button" className={whatsappMode === "web" ? "selected" : ""} onClick={() => setWhatsappMode("web")}>WhatsApp Web</button>
              </div>
              {whatsappMode === "business"
                ? <WhatsAppAutomationView client={client} clubId={clubId} profileId={profileId} teamSeasons={teamSeasons} accessMode={accessMode} />
                : <WhatsAppLocalView client={client} clubId={clubId} members={members} onContactSaved={(id,phone)=>setMembers(current=>current.map(member=>member.id===id?{...member,phone}:member))} />}
            </div>
          )}
        {accessMode === "admin" && section === "operacoes" && <ClubOperationsView client={client} clubId={clubId} profileId={profileId} teamSeasons={teamSeasons} openAlerts={showDeadlines} />}
        {accessMode === "admin" && section === "verificacao" && <ProductionCheckView client={client} clubId={clubId} />}
        </>
      )}
    </div>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-mark">＋</span><strong>{title}</strong><p>{detail}</p></div>;
}
function typeLabel(value: string | null) { return memberTypes.find((type) => type.value === value)?.label ?? "Todos os tipos"; }
function methodLabel(value: string) { return paymentMethods.find((method) => method.value === value)?.label ?? "Outro"; }
function teamLabel(teamSeasons: EvolutionTeamSeason[], id: string) {
  const team = teamSeasons.find((item) => item.id === id);
  return team ? `${team.teams?.name ?? "Equipa"} · ${team.seasons?.name ?? "Época"}` : "Equipa";
}
function isYouthTeam(team: EvolutionTeamSeason) {
  const category = `${team.teams?.name ?? ""} ${team.teams?.category ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/senior|veteran/.test(category)) return false;
  return /(sub[- ]?\d{1,2}|u[- ]?\d{1,2}|forma|junior|juven|inici|infantil|benjam|traquin|petiz)/.test(category);
}
function formatMonth(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return "mês selecionado";
  return new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric", timeZone: "Europe/Lisbon" }).format(new Date(`${value}-01T12:00:00`));
}
function localDate() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
}
function formatDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/Lisbon" }).format(new Date(value + (value.length === 10 ? "T12:00:00" : ""))).replace(".", "");
}
function formatMoney(value: number) { return new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(value); }
async function sharePaymentLink(due: Due, member: Member | undefined, setMessage: (value: string) => void) {
  if (!due.payment_url) return;
  const text = `Olá${member?.full_name ? ` ${member.full_name}` : ""}. Segue o link para pagamento de ${due.description}: ${due.payment_url}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  try { await navigator.clipboard.writeText(text); } catch { /* WhatsApp composer remains usable without clipboard access. */ }
  setMessage("Mensagem preparada no WhatsApp. Escolhe o destinatário e confirma antes de enviar.");
}
function shareCommunication(item: Communication, setMessage: (value: string) => void) {
  const text = `${item.title}\n\n${item.body}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  setMessage("Mensagem preparada no WhatsApp. Escolhe o grupo ou destinatários e confirma antes de enviar.");
}
