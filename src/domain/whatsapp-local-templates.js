export const defaultLocalTemplates = [
  { id: "welcome", name: "Boas-vindas", body: "Olá, {nome}! Bem-vindo ao Grupo Desportivo de Gémeos. Obrigado por fazeres parte do clube!" },
  { id: "birthday", name: "Aniversário", body: "Olá, {nome}! Parabéns pelo teu aniversário! O GD Gémeos deseja-te um excelente dia." },
  { id: "due", name: "Lembrete de quota", body: "Olá, {nome}! Recordamos que a tua quota do GD Gémeos se aproxima do vencimento. Se já efetuaste o pagamento, desconsidera este lembrete. Obrigado!" },
  { id: "overdue", name: "Quota em atraso", body: "Olá, {nome}. Consta nos nossos registos uma quota por regularizar. Se já efetuaste o pagamento, desconsidera esta mensagem. Para esclarecimentos, contacta a secretaria do GD Gémeos. Obrigado!" },
  { id: "payment", name: "Confirmação de pagamento", body: "Olá, {nome}! Confirmamos a receção do teu pagamento. Obrigado pelo apoio ao GD Gémeos!" },
  { id: "renewal", name: "Renovação de sócio", body: "Olá, {nome}! Está na altura de verificar a renovação da tua inscrição de sócio. Para renovar ou esclarecer dúvidas, contacta a secretaria do GD Gémeos. Obrigado!" },
  { id: "event", name: "Convite para evento", body: "Olá, {nome}! O GD Gémeos convida-te a participar no nosso próximo evento. Em breve partilharemos os detalhes. Esperamos contar contigo!" },
  { id: "general", name: "Comunicado do clube", body: "Olá, {nome}! Temos uma informação do GD Gémeos para partilhar contigo. [Escreve aqui o comunicado.]" }
];

export function validateLocalTemplate(name, body) {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80) return "Indica um nome até 80 caracteres.";
  if (typeof body !== "string" || !body.trim() || body.trim().length > 2000) return "Escreve uma mensagem até 2000 caracteres.";
  if (/[{}]/.test(body.replaceAll("{nome}", ""))) return "A única variável permitida é {nome}.";
  return null;
}
