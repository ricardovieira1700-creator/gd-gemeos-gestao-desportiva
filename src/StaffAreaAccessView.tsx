import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { staffAreas, type StaffArea } from "./domain/staff-areas";
import { staffRoleLabel } from "./domain/staff-access.js";

type Account = { id: string; full_name: string; role: string; is_active: boolean };

export default function StaffAreaAccessView({ client, clubId }: {
  client: SupabaseClient<any>;
  clubId: string;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selected, setSelected] = useState("");
  const [areas, setAreas] = useState<StaffArea[]>([]);
  const [savedAreas, setSavedAreas] = useState<StaffArea[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const requestVersion = useRef(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      setAccounts([]); setSelected(""); setAreas([]); setSavedAreas([]);
      setNotice("");
      requestVersion.current++;
      const profiles = await client.from("profiles").select("id, full_name, role, is_active")
        .eq("club_id", clubId).in("role", ["coach", "coordinator"]).order("full_name");
      if (!active) return;
      if (profiles.error) throw profiles.error;
      const list = (profiles.data ?? []) as Account[];
      const permissions = list.length
        ? await client.from("staff_area_permissions").select("profile_id, areas").in("profile_id", list.map(account => account.id))
        : { data: [], error: null };
      if (!active) return;
      if (permissions.error) {
        setError("Não foi possível carregar os acessos. Tenta novamente.");
        setLoading(false);
        return;
      }
      const byId = new Map((permissions.data ?? []).map((row: { profile_id: string; areas: StaffArea[] }) => [row.profile_id, row.areas]));
      setAccounts(list);
      setSelected(list[0]?.id ?? "");
      setAreas(list[0] ? byId.get(list[0].id) ?? [] : []);
      setSavedAreas(list[0] ? byId.get(list[0].id) ?? [] : []);
      setLoading(false);
    }
    void load().catch(() => { if (active) { setError("Não foi possível carregar os acessos."); setLoading(false); } });
    return () => { active = false; requestVersion.current++; };
  }, [client, clubId]);

  async function selectAccount(id: string) {
    const version = ++requestVersion.current;
    setBusy(true); setNotice(""); setError("");
    try {
      const { data, error: loadError } = await client.from("staff_area_permissions")
        .select("areas").eq("profile_id", id).maybeSingle();
      if (version !== requestVersion.current) return;
      if (loadError) throw loadError;
      setSelected(id);
      setAreas(data?.areas ?? []);
      setSavedAreas(data?.areas ?? []);
    } catch { if (version === requestVersion.current) setError("Não foi possível carregar as áreas deste utilizador."); }
    finally { if (version === requestVersion.current) setBusy(false); }
  }

  const changed = [...areas].sort().join(",") !== [...savedAreas].sort().join(",");
  async function save() {
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: saveError } = await client.rpc("set_staff_area_permissions", {
        p_club_id: clubId, p_profile_id: selected, p_areas: areas,
      });
      if (saveError) throw saveError;
      setSavedAreas([...areas]);
      setNotice("Acessos guardados. As alterações aplicam-se à conta selecionada.");
    } catch { setError("Não foi possível guardar os acessos. Tenta novamente."); }
    finally { setBusy(false); }
  }

  return <div className="page-stack">
    <div><p className="eyebrow">Direção · Permissões</p><h2>Acessos por área</h2>
      <p className="muted">Escolhe um treinador ou coordenador e define as áreas disponíveis nas equipas atribuídas.</p></div>
    {notice && <div className="notice-banner" role="status">{notice}</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {loading ? <div className="center-inline"><span className="loader" />A carregar acessos…</div> :
      accounts.length === 0 ? <div className="empty-state"><strong>Sem treinadores ou coordenadores</strong><span>Cria primeiro uma conta em Gestão de Utilizadores.</span></div> :
      <section className="panel form-panel">
        <label>Utilizador
          <select value={selected} disabled={busy} onChange={(event) => {
            if (changed && !window.confirm("Descartar as alterações por guardar?")) return;
            void selectAccount(event.target.value);
          }}>
            {accounts.map((account) => <option key={account.id} value={account.id}>
              {account.full_name} · {staffRoleLabel(account.role)}{account.is_active ? "" : " · Desativado"}
            </option>)}
          </select>
        </label>
        <fieldset className="staff-team-picker"><legend>Áreas com acesso</legend>
          {staffAreas.map((area) => <label key={area.id}>
            <input type="checkbox" disabled={busy} checked={areas.includes(area.id)} onChange={(event) => {
              setNotice("");
              setAreas(event.target.checked ? [...areas, area.id] : areas.filter((id) => id !== area.id));
            }} />{area.label}
          </label>)}
        </fieldset>
        <p className="privacy-hint">As equipas são atribuídas em Gestão de Utilizadores. Saúde e finanças seguem as permissões próprias das respetivas funções.</p>
        <button className="button button-primary" disabled={busy || !changed} onClick={() => void save()}>{busy ? "A processar…" : "Guardar acessos"}</button>
      </section>}
  </div>;
}
