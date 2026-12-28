import { clubLogoJpeg } from "./pdf-club-logo";

const ink = "0.10 0.13 0.17";
const muted = "0.32 0.36 0.41";
const rule = "0.80 0.83 0.86";
const paper = "0.95 0.96 0.97";
const white = "1 1 1";
const width = 595, height = 842, margin = 40, right = width - margin;
const special: Record<string, number> = { "–": 150, "—": 151, "’": 146, "“": 147, "”": 148, "€": 128, "•": 149 };
function hex(text: string) {
  return Array.from(text.normalize("NFC")).map(c => {
    const n = special[c] ?? c.charCodeAt(0);
    return (n <= 255 ? n : 63).toString(16).padStart(2, "0");
  }).join("");
}
function measure(text: string, size: number) {
  return Array.from(text).reduce((sum, c) => sum + (/[ilI.,:;!'| ]/.test(c) ? .29 : /[MW@%]/.test(c) ? .9 : /[A-Z0-9]/.test(c) ? .65 : .55), 0) * size;
}
export class ClubPdf {
  private pages: string[] = [];
  private commands: string[] = [];
  private y = 0;
  private title: string;
  private subtitle: string;
  constructor(title: string, subtitle: string) {
    this.title = title; this.subtitle = subtitle; this.newPage();
  }
  private text(text: string, x: number, y: number, size: number, bold = false, color = ink) {
    this.commands.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${color} rg 1 0 0 1 ${x} ${y} Tm <${hex(text)}> Tj ET`);
  }
  private rect(x: number, y: number, w: number, h: number, color: string) {
    this.commands.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
  }
  private line(y: number, color = rule) { this.rect(margin, y, right - margin, .7, color); }
  private newPage() {
    if (this.commands.length) this.pages.push(this.commands.join("\n"));
    this.commands = [];
    this.rect(margin, 778, 48, 48, white);
    this.commands.push("q 48 0 0 48 40 778 cm /Logo Do Q");
    this.text("GRUPO DESPORTIVO DE GÉMEOS", 100, 806, 10, true);
    this.text("DOCUMENTO DO CLUBE", 100, 790, 8, false, muted);
    this.line(770, ink);
    this.y = 742;
    if (this.pages.length === 0) {
      this.paragraph(this.title, 22, true);
      this.paragraph(this.subtitle, 11, false, muted);
      this.y -= 9;
    } else {
      this.paragraph(this.title + " · continuação", 13, true);
      this.y -= 4;
    }
  }
  private room(heightNeeded: number) { if (this.y - heightNeeded < 55) this.newPage(); }
  paragraph(text: string, size = 11, bold = false, color = ink, x = margin, maxWidth = right - x) {
    const words = String(text).split(/\s+/).filter(Boolean);
    let line = "";
    const write = () => { if (!line) return; this.room(size + 6); this.text(line, x, this.y, size, bold, color); this.y -= size + 5; line = ""; };
    for (const word of words) {
      if (line && measure(line + " " + word, size) > maxWidth) write();
      if (measure(word, size) > maxWidth) {
        for (const c of word) { if (line && measure(line + c, size) > maxWidth) write(); line += c; }
      } else line += (line ? " " : "") + word;
    }
    write();
  }
  section(title: string) {
    this.room(46); this.y -= 10; this.line(this.y + 4, ink); this.y -= 17;
    this.paragraph(title, 14, true); this.y -= 3;
  }
  note(text: string) { this.paragraph(text, 9, false, muted); }
  gap() { this.y -= 8; }
  tableHeader(columns: { label: string; width: number }[]) {
    this.room(34); this.rect(margin, this.y - 10, right - margin, 24, ink);
    let x = margin;
    for (const col of columns) { this.text(col.label, x + 7, this.y - 2, 9, true, white); x += col.width; }
    this.y -= 24;
  }
  tableRow(values: string[], widths: number[], index: number, headers: { label: string; width: number }[]) {
    const size = 10;
    const lines: string[][] = values.map((value, i) => {
      const result: string[] = []; let line = "";
      for (const word of value.split(/\s+/).filter(Boolean)) {
        if (line && measure(line + " " + word, size) > widths[i] - 14) { result.push(line); line = ""; }
        for (const c of (line ? " " : "") + word) {
          if (line && measure(line + c, size) > widths[i] - 14) { result.push(line); line = ""; }
          line += c;
        }
      }
      if (line) result.push(line);
      return result.length ? result : [""];
    });
    const rowHeight = Math.max(...lines.map(l => l.length)) * 14 + 10;
    if (this.y - rowHeight < 55) { this.newPage(); this.tableHeader(headers); }
    if (index % 2 === 0) this.rect(margin, this.y - rowHeight + 4, right - margin, rowHeight, paper);
    let x = margin;
    lines.forEach((column, i) => { column.forEach((line, j) => this.text(line, x + 7, this.y - 10 - j * 14, size, i === 0)); x += widths[i]; });
    this.y -= rowHeight;
  }
  finish() {
    this.pages.push(this.commands.join("\n"));
    const count = this.pages.length;
    const streams = this.pages.map((content, i) => content +
      `\n${rule} rg 40 39 515 .7 re f\nBT /F1 8 Tf ${muted} rg 1 0 0 1 40 25 Tm <${hex("GD Gémeos · Uso do clube")}> Tj ET\nBT /F1 8 Tf ${muted} rg 1 0 0 1 490 25 Tm <${hex(`Página ${i + 1} / ${count}`)}> Tj ET`);
    const logo = Array.from(atob(clubLogoJpeg), c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("") + ">";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [" + streams.map((_, i) => (7 + 2 * i) + " 0 R").join(" ") + "] /Count " + count + " >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      "<< /Type /XObject /Subtype /Image /Width 120 /Height 120 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length " + logo.length + " >>\nstream\n" + logo + "\nendstream",
      "<< /Producer (GD Gemeos) >>",
    ];
    streams.forEach((content, i) => {
      objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + width + " " + height + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R >> >> /Contents " + (8 + 2 * i) + " 0 R >>");
      objects.push("<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
    });
    let pdf = "%PDF-1.4\n"; const offsets = [0];
    objects.forEach((obj, i) => { offsets.push(pdf.length); pdf += (i + 1) + " 0 obj\n" + obj + "\nendobj\n"; });
    const xref = pdf.length;
    pdf += "xref\n0 " + offsets.length + "\n0000000000 65535 f \n";
    for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, "0") + " 00000 n \n";
    pdf += "trailer\n<< /Size " + offsets.length + " /Root 1 0 R /Info 6 0 R >>\nstartxref\n" + xref + "\n%%EOF";
    return new TextEncoder().encode(pdf);
  }
}
export function downloadClubPdf(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a"); link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
