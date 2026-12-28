/** Validate values before sending financial records to the server. */
export function financialEntry(description, rawAmount, dates) {
  const title = String(description ?? "").trim();
  const raw = String(rawAmount ?? "").trim();
  if (!title || title.length > 200) return { error: "Indica uma descrição até 200 caracteres." };
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return { error: "Indica um valor positivo com até duas casas decimais." };
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 99999999.99) return { error: "O valor deve estar entre 0,01 € e 99 999 999,99 €." };
  for (const date of dates.filter(Boolean)) {
    const time = Date.parse(date + "T12:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date)
      return { error: "Indica datas válidas." };
  }
  return { title, amount };
}

/** Separate paid costs from costs still due. Amounts are summed in cents. */
export function expenseTotals(expenses) {
  let paid = 0, pending = 0;
  for (const item of expenses) {
    const cents = Math.round(Number(item.amount) * 100);
    if (!Number.isFinite(cents)) continue;
    if (item.paid_at) paid += cents;
    else pending += cents;
  }
  return { paid: paid / 100, pending: pending / 100, total: (paid + pending) / 100 };
}
