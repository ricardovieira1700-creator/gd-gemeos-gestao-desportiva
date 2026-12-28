import { ClubPdf, downloadClubPdf } from "./club-pdf";
export type SquadDocument = { title: string; details: string[]; players: { number: string; name: string; role: string }[] };

export function makeSquadPdf(data: SquadDocument): Uint8Array {
  const pdf = new ClubPdf("Convocatória", data.title);
  pdf.section("Informações do jogo");
  data.details.forEach(detail => pdf.paragraph(detail, 11));
  pdf.section("Atletas convocados · " + data.players.length);
  const columns = [{ label: "N.º", width: 52 }, { label: "Atleta", width: 323 }, { label: "Função", width: 140 }];
  pdf.tableHeader(columns);
  data.players.forEach((player, index) => pdf.tableRow([player.number, player.name, player.role], columns.map(c => c.width), index, columns));
  return pdf.finish();
}
export function downloadSquadPdf(data: SquadDocument) {
  downloadClubPdf(makeSquadPdf(data), "convocatoria-gd-gemeos.pdf");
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
