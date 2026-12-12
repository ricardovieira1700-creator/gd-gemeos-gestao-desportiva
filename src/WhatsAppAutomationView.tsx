import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvolutionTeamSeason } from "./EvolutionView";

type MemberType = "associate" | "athlete" | "guardian" | "coach" | "other";
type Member = {
  id: string;
  full_name: string;
  member_type: MemberType;
  phone: string | null;
  team_season_id: string | null;
  active: boolean;
  whatsapp_opt_in_at: string | null;
  whatsapp_opt_out_at: string | null;
};
type CampaignStatus = "draft" | "scheduled" | "processing" | "sent" | "failed" | "cancelled";
type Campaign = {
  id: string;
  title: string;
  body: string;
  status: CampaignStatus;
  scheduled_at: string | null;
  sent_at: string | null;
  send_error: string | null;
  whatsapp_template_name: string | null;
  whatsapp_template_language: string | null;
  audience_member_type: MemberType | null;
  team_season_id: string | null;
  active_only: boolean;
  created_at: string;
};
type Delivery = {
  communication_id: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped";
  last_error: string | null;
  member: { full_name: string; member_number: number } | null;
};

const memberTypes: { value: MemberType; label: string }[] = [
  { value: "associate", label: "Sócio" },
  { value: "athlete", label: "Atleta" },
  { value: "guardian", label: "Encarregado de educação" },
  { value: "coach", label: "Treinador" },
  { value: "other", label: "Outro" },
];

const statusLabels: Record<CampaignStatus, string> = {
  draft: "Rascunho",
  scheduled: "Agendada",
  processing: "A enviar",
  sent: "Concluída",
  failed: "Com falhas",
  cancelled: "Cancelada",
};

const deliveryStatusLabels: Record<Delivery["status"], string> = {
  pending: "Pendente",
  sending: "A enviar",
  sent: "Enviada",
  failed: "Falhou",
  skipped: "Ignorada",
};

function normalizePhone(value: string | null): boolean {
  if (!value) return false;
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("00")) digits = digits.replace(/^00/, "");
  if (digits.length === 9) digits = `351${digits}`;
  return /^\d{10,15}$/.test(digits);
}

function hasConsent(member: Pick<Member, "whatsapp_opt_in_at" | "whatsapp_opt_out_at">): boolean {
  return Boolean(member.whatsapp_opt_in_at)
    && (!member.whatsapp_opt_out_at
      || Date.parse(member.whatsapp_opt_in_at!) > Date.parse(member.whatsapp_opt_out_at));
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: "short" });
}

function audienceLabel(value: MemberType | null): string {
  return value ? memberTypes.find((type) => type.value === value)?.label ?? "Todos" : "Todos os tipos";
}

export default function WhatsAppAutomationView({
  client,
  clubId,
  profileId,
  teamSeasons,
  accessMode,
}: {
  client: SupabaseClient<any>;
  clubId: string;
  profileId: string;
  teamSeasons: EvolutionTeamSeason[];
  accessMode: "admin" | "secretary";
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);
  const [showConfig, setShowConfig] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("pt_PT");
  const [scheduledAt, setScheduledAt] = useState("");
  const [audienceType, setAudienceType] = useState<MemberType | "">("associate");
  const [audienceTeamSeason, setAudienceTeamSeason] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      const [statusResult, membersResult, campaignsResult, deliveriesResult] = await Promise.all([
        client.functions.invoke("whatsapp-automation", { body: { action: "status" } }),
        client.from("club_members")
          .select("id, full_name, member_type, phone, team_season_id, active, whatsapp_opt_in_at, whatsapp_opt_out_at")
          .eq("club_id", clubId),
        client.from("club_communications")
          .select("id, title, body, status, scheduled_at, sent_at, send_error, whatsapp_template_name, whatsapp_template_language, audience_member_type, team_season_id, active_only, created_at")
          .eq("club_id", clubId)
          .in("status", ["scheduled", "processing", "sent", "failed", "cancelled", "draft"])
          .order("created_at", { ascending: false }),
        client.from("club_message_deliveries")
          .select("communication_id, status, last_error, member:club_members!inner(full_name, member_number)")
          .eq("club_id", clubId)
          .order("created_at", { ascending: true }),
      ]);
      if (!alive) return;
      if (statusResult.error) {
        setConfigured(false);
        setError("Não foi possível verificar a ligação ao WhatsApp.");
      } else {
        setConfigured(Boolean(statusResult.data?.configured));
      }
      if (membersResult.error || campaignsResult.error || deliveriesResult.error) {
        setError("Não foi possível carregar as campanhas e destinatários.");
      } else {
        setMembers((membersResult.data ?? []) as Member[]);
        setCampaigns((campaignsResult.data ?? []) as Campaign[]);
        setDeliveries(((deliveriesResult.data ?? []) as unknown as Delivery[]).map((item) => ({
          ...item,
          member: Array.isArray(item.member) ? item.member[0] ?? null : item.member,
        })));
      }
      setLoading(false);
    }
    void load();
    return () => { alive = false; };
  }, [client, clubId, reloadCounter]);

  const targetedMembers = useMemo(() => members.filter((member) => {
    if (activeOnly && !member.active) return false;
    if (audienceType && member.member_type !== audienceType) return false;
    if (audienceTeamSeason && member.team_season_id !== audienceTeamSeason) return false;
    return true;
  }), [members, activeOnly, audienceType, audienceTeamSeason]);

  const eligibleCount = targetedMembers.filter((member) => hasConsent(member) && normalizePhone(member.phone)).length;
  const deliveryByCampaign = useMemo(() => {
    const map = new Map<string, Delivery[]>();
    for (const delivery of deliveries) {
      map.set(delivery.communication_id, [...(map.get(delivery.communication_id) ?? []), delivery]);
    }
    return map;
  }, [deliveries]);

  async function saveIntegration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage(""); setError("");
    const { data, error: invokeError } = await client.functions.invoke("whatsapp-automation", {
      body: { action: "configure", access_token: accessToken.trim(), phone_number_id: phoneNumberId.trim() },
    });
    setBusy(false);
    if (invokeError || data?.error || !data?.configured) {
      setError(data?.error ?? "Não foi possível configurar o WhatsApp. Confirma o token e o ID do número.");
      return;
    }
    setAccessToken(""); setPhoneNumberId(""); setShowConfig(false); setConfigured(true);
    setMessage("Ligação configurada. O Supabase vai verificar as campanhas agendadas a cada minuto.");
  }

  async function scheduleCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); setError("");
    if (!configured) {
      setBusy(false);
      setError("Configura primeiro a ligação ao WhatsApp Business.");
      return;
    }
    const sendAt = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 60_000) {
      setBusy(false);
      setError("Escolhe uma data e hora com pelo menos um minuto de antecedência.");
      return;
    }
    if (!eligibleCount) {
      setBusy(false);
      setError("Este segmento não tem contactos com número válido e autorização ativa para WhatsApp.");
      return;
    }
    if (!/^[a-z0-9_]{3,512}$/.test(templateName.trim())) {
      setBusy(false);
      setError("Indica o nome exato de um modelo aprovado no WhatsApp Business.");
      return;
    }

    const { error: insertError } = await client.from("club_communications").insert({
      club_id: clubId,
      title: title.trim(),
      body: body.trim(),
      audience_member_type: audienceType || null,
      team_season_id: audienceTeamSeason || null,
      active_only: activeOnly,
      status: "scheduled",
      scheduled_at: sendAt.toISOString(),
      whatsapp_template_name: templateName.trim(),
      whatsapp_template_language: templateLanguage,
      created_by: profileId,
    });
    setBusy(false);
    if (insertError) {
      setError("Não foi possível agendar a mensagem. Confirma as permissões e tenta novamente.");
      return;
    }
    setTitle(""); setBody(""); setTemplateName(""); setScheduledAt("");
    setMessage(`Mensagem agendada para ${formatDateTime(sendAt.toISOString())}; ${eligibleCount} destinatário(s) elegível(is).`);
    setReloadCounter((value) => value + 1);
  }

  async function cancelCampaign(campaign: Campaign) {
    if (!window.confirm(`Cancelar a mensagem agendada “${campaign.title}”?`)) return;
    setBusy(true); setMessage(""); setError("");
    const { error: updateError } = await client.from("club_communications")
      .update({ status: "cancelled" })
      .eq("id", campaign.id)
      .eq("status", "scheduled");
    setBusy(false);
    if (updateError) { setError("Não foi possível cancelar a mensagem."); return; }
    setMessage("Mensagem agendada cancelada.");
    setReloadCounter((value) => value + 1);
  }

  const teamLabel = (teamSeasonId: string | null) => teamSeasonId
    ? teamSeasons.find((item) => item.id === teamSeasonId)?.teams?.name ?? "Equipa"
    : "Todas as equipas";

  return (
    <div className="page-stack whatsapp-automation-view">
      <div className="page-title-row">
        <div><p className="eyebrow">WhatsApp · Mensagens automáticas</p><h1>Mensagens automáticas</h1><p className="muted">Agenda comunicados para sócios com autorização ativa e número de telefone válido.</p></div>
      </div>
      {message && <div className="notice-banner" role="status">{message}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}

      {accessMode === "admin" && (
        <section className="panel form-panel whatsapp-config-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Integração segura</p><h2>WhatsApp Business</h2></div>
            <span className={configured ? "season-open-pill" : "member-inactive-pill"}>{configured ? "Ligado" : configured === null ? "A verificar…" : "Por configurar"}</span>
          </div>
          <p className="muted">O token fica guardado cifrado no Supabase Vault e nunca é devolvido à aplicação depois de guardado.</p>
          {!configured && !showConfig && <p className="privacy-hint">Para agendar envios, liga uma conta da WhatsApp Business Platform.</p>}
          {configured && !showConfig ? (
            <button type="button" className="button button-secondary" onClick={() => setShowConfig(true)}>Atualizar ligação</button>
          ) : (
            <form className="form-grid" onSubmit={(event) => void saveIntegration(event)}>
              <label className="field-wide">Token de acesso da WhatsApp Business<input type="password" autoComplete="new-password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} required minLength={20} maxLength={5000} /></label>
              <label className="field-wide">ID do número de telefone<input inputMode="numeric" value={phoneNumberId} onChange={(event) => setPhoneNumberId(event.target.value)} required pattern="[0-9]{5,30}" /></label>
              <p className="privacy-hint field-wide">O modelo aprovado no Meta Business Manager será selecionado em cada campanha. Usa apenas credenciais da conta do clube.</p>
              <div className="form-actions field-wide"><button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : configured ? "Atualizar integração" : "Ligar WhatsApp"}</button>{configured && <button type="button" className="button button-secondary" onClick={() => { setShowConfig(false); setAccessToken(""); setPhoneNumberId(""); }}>Cancelar</button>}</div>
            </form>
          )}
        </section>
      )}

      <form className="panel form-panel" onSubmit={(event) => void scheduleCampaign(event)}>
        <div className="panel-heading"><div><p className="eyebrow">Nova campanha</p><h2>Agendar WhatsApp</h2></div><span className="count-pill">{eligibleCount} elegíveis</span></div>
        {!configured && <p className="privacy-hint">Liga primeiro a integração WhatsApp Business para ativar o agendamento automático.</p>}
        <div className="form-grid">
          <label className="field-wide">Assunto<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={140} /></label>
          <label className="field-wide">Mensagem<textarea value={body} onChange={(event) => setBody(event.target.value)} required rows={4} maxLength={850} /></label>
          <label>Modelo aprovado<input value={templateName} onChange={(event) => setTemplateName(event.target.value)} required maxLength={512} placeholder="Ex.: aviso_clube" pattern="[a-z0-9_]{3,512}" /></label>
          <label>Idioma do modelo<select value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)}><option value="pt_PT">Português (Portugal)</option><option value="pt_BR">Português (Brasil)</option><option value="en">English</option></select></label>
          <label>Data e hora<input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} required /></label>
          <label>Tipo de destinatários<select value={audienceType} onChange={(event) => setAudienceType(event.target.value as MemberType | "")}><option value="">Todos os tipos</option>{memberTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
          <label>Equipa e época<select value={audienceTeamSeason} onChange={(event) => setAudienceTeamSeason(event.target.value)}><option value="">Todas as equipas</option>{teamSeasons.map((item) => <option key={item.id} value={item.id}>{item.teams?.name} · {item.seasons?.name}</option>)}</select></label>
          <label className="checkbox-field"><input type="checkbox" checked={activeOnly} onChange={(event) => setActiveOnly(event.target.checked)} />Só sócios ativos</label>
        </div>
        <p className="privacy-hint">O modelo aprovado tem de incluir uma variável de texto, {"{{1}}"}. O texto enviado é personalizado com o nome do sócio, assunto e mensagem. Contactos sem autorização ativa ou número válido ficam fora do envio.</p>
        <button className="button button-primary" disabled={busy || !configured || eligibleCount === 0}>{busy ? "A agendar…" : "Agendar envio automático"}</button>
      </form>

      <section className="panel form-panel table-panel">
        <div className="panel-heading"><div><p className="eyebrow">Fila e histórico</p><h2>Campanhas WhatsApp</h2></div><span className="count-pill">{campaigns.length}</span></div>
        {loading ? <div className="center-inline"><span className="loader" />A carregar campanhas…</div> : campaigns.length === 0 ? (
          <div className="empty-state"><strong>Ainda sem campanhas</strong><span>As mensagens agendadas e o histórico de envios vão aparecer aqui.</span></div>
        ) : (
          <div className="club-due-list">{campaigns.map((campaign) => {
            const rows = deliveryByCampaign.get(campaign.id) ?? [];
            const sent = rows.filter((item) => item.status === "sent").length;
            const failed = rows.filter((item) => item.status === "failed").length;
            const skipped = rows.filter((item) => item.status === "skipped").length;
            return (
              <article className="club-due-row whatsapp-campaign-row" key={campaign.id}>
                <div className="club-member-copy">
                  <span className="event-type">{statusLabels[campaign.status]} · {audienceLabel(campaign.audience_member_type)} · {campaign.active_only ? "só ativos" : "ativos e inativos"} · {teamLabel(campaign.team_season_id)}</span>
                  <strong>{campaign.title}</strong>
                  <small>{campaign.body}</small>
                  <small>Agendada: {formatDateTime(campaign.scheduled_at)} · Enviada: {formatDateTime(campaign.sent_at)}</small>
                  <small>Resultado: {sent} enviadas · {failed} falhadas · {skipped} ignoradas</small>
                  {campaign.send_error && <small className="form-error">{campaign.send_error}</small>}
                  {rows.length > 0 && <details className="whatsapp-delivery-details"><summary>Ver estado por sócio ({rows.length})</summary><ul>{rows.map((item, index) => {
                    const member = Array.isArray(item.member) ? item.member[0] ?? null : item.member;
                    return <li key={campaign.id + item.status + index}><span>N.º {member?.member_number ?? "—"} · {member?.full_name ?? "Sócio"}</span><span>{deliveryStatusLabels[item.status]}{item.last_error ? ` · ${item.last_error}` : ""}</span></li>;
                  })}</ul></details>}
                </div>
                {campaign.status === "scheduled" && <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void cancelCampaign(campaign)}>Cancelar</button>}
              </article>
            );
          })}</div>
        )}
      </section>
    </div>
  );
}

