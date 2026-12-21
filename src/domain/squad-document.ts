export type SquadDocument = { title: string; details: string[]; players: { number: string; name: string; role: string }[] };

// Standard PDF fonts use WinAnsi. Portuguese characters are in this encoding.
function pdfText(value: string) {
  const special: Record<string, number> = { "–": 150, "—": 151, "’": 146, "“": 147, "”": 148, "€": 128 };
  return Array.from(value.normalize("NFC")).map(c => {
    const n = special[c] ?? c.charCodeAt(0);
    return (n <= 255 ? n : 63).toString(16).padStart(2, "0");
  }).join("");
}
export function makeSquadPdf(data: SquadDocument): Uint8Array {
  const pages: string[] = [];
  let commands: string[] = [];
  let y = 790;
  function line(text: string, size = 12, bold = false) {
    if (y < 52) { pages.push(commands.join("\n")); commands = []; y = 790; }
    commands.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf 42 " + y + " Td <" + pdfText(text) + "> Tj ET");
    y -= size + 8;
  }
  line("Grupo Desportivo de Gémeos", 12);
  line("Convocatória · " + data.title, 19, true);
  for (const detail of data.details) line(detail, 11);
  y -= 12;
  line("N.º     Atleta                                      Função", 12, true);
  for (const player of data.players) {
    const prefix = player.number.padEnd(5, " ");
    line(prefix + "  " + player.name + "  ·  " + player.role, 11);
  }
  pages.push(commands.join("\n"));
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [" + pages.map((_,i) => (5+i*2)+" 0 R").join(" ") + "] /Count " + pages.length + " >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
  ];
  pages.forEach((content,i) => {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (6+i*2) + " 0 R >>");
    objects.push("<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj,i) => { offsets.push(pdf.length); pdf += (i+1) + " 0 obj\n" + obj + "\nendobj\n"; });
  const xref = pdf.length;
  pdf += "xref\n0 " + offsets.length + "\n0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10,"0") + " 00000 n \n";
  pdf += "trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return new TextEncoder().encode(pdf);
}
export function downloadSquadPdf(data: SquadDocument) {
  const bytes = makeSquadPdf(data);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url; link.download = "convocatoria-gd-gemeos.pdf";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function printSquadDocument(data: SquadDocument) {
  const frame = document.createElement("iframe");
  frame.title = "Impressão da convocatória";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0";
  document.body.append(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) { frame.remove(); return false; }
  const style = doc.createElement("style");
  style.textContent = "body{font:12pt Arial,sans-serif;color:#111;background:white;padding:8mm}h1{font-size:22pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:7px;text-align:left}tr{break-inside:avoid}@page{margin:12mm}";
  doc.head.append(style);
  doc.title = "Convocatória · " + data.title;
  function add(tag: string, text: string, parent: HTMLElement = doc!.body) {
    const el = doc!.createElement(tag); el.textContent = text; parent.append(el); return el;
  }
  add("p", "Grupo Desportivo de Gémeos"); add("h1", "Convocatória · " + data.title);
  data.details.forEach(detail => add("p", detail));
  const table = add("table", ""); const header = add("tr", "", table);
  ["N.º", "Atleta", "Função"].forEach(t => add("th", t, header));
  data.players.forEach(p => { const row = add("tr", "", table); [p.number, p.name, p.role].forEach(t => add("td", t, row)); });
  const cleanup = () => frame.remove();
  win.addEventListener("afterprint", cleanup, { once: true });
  try { win.focus(); win.print(); }
  catch { cleanup(); return false; }
  window.setTimeout(cleanup, 120000);
  return true;
}
