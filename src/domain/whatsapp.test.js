import test from "node:test";
import assert from "node:assert/strict";
import {
  hasCurrentWhatsAppConsent,
  memberFinancialSummary,
  normalizeWhatsAppPhone,
  parseWhatsAppVariables,
  renderWhatsAppTemplate,
  selectWhatsAppRecipients,
  toMetaTemplateBody,
  whatsappTemplateValues,
} from "./whatsapp.js";

test("normaliza números portugueses e internacionais para E.164", () => {
  assert.equal(normalizeWhatsAppPhone("912 345 678"), "+351912345678");
  assert.equal(normalizeWhatsAppPhone("00351912345678"), "+351912345678");
  assert.equal(normalizeWhatsAppPhone("+442079460000"), "+442079460000");
  assert.equal(normalizeWhatsAppPhone("abc"), null);
});

test("só considera consentimento com origem, finalidade e sem cancelamento posterior", () => {
  const member = {
    whatsapp_opt_in_at: "2026-12-01T10:00:00Z",
    whatsapp_opt_out_at: null,
    whatsapp_opt_in_source: "formulário",
    whatsapp_opt_in_purpose: "Avisos de quotas",
  };
  assert.equal(hasCurrentWhatsAppConsent(member), true);
  assert.equal(hasCurrentWhatsAppConsent({ ...member, whatsapp_opt_in_source: "legacy_unverified" }), false);
  assert.equal(hasCurrentWhatsAppConsent({ ...member, whatsapp_opt_out_at: "2026-12-02T10:00:00Z" }), false);
});

test("mapeia variáveis para parâmetros posicionais da Meta mantendo a ordem", () => {
  assert.deepEqual(parseWhatsAppVariables("Olá {{primeiro_nome}} {{nome}} {{primeiro_nome}}"), ["primeiro_nome", "nome"]);
  assert.deepEqual(toMetaTemplateBody("Olá {{primeiro_nome}} {{nome}}"), {
    body: "Olá {{1}} {{2}}",
    variables: ["primeiro_nome", "nome"],
    examples: ["Maria", "Maria Silva"],
  });
  assert.throws(() => parseWhatsAppVariables("{{email}}"), /Variável desconhecida/);
});

test("calcula saldo atual e gera texto personalizado com dados financeiros", () => {
  const dues = [{ id: "d1", member_id: "m1", amount: 25, due_date: "2026-01-31", season_name: "2025/2026" }];
  const payments = [{ membership_due_id: "d1", amount: 10, paid_at: "2026-01-20" }];
  const summary = memberFinancialSummary("m1", dues, payments);
  const member = { full_name: "Maria Silva", member_number: 42 };
  const values = whatsappTemplateValues(member, summary);
  assert.equal(summary.balance, 15);
  assert.equal(values.ano_quota, "2025/2026");
  assert.equal(values.valor_divida, "15,00");
  assert.equal(renderWhatsAppTemplate("Olá {{primeiro_nome}}, deve {{valor_divida}} €", values), "Olá Maria, deve 15,00 €");
});

test("filtra sócios por dívidas e seleção individual sem incluir atletas", () => {
  const members = [
    { id: "m1", member_type: "associate", active: true, full_name: "Ana", member_number: 3 },
    { id: "m2", member_type: "associate", active: false, full_name: "Bruno", member_number: 4 },
    { id: "a1", member_type: "athlete", active: true, full_name: "Atleta", member_number: 5 },
  ];
  const dues = [{ id: "d1", member_id: "m1", amount: 10, due_date: "2020-01-01" }];
  assert.deepEqual(selectWhatsAppRecipients({ members, dues, payments: [], filter: "arrears" }).map((member) => member.id), ["m1"]);
  assert.deepEqual(selectWhatsAppRecipients({ members, dues, payments: [], filter: "selected", selectedIds: ["m2"] }).map((member) => member.id), ["m2"]);
  assert.deepEqual(selectWhatsAppRecipients({ members, dues, payments: [], filter: "all" }).map((member) => member.id), ["m1", "m2"]);
});
