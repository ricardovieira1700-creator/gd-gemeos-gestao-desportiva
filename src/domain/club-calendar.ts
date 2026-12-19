export type Fixture = { date: string; opponent: string; home: boolean };
type Pair = [string, string, string, boolean];
const seniors: Pair[] = [
  ["2026-10-25","2027-03-07","ACRFC Tagilde",true],
  ["2026-11-08","2027-03-14","UD Polvoreira",false],
  ["2026-11-15","2027-03-21","GD Longos",true],
  ["2026-11-22","2027-04-04","GCD Águias Negras Tabuadelo",false],
  ["2026-11-28","2027-04-11","GD União Torcatense B",true],
  ["2026-12-06","2027-04-18","CCR Infias",false],
  ["2026-12-13","2027-04-25","ADCR Santa Cristina",true],
  ["2026-12-20","2027-05-02","GD Souto Gondomar",false],
  ["2027-01-10","2027-05-09","CCR Montesinhos",true],
  ["2027-01-17","2027-05-16","AC Gonça",false],
  ["2027-01-24","2027-05-23","GD Panteras Matamá",true],
  ["2027-02-07","2027-05-27","Arões SC",false],
  ["2027-02-14","2027-05-30","CA Castelões",true],
  ["2027-02-21","2027-06-06","GDR Os Amigos Urgeses",false],
];
const juvenis: Pair[] = [
  ["2026-10-18","2027-02-21","CD Ponte",true],
  ["2026-10-25","2027-02-28","OFC Antime",false],
  ["2026-11-08","2027-03-07","Santiago Mascotelos FC",true],
  ["2026-11-15","2027-03-14","Arões SC",false],
  ["2026-11-22","2027-03-21","CCD Santa Eulália B",true],
  ["2026-11-29","2027-03-27","ACD Ases Sta. Eufémia",false],
  ["2026-12-13","2027-04-04","UD Polvoreira",false],
  ["2026-12-20","2027-04-11","GD União Torcatense",true],
  ["2027-01-10","2027-04-18","GD Porto Ave",false],
  ["2027-01-17","2027-04-25","AD São Paio SC",true],
  ["2027-01-24","2027-05-02","GD Panteras Matamá",false],
  ["2027-02-07","2027-05-09","GD Vasco Gama",true],
  ["2027-02-14","2027-05-16","Desp. Arco Baúlhe",false],
];
export function fixturesFor(teamName: string, category: string | undefined, season: string | undefined): Fixture[] {
  if (season?.replace(/\s/g, "") !== "2026/2027") return [];
  const label = (teamName + " " + (category ?? "")).toLowerCase();
  const pairs = /juvenis|sub[ -]?17\b/.test(label) ? juvenis : /sénior|senior/.test(label) ? seniors : [];
  return pairs.flatMap(([first, second, opponent, home]) => [
    { date: first, opponent, home }, { date: second, opponent, home: !home },
  ]).sort((a,b) => a.date.localeCompare(b.date));
}
export const weeklySchedule = [
  { name: "Guarda-redes", days: ["19:00–20:00","19:00–20:00","—","—","—"] },
  { name: "Sub-6", days: ["19:00–20:00","—","—","19:00–20:00","—"] },
  { name: "Sub-7", days: ["19:00–20:00","—","—","19:00–20:00","—"] },
  { name: "Sub-9", days: ["19:00–20:00","—","—","19:00–20:00","—"] },
  { name: "Sub-11", days: ["—","19:00–20:00","—","19:00–20:00","—"] },
  { name: "Sub-12", days: ["19:00–20:00","19:00–20:00","—","19:00–20:00","—"] },
  { name: "Sub-13 A", days: ["19:00–20:00","19:00–20:00","—","19:00–20:00","—"] },
  { name: "Sub-17", days: ["—","19:15–20:15","19:30–20:30","—","19:30–20:30"] },
];
