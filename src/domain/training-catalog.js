import { normalizeSearch } from "./quick-search.js";

export const catalogAges = [7, 9, 11, 13, 15, 17, 19].map(n => `Sub-${n}`);
const cache = new Map();
/** @typedef {{codigo:string,escalao:string,idades:string,titulo:string,tema:string,espaco:string,jogadores:string,duracao:string,material:string,objetivo:string,dinamica:string,progressao:string,svg:string}} CatalogRow */
/** @returns {Promise<CatalogRow[]>} */
export async function loadTrainingCatalog(age) {
  if (!catalogAges.includes(age)) throw new Error("Escalão inválido.");
  if (!cache.has(age)) {
    const request = (async () => {
      const response = await fetch(`/training-catalog/${age}.json.bin`);
      if (!response.ok || !response.body) throw new Error("Não foi possível carregar a biblioteca.");
      const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text());
    })();
    cache.set(age, request);
    request.catch(() => cache.delete(age));
  }
  return cache.get(age);
}
/** @param {CatalogRow[]} rows @param {{query?:string,topic?:string,favorites?:boolean,favoriteIds?:string[]}} options */
export function filterCatalog(rows, { query = "", topic = "", favorites = false, favoriteIds = [] } = {}) {
  const q = normalizeSearch(query);
  return rows.filter(row => (!topic || row.tema === topic)
    && (!favorites || favoriteIds.includes(row.codigo))
    && (!q || normalizeSearch([row.codigo, row.titulo, row.tema, row.objetivo, row.material, row.jogadores].join(" ")).includes(q)));
}
/** @param {CatalogRow} row */
export function catalogToExercise(row) {
  const numbers = row.duracao.match(/\d+/g)?.map(Number) ?? [10];
  return {
    title: row.titulo, duration_minutes: String(Math.max(1, Math.min(180, numbers[0]))),
    description: row.dinamica, spatial_organization: row.espaco, variants: row.progressao,
    category: row.tema, objective: row.objetivo, success_criteria: "", repetitions: "",
    athlete_count: "", phase: /** @type {const} */ ("fundamental"), board_data: '{"markers":[],"strokes":[]}',
    diagram_path: "", diagram_url: "", save_to_library: false,
  };
}
/** @param {string} svg @returns {Promise<File>} */
export function svgToPng(svg) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 960; canvas.height = 580;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Não foi possível preparar o diagrama.");
        ctx.drawImage(image, 0, 0, 960, 580);
        canvas.toBlob(blob => {
          URL.revokeObjectURL(url);
          if (!blob) reject(new Error("Não foi possível preparar o diagrama."));
          else resolve(new File([blob], "diagrama-exercicio.png", { type: "image/png" }));
        }, "image/png");
      } catch (error) { URL.revokeObjectURL(url); reject(error); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Diagrama indisponível.")); };
    image.src = url;
  });
}
