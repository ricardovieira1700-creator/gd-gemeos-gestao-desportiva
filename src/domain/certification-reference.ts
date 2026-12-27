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

// Suggested internal preparation tasks. These are not FPF scoring subcriteria.
export const certificationPreparation = [
  [
    ["Plano estratégico", "Reunir o plano com objetivos, responsáveis e calendário de revisão."],
    ["Orçamento da formação", "Organizar o orçamento da época e os registos de acompanhamento."],
    ["Revisão do planeamento", "Guardar os registos de aprovação e revisão do plano e orçamento."],
  ],
  [
    ["Organograma e funções", "Identificar responsáveis e guardar a descrição das funções efetivamente exercidas."],
    ["Manual de acolhimento", "Rever o Manual de Acolhimento e Boas Práticas e guardar a versão atualizada."],
    ["Declarações de compromisso", "Confirmar quais as declarações exigidas no manual da época e reunir as respostas."],
  ],
  [
    ["Política de recrutamento", "Reunir a política e os procedimentos de recrutamento e angariação."],
    ["Registos de recrutamento", "Organizar os registos das ações realizadas e a respetiva documentação."],
  ],
  [
    ["Documento Orientador Técnico", "Rever e arquivar a versão atualizada do documento."],
    ["Dossiers de treino", "Confirmar que os dossiers estão atualizados e organizados por equipa."],
    ["Plano de transição", "Rever o plano e guardar a versão atualizada."],
    ["Formação complementar", "Reunir o planeamento anual das ações de formação complementar."],
  ],
  [
    ["Plano da área médica", "Rever o Plano de Atividades da Área Médica com o responsável clínico."],
    ["Responsável clínico", "Confirmar a designação e o exercício efetivo da função. Evitar anexar dados clínicos individuais."],
  ],
  [
    ["Acompanhamento escolar", "Identificar o responsável e organizar os registos de acompanhamento com acesso restrito."],
    ["Acompanhamento pessoal e social", "Reunir os planos e registos das ações realizadas, sem expor dados pessoais desnecessários."],
    ["Praticantes deslocados", "Verificar se existe responsabilidade do clube e, quando aplicável, identificar o responsável."],
  ],
  [
    ["Responsáveis técnicos", "Confirmar as funções, qualificações e documentos dos responsáveis de cada equipa."],
    ["Acumulação de funções", "Verificar as funções noutras entidades e as exceções do artigo 17.º."],
    ["Formação dos recursos humanos", "Organizar os comprovativos de formação disponíveis para avaliação."],
  ],
  [
    ["Instalações utilizadas", "Identificar os espaços de treino e jogo e reunir os documentos de utilização disponíveis."],
    ["Logística e manutenção", "Organizar os registos de utilização, manutenção e material disponível."],
  ],
  [
    ["Percurso desportivo", "Organizar os registos de evolução e transição dos praticantes que possam servir de evidência."],
    ["Evidências de produtividade", "Confirmar no manual da época quais os resultados e períodos elegíveis e reunir os comprovativos."],
  ],
];
