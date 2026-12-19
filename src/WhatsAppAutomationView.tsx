import { useEffect, useMemo, useState } from "react";
import ActionDialog from "./ActionDialog";
import type { FormEvent, ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  csvCell,
  hasCurrentWhatsAppConsent,
  memberFinancialSummary,
  normalizeWhatsAppPhone,
  parseWhatsAppVariables,
  renderWhatsAppTemplate,
  selectWhatsAppRecipients,
  whatsappTemplateValues,
} from "./domain/whatsapp.js";

type MemberType = "associate" | "athlete" | "guardian" | "coach" | "other";
type Member = {
  id: string; full_name: string; member_number: number; member_type: MemberType;
  phone: string | null; team_season_id: string | null; active: boolean;
  date_of_birth: string | null; membership_renewal_date: string | null;
  whatsapp_opt_in_at: string | null; whatsapp_opt_out_at: string | null;
  whatsapp_opt_in_source: string | null; whatsapp_opt_in_purpose: string | null;
};
type Due = { id: string; member_id: string; season_id: string | null; description: string; amount: number; due_date: string; seasons?: { name: string } | { name: string }[] | null };
type Payment = { id: string; membership_due_id: string; amount: number; paid_at: string };
type TemplateCategory = "utility" | "marketing" | "authentication";
type TemplateStatus = "local" | "pending" | "approved" | "rejected" | "paused" | "disabled" | "archived";
type Template = {
  id: string; club_id: string; name: string; meta_name: string; language: string;
  category: TemplateCategory; body: string; status: TemplateStatus; meta_template_id: string | null;
  quality_score: string | null; approval_reason: string | null; revision: number; updated_at: string;
};
type AutomationType = "welcome" | "birthday" | "payment_confirmation" | "due_before" | "overdue_notice" | "monthly_overdue" | "annual_renewal";
type Automation = {
  id: string; club_id: string; trigger_type: AutomationType; enabled: boolean;
  template_id: string | null; time_local: string; days_offset: number; frequency_days: number;
  active_members_only: boolean;
};
type Rate = { id: string; country_calling_code: string; category: TemplateCategory; unit_rate: number; currency: string; effective_from: string };
type Settings = {
  phone_number_id: string; waba_id: string; display_phone_number: string | null;
  business_name: string | null; connected: boolean; last_verified_at: string | null;
  last_connection_error: string | null;
};
type Communication = {
  id: string; club_id: string; title: string; body: string; status: string;
  send_type: "manual" | "automation" | "test"; audience_filter: string;
  recipient_member_ids: string[]; template_id: string | null; template_revision: number | null;
  template_category: TemplateCategory | null; scheduled_at: string | null; sent_at: string | null;
  send_error: string | null; whatsapp_template_name: string | null;
  whatsapp_template_language: string | null; active_only: boolean; created_at: string;
};
type Delivery = {
  id: string; communication_id: string; member_id: string; phone_e164: string | null;
  status: "pending" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped" | "cancelled";
  attempts: number; provider_message_id: string | null; last_error: string | null;
  failure_code: string | null; rendered_message: string | null; sent_at: string | null;
  delivered_at: string | null; read_at: string | null; estimated_cost: number | null;
  cost_currency: string | null; created_at: string;
  member: { full_name: string; member_number: number } | { full_name: string; member_number: number }[] | null;
  communication: { title: string; send_type: string; template_category: TemplateCategory | null } | { title: string; send_type: string; template_category: TemplateCategory | null }[];
};
type TestMessage = { id: string; recipient_phone: string; provider_message_id: string | null; status: string; error_message: string | null; created_at: string };
type Page = "overview" | "send" | "automations" | "templates" | "history" | "settings";

const pages: { id: Page; label: string; icon: string }[] = [
  { id: "overview", label: "Painel geral", icon: "◫" },
  { id: "send", label: "Enviar mensagens", icon: "↗" },
  { id: "automations", label: "Automatizações", icon: "⟳" },
  { id: "templates", label: "Modelos de mensagens", icon: "▤" },
  { id: "history", label: "Histórico de envios", icon: "◷" },
  { id: "settings", label: "Configurações", icon: "⚙" },
];

const automationInfo: Record<AutomationType, { label: string; description: string }> = {
  welcome: { label: "Boas-vindas após inscrição", description: "Envia após o registo de um novo sócio, se esta regra estiver ativa." },
  birthday: { label: "Mensagem de aniversário", description: "Envia uma mensagem no dia do aniversário, à hora configurada." },
  payment_confirmation: { label: "Confirmação de pagamento", description: "Envia após a secretaria registar um pagamento de quota." },
  due_before: { label: "Lembrete antes do vencimento", description: "Envia o número de dias configurado antes do vencimento." },
  overdue_notice: { label: "Aviso de quotas em atraso", description: "Envia após o prazo quando ainda existe saldo por regularizar." },
  monthly_overdue: { label: "Lembrete mensal de quota", description: "Repete com a frequência escolhida enquanto existir saldo vencido." },
  annual_renewal: { label: "Renovação anual de sócio", description: "Usa a data de renovação registada na ficha do sócio." },
};

const categoryLabels: Record<TemplateCategory, string> = {
  utility: "Utilidade",
  marketing: "Marketing",
  authentication: "Autenticação",
};

const templateStatusLabels: Record<TemplateStatus, string> = {
  local: "Local · por submeter",
  pending: "Pendente na Meta",
  approved: "Aprovado pela Meta",
  rejected: "Rejeitado pela Meta",
  paused: "Pausado pela Meta",
  disabled: "Desativado na Meta",
  archived: "Arquivado",
};

const deliveryStatusLabels: Record<Delivery["status"], string> = {
  pending: "Agendada",
  sending: "Em processamento",
  sent: "Enviada",
  delivered: "Entregue",
  read: "Lida",
  failed: "Falhada",
  skipped: "Ignorada",
  cancelled: "Cancelada",
};

const testStatusLabels: Record<TestMessage["status"], string> = {
  sent: "Enviada · aceite pela Meta",
  delivered: "Entregue",
  read: "Lida",
  failed: "Falhada",
};

const campaignSelect = "id, club_id, title, body, status, send_type, audience_filter, recipient_member_ids, template_id, template_revision, template_category, scheduled_at, sent_at, send_error, whatsapp_template_name, whatsapp_template_language, active_only, created_at";
const deliverySelect = "id, communication_id, member_id, phone_e164, status, attempts, provider_message_id, last_error, failure_code, rendered_message, sent_at, delivered_at, read_at, estimated_cost, cost_currency, created_at, member:club_members!inner(full_name, member_number), communication:club_communications!inner(title, send_type, template_category)";

function formatDateTime(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "medium", timeStyle: "short" }) : "—";
}

function formatMoney(value: number | null | undefined) {
  return value == null ? "—" : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(value);
}

function slugifyTemplateName(value: string) {
  const slug = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return slug.slice(0, 512) || "modelo_clube";
}

function unwrap<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function SectionHeader({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail?: string; action?: ReactNode }) {
  return <div className="wa-section-heading"><div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2>{detail && <p className="muted">{detail}</p>}</div>{action}</div>;
}

function Notice({ tone = "info", children }: { tone?: "info" | "success" | "error"; children: ReactNode }) {
  return <div className={`wa-notice wa-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

export default function WhatsAppAutomationView({
  client, clubId, profileId, accessMode,
}: {
  client: SupabaseClient<any>; clubId: string; profileId: string;
  teamSeasons?: unknown[]; accessMode: "admin" | "secretary";
}) {
  const [page, setPage] = useState<Page>("overview");
  const [members, setMembers] = useState<Member[]>([]);
  const [dues, setDues] = useState<Due[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [campaigns, setCampaigns] = useState<Communication[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [rates, setRates] = useState<Rate[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [testMessages, setTestMessages] = useState<TestMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);

  const [recipientFilter, setRecipientFilter] = useState("active");
  const [recipientSearch, setRecipientSearch] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<"now" | "scheduled">("now");
  const [scheduledAt, setScheduledAt] = useState("");

  const [editingTemplateId, setEditingTemplateId] = useState("");
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateCategory, setTemplateCategory] = useState<TemplateCategory>("utility");
  const [templateLanguage, setTemplateLanguage] = useState("pt_PT");
  const [templateBody, setTemplateBody] = useState("");

  const [accessToken, setAccessToken] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testTemplateId, setTestTemplateId] = useState("");
  const [testOptInConfirmed, setTestOptInConfirmed] = useState(false);
  const [rateForm, setRateForm] = useState<Record<TemplateCategory, string>>({ utility: "", marketing: "", authentication: "" });
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState<"all" | Delivery["status"]>("all");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      const results = await Promise.all([
        client.from("club_members").select("id, full_name, member_number, member_type, phone, team_season_id, active, date_of_birth, membership_renewal_date, whatsapp_opt_in_at, whatsapp_opt_out_at, whatsapp_opt_in_source, whatsapp_opt_in_purpose").eq("club_id", clubId).order("full_name"),
        client.from("membership_dues").select("id, member_id, season_id, description, amount, due_date, seasons(name)").eq("club_id", clubId),
        client.from("member_payments").select("id, membership_due_id, amount, paid_at").eq("club_id", clubId).order("paid_at", { ascending: false }),
        client.from("club_communications").select(campaignSelect).eq("club_id", clubId).order("created_at", { ascending: false }).limit(500),
        client.from("club_message_deliveries").select(deliverySelect).eq("club_id", clubId).order("created_at", { ascending: false }).limit(2000),
        client.from("whatsapp_templates").select("id, club_id, name, meta_name, language, category, body, status, meta_template_id, quality_score, approval_reason, revision, updated_at").eq("club_id", clubId).order("created_at", { ascending: false }),
        client.from("club_whatsapp_automations").select("id, club_id, trigger_type, enabled, template_id, time_local, days_offset, frequency_days, active_members_only").eq("club_id", clubId).order("trigger_type"),
        client.from("club_whatsapp_rates").select("id, country_calling_code, category, unit_rate, currency, effective_from").eq("club_id", clubId).order("effective_from", { ascending: false }),
        client.from("club_whatsapp_settings").select("phone_number_id, waba_id, display_phone_number, business_name, connected, last_verified_at, last_connection_error").eq("club_id", clubId).maybeSingle(),
        client.from("club_whatsapp_test_messages").select("id, recipient_phone, provider_message_id, status, error_message, created_at").eq("club_id", clubId).order("created_at", { ascending: false }).limit(100),
      ]);
      if (!active) return;
      const failed = results.find((result) => result.error);
      if (failed?.error) setError("Não foi possível carregar todos os dados de WhatsApp. Confirma as permissões e tenta novamente.");
      const [memberResult, dueResult, paymentResult, campaignResult, deliveryResult, templateResult, automationResult, rateResult, settingsResult, testResult] = results;
      setMembers((memberResult.data ?? []) as Member[]);
      setDues(((dueResult.data ?? []) as unknown as Due[]).map((due) => ({ ...due, amount: Number(due.amount) })));
      setPayments(((paymentResult.data ?? []) as Payment[]).map((payment) => ({ ...payment, amount: Number(payment.amount) })));
      setCampaigns((campaignResult.data ?? []) as Communication[]);
      setDeliveries(((deliveryResult.data ?? []) as unknown as Delivery[]).map((item) => ({
        ...item,
        member: unwrap(item.member),
        communication: unwrap(item.communication) ?? { title: "Mensagem", send_type: "manual", template_category: null },
      })));
      setTemplates((templateResult.data ?? []) as Template[]);
      setAutomations((automationResult.data ?? []) as Automation[]);
      const rateRows = (rateResult.data ?? []) as Rate[];
      setRates(rateRows);
      setSettings((settingsResult.data ?? null) as Settings | null);
      setTestMessages((testResult.data ?? []) as TestMessage[]);
      setRateForm((current) => ({
        ...current,
        ...Object.fromEntries((["utility", "marketing", "authentication"] as TemplateCategory[]).map((category) => {
          const currentRate = rateRows.find((rate) => rate.country_calling_code === "351" && rate.category === category);
          return [category, currentRate ? String(currentRate.unit_rate) : ""];
        })),
      }));
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [client, clubId, reloadCounter]);

  const associateMembers = useMemo(() => members.filter((member) => member.member_type === "associate"), [members]);
  const filteredMembers = useMemo(() => selectWhatsAppRecipients({
    members: associateMembers,
    dues,
    payments,
    filter: recipientFilter,
    selectedIds: selectedMemberIds,
    search: recipientSearch,
  }), [associateMembers, dues, payments, recipientFilter, selectedMemberIds, recipientSearch]);
  const eligibleRecipients = useMemo(() => filteredMembers.filter((member) =>
    hasCurrentWhatsAppConsent(member) && Boolean(normalizeWhatsAppPhone(member.phone))), [filteredMembers]);
  const selectedTemplate = templates.find((template) => template.id === selectedTemplateId) ?? null;
  const sampleMember = eligibleRecipients[0] ?? associateMembers[0] ?? null;
  const previewText = useMemo(() => {
    if (!selectedTemplate || !sampleMember) return selectedTemplate?.body ?? "Escolhe um modelo aprovado para pré-visualizar a mensagem.";
    const summary = memberFinancialSummary(sampleMember.id, dues, payments);
    try { return renderWhatsAppTemplate(selectedTemplate.body, whatsappTemplateValues(sampleMember, summary)); }
    catch { return selectedTemplate.body; }
  }, [selectedTemplate, sampleMember, dues, payments]);
  const selectedEstimate = useMemo(() => {
    if (!selectedTemplate) return null;
    let total = 0;
    let priced = 0;
    for (const member of eligibleRecipients) {
      const phone = normalizeWhatsAppPhone(member.phone);
      const matching = rates.filter((rate) => phone?.startsWith(`+${rate.country_calling_code}`) && rate.category === selectedTemplate.category)
        .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
      if (matching) { total += Number(matching.unit_rate); priced += 1; }
    }
    return { total, priced };
  }, [eligibleRecipients, rates, selectedTemplate]);

  const estimatedMonthlyCost = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(now));
    const monthly = deliveries.filter((delivery) => {
      const status = delivery.status === "delivered" || delivery.status === "read";
      return status && delivery.created_at >= monthStart.toISOString() && delivery.estimated_cost != null;
    });
    return monthly.length ? monthly.reduce((sum, delivery) => sum + Number(delivery.estimated_cost ?? 0), 0) : null;
  }, [deliveries]);

  const messageCounts = useMemo(() => ({
    sent: deliveries.filter((item) => ["sent", "delivered", "read"].includes(item.status)).length,
    delivered: deliveries.filter((item) => ["delivered", "read"].includes(item.status)).length,
    read: deliveries.filter((item) => item.status === "read").length,
    failed: deliveries.filter((item) => item.status === "failed").length,
    scheduled: campaigns.filter((item) => item.status === "scheduled").length,
  }), [deliveries, campaigns]);

  function reportError(text: string) { setError(text); setNotice(""); }
  function reportSuccess(text: string) { setNotice(text); setError(""); }
  function reload() { setReloadCounter((value) => value + 1); }

  async function invokeAction(action: string, payload: Record<string, unknown> = {}) {
    const result = await client.functions.invoke("whatsapp-automation", { body: { action, club_id: clubId, ...payload } });
    if (result.error || result.data?.error) throw new Error(result.data?.error ?? "Não foi possível concluir a operação WhatsApp.");
    return result.data;
  }

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!settings?.connected) { reportError("Testa e guarda primeiro a ligação à Meta."); return; }
    if (!selectedTemplate || selectedTemplate.status !== "approved") { reportError("Escolhe um modelo aprovado pela Meta."); return; }
    if (!eligibleRecipients.length) { reportError("Este segmento não tem sócios com autorização ativa e número válido."); return; }
    let variables: string[];
    try { variables = parseWhatsAppVariables(selectedTemplate.body); }
    catch (cause) { reportError(cause instanceof Error ? cause.message : "O modelo contém variáveis inválidas."); return; }
    if (deliveryMode === "scheduled") {
      const sendAt = new Date(scheduledAt);
      if (!scheduledAt || Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 60_000) {
        reportError("Escolhe uma data e hora futuras, com pelo menos um minuto de antecedência."); return;
      }
    }
    const plannedAt = deliveryMode === "now" ? new Date(Date.now() + 15_000) : new Date(scheduledAt);
    const prompt = deliveryMode === "now"
      ? `Enviar agora uma mensagem individual a ${eligibleRecipients.length} sócio(s)? A Meta poderá cobrar pelas mensagens entregues.`
      : `Agendar o envio individual a ${eligibleRecipients.length} sócio(s) para ${formatDateTime(plannedAt.toISOString())}?`;
    if (!window.confirm(prompt)) return;
    setBusy(true);
    const body = {
      club_id: clubId,
      title: selectedTemplate.name,
      body: selectedTemplate.body,
      audience_member_type: "associate",
      audience_filter: recipientFilter,
      recipient_member_ids: eligibleRecipients.map((member) => member.id),
      active_only: recipientFilter === "active",
      status: "scheduled",
      scheduled_at: plannedAt.toISOString(),
      whatsapp_template_name: selectedTemplate.meta_name,
      whatsapp_template_language: selectedTemplate.language,
      template_id: selectedTemplate.id,
      template_revision: selectedTemplate.revision,
      template_category: selectedTemplate.category,
      send_type: "manual",
      created_by: profileId,
      template_variables: variables,
    };
    const { error: insertError } = await client.from("club_communications").insert(body);
    setBusy(false);
    if (insertError) { reportError("Não foi possível guardar a campanha. Confirma as permissões e tenta novamente."); return; }
    reportSuccess(deliveryMode === "now"
      ? `Envio registado para ${eligibleRecipients.length} sócio(s). A fila do servidor inicia o envio no próximo ciclo.`
      : `Mensagem agendada para ${formatDateTime(plannedAt.toISOString())}.`);
    setSelectedMemberIds([]);
    setScheduledAt("");
    reload();
  }

  async function testConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await invokeAction("test_connection", {
        access_token: accessToken.trim(), phone_number_id: phoneNumberId.trim(), waba_id: wabaId.trim(),
      });
      reportSuccess(`Ligação validada: ${result.display_phone_number ?? phoneNumberId} · ${result.business_name ?? "WhatsApp Business"}. Guarda a configuração para ativar a fila e os webhooks.`);
    } catch (cause) { reportError(cause instanceof Error ? cause.message : "Não foi possível validar a ligação."); }
    setBusy(false);
  }

  async function saveIntegration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await invokeAction("configure", {
        access_token: accessToken.trim(), phone_number_id: phoneNumberId.trim(), waba_id: wabaId.trim(),
        verify_token: verifyToken.trim(), app_secret: appSecret.trim(),
      });
      setAccessToken(""); setPhoneNumberId(""); setWabaId(""); setVerifyToken(""); setAppSecret("");
      reportSuccess(`Ligação guardada com segurança. A rotina do servidor está ativa; campanhas e automatizações continuam sujeitas a autorização, modelo aprovado e regras desligadas.`);
      if (result?.settings) setSettings(result.settings as Settings);
      reload();
    } catch (cause) { reportError(cause instanceof Error ? cause.message : "Não foi possível guardar as credenciais."); }
    setBusy(false);
  }

  async function sendTestMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!testOptInConfirmed) { reportError("Confirma que o titular do número autorizou receber esta mensagem de teste."); return; }
    const normalized = normalizeWhatsAppPhone(testPhone);
    if (!normalized) { reportError("Indica um número válido com indicativo internacional ou um número português de 9 dígitos."); return; }
    const template = templates.find((item) => item.id === testTemplateId);
    if (!template || template.status !== "approved") { reportError("Escolhe um modelo aprovado pela Meta."); return; }
    if (!window.confirm(`Enviar uma mensagem de teste para ${normalized}? Este envio é real e pode ter custo.`)) return;
    setBusy(true);
    try {
      await invokeAction("test_message", {
        phone: normalized, template_id: template.id, recipient_opt_in_confirmed: true,
      });
      reportSuccess("Pedido de teste aceite pela Meta. A confirmação de entrega aparece no histórico assim que chegar o webhook.");
      setTestPhone(""); setTestOptInConfirmed(false); reload();
    } catch (cause) { reportError(cause instanceof Error ? cause.message : "O envio de teste falhou."); }
    setBusy(false);
  }

  async function saveRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const effectiveFrom = new Date().toISOString().slice(0, 10);
    for (const category of ["utility", "marketing", "authentication"] as TemplateCategory[]) {
      const value = rateForm[category].trim();
      const current = rates.find((rate) => rate.country_calling_code === "351" && rate.category === category && rate.effective_from === effectiveFrom);
      if (!value) {
        if (current) await client.from("club_whatsapp_rates").delete().eq("id", current.id);
        continue;
      }
      const numeric = Number(value.replace(",", "."));
      if (!Number.isFinite(numeric) || numeric < 0) { setBusy(false); reportError("As tarifas devem ser valores iguais ou superiores a zero."); return; }
      const { error: rateError } = await client.from("club_whatsapp_rates").upsert({
        club_id: clubId, country_calling_code: "351", category, unit_rate: numeric,
        currency: "EUR", effective_from: effectiveFrom, updated_by: profileId,
      }, { onConflict: "club_id,country_calling_code,category,effective_from" });
      if (rateError) { setBusy(false); reportError("Não foi possível guardar as tarifas. Confirma as permissões."); return; }
    }
    setBusy(false); reportSuccess("Tarifas de referência guardadas. Atualiza os valores quando a Meta publicar uma nova tabela."); reload();
  }

  function startTemplateEdit(template?: Template) {
    setTemplateEditorOpen(true);
    setEditingTemplateId(template?.id ?? "");
    setTemplateName(template?.name ?? "");
    setTemplateCategory(template?.category ?? "utility");
    setTemplateLanguage(template?.language ?? "pt_PT");
    setTemplateBody(template?.body ?? "");
  }

  function closeTemplateEditor() {
    setTemplateEditorOpen(false);
    setEditingTemplateId("");
    setTemplateName("");
    setTemplateCategory("utility");
    setTemplateLanguage("pt_PT");
    setTemplateBody("");
  }

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    const trimmedName = templateName.trim();
    const trimmedBody = templateBody.trim();
    if (!trimmedName || !trimmedBody) return;
    try { parseWhatsAppVariables(trimmedBody); }
    catch (cause) { reportError(cause instanceof Error ? cause.message : "Modelo inválido."); return; }
    const previous = templates.find((item) => item.id === editingTemplateId);
    const metaName = `${slugifyTemplateName(trimmedName)}${previous?.meta_template_id ? `_v${previous.revision + 1}` : ""}`.slice(0, 512);
    setBusy(true);
    const values = {
      club_id: clubId, name: trimmedName, meta_name: metaName,
      language: templateLanguage, category: templateCategory, body: trimmedBody,
      status: "local", meta_template_id: null, quality_score: null, approval_reason: null,
      revision: previous ? previous.revision + 1 : 1, created_by: profileId, updated_at: new Date().toISOString(),
    };
    const result = editingTemplateId
      ? await client.from("whatsapp_templates").update(values).eq("id", editingTemplateId).eq("club_id", clubId)
      : await client.from("whatsapp_templates").insert(values);
    setBusy(false);
    if (result.error) { reportError("Não foi possível guardar o modelo. O nome Meta pode já estar a ser usado."); return; }
    closeTemplateEditor(); reportSuccess(previous?.meta_template_id ? `Modelo guardado como nova revisão Meta “${metaName}”. O modelo anterior continua no WhatsApp Business Manager.` : "Modelo local guardado."); reload();
  }

  async function duplicateTemplate(template: Template) {
    const name = `${template.name} (cópia)`;
    const metaName = `${slugifyTemplateName(template.name)}_copia_${Date.now().toString().slice(-6)}`.slice(0, 512);
    const { error: insertError } = await client.from("whatsapp_templates").insert({
      club_id: clubId, name, meta_name: metaName, language: template.language,
      category: template.category, body: template.body, status: "local", revision: 1, created_by: profileId,
    });
    if (insertError) { reportError("Não foi possível duplicar o modelo."); return; }
    reportSuccess("Modelo duplicado como rascunho local."); reload();
  }

  async function deleteTemplate(template: Template) {
    const note = template.meta_template_id ? " O modelo aprovado na Meta não será apagado." : "";
    if (!window.confirm(`Apagar o modelo local “${template.name}”?${note}`)) return;
    const { error: deleteError } = await client.from("whatsapp_templates").delete().eq("id", template.id).eq("club_id", clubId);
    if (deleteError) { reportError("Não foi possível apagar o modelo local."); return; }
    if (editingTemplateId === template.id) closeTemplateEditor();
    reportSuccess("Modelo local apagado."); reload();
  }

  async function submitTemplate(template: Template) {
    setBusy(true); setError(""); setNotice("");
    try { await invokeAction("submit_template", { template_id: template.id }); reportSuccess("Modelo submetido à Meta. O estado atualiza após resposta ou webhook."); reload(); }
    catch (cause) { reportError(cause instanceof Error ? cause.message : "Não foi possível submeter o modelo."); }
    setBusy(false);
  }

  async function syncTemplates() {
    setBusy(true); setError(""); setNotice("");
    try { const result = await invokeAction("sync_templates"); reportSuccess(`${result?.updated ?? 0} estado(s) de modelo sincronizado(s) com a Meta.`); reload(); }
    catch (cause) { reportError(cause instanceof Error ? cause.message : "Não foi possível sincronizar modelos."); }
    setBusy(false);
  }

  async function saveAutomation(event: FormEvent<HTMLFormElement>, automation: Automation) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    const templateId = String(form.get("template_id") ?? "") || null;
    const enabled = form.get("enabled") === "on";
    const template = templates.find((item) => item.id === templateId);
    if (enabled && (!settings?.connected || template?.status !== "approved")) {
      setBusy(false); reportError("Para ativar uma automatização, liga a Meta e escolhe um modelo aprovado."); return;
    }
    const result = await client.from("club_whatsapp_automations").update({
      enabled,
      template_id: templateId,
      time_local: String(form.get("time_local") ?? "09:00"),
      days_offset: Number(form.get("days_offset") ?? 0),
      frequency_days: Number(form.get("frequency_days") ?? 30),
      active_members_only: true,
      updated_at: new Date().toISOString(),
    }).eq("id", automation.id).eq("club_id", clubId).select("id").maybeSingle();
    setBusy(false);
    if (result.error || !result.data) { reportError("Não foi possível guardar esta automatização."); return; }
    reportSuccess(enabled ? "Automatização ativa. O servidor verifica os eventos sem depender de a aplicação estar aberta." : "Automatização desativada."); reload();
  }

  async function cancelCampaign(campaign: Communication) {
    if (!window.confirm(`Cancelar “${campaign.title}”? Só é possível cancelar mensagens ainda agendadas.`)) return;
    const { error: updateError } = await client.from("club_communications").update({ status: "cancelled" })
      .eq("id", campaign.id).eq("club_id", clubId).eq("status", "scheduled");
    if (updateError) { reportError("Não foi possível cancelar a campanha."); return; }
    reportSuccess("Campanha cancelada."); reload();
  }

  async function retryDelivery(delivery: Delivery) {
    if (delivery.failure_code === "delivery_unknown") {
      reportError("A Meta não confirmou se esta mensagem foi aceite. Não a voltei a enviar para evitar uma duplicação."); return;
    }
    if (!window.confirm(`Repetir apenas a mensagem falhada para ${unwrap(delivery.member)?.full_name ?? delivery.phone_e164}?`)) return;
    setBusy(true);
    try { await invokeAction("retry_delivery", { delivery_id: delivery.id }); reportSuccess("Reenvio seguro colocado na fila. O envio original foi rejeitado pela Meta."); reload(); }
    catch (cause) { reportError(cause instanceof Error ? cause.message : "Não foi possível repetir o envio."); }
    setBusy(false);
  }

  function exportHistory() {
    const header = ["Sócio", "N.º de sócio", "Telemóvel", "Mensagem", "Data", "Tipo", "Estado", "Motivo de erro"];
    const rows = visibleHistory.map((item) => {
      const member = unwrap(item.member);
      const campaign = unwrap(item.communication);
      return [member?.full_name ?? "Teste", member?.member_number ?? "", item.phone_e164 ?? "", item.rendered_message ?? "", item.created_at, campaign?.send_type ?? "manual", deliveryStatusLabels[item.status], item.last_error ?? ""];
    });
    const statusLabels = { sent: "Enviada", delivered: "Entregue", read: "Lida", failed: "Falhada" } as const;
    const testRows = testMessages
      .filter((item) => historyStatus === "all" || item.status === historyStatus)
      .filter((item) => !historySearch.trim() || item.recipient_phone.toLocaleLowerCase("pt-PT").includes(historySearch.trim().toLocaleLowerCase("pt-PT")))
      .map((item) => ["Teste", "", item.recipient_phone, "", item.created_at, "test", statusLabels[item.status as keyof typeof statusLabels] ?? item.status, item.error_message ?? ""]);
    const csv = [header, ...rows, ...testRows].map((row) => row.map(csvCell).join(";")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    link.download = `historico-whatsapp-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click(); URL.revokeObjectURL(link.href);
  }

  const visibleHistory = useMemo(() => deliveries.filter((item) => {
    if (historyStatus !== "all" && item.status !== historyStatus) return false;
    if (!historySearch.trim()) return true;
    const member = unwrap(item.member);
    const text = `${member?.full_name ?? ""} ${member?.member_number ?? ""} ${item.phone_e164 ?? ""} ${item.rendered_message ?? ""}`.toLocaleLowerCase("pt-PT");
    return text.includes(historySearch.trim().toLocaleLowerCase("pt-PT"));
  }), [deliveries, historyStatus, historySearch]);

  const callbackUrl = `${import.meta.env.VITE_SUPABASE_URL ?? "https://xpeazqselpfuklkzbobc.supabase.co"}/functions/v1/whatsapp-automation`;

  return (
    <div className="page-stack whatsapp-automation-view">
      <div className="page-title-row"><div><p className="eyebrow">Comunicações · WhatsApp Business</p><h1>WhatsApp</h1><p className="muted">Mensagens individuais, automatizações e estados confirmados pela Meta.</p></div><span className={settings?.connected ? "season-open-pill" : "member-inactive-pill"}>{settings?.connected ? `Ligado${settings.display_phone_number ? ` · ${settings.display_phone_number}` : ""}` : "Por configurar"}</span></div>
      <nav className="wa-page-navigation" aria-label="Páginas WhatsApp">
        {pages.map((item) => <button key={item.id} type="button" className={page === item.id ? "active" : ""} onClick={() => setPage(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}
      </nav>
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {loading ? <div className="center-inline"><span className="loader" />A carregar WhatsApp…</div> : (
        <>
          {page === "overview" && <section className="wa-page-content">
            <SectionHeader eyebrow="Estado do canal" title="Painel geral" detail={settings?.connected ? `${settings.business_name ?? "WhatsApp Business"} · verificado ${formatDateTime(settings.last_verified_at)}` : "Liga e valida a conta Meta para desbloquear envios."} action={<button type="button" className="button button-secondary" onClick={() => setPage("settings")}>Configurar canal</button>} />
            <div className="wa-metric-grid">
              <Metric label="Mensagens aceites" value={messageCounts.sent} />
              <Metric label="Entregues" value={messageCounts.delivered} />
              <Metric label="Lidas" value={messageCounts.read} />
              <Metric label="Falhadas" value={messageCounts.failed} />
              <Metric label="Agendadas" value={messageCounts.scheduled} />
              <Metric label="Custo estimado · mês" value={formatMoney(estimatedMonthlyCost)} />
            </div>
            <div className="wa-overview-grid">
              <section className="panel form-panel"><SectionHeader eyebrow="Entrega" title="Taxa de entrega" /><div className="wa-delivery-rate"><strong>{messageCounts.sent ? `${Math.round((messageCounts.delivered / messageCounts.sent) * 100)}%` : "—"}</strong><span>{messageCounts.delivered} entregues de {messageCounts.sent} mensagens aceites</span></div><p className="privacy-hint">Os estados “Entregue” e “Lida” são atualizados pelos webhooks da Meta.</p></section>
              <section className="panel form-panel"><SectionHeader eyebrow="Próximas execuções" title="Automatizações ativas" />{automations.filter((item) => item.enabled).length ? <div className="wa-next-list">{automations.filter((item) => item.enabled).map((item) => <div key={item.id}><strong>{automationInfo[item.trigger_type].label}</strong><span>Todos os dias a partir das {item.time_local.slice(0, 5)} · hora de Lisboa</span></div>)}</div> : <div className="empty-state"><strong>Sem automatizações ativas</strong><span>As regras começam desligadas. Ativa apenas as que pretendes usar.</span></div>}<button type="button" className="button button-secondary" onClick={() => setPage("automations")}>Gerir automatizações</button></section>
            </div>
            {settings?.last_connection_error && <Notice tone="error">Última verificação: {settings.last_connection_error}</Notice>}
          </section>}

          {page === "send" && <section className="wa-page-content">
            <SectionHeader eyebrow="Campanha individual" title="Enviar mensagens" detail="Cada sócio recebe a sua mensagem personalizada através de um modelo aprovado." />
            <form className="panel form-panel wa-send-form" onSubmit={(event) => void createCampaign(event)}>
              <div className="form-grid">
                <label>Destinatários<select value={recipientFilter} onChange={(event) => setRecipientFilter(event.target.value)}><option value="all">Todos os sócios</option><option value="active">Sócios ativos</option><option value="inactive">Sócios inativos</option><option value="arrears">Sócios com quotas em atraso</option><option value="regularized">Sócios com quotas regularizadas</option><option value="birthdays">Sócios aniversariantes de hoje</option><option value="selected">Seleção individual / múltipla</option></select></label>
                <label>Pesquisar sócio<input value={recipientSearch} onChange={(event) => setRecipientSearch(event.target.value)} placeholder="Nome ou número de sócio" /></label>
                <label className="field-wide">Modelo aprovado<select value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)} required><option value="">Seleciona um modelo</option>{templates.filter((item) => item.status === "approved").map((item) => <option key={item.id} value={item.id}>{item.name} · {categoryLabels[item.category]} · {item.language}</option>)}</select></label>
              </div>
              <div className="wa-recipient-summary"><div><strong>{filteredMembers.length}</strong><span>sócios no segmento</span></div><div><strong>{eligibleRecipients.length}</strong><span>com autorização e número válido</span></div>{selectedEstimate && <div><strong>{selectedEstimate.priced > 0 ? formatMoney(selectedEstimate.total) : "—"}</strong><span>{selectedEstimate.priced ? `estimativa parcial · tarifa disponível para ${selectedEstimate.priced}/${eligibleRecipients.length}` : "sem tarifa Meta configurada"}</span></div>}</div>
              <div className="wa-recipient-list">
                {(recipientFilter === "selected" ? associateMembers.filter((member) => !recipientSearch.trim() || `${member.full_name} ${member.member_number}`.toLocaleLowerCase("pt-PT").includes(recipientSearch.trim().toLocaleLowerCase("pt-PT"))) : filteredMembers).map((member) => {
                  const eligible = hasCurrentWhatsAppConsent(member) && Boolean(normalizeWhatsAppPhone(member.phone));
                  const checked = selectedMemberIds.includes(member.id);
                  return <label className={`wa-recipient-row ${!eligible ? "wa-recipient-ineligible" : ""}`} key={member.id}><input type="checkbox" checked={checked} onChange={(event) => setSelectedMemberIds((current) => event.target.checked ? [...new Set([...current, member.id])] : current.filter((id) => id !== member.id))} /><span><strong>{member.full_name}</strong><small>N.º {member.member_number} · {member.active ? "Ativo" : "Inativo"} · {member.phone ?? "Sem telefone"}</small></span><span className={eligible ? "season-open-pill" : "member-inactive-pill"}>{eligible ? "Elegível" : !hasCurrentWhatsAppConsent(member) ? "Sem autorização completa" : "Telefone inválido"}</span></label>;
                })}
                {!filteredMembers.length && <div className="empty-state"><strong>Sem sócios neste segmento</strong><span>Altera o filtro ou a pesquisa.</span></div>}
              </div>
              <div className="wa-send-preview-grid">
                <div className="wa-chat-preview"><div className="wa-chat-header"><span className="wa-chat-avatar">GD</span><span><strong>Grupo Desportivo de Gémeos</strong><small>WhatsApp Business</small></span></div><div className="wa-chat-body"><article>{previewText}<time>pré-visualização</time></article></div></div>
                <div className="wa-send-options"><p className="eyebrow">Quando enviar</p><label className="wa-radio-row"><input type="radio" checked={deliveryMode === "now"} onChange={() => setDeliveryMode("now")} />Enviar imediatamente</label><label className="wa-radio-row"><input type="radio" checked={deliveryMode === "scheduled"} onChange={() => setDeliveryMode("scheduled")} />Agendar data e hora</label>{deliveryMode === "scheduled" && <label>Data e hora<input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} required /></label>}<p className="privacy-hint">Fuso horário: Portugal continental (Europe/Lisbon). O servidor só envia no momento escolhido.</p></div>
              </div>
              {!settings?.connected && <Notice>Configura e testa primeiro a ligação à Meta. Ainda não há envios reais ativos.</Notice>}
              <p className="privacy-hint">A campanha guarda uma lista de destinatários. Antes de cada envio, o servidor confirma novamente consentimento, telefone e estado das quotas. Só é enviado se existir autorização registada com origem e finalidade.</p>
              <button className="button button-primary" disabled={busy || !settings?.connected || !eligibleRecipients.length || selectedTemplate?.status !== "approved"}>{busy ? "A guardar…" : deliveryMode === "now" ? "Confirmar envio" : "Agendar mensagem"}</button>
            </form>
          </section>}

          {page === "automations" && <section className="wa-page-content">
            <SectionHeader eyebrow="Regras no servidor" title="Automatizações" detail="Todas começam desligadas. A hora usa Europe/Lisbon e o processamento continua mesmo com a aplicação fechada." />
            <div className="wa-automation-list">{automations.map((automation) => <AutomationCard key={automation.id} automation={automation} templates={templates} busy={busy} onSave={saveAutomation} />)}</div>
          </section>}

          {page === "templates" && <section className="wa-page-content">
            <SectionHeader eyebrow="Modelos Meta" title="Modelos de mensagens" detail="Edita modelos locais, submete-os para análise e sincroniza o estado de aprovação." action={<div className="wa-heading-actions"><button type="button" className="button button-secondary" disabled={busy || !settings?.connected} onClick={() => void syncTemplates()}>Sincronizar Meta</button><button type="button" className="button button-primary" onClick={() => startTemplateEdit()}>Novo modelo</button></div>} />
            {templateEditorOpen ? <ActionDialog label="Editor de modelo" onClose={closeTemplateEditor}><form className="panel form-panel" onSubmit={(event) => void saveTemplate(event)}>
              <div className="panel-heading"><div><p className="eyebrow">Editor local</p><h3>{editingTemplateId ? "Editar modelo" : "Criar modelo"}</h3></div><button type="button" className="button button-secondary" onClick={closeTemplateEditor}>Fechar editor</button></div>
              <div className="form-grid"><label>Nome interno<input value={templateName} onChange={(event) => setTemplateName(event.target.value)} required maxLength={100} /></label><label>Categoria<select value={templateCategory} onChange={(event) => setTemplateCategory(event.target.value as TemplateCategory)}>{Object.entries(categoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Idioma<select value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)}><option value="pt_PT">Português (Portugal)</option><option value="en_US">English (US)</option><option value="pt_BR">Português (Brasil)</option></select></label><label className="field-wide">Texto do modelo<textarea value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} required rows={7} maxLength={1024} /></label></div>
              <div className="wa-variable-chips"><span>Variáveis permitidas:</span>{["nome", "primeiro_nome", "numero_socio", "valor_divida", "ano_quota", "data_pagamento", "data_vencimento"].map((key) => <button key={key} type="button" onClick={() => setTemplateBody((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}{{${key}}}`)}>{`{{${key}}}`}</button>)}</div>
              <p className="privacy-hint">A Meta recebe variáveis posicionais ({"{{1}}"}, {"{{2}}"}). O utilizador continua a trabalhar com nomes como {"{{primeiro_nome}}"}. A categoria pode ser alterada pela Meta durante a análise.</p>
              <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar modelo local"}</button>
            </form></ActionDialog> : null}
            <div className="wa-template-grid">{templates.map((template) => {
              let variables = [] as string[];
              try { variables = parseWhatsAppVariables(template.body); } catch { /* malformed existing templates are shown for correction */ }
              return <article className="panel wa-template-card" key={template.id}><div className="wa-template-card-top"><span className={`wa-template-status wa-status-${template.status}`}>{templateStatusLabels[template.status]}</span><span className="event-type">{categoryLabels[template.category]} · {template.language}</span></div><h3>{template.name}</h3><small className="muted">Meta: {template.meta_name} · revisão {template.revision}</small><p className="wa-template-body">{template.body}</p><div className="wa-template-meta"><span>{variables.length ? variables.map((key) => `{{${key}}}`).join(" · ") : "Sem variáveis"}</span>{template.quality_score && <span>Qualidade: {template.quality_score}</span>}{template.approval_reason && <small className="form-error">{template.approval_reason}</small>}</div><div className="wa-card-actions"><button type="button" className="button button-secondary button-small" onClick={() => startTemplateEdit(template)}>Editar</button><button type="button" className="button button-secondary button-small" onClick={() => void duplicateTemplate(template)}>Duplicar</button>{template.status !== "approved" && <button type="button" className="button button-secondary button-small" disabled={busy || !settings?.connected || !["local", "rejected"].includes(template.status)} onClick={() => void submitTemplate(template)}>Submeter à Meta</button>}<button type="button" className="button button-danger button-small" onClick={() => void deleteTemplate(template)}>Apagar local</button></div></article>;
            })}</div>
            {!templates.length && <div className="empty-state"><strong>Sem modelos locais</strong><span>Cria o primeiro modelo e submete-o à Meta para aprovação.</span></div>}
          </section>}

          {page === "history" && <section className="wa-page-content">
            <SectionHeader eyebrow="Rastreabilidade" title="Histórico de envios" detail={`${visibleHistory.length} registo(s) nesta vista.`} action={<button type="button" className="button button-secondary" onClick={exportHistory}>Exportar para Excel (CSV)</button>} />
            <div className="wa-history-filters"><label>Pesquisar<input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} placeholder="Nome, número, telefone ou texto" /></label><label>Estado<select value={historyStatus} onChange={(event) => setHistoryStatus(event.target.value as typeof historyStatus)}><option value="all">Todos os estados</option>{Object.entries(deliveryStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
            <div className="panel wa-history-table-wrap"><table className="wa-history-table"><thead><tr><th>Sócio</th><th>Mensagem</th><th>Data</th><th>Tipo</th><th>Estado</th><th>Detalhe</th></tr></thead><tbody>{visibleHistory.map((item) => {
              const member = unwrap(item.member);
              const campaign = unwrap(item.communication);
              const canRetry = item.status === "failed" && item.failure_code !== "delivery_unknown" && campaign?.send_type !== "test";
              return <tr key={item.id}><td><strong>{member?.full_name ?? "Mensagem de teste"}</strong><small>{member ? `N.º ${member.member_number}` : item.phone_e164}</small></td><td><span className="wa-history-message">{item.rendered_message ?? "—"}</span><small>{item.phone_e164}</small></td><td>{formatDateTime(item.created_at)}{item.sent_at && <small>Enviada: {formatDateTime(item.sent_at)}</small>}{item.delivered_at && <small>Entregue: {formatDateTime(item.delivered_at)}</small>}{item.read_at && <small>Lida: {formatDateTime(item.read_at)}</small>}</td><td>{campaign?.send_type === "automation" ? "Automatização" : campaign?.send_type === "test" ? "Teste" : "Manual"}</td><td><span className={`wa-delivery-status wa-delivery-${item.status}`}>{deliveryStatusLabels[item.status]}</span></td><td>{item.last_error && <small className="form-error">{item.last_error}</small>}{item.failure_code === "delivery_unknown" && <small>Resultado não confirmado; não repetir para evitar duplicados.</small>}{canRetry && <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void retryDelivery(item)}>Repetir envio rejeitado</button>}</td></tr>;
            })}{!visibleHistory.length && <tr><td colSpan={6}><div className="empty-state"><strong>Sem mensagens neste filtro</strong><span>As mensagens enviadas e os estados da Meta aparecem aqui.</span></div></td></tr>}</tbody></table></div>
            {!!campaigns.filter((campaign) => campaign.status === "scheduled").length && <section className="panel form-panel table-panel"><SectionHeader eyebrow="Fila de campanhas" title="Mensagens agendadas" /><div className="club-due-list">{campaigns.filter((campaign) => campaign.status === "scheduled").map((campaign) => <article className="club-due-row" key={campaign.id}><div className="club-member-copy"><strong>{campaign.title}</strong><small>{campaign.recipient_member_ids.length} destinatário(s) · {formatDateTime(campaign.scheduled_at)}</small></div><button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void cancelCampaign(campaign)}>Cancelar campanha</button></article>)}</div></section>}
            {!!testMessages.length && <section className="panel form-panel table-panel"><SectionHeader eyebrow="Mensagens individuais de teste" title="Testes de ligação" /><div className="club-due-list">{testMessages.map((item) => <article className="club-due-row" key={item.id}><div className="club-member-copy"><strong>{item.recipient_phone}</strong><small>{formatDateTime(item.created_at)} · {testStatusLabels[item.status] ?? item.status}</small>{item.error_message && <small className="form-error">{item.error_message}</small>}</div><span className={item.status === "failed" ? "member-inactive-pill" : "season-open-pill"}>{testStatusLabels[item.status] ?? item.status}</span></article>)}</div></section>}
          </section>}

          {page === "settings" && <section className="wa-page-content">
            <SectionHeader eyebrow="Acesso restrito à direção" title="Configurações" detail="As credenciais ficam no Supabase Vault e nunca são devolvidas ao navegador." />
            {accessMode === "admin" ? <form className="panel form-panel" onSubmit={(event) => void saveIntegration(event)}>
              <div className="panel-heading"><div><p className="eyebrow">WhatsApp Business Cloud API</p><h3>{settings?.connected ? "Ligação validada" : "Ligar conta Meta"}</h3></div><span className={settings?.connected ? "season-open-pill" : "member-inactive-pill"}>{settings?.connected ? "Ligado" : "Desligado"}</span></div>
              {settings?.connected && <p className="privacy-hint">{settings.business_name ?? "WhatsApp Business"} · {settings.display_phone_number ?? settings.phone_number_id} · última validação: {formatDateTime(settings.last_verified_at)}</p>}
              <div className="form-grid"><label className="field-wide">Access Token<input type="password" autoComplete="new-password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} required minLength={20} maxLength={5000} /></label><label>Phone Number ID<input inputMode="numeric" value={phoneNumberId} onChange={(event) => setPhoneNumberId(event.target.value)} required pattern="[0-9]{5,30}" /></label><label>WhatsApp Business Account ID<input inputMode="numeric" value={wabaId} onChange={(event) => setWabaId(event.target.value)} required pattern="[0-9]{5,30}" /></label><label>Webhook Verify Token<input type="password" autoComplete="new-password" value={verifyToken} onChange={(event) => setVerifyToken(event.target.value)} required minLength={16} maxLength={512} /></label><label>App Secret<input type="password" autoComplete="new-password" value={appSecret} onChange={(event) => setAppSecret(event.target.value)} required minLength={16} maxLength={512} /></label></div>
              <div className="wa-config-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={(event) => { const form = event.currentTarget.form; if (form?.reportValidity()) void testConnection({ preventDefault() {}, currentTarget: form } as FormEvent<HTMLFormElement>); }}>Testar ligação</button><button className="button button-primary" disabled={busy}>{busy ? "A validar e guardar…" : "Guardar ligação segura"}</button></div>
              {settings?.last_connection_error && <Notice tone="error">{settings.last_connection_error}</Notice>}
            </form> : <Notice>As credenciais da Meta só podem ser configuradas pela direção.</Notice>}

            <section className="panel form-panel"><SectionHeader eyebrow="Webhook oficial Meta" title="Estados de entrega" detail="O webhook valida a assinatura SHA-256 e impede que estados antigos substituam estados mais recentes." /><dl className="wa-webhook-details"><div><dt>URL de callback</dt><dd><code>{callbackUrl}</code></dd></div><div><dt>Verify Token</dt><dd>O mesmo token definido acima, guardado no Vault.</dd></div><div><dt>Subscrever campo</dt><dd><code>messages</code> (inclui entregas, leituras, falhas e mensagens recebidas).</dd></div></dl><p className="privacy-hint">O pedido GET de validação usa o Verify Token. Os POST são validados com X-Hub-Signature-256 e o App Secret.</p></section>

            {accessMode === "admin" && <form className="panel form-panel" onSubmit={(event) => void sendTestMessage(event)}><SectionHeader eyebrow="Teste real e controlado" title="Enviar mensagem de teste" detail="Só para um número cujo titular confirmou que quer receber este teste. O envio pode ter custo." /><div className="form-grid"><label>Número de telefone<input type="tel" value={testPhone} onChange={(event) => setTestPhone(event.target.value)} placeholder="+351 912 345 678" required /></label><label>Modelo aprovado<select value={testTemplateId} onChange={(event) => setTestTemplateId(event.target.value)} required><option value="">Seleciona um modelo</option>{templates.filter((item) => item.status === "approved").map((item) => <option key={item.id} value={item.id}>{item.name} · {item.meta_name}</option>)}</select></label><label className="checkbox-field field-wide"><input type="checkbox" checked={testOptInConfirmed} onChange={(event) => setTestOptInConfirmed(event.target.checked)} />Confirmo que o titular autorizou receber uma mensagem de teste neste número.</label></div><button className="button button-secondary" disabled={busy || !settings?.connected}>Enviar mensagem de teste</button></form>}

            {accessMode === "admin" && <form className="panel form-panel" onSubmit={(event) => void saveRate(event)}><SectionHeader eyebrow="Estimativas de custo" title="Tarifas de referência · Portugal (+351)" detail="Introduz os preços atuais da Meta por categoria. Sem tarifa, a aplicação não inventa uma estimativa." /><div className="form-grid">{(["utility", "marketing", "authentication"] as TemplateCategory[]).map((category) => <label key={category}>{categoryLabels[category]} · €/mensagem<input type="number" min="0" step="0.000001" inputMode="decimal" value={rateForm[category]} onChange={(event) => setRateForm((current) => ({ ...current, [category]: event.target.value }))} placeholder="Sem tarifa" /></label>)}</div><button className="button button-secondary" disabled={busy}>Guardar tarifas</button></form>}
          </section>}
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <article className="panel wa-metric"><span>{label}</span><strong>{value}</strong></article>;
}

function AutomationCard({ automation, templates, busy, onSave }: {
  automation: Automation; templates: Template[]; busy: boolean;
  onSave: (event: FormEvent<HTMLFormElement>, automation: Automation) => void;
}) {
  const info = automationInfo[automation.trigger_type];
  const current = templates.find((item) => item.id === automation.template_id);
  return <form className={`panel form-panel wa-automation-card ${automation.enabled ? "wa-automation-enabled" : ""}`} onSubmit={(event) => onSave(event, automation)}>
    <div className="wa-automation-card-title"><div><p className="eyebrow">{automation.trigger_type.replaceAll("_", " ")}</p><h3>{info.label}</h3><p className="muted">{info.description}</p></div><label className="wa-toggle"><input type="checkbox" name="enabled" defaultChecked={automation.enabled} /><span>Ativa</span></label></div>
    <div className="form-grid"><label>Modelo aprovado<select name="template_id" defaultValue={automation.template_id ?? ""}><option value="">Seleciona um modelo</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name} · {templateStatusLabels[template.status]}</option>)}</select></label><label>Hora · Europe/Lisbon<input type="time" name="time_local" defaultValue={automation.time_local.slice(0, 5)} required /></label>{["due_before", "overdue_notice", "monthly_overdue", "annual_renewal"].includes(automation.trigger_type) && <label>Dias de antecedência/atraso<input type="number" name="days_offset" min="0" max="365" defaultValue={automation.days_offset} required /></label>}{["monthly_overdue", "overdue_notice"].includes(automation.trigger_type) && <label>Frequência (dias)<input type="number" name="frequency_days" min="1" max="365" defaultValue={automation.frequency_days} required /></label>}</div>
    <div className="wa-automation-footer"><span className={current?.status === "approved" ? "season-open-pill" : "member-inactive-pill"}>{current ? templateStatusLabels[current.status] : "Sem modelo"}</span><button className="button button-secondary button-small" disabled={busy}>{busy ? "A guardar…" : "Guardar regra"}</button></div>
  </form>;
}
