type NavId = "home" | "plantel" | "agenda" | "treinos" | "jogos" | "evolucao" | "clube" | "marketing" | "staff" | "calendario" | "more";
export default function NavigationIcon({ name }: { name: NavId }) {
  const paths = {
    home: <><path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/></>,
    plantel: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/></>,
    agenda: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 3h3"/></>,
    treinos: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M3 12h4m10 0h4"/><circle cx="12" cy="12" r="3"/></>,
    jogos: <><circle cx="12" cy="12" r="9"/><path d="m12 8 4 3-1.5 4h-5L8 11l4-3Zm0 0V3m4 8 4.5-2m-6 6 3 4m-8-4-3 4M8 11 3.5 9"/></>,
    evolucao: <><path d="M4 20h16M6 16l5-6 4 3 6-9m-6 0h6v6"/></>,
    clube: <><path d="m3 9 9-6 9 6M5 10v9m5-9v9m4-9v9m5-9v9M3 21h18"/></>,
    marketing: <><path d="m3 10 15-6v15L3 13v-3Zm4 5 2 6h4l-2-5m10-8v7"/></>,
    staff: <><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,
    calendario: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 3h3"/></>,
    more: <><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></>,
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
