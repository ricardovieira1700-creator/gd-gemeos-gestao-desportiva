import { useEffect, useMemo, useState } from "react";
import { catalogAges, filterCatalog, loadTrainingCatalog } from "./domain/training-catalog.js";
import "./training-catalog.css";

export type CatalogRow = {
  codigo: string; escalao: string; idades: string; titulo: string; tema: string;
  espaco: string; jogadores: string; duracao: string; material: string; objetivo: string;
  dinamica: string; progressao: string; svg: string;
};

export default function TrainingCatalogPicker({ scope, initialAge, onSelect, onSelectMany, maxSelected = 30 }: {
  scope: string; initialAge?: string; onSelect?: (row: CatalogRow) => Promise<void>;
  onSelectMany?: (rows: CatalogRow[]) => Promise<void>; maxSelected?: number;
}) {
  const [age,setAge] = useState(catalogAges.includes(initialAge ?? "") ? initialAge! : "Sub-13");
  const [rows,setRows] = useState<CatalogRow[]>([]);
  const [query,setQuery] = useState("");
  const [topic,setTopic] = useState("");
  const [onlyFavorites,setOnlyFavorites] = useState(false);
  const [favorites,setFavorites] = useState<string[]>([]);
  const [page,setPage] = useState(0);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState("");
  const [expanded,setExpanded] = useState("");
  const [selected,setSelected] = useState<CatalogRow[]>([]);
  useEffect(() => {
    try { setFavorites(JSON.parse(localStorage.getItem("gd-training-favorites:" + scope) ?? "[]")); }
    catch { setFavorites([]); }
  }, [scope]);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setRows([]); setTopic(""); setPage(0); setExpanded("");
    void loadTrainingCatalog(age).then(data => { if (active) setRows(data); })
      .catch(() => { if (active) setError("Não foi possível carregar os exercícios. Tenta novamente."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [age]);
  const topics = useMemo(() => [...new Set(rows.map(r => r.tema))].sort((a,b) => a.localeCompare(b,"pt-PT")), [rows]);
  const filtered = useMemo(() => filterCatalog(rows,{query,topic,favorites:onlyFavorites,favoriteIds:favorites}),[rows,query,topic,onlyFavorites,favorites]);
  function toggle(code: string) {
    const next = favorites.includes(code) ? favorites.filter(x => x !== code) : [...favorites,code];
    setFavorites(next);
    try { localStorage.setItem("gd-training-favorites:" + scope, JSON.stringify(next)); }
    catch { setError("Não foi possível guardar os favoritos neste dispositivo."); }
    setPage(0);
  }
  async function select(row: CatalogRow) {
    setBusy(row.codigo); setError("");
    try { await onSelect?.(row); }
    catch { setError("Não foi possível preparar o diagrama. Tenta novamente."); }
    finally { setBusy(""); }
  }
  function toggleSelected(row: CatalogRow) {
    setSelected(current => current.some(item => item.codigo === row.codigo)
      ? current.filter(item => item.codigo !== row.codigo)
      : current.length < maxSelected ? [...current, row] : current);
  }
  async function addSelected() {
    if (!onSelectMany || !selected.length) return;
    setBusy("selected"); setError("");
    try { await onSelectMany(selected); setSelected([]); }
    catch { setError("Não foi possível preparar os exercícios. Tenta novamente."); }
    finally { setBusy(""); }
  }
  const pages = Math.ceil(filtered.length / 8);
  return <section className="exercise-library-picker catalog-picker">
    <div className="exercise-library-picker-heading"><div><strong>Catálogo de exercícios</strong>
      <small>1.000 exercícios distribuídos por escalão. Consulta o diagrama antes de adicionar.</small></div></div>
    <div className="catalog-filters">
      <label>Escalão<select value={age} onChange={e => setAge(e.target.value)}>{catalogAges.map(a => <option key={a}>{a}</option>)}</select></label>
      <label>Tema<select value={topic} onChange={e => {setTopic(e.target.value);setPage(0);}}><option value="">Todos os temas</option>{topics.map(t => <option key={t}>{t}</option>)}</select></label>
      <label>Pesquisar<input type="search" value={query} onChange={e => {setQuery(e.target.value);setPage(0);}} placeholder="Nome, código ou objetivo" /></label>
      <label className="catalog-favorite-filter"><input type="checkbox" checked={onlyFavorites} onChange={e => {setOnlyFavorites(e.target.checked);setPage(0);}} /> Só favoritos</label>
    </div>
    {loading && <p role="status">A carregar exercícios…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !error && !filtered.length && <p>Sem exercícios para estes filtros.</p>}
    <div className="catalog-results">{filtered.slice(page*8,page*8+8).map(row => <article key={row.codigo}>
      <div className="catalog-card-heading"><strong>{row.titulo}</strong>
        <button type="button" className="button button-secondary button-small" aria-pressed={favorites.includes(row.codigo)} onClick={() => toggle(row.codigo)}>{favorites.includes(row.codigo) ? "★ Favorito" : "☆ Favorito"}</button></div>
      <small>{row.codigo} · {row.tema} · {row.duracao} · {row.jogadores}</small>
      <p>{row.objetivo}</p>
      <div className="catalog-card-actions"><button type="button" className="button button-secondary button-small" onClick={() => setExpanded(expanded===row.codigo ? "" : row.codigo)}>{expanded===row.codigo ? "Ocultar diagrama" : "Ver diagrama"}</button>
        {onSelectMany ? <label className="catalog-select-check"><input type="checkbox" checked={selected.some(item => item.codigo === row.codigo)}
          disabled={!!busy || (selected.length >= maxSelected && !selected.some(item => item.codigo === row.codigo))}
          onChange={() => toggleSelected(row)} /> Selecionar</label>
        : <button type="button" className="button button-primary button-small" disabled={!!busy} onClick={() => void select(row)}>{busy===row.codigo ? "A preparar…" : "Usar exercício"}</button>}</div>
      {expanded===row.codigo && <img alt={`Diagrama de ${row.titulo}`} src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(row.svg)} />}
    </article>)}</div>
    {onSelectMany && <div className="catalog-card-actions"><button type="button" className="button button-primary"
      disabled={!selected.length || !!busy} onClick={() => void addSelected()}>{busy === "selected" ? "A preparar…" : `Adicionar à sessão (${selected.length}/${maxSelected})`}</button></div>}
    {pages>1 && <div className="catalog-card-actions"><button type="button" className="button button-secondary button-small" disabled={!page} onClick={() => setPage(p=>p-1)}>Anterior</button>
      <span>{page+1} / {pages} · {filtered.length} exercícios</span>
      <button type="button" className="button button-secondary button-small" disabled={page+1>=pages} onClick={() => setPage(p=>p+1)}>Seguinte</button></div>}
  </section>;
}
