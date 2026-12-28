import { ClubPdf, downloadClubPdf } from "./club-pdf";
import { certificationAreas } from "./certification-reference";
import { certificationMonitor } from "./certification-monitor.js";
import { certificationSimulation } from "./certification-simulation.js";

type Criterion = { id: string; title: string; category: string; status: string; due_on: string | null; evidence_document_id: string | null; points: number; target_stars: number; mandatory: boolean };
type Document = { id: string; title: string; expires_on: string | null };

export function makeCertificationReport(season: string, criteria: Criterion[], documents: Document[], today: string) {
  const monitor = certificationMonitor(certificationAreas, criteria, documents, today);
  const pdf = new ClubPdf("Relatório de certificação", "Época " + season + " · Preparação interna · " + today);
  pdf.section("Resumo da preparação");
  const score = certificationSimulation(certificationAreas, criteria, {}, 3).current;
  pdf.paragraph("Pontuação registada nas áreas concluídas · " + score.toLocaleString("pt-PT") + " pontos", 12, true);
  pdf.paragraph(`Sem comprovativo associado: ${monitor.missing} · Prazos vencidos: ${monitor.overdue}`);
  pdf.paragraph(`Prazos próximos (14 dias): ${monitor.upcoming} · Documentos a expirar (30 dias): ${monitor.expiring}`);
  pdf.note("Os estados são registos internos. A certificação depende da validação dos requisitos e do manual FPF da época.");
  const states: Record<string, string> = { pending: "Pendente", in_progress: "Em curso", complete: "Concluído", not_applicable: "Não aplicável" };
  for (const [area, rows] of monitor.groups) {
    pdf.section(area);
    const columns = [{ label: "Requisito e comprovativo", width: 330 }, { label: "Estado / prazo", width: 185 }];
    pdf.tableHeader(columns);
    rows.forEach((row, index) => pdf.tableRow([
      row.title + " · " + (row.document?.title ?? (row.missing ? "Comprovativo por associar" : "Não aplicável")),
      (states[row.status] ?? row.status) + (row.due_on ? " · " + row.due_on : "") + (row.expiring ? " · Verificar validade" : "")
    ], columns.map(c => c.width), index, columns));
  }
  if (!monitor.rows.length) pdf.note("Sem critérios registados nesta época.");
  return pdf.finish();
}

export function downloadCertificationReport(season: string, criteria: Criterion[], documents: Document[], today: string) {
  downloadClubPdf(makeCertificationReport(season, criteria, documents, today), "certificacao-gd-gemeos-" + season.replace(/[^0-9]+/g, "-") + ".pdf");
}
