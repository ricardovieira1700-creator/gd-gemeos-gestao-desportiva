export const staffAreas = [
  { id: "roster", label: "Plantel e fichas" },
  { id: "training", label: "Treinos e assiduidade" },
  { id: "matches", label: "Jogos e convocatórias" },
  { id: "evolution", label: "Evolução e planeamento" },
] as const;
export type StaffArea = typeof staffAreas[number]["id"];
export const allStaffAreas: StaffArea[] = staffAreas.map((area) => area.id);
