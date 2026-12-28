import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Run = { state: "verified" | "failed"; completed_at: string; database_bytes: number | null };
type Check = { last_run: Run | null; last_verified: Run | null; buckets: { id: string; private: boolean; exists: boolean }[]; rls: boolean };
const date = (value: string) => new Date(value).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon" });

export default function ProductionCheckView({ client, clubId }: { client: SupabaseClient<any>; clubId: string }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setCheck(null); setError("");
    void Promise.resolve(client.rpc("club_production_check", { p_club: clubId })).then(({ data, error }) => {
      if (!active) return;
      if (error || !data) setError("Não foi possível consultar o estado. Verifica a ligação e a instalação das atualizações.");
      else setCheck(data as Check);
    }).catch(() => { if (active) setError("Não foi possível consultar o estado."); });
    return () => { active = false; };
  }, [client, clubId, revision]);
  return <section className="panel production-check">
    <div className="panel-heading"><div><p className="eyebrow">Continuidade</p><h2>Verificação de produção</h2></div>
      <button type="button" className="button button-secondary" onClick={() => refresh(n => n + 1)}>Atualizar</button></div>
    {error ? <p role="alert">{error}</p> : !check ? <p role="status">A consultar o estado…</p> : <>
      <h3>Cópias de segurança</h3>
      <p>{check.last_verified ? `Última cópia verificada · ${date(check.last_verified.completed_at)}` : "Ainda não há cópias verificadas registadas."}</p>
      {check.last_verified && Date.now()-Date.parse(check.last_verified.completed_at)>36*3600000 &&
        <p role="alert">A última cópia verificada tem mais de 36 horas. Confirma o agendamento e o estado do operador.</p>}
      <p className="privacy-hint">O registo refere-se à cópia do projeto Supabase. O arquivo pode incluir outros clubes.</p>
      {check.last_run?.state === "failed" && <p role="alert">A última tentativa falhou · {date(check.last_run.completed_at)}</p>}
      <h3>Armazenamento e acessos</h3>
      <ul>{check.buckets.map(b => <li key={b.id}>{b.id} · {!b.exists ? "Em falta" : b.private ? "Privado" : "Público — rever"}</li>)}</ul>
      <p>RLS nas tabelas verificadas · {check.rls ? "Ativa" : "Rever"}</p>
    </>}
    <h3>Verificação manual</h3>
    <ul><li>Confirmar variáveis e segredos no servidor.</li><li>Testar instalação e funcionamento offline da PWA.</li>
      <li>Confirmar configuração e envio de teste do WhatsApp Business.</li><li>Ensaiar recuperação num projeto separado e confirmar a cópia fora do servidor.</li></ul>
    <p className="privacy-hint">A verificação de RLS confirma a ativação nas tabelas indicadas. As permissões exigem testes com contas de cada função.</p>
  </section>;
}
