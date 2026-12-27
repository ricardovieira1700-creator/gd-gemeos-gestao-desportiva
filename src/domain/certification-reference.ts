// FPF Regulamento de Certificação 2026/2027, articles 16–18, 23 and 25.
// Detailed scoring and mandatory subcriteria are in the separate certification manual.
export const certificationSource = "https://certificacao.fpf.pt/";
export const certificationAreas = [
  { title: "Planeamento estratégico e orçamento", maximum: 7 },
  { title: "Estrutura organizacional e manual de acolhimento e boas práticas", maximum: 7 },
  { title: "Recrutamento e angariação", maximum: 12 },
  { title: "Formação desportiva", maximum: 18 },
  { title: "Acompanhamento médico-desportivo", maximum: 13 },
  { title: "Acompanhamento escolar, pessoal e social", maximum: 9 },
  { title: "Recursos humanos", maximum: 16 },
  { title: "Instalações e logística", maximum: 10 },
  { title: "Produtividade", maximum: 8 },
];
export const certificationAccess = [
  { stars: 3, title: "Inscrição dos praticantes no Score ou plataforma de homologação", detail: "Artigo 17.º. Verificar a inscrição de todos os praticantes das equipas." },
  { stars: 3, title: "Verificação das funções dos recursos humanos", detail: "Artigo 17.º. Verificar a acumulação de funções e as exceções para nutrição e direção clínica previstas no regulamento." },
  { stars: 3, title: "Quatro equipas masculinas em escalões distintos de formação inscritas no Score", detail: "Artigo 18.º. Quatro escalões distintos entre Sub-19, 17, 15, 13, 11, 9 e 7. A exceção territorial prevista permite três escalões distintos." },
  { stars: 4, title: "Equipa sénior masculina inscrita no Score", detail: "Artigo 18.º. Uma equipa masculina de Sénior inscrita no Score." },
  { stars: 4, title: "Equipas dos escalões superiores inscritas no Score", detail: "Artigo 18.º. Uma equipa masculina em cada escalão de Juniores, Juvenis, Iniciados e Infantis." },
  { stars: 4, title: "Equipas dos escalões de base inscritas no Score", detail: "Artigo 18.º. Uma equipa masculina em cada escalão de Benjamins, Traquinas e Petizes. A exigência adicional de futebol feminino para 4 estrelas inicia-se em 2027/2028." },
];
// Article 23 lists examples of serious failures. Check applicability against the manual.
export const certificationDocumentChecks = [
  { title: "Responsáveis e funções efetivas", detail: "Artigo 23.º. Identificar direção, coordenação técnica, direção clínica, acompanhamento escolar, acompanhamento de deslocados quando exigível e ética e integridade." },
  { title: "Manual de Acolhimento e Boas Práticas", detail: "Artigo 23.º. Verificar a versão atualizada do manual." },
  { title: "Documentação técnica e de treino", detail: "Artigo 23.º. Verificar Documento Orientador Técnico, Dossiers de Treino e Plano de Transição atualizados." },
  { title: "Política de recrutamento e angariação", detail: "Artigo 23.º. Verificar os documentos da política e dos procedimentos." },
  { title: "Plano de Atividades da Área Médica", detail: "Artigo 23.º. Verificar o plano atualizado, sem incluir dados clínicos individuais." },
  { title: "Planeamento anual de formação complementar", detail: "Artigo 23.º. Verificar o planeamento atualizado." },
  { title: "Declarações de Compromisso", detail: "Artigo 23.º. Confirmar as declarações exigidas no manual aplicável." },
];
