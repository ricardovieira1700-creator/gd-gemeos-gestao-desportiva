// Internal monitoring of recorded links and dates, using Lisbon calendar dates.
/** @param {string} date @param {string} today */
export function certificationDaysUntil(date, today) {
  const parse = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const time = Date.parse(value + "T12:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
  };
  return Math.round((parse(date.slice(0, 10)) - parse(today)) / 86400000);
}

/**
 * @param {{title: string}[]} areas
 * @param {{id: string, title: string, category: string, status: string, due_on: string|null, evidence_document_id: string|null}[]} criteria
 * @param {{id: string, title: string, expires_on: string|null, file_path?: string}[]} documents
 * @param {string} today
 */
export function certificationMonitor(areas, criteria, documents, today) {
  const docs = new Map(documents.map(doc => [doc.id, doc]));
  const documentAreas = [
    ["Responsáveis e funções efetivas", 6], ["Manual de Acolhimento e Boas Práticas", 1],
    ["Documentação técnica e de treino", 3], ["Política de recrutamento e angariação", 2],
    ["Plano de Atividades da Área Médica", 4], ["Planeamento anual de formação complementar", 3],
    ["Declarações de Compromisso", 1],
  ];
  const rows = criteria.filter(item => item.category !== "Referência anterior").map(item => {
    const area = areas.find(a => item.title.startsWith(a.title + " · ") || item.title === a.title)
      ?? areas.find((_, index) => item.title.startsWith(`Critério ${index + 1} · `))
      ?? areas[documentAreas.find(([title]) => title === item.title)?.[1] ?? -1];
    const document = item.evidence_document_id ? docs.get(item.evidence_document_id) : undefined;
    const due = item.due_on ? certificationDaysUntil(item.due_on, today) : null;
    const expiry = document?.expires_on ? certificationDaysUntil(document.expires_on, today) : null;
    const pending = item.status !== "not_applicable" && item.status !== "complete";
    return { ...item, area: area?.title ?? "Acesso e documentação geral", document, pending,
      missing: item.status !== "not_applicable" && !document,
      due: Number.isFinite(due) ? due : null, expiry: Number.isFinite(expiry) ? expiry : null,
      overdue: pending && due !== null && due < 0,
      upcoming: pending && due !== null && due >= 0 && due <= 14,
      expiring: item.status !== "not_applicable" && expiry !== null && expiry <= 30 };
  });
  /** @type {Map<string, typeof rows>} */
  const groups = new Map(areas.map(area => [area.title, []]));
  groups.set("Acesso e documentação geral", []);
  for (const row of rows) groups.get(row.area)?.push(row);
  return { rows, groups: [...groups].filter(([, items]) => items.length), missing: rows.filter(r => r.missing).length,
    overdue: rows.filter(r => r.overdue).length, upcoming: rows.filter(r => r.upcoming).length,
    expiring: rows.filter(r => r.expiring).length,
    attention: rows.filter(r => r.upcoming || r.expiring).length };
}
