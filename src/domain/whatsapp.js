export const WHATSAPP_VARIABLES = [
  "nome",
  "primeiro_nome",
  "numero_socio",
  "valor_divida",
  "ano_quota",
  "data_pagamento",
  "data_vencimento",
];

const variableSamples = {
  nome: "Maria Silva",
  primeiro_nome: "Maria",
  numero_socio: "42",
  valor_divida: "25,00",
  ano_quota: "2026/2027",
  data_pagamento: "12/12/2026",
  data_vencimento: "31/12/2026",
};

export function normalizeWhatsAppPhone(value, defaultCallingCode = "351") {
  if (!value) return null;
  let digits = String(value).replace(/\D/g, "");
  if (String(value).trim().startsWith("00")) digits = digits.replace(/^00/, "");
  if (digits.length === 9) digits = `${defaultCallingCode}${digits}`;
  return /^\d{10,15}$/.test(digits) ? `+${digits}` : null;
}

export function hasCurrentWhatsAppConsent(member) {
  if (!member?.whatsapp_opt_in_at
      || !member.whatsapp_opt_in_source
      || member.whatsapp_opt_in_source === "legacy_unverified"
      || !member.whatsapp_opt_in_purpose) return false;
  if (!member.whatsapp_opt_out_at) return true;
  return Date.parse(member.whatsapp_opt_in_at) > Date.parse(member.whatsapp_opt_out_at);
}

export function parseWhatsAppVariables(body) {
  const found = [];
  const pattern = /{{\s*([a-z_]+)\s*}}/g;
  for (const match of String(body ?? "").matchAll(pattern)) {
    if (!WHATSAPP_VARIABLES.includes(match[1])) throw new Error(`Variável desconhecida: {{${match[1]}}}`);
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

export function toMetaTemplateBody(body) {
  const variables = parseWhatsAppVariables(body);
  const positions = new Map(variables.map((variable, index) => [variable, index + 1]));
  const metaBody = String(body ?? "").replace(/{{\s*([a-z_]+)\s*}}/g, (_match, variable) => `{{${positions.get(variable)}}}`);
  return {
    body: metaBody,
    variables,
    examples: variables.map((variable) => variableSamples[variable]),
  };
}

export function formatWhatsAppDate(value, timeZone = "Europe/Lisbon") {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-PT", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function getLisbonDateParts(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  return {
    year: parts.find((part) => part.type === "year")?.value ?? "",
    month: parts.find((part) => part.type === "month")?.value ?? "",
    day: parts.find((part) => part.type === "day")?.value ?? "",
  };
}

export function memberFinancialSummary(memberId, dues, payments) {
  const memberDues = dues.filter((due) => due.member_id === memberId);
  const paymentTotals = new Map();
  const lastPayments = [];
  for (const payment of payments) {
    const due = memberDues.find((item) => item.id === payment.membership_due_id);
    if (!due) continue;
    paymentTotals.set(due.id, (paymentTotals.get(due.id) ?? 0) + Number(payment.amount));
    lastPayments.push(payment);
  }
  const outstanding = memberDues.map((due) => ({
    ...due,
    balance: Math.max(0, Number(due.amount) - (paymentTotals.get(due.id) ?? 0)),
  }));
  const balance = outstanding.reduce((sum, due) => sum + due.balance, 0);
  const today = getLisbonDateParts();
  const todayKey = `${today.year}-${today.month}-${today.day}`;
  const overdueBalance = outstanding
    .filter((due) => due.due_date < todayKey)
    .reduce((sum, due) => sum + due.balance, 0);
  const dueWithBalance = outstanding
    .filter((due) => due.balance > 0)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const latestPayment = lastPayments.sort((a, b) => b.paid_at.localeCompare(a.paid_at))[0];
  return {
    balance,
    overdueBalance,
    hasDues: memberDues.length > 0,
    dueWithBalance,
    latestPayment,
    dues: outstanding,
  };
}

/**
 * @template {{ id: string; member_type?: string; active: boolean; full_name: string; member_number?: number; date_of_birth?: string | null }} T
 * @param {{ members: T[]; dues: Array<{ id: string; member_id: string; amount: number; due_date: string }>; payments: Array<{ membership_due_id: string; amount: number; paid_at?: string }>; filter?: string; selectedIds?: string[]; search?: string; includeInactive?: boolean; now?: Date }} options
 * @returns {T[]}
 */
export function selectWhatsAppRecipients({
  members,
  dues,
  payments,
  filter = "all",
  selectedIds = [],
  search = "",
  includeInactive = true,
  now = new Date(),
}) {
  const searchTerm = String(search).trim().toLocaleLowerCase("pt-PT");
  const today = getLisbonDateParts(now);
  return members.filter((member) => {
    if (member.member_type !== "associate") return false;
    if (!includeInactive && !member.active) return false;
    const summary = memberFinancialSummary(member.id, dues, payments);
    if (filter === "active" && !member.active) return false;
    if (filter === "inactive" && member.active) return false;
    if (filter === "arrears" && summary.overdueBalance <= 0) return false;
    if (filter === "regularized" && (!summary.hasDues || summary.balance > 0)) return false;
    if (filter === "birthdays") {
      if (!member.date_of_birth) return false;
      const [, month, day] = member.date_of_birth.slice(0, 10).split("-");
      if (month !== today.month || day !== today.day) return false;
    }
    if (filter === "selected" && !selectedIds.includes(member.id)) return false;
    if (searchTerm) {
      const haystack = `${member.full_name} ${member.member_number ?? ""}`.toLocaleLowerCase("pt-PT");
      if (!haystack.includes(searchTerm)) return false;
    }
    return true;
  });
}

export function whatsappTemplateValues(member, summary, locale = "pt-PT") {
  const firstName = String(member.full_name ?? "").trim().split(/\s+/)[0] ?? "";
  const due = summary?.dueWithBalance ?? summary?.dues?.[0] ?? null;
  const year = due?.season_name || (due?.due_date ? due.due_date.slice(0, 4) : "—");
  const amount = Number(summary?.balance ?? 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    nome: member.full_name ?? "",
    primeiro_nome: firstName,
    numero_socio: member.member_number == null ? "—" : String(member.member_number),
    valor_divida: amount,
    ano_quota: year,
    data_pagamento: formatWhatsAppDate(summary?.latestPayment?.paid_at),
    data_vencimento: formatWhatsAppDate(due?.due_date),
  };
}

export function renderWhatsAppTemplate(body, values) {
  return String(body ?? "").replace(/{{\s*([a-z_]+)\s*}}/g, (match, key) => {
    if (!WHATSAPP_VARIABLES.includes(key)) throw new Error(`Variável desconhecida: {{${key}}}`);
    return String(values[key] ?? "—");
  });
}

export function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}
