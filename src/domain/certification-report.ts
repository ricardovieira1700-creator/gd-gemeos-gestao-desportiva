import { certificationAreas } from "./certification-reference";
import { certificationMonitor } from "./certification-monitor.js";

type Criterion = { id: string; title: string; category: string; status: string; due_on: string | null; evidence_document_id: string | null; points: number };
type Document = { id: string; title: string; expires_on: string | null };

function hex(text: string) {
  const special: Record<string, number> = { "–": 150, "—": 151, "’": 146, "“": 147, "”": 148, "€": 128 };
  return Array.from(text.normalize("NFC")).map(c => {
    const n = special[c] ?? c.charCodeAt(0);
    return (n <= 255 ? n : 63).toString(16).padStart(2, "0");
  }).join("");
}

export function makeCertificationReport(season: string, criteria: Criterion[], documents: Document[], today: string) {
  const monitor = certificationMonitor(certificationAreas, criteria, documents, today);
  const pages: string[] = [];
  let commands: string[] = [];
  let y = 790;
  function line(text: string, size = 11, bold = false) {
    if (y < 52) { pages.push(commands.join("\n")); commands = []; y = 790; }
    commands.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 42 ${y} Td <${hex(text)}> Tj ET`);
    y -= size + 7;
  }
  function wrap(text: string, bold = false) {
    const words = text.split(/\s+/);
    let part = "";
    for (const word of words) {
      if (part && part.length + word.length > 78) { line(part, 11, bold); part = ""; }
      if (word.length > 78) {
        if (part) { line(part, 11, bold); part = ""; }
        for (let i = 0; i < word.length; i += 78) line(word.slice(i, i + 78), 11, bold);
      } else part += (part ? " " : "") + word;
    }
    if (part) line(part, 11, bold);
  }
  line("Grupo Desportivo de Gémeos", 12);
  line("Certificação · " + season, 20, true);
  line("Preparação interna · " + today, 11);
  line(`Sem comprovativo associado: ${monitor.missing} | Prazos vencidos: ${monitor.overdue}`);
  line(`Prazos próximos (14 dias): ${monitor.upcoming} | Documentos a expirar (30 dias): ${monitor.expiring}`);
  line("Pontuação registada nas áreas concluídas: " + criteria.filter(c => c.category === "Área de avaliação" && c.status === "complete").reduce((sum, c) => sum + c.points, 0).toLocaleString("pt-PT"));
  wrap("Os valores e estados são registos internos. A certificação depende da validação dos requisitos e do manual FPF da época.");
  for (const [area, rows] of monitor.groups) {
    y -= 10;
    wrap(area, true);
    for (const row of rows) {
      const state = ({ pending: "Pendente", in_progress: "Em curso", complete: "Concluído", not_applicable: "Não aplicável" } as Record<string, string>)[row.status] ?? row.status;
      wrap(row.title + " · " + state);
      wrap("Comprovativo: " + (row.document?.title ?? (row.missing ? "Por associar" : "Não aplicável")) +
        (row.due_on ? " · Prazo: " + row.due_on : "") + (row.expiring ? " · Verificar validade" : ""));
    }
  }
  if (!monitor.rows.length) line("Sem critérios registados nesta época.");
  pages.push(commands.join("\n"));
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [" + pages.map((_, i) => (5 + i * 2) + " 0 R").join(" ") + "] /Count " + pages.length + " >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  pages.forEach((content, i) => {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (6 + i * 2) + " 0 R >>");
    objects.push("<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(pdf.length); pdf += (i + 1) + " 0 obj\n" + obj + "\nendobj\n"; });
  const xref = pdf.length;
  pdf += "xref\n0 " + offsets.length + "\n0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, "0") + " 00000 n \n";
  pdf += "trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return new TextEncoder().encode(pdf);
}

export function downloadCertificationReport(season: string, criteria: Criterion[], documents: Document[], today: string) {
  const bytes = makeCertificationReport(season, criteria, documents, today);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url; link.download = "certificacao-gd-gemeos-" + season.replace(/[^0-9]+/g, "-") + ".pdf";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
