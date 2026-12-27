// The simulation uses only the nine area totals from the selected reference.
/** @param {{title: string, maximum: number}[]} areas
 * @param {{category: string, title: string, status: string, points: number, target_stars: number, mandatory: boolean}[]} criteria
 * @param {Record<number, string>} hypothetical
 * @param {number} stars
 */
export function certificationSimulation(areas, criteria, hypothetical, stars) {
  const rows = areas.map((area, index) => {
    const title = `Critério ${index + 1} · ${area.title}`;
    const record = criteria.find(item => item.category === "Área de avaliação" && item.title === title);
    const recorded = record?.status === "complete" ? Number(record.points) : 0;
    const validRecorded = Number.isFinite(recorded) && recorded >= 0 && recorded <= area.maximum;
    const current = validRecorded ? recorded : 0;
    const raw = hypothetical[index] ?? current;
    const value = Number(raw);
    const valid = raw !== "" && Number.isFinite(value) && value >= 0 && value <= area.maximum;
    return { ...area, current, value: valid ? value : null, validRecorded, configured: !!record };
  });
  const current = Math.round(rows.reduce((sum, row) => sum + row.current, 0) * 100) / 100;
  const valid = rows.every(row => row.validRecorded && row.value !== null);
  const projected = valid ? Math.round(rows.reduce((sum, row) => sum + (row.value ?? 0), 0) * 100) / 100 : null;
  const threshold = stars === 4 ? 80 : 50;
  const access = criteria.filter(item => item.category === "Acesso" &&
    (stars === 4 ? !(item.target_stars === 3 && item.title.startsWith("Quatro equipas")) : item.target_stars === 3));
  const mandatory = criteria.filter(item => item.mandatory && item.category !== "Acesso" &&
    !["Referência anterior", "Preparação interna"].includes(item.category) && item.target_stars <= stars);
  return {
    rows, current, projected, threshold,
    currentGap: Math.max(0, Math.round((threshold - current) * 100) / 100),
    projectedGap: projected === null ? null : Math.max(0, Math.round((threshold - projected) * 100) / 100),
    accessPending: access.filter(item => item.status !== "complete").length,
    mandatoryPending: mandatory.filter(item => item.status !== "complete").length,
    accessConfigured: access.length,
    completeAreas: rows.filter(row => row.configured).length,
  };
}
