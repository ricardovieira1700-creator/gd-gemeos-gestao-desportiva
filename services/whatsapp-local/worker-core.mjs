export function normalizePortuguesePhone(value) {
  if (typeof value !== "string") return null;
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("00")) digits = digits.slice(2);
  if (/^9[1236]\d{7}$/.test(digits)) digits = "351" + digits;
  return /^3519[1236]\d{7}$/.test(digits) ? digits : null;
}

// Once sendMessage has been attempted, an error may mean delivery is uncertain.
export async function deliverJob(job, { authorize, getNumberId, sendMessage }) {
  const phone = normalizePortuguesePhone(job.phone);
  if (!phone) return { status: "failed", reason: "Número inválido." };
  let id;
  try { id = await getNumberId(phone); }
  catch { return { status: "failed", reason: "Não foi possível verificar o número." }; }
  if (!id?._serialized) return { status: "no_whatsapp", reason: "Número sem WhatsApp." };
  try {
    if (!await authorize(job)) return { status: "cancelled", reason: "Envio parado ou consentimento alterado." };
  } catch { return { status: "cancelled", reason: "Não foi possível confirmar a autorização." }; }
  try {
    await sendMessage(id._serialized, job.message);
    return { status: "sent", reason: null };
  } catch {
    return { status: "unknown", reason: "Envio incerto. Verifica no WhatsApp antes de criar novo envio." };
  }
}
