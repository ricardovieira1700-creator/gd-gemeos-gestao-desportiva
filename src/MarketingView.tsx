import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { marketingGame, marketingScore, marketingTemplate } from "./domain/marketing-editor.js";

type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type Game = { id: string; opponent: string; is_home: boolean; kickoff_at: string; status: string; home_score: number; away_score: number };
type Template = { id: string; name: string; file_path: string };
const formats = [{ value: "post", label: "Publicação · 1080 × 1350", width: 1080, height: 1350 }, { value: "story", label: "Story · 1080 × 1920", width: 1080, height: 1920 }, { value: "square", label: "Quadrado · 1080 × 1080", width: 1080, height: 1080 }];
const types = [{ value: "match", label: "Dia de jogo", title: "MATCH DAY" }, { value: "goal", label: "Golo", title: "GOLO!" }, { value: "result", label: "Resultado final", title: "RESULTADO FINAL" }, { value: "custom", label: "Comunicado", title: "COMUNICADO" }];

export default function MarketingView({ client, clubId, profileId, teams }: {
  client: SupabaseClient<any>; clubId: string; profileId: string; teams: Team[];
}) {
  const [teamId, setTeamId] = useState(teams[0]?.id ?? "");
  const [games, setGames] = useState<Game[]>([]);
  const [gameId, setGameId] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [format, setFormat] = useState("post");
  const [kind, setKind] = useState("goal");
  const [headline, setHeadline] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [scorer, setScorer] = useState("");
  const [home, setHome] = useState("0");
  const [away, setAway] = useState("0");
  const [follow, setFollow] = useState(true);
  const [background, setBackground] = useState<HTMLImageElement | null>(null);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [accent, setAccent] = useState("#ffffff");
  const [position, setPosition] = useState(72);
  const [titlePosition, setTitlePosition] = useState(12);
  const [showLogo, setShowLogo] = useState(true);
  const [showTitle, setShowTitle] = useState(true);
  const [showScore, setShowScore] = useState(true);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [canva, setCanva] = useState<{ configured: boolean; connected: boolean } | null>(null);
  const [designLink, setDesignLink] = useState("https://www.canva.com/design/DAHZGRIJsKE/");
  const [canvaPage, setCanvaPage] = useState("4");
  const [canvaName, setCanvaName] = useState("Golo");
  const [preferred, setPreferred] = useState<Record<string, string>>({});
  const [canvaError, setCanvaError] = useState("");
  const [scoreError, setScoreError] = useState("");
  const [loadedTemplateId, setLoadedTemplateId] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const initializedBackground = useRef("");
  const scorerInput = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLElement>(null);
  const game = games.find(item => item.id === gameId);
  const teamName = teams.find(item => item.id === teamId)?.teams?.name ?? "GD Gémeos";
  const size = formats.find(item => item.value === format)!;
  const title = headline.trim() || types.find(item => item.value === kind)!.title;
  const canDownload = !templateId || (!!background && loadedTemplateId === templateId);

  async function canvaCall(body: Record<string, unknown>) {
    const { data, error } = await client.functions.invoke("canva-integration", { body });
    if (error) {
      const response = "context" in error ? error.context : null;
      const detail = response instanceof Response ? await response.clone().json().catch(() => null) : null;
      throw new Error(detail?.error ?? "Não foi possível contactar o Canva.");
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  useEffect(() => {
    let active = true;
    void canvaCall({ action: "status" }).then(data => { if (active) { setCanva(data); setCanvaError(""); } }).catch(() => { if (active) { setCanva(null); setCanvaError("Não foi possível verificar a ligação ao Canva."); } });
    const url = new URL(window.location.href);
    const result = url.searchParams.get("canva");
    if (result) {
      setNotice(result === "connected" ? "Canva ligado." : "Não foi possível concluir a ligação ao Canva.");
      url.searchParams.delete("canva"); window.history.replaceState(null, "", url.pathname + url.search);
    }
    return () => { active = false; };
  }, [client]);
  useEffect(() => {
    try { setPreferred(JSON.parse(localStorage.getItem(`gd-marketing-models-${clubId}`) ?? "{}")); }
    catch { setPreferred({}); }
  }, [clubId]);
  useEffect(() => {
    if (!teams.some(team => team.id === teamId)) setTeamId(teams[0]?.id ?? "");
  }, [teams, teamId]);
  useEffect(() => {
    if (!templates.length || initializedBackground.current === clubId) return;
    const type = types.find(item => item.value === kind);
    if (!type) return;
    setTemplateId(marketingTemplate(templates, preferred[kind], type.label)?.id ?? "");
    initializedBackground.current = clubId;
  }, [templates, preferred, clubId, kind]);
  function chooseKind(value: string) {
    if (value === kind) return;
    setKind(value); setHeadline(""); setScorer(""); setSubtitle("");
    const match = marketingTemplate(templates, preferred[value], types.find(type => type.value === value)!.label);
    setTemplateId(match?.id ?? "");
  }
  function savePreferred() {
    if (!templateId) return;
    const next = { ...preferred, [kind]: templateId };
    setPreferred(next);
    try { localStorage.setItem(`gd-marketing-models-${clubId}`, JSON.stringify(next)); }
    catch { setNotice("Preferência disponível apenas nesta sessão."); return; }
    setNotice("Fundo preferido guardado neste dispositivo.");
  }
  function showPreview() {
    preview.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function checkCanva() {
    setBusy(true); setCanvaError(""); setNotice("");
    try {
      const state = await canvaCall({ action: "status" });
      setCanva(state);
      setNotice(state.connected ? "Conta Canva registada. Importa uma página para verificar o acesso ao design." : state.configured ? "Canva configurado. Falta autorizar a conta do clube." : "A integração Canva ainda precisa de credenciais no servidor.");
    } catch { setCanva(null); setCanvaError("Não foi possível verificar a ligação ao Canva."); }
    finally { setBusy(false); }
  }
  function adjustDraftGoal(side: "home" | "away", delta: number) {
    setFollow(false);
    const change = side === "home" ? setHome : setAway;
    change(value => String(Math.max(0, Math.min(99, (Number(value) || 0) + delta))));
  }
  async function connectCanva() {
    setBusy(true); setNotice("");
    try {
      const data = await canvaCall({ action: "connect" });
      if (!data?.url) throw new Error("Ligação indisponível.");
      window.location.assign(data.url);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Falha na ligação."); setBusy(false); }
  }
  async function importCanva(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const match = designLink.trim().match(/^(?:https:\/\/(?:www\.)?canva\.com\/design\/)?(D[A-Za-z0-9]{7,39})(?:\/[^\s]*)?$/);
    setBusy(true); setNotice("");
    try {
      const designId = match?.[1] ?? (await canvaCall({ action: "resolve", url: designLink.trim() })).design_id;
      if (!designId) throw new Error("Não foi possível identificar o design.");
      await canvaCall({ action: "import", design_id: designId, page: Number(canvaPage), name: canvaName });
      setRevision(value => value + 1); setNotice("Página do Canva importada para a biblioteca.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Falha na importação."); }
    finally { setBusy(false); }
  }
  async function disconnectCanva() {
    if (!window.confirm("Desligar a conta Canva do clube?")) return;
    setBusy(true);
    try { await canvaCall({ action: "disconnect" }); setCanva({ configured: true, connected: false }); setNotice("Canva desligado."); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Falha ao desligar."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    setTemplates([]); setTemplateId("");
    void client.from("club_marketing_templates").select("id,name,file_path").eq("club_id", clubId).order("created_at", { ascending: false }).then(({ data, error }) => {
      if (!active) return;
      if (error) setNotice("Não foi possível carregar os modelos.");
      else setTemplates((data ?? []) as Template[]);
    });
    const image = new Image(); image.onload = () => { if (active) setLogo(image); }; image.src = "/gd-gemeos-logo.png";
    return () => { active = false; };
  }, [client, clubId, revision]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!teamId) return;
      const { data, error } = await client.from("matches").select("id,opponent,is_home,kickoff_at,status,home_score,away_score").eq("team_season_id", teamId).order("kickoff_at", { ascending: false }).limit(100);
      if (!active) return;
      if (error) { setNotice("Não foi possível carregar os jogos."); return; }
      const rows = (data ?? []) as Game[];
      setGames(rows);
      setGameId(current => rows.some(row => row.id === current) ? current : marketingGame(rows)?.id ?? "");
    }
    setGames([]); setGameId(""); setHome("0"); setAway("0");
    void load();
    return () => { active = false; };
  }, [client, teamId]);

  useEffect(() => {
    setScoreError("");
    if (!follow || !gameId) return;
    let active = true;
    async function sync() {
      const { data, error } = await client.from("matches").select("home_score,away_score,status").eq("id", gameId).eq("team_season_id", teamId).maybeSingle();
      if (!active) return;
      if (error || !data) { setScoreError("Não foi possível atualizar o resultado do jogo. Verifica a ligação."); return; }
      setScoreError("");
      setHome(marketingScore(data.home_score)); setAway(marketingScore(data.away_score));
      setGames(current => current.map(item => item.id === gameId ? { ...item, ...data } : item));
    }
    void sync(); const timer = window.setInterval(() => void sync(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [client, follow, gameId, teamId]);

  useEffect(() => {
    let active = true; setBackground(null); setLoadedTemplateId("");
    const template = templates.find(item => item.id === templateId);
    if (!template) return;
    void client.storage.from("club-documents").download(template.file_path).then(({ data, error }) => {
      if (!active) return;
      if (error || !data) { setNotice("Não foi possível abrir o fundo."); return; }
      const url = URL.createObjectURL(data); const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); if (active) { setBackground(image); setLoadedTemplateId(template.id); } };
      image.onerror = () => { URL.revokeObjectURL(url); if (active) setNotice("O fundo não é uma imagem válida."); };
      image.src = url;
    });
    return () => { active = false; };
  }, [client, templates, templateId]);

  useEffect(() => {
    const el = canvas.current; const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const w = size.width, h = size.height;
    ctx.fillStyle = "#101010"; ctx.fillRect(0, 0, w, h);
    if (background) {
      const scale = Math.max(w / background.width, h / background.height);
      const iw = background.width * scale, ih = background.height * scale;
      ctx.drawImage(background, (w-iw)/2, (h-ih)/2, iw, ih);
    } else {
      ctx.strokeStyle = "#252525"; ctx.lineWidth = 3;
      for (let x = -h; x < w; x += 38) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x+h, 0); ctx.stroke(); }
    }
    const y = h * position / 100;
    // A readable score panel sits over any supplied artwork.
    const fit = (value: string, x: number, baseline: number, max: number, initial: number, color: string) => {
      let font = initial; ctx.font = `900 ${font}px Impact, Arial Narrow, sans-serif`;
      while (ctx.measureText(value).width > max && font > 22) { font -= 2; ctx.font = `900 ${font}px Impact, Arial Narrow, sans-serif`; }
      ctx.fillStyle = color; ctx.fillText(value, x, baseline);
    };
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    if (showScore) {
      ctx.fillStyle = "rgba(0,0,0,.78)"; ctx.fillRect(35, y-105, w-70, 260);
      ctx.fillStyle = accent; ctx.fillRect(65, y-80, 90, 8);
      fit(game?.is_home === false ? game.opponent : teamName, w/2, y-28, w-140, 42, "#fff");
      fit(`${home}  –  ${away}`, w/2, y+65, w-140, 100, "#fff");
      fit(game?.is_home === false ? teamName : game?.opponent ?? "Adversário", w/2, y+120, w-140, 40, "#fff");
    }
    ctx.textAlign = "left";
    const titleY = h * titlePosition / 100;
    if (showTitle) fit(title.toUpperCase(), 65, titleY, w-130, 100, accent);
    if (scorer && kind === "goal") fit(scorer, 65, titleY+65, w-130, 48, "#fff");
    if (subtitle) fit(subtitle, 65, h-50, w-130, 34, "#fff");
    if (logo && showLogo) ctx.drawImage(logo, w-155, 32, 110, 110);
  }, [size, background, logo, position, titlePosition, showLogo, showTitle, showScore, accent, game, teamName, home, away, title, scorer, kind, subtitle]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    const file = data.get("file"); const name = String(data.get("name") ?? "").trim();
    if (!(file instanceof File) || !["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 20*1024*1024 || !name) {
      setNotice("Escolhe uma imagem PNG, JPG ou WEBP até 20 MB e indica um nome."); return;
    }
    setBusy(true); setNotice("");
    const path = `${clubId}/marketing/${crypto.randomUUID()}.${file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp"}`;
    const { error: uploadError } = await client.storage.from("club-documents").upload(path, file, { contentType: file.type });
    if (uploadError) { setBusy(false); setNotice("Não foi possível carregar o fundo."); return; }
    const { error } = await client.from("club_marketing_templates").insert({ club_id: clubId, name, file_path: path, created_by: profileId });
    if (error) { await client.storage.from("club-documents").remove([path]); setNotice("Não foi possível guardar o modelo."); }
    else { setTemplateId(""); setRevision(v => v+1); form.reset(); setNotice("Modelo guardado."); }
    setBusy(false);
  }
  async function removeTemplate(item: Template) {
    if (!window.confirm(`Apagar o modelo “${item.name}”?`)) return;
    const { error } = await client.from("club_marketing_templates").delete().eq("id", item.id).eq("club_id", clubId);
    if (error) { setNotice("Não foi possível apagar o modelo."); return; }
    await client.storage.from("club-documents").remove([item.file_path]);
    if (templateId === item.id) setTemplateId("");
    setRevision(v => v+1); setNotice("Modelo removido.");
  }
  function download() {
    if (!canDownload) { setNotice("Aguarda que o fundo selecionado seja carregado antes de descarregar."); return; }
    canvas.current?.toBlob(blob => {
      if (!blob) { setNotice("Não foi possível exportar a imagem."); return; }
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = `gd-gemeos-${kind}-${format}.png`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }
  return <div className="page-stack marketing-view">
    <div className="page-title-row"><div><p className="eyebrow">Direção · Comunicação</p><h1>Marketing do clube</h1><p className="muted">Prepara imagens para as redes sociais com os designs do clube.</p></div></div>
    {notice && <div className="notice-banner" role="status">{notice}</div>}
    <section className="panel form-panel">
      <div className="panel-heading"><div><p className="eyebrow">Design</p><h2>Canva</h2></div></div>
      {canvaError && <p className="form-error" role="alert">{canvaError}</p>}
      {canva?.connected ? <>
        <p className="privacy-hint">Conta ligada. Importa uma página como imagem para a biblioteca. Os textos que já estão na imagem devem ser removidos no Canva antes da importação.</p>
        <form onSubmit={event => void importCanva(event)}><div className="form-grid">
          <label className="field-wide">Endereço do design Canva<input type="url" required value={designLink} onChange={event => setDesignLink(event.target.value)} /><small>Aceita ligações canva.link e endereços de design.</small></label>
          <label>Página<input type="number" min="1" max="100" required value={canvaPage} onChange={event => setCanvaPage(event.target.value)} /></label>
          <label>Nome do modelo<input required maxLength={120} value={canvaName} onChange={event => setCanvaName(event.target.value)} /></label>
        </div><button className="button button-primary" disabled={busy}>Importar página</button></form>
        <button className="text-button" disabled={busy} onClick={() => void disconnectCanva()}>Desligar Canva</button>
      </> : <>
        <p className="privacy-hint">{canva?.configured ? "Autoriza a conta Canva do clube para importar designs." : "A ligação ao Canva precisa de ser configurada no portal de desenvolvimento."}</p>
        <button className="button button-primary" disabled={busy || !canva?.configured} onClick={() => void connectCanva()}>Ligar Canva</button>
      </>}
      <button className="text-button" disabled={busy} onClick={() => void checkCanva()}>Verificar ligação</button>
    </section>
    <section className="panel marketing-quick">
      <div className="panel-heading"><div><p className="eyebrow">Durante o jogo</p><h2>Publicação rápida</h2></div></div>
      <div className="form-grid">
        <label>Equipa<select value={teamId} onChange={event => setTeamId(event.target.value)}>{teams.map(team => <option key={team.id} value={team.id}>{team.teams?.name} · {team.seasons?.name}</option>)}</select></label>
        <label>Jogo<select value={gameId} onChange={event => setGameId(event.target.value)}><option value="">Sem jogo</option>{games.map(item => <option key={item.id} value={item.id}>{item.opponent} · {new Date(item.kickoff_at).toLocaleDateString("pt-PT")}</option>)}</select></label>
      </div>
      <div className="marketing-quick-types">{types.filter(t => t.value !== "custom").map(t =>
        <button key={t.value} className={kind === t.value ? "button button-primary" : "button button-secondary"} aria-pressed={kind === t.value} onClick={() => chooseKind(t.value)}>{t.label}</button>)}</div>
      <p className="muted">{game ? `${teamName} · ${game.opponent}` : "Seleciona uma equipa e um jogo no editor."}</p>
      {scoreError && <p className="form-error" role="alert">{scoreError}</p>}
      {kind === "goal" && <label>Marcador do golo<input value={scorer} onChange={event => setScorer(event.target.value)} maxLength={80} placeholder="Nome do jogador" /></label>}
      {game && <div className="marketing-score-controls">
        {(["home", "away"] as const).map(side => <div key={side}><small>{side === "home" ? (game.is_home ? teamName : game.opponent) : (game.is_home ? game.opponent : teamName)}</small>
          <div><button className="button button-secondary" aria-label="Retirar um golo" onClick={() => adjustDraftGoal(side, -1)}>−</button><strong>{side === "home" ? home : away}</strong><button className="button button-secondary" aria-label="Adicionar um golo" onClick={() => adjustDraftGoal(side, 1)}>＋</button></div>
        </div>)}
      </div>}
      <div className="marketing-quick-types"><button className="button button-secondary" onClick={showPreview}>Ver imagem</button><button className="button button-primary" disabled={!canDownload} onClick={download}>Descarregar PNG</button></div>
      <small className="muted">Os ajustes manuais alteram apenas esta imagem. Desativa a atualização automática.</small>
    </section>
    <div className="marketing-workspace">
      <section className="panel form-panel"><div className="panel-heading"><h2>Editar publicação</h2></div>
        <div className="form-grid">
          <label>Equipa<select value={teamId} onChange={e => setTeamId(e.target.value)}>{teams.map(t => <option key={t.id} value={t.id}>{t.teams?.name} · {t.seasons?.name}</option>)}</select></label>
          <label>Jogo<select value={gameId} onChange={e => setGameId(e.target.value)}><option value="">Sem jogo</option>{games.map(g => <option key={g.id} value={g.id}>{g.opponent} · {new Date(g.kickoff_at).toLocaleDateString("pt-PT")}</option>)}</select></label>
          <label>Tipo<select value={kind} onChange={e => chooseKind(e.target.value)}>{types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
          <label>Formato<select value={format} onChange={e => setFormat(e.target.value)}>{formats.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
          <label className="field-wide">Fundo<select value={templateId} onChange={e => setTemplateId(e.target.value)}><option value="">Fundo do clube</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <button type="button" className="text-button" disabled={!templateId} onClick={savePreferred}>Usar este fundo por defeito neste dispositivo</button>
          <label className="field-wide">Título personalizado<input value={headline} onChange={e => setHeadline(e.target.value)} placeholder={types.find(t => t.value === kind)?.title} maxLength={70} /></label>
          {kind === "goal" && <label className="field-wide">Marcador do golo<input ref={scorerInput} value={scorer} onChange={e => setScorer(e.target.value)} maxLength={80} placeholder="Nome do jogador" /></label>}
          <label className="field-wide">Texto de rodapé<input value={subtitle} onChange={e => setSubtitle(e.target.value)} maxLength={100} /></label>
          <label className="field-wide"><span><input type="checkbox" checked={follow && !!gameId} disabled={!gameId} onChange={e => setFollow(e.target.checked)} /> Atualizar resultado a partir do jogo</span></label>
          <label>Casa<input type="number" min="0" max="99" value={home} disabled={follow && !!gameId} onChange={e => setHome(marketingScore(e.target.value))} /></label>
          <label>Fora<input type="number" min="0" max="99" value={away} disabled={follow && !!gameId} onChange={e => setAway(marketingScore(e.target.value))} /></label>
          <label>Cor do destaque<input type="color" value={accent} onChange={e => setAccent(e.target.value)} /></label>
          <label>Posição do marcador<input type="range" min="30" max="87" value={position} onChange={e => setPosition(Number(e.target.value))} /></label>
          <label>Posição do título<input type="range" min="8" max="75" value={titlePosition} onChange={e => setTitlePosition(Number(e.target.value))} /></label>
          <div className="marketing-options">
            <label><input type="checkbox" checked={showTitle} onChange={e => setShowTitle(e.target.checked)} /> Título</label>
            <label><input type="checkbox" checked={showScore} onChange={e => setShowScore(e.target.checked)} /> Marcador</label>
            <label><input type="checkbox" checked={showLogo} onChange={e => setShowLogo(e.target.checked)} /> Logótipo</label>
          </div>
        </div><button className="button button-primary" disabled={!canDownload} onClick={download}>Descarregar PNG</button>
      </section>
      <section ref={preview} className="panel marketing-preview"><div className="panel-heading"><h2>Pré-visualização</h2></div><canvas ref={canvas} width={size.width} height={size.height} aria-label="Pré-visualização da publicação" /><button className="button button-primary" disabled={!canDownload} onClick={download}>Descarregar PNG</button></section>
    </div>
    <section className="panel form-panel"><div className="panel-heading"><h2>Biblioteca de fundos</h2></div>
      <form onSubmit={event => void upload(event)}><div className="form-grid"><label>Nome do modelo<input name="name" required maxLength={120} /></label><label>Imagem<input name="file" type="file" accept="image/png,image/jpeg,image/webp" required /></label></div><button className="button button-primary" disabled={busy}>Guardar fundo</button></form>
      {templates.map(t => <div className="direction-row" key={t.id}><strong>{t.name}</strong><button className="text-button danger-text" onClick={() => void removeTemplate(t)}>Apagar</button></div>)}
    </section>
  </div>;
}
