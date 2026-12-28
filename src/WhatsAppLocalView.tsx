import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./whatsapp-local.css";
import { defaultLocalTemplates, validateLocalTemplate } from "./domain/whatsapp-local-templates.js";

type LocalTemplate = { id: string; name: string; body: string; preset_key?: string | null };
type Member = { id: string; full_name: string; member_type: string; active: boolean; member_number: number; athlete_id: string | null; phone: string | null };
type Recipient = { member_id: string | null; name: string; phone: string; message: string };
type Job = { id: string; member_id: string | null; is_test: boolean; status: string; reason: string | null; created_at: string };
type Status = { desired: boolean; state: string; qr: string | null; daily_limit: number; stopped: boolean; jobs: Job[]; consents: Record<string,boolean> };
const states: Record<string,string> = { offline:"Serviço desligado", disconnected:"Desligado", connecting:"A ligar", qr:"A aguardar leitura do QR", ready:"Ligado", error:"Erro de ligação" };
const labels: Record<string,string> = { pending:"Em fila", sending:"A enviar", sent:"Enviado", failed:"Falhou", no_whatsapp:"Sem WhatsApp", cancelled:"Cancelado", unknown:"Envio incerto" };

export default function WhatsAppLocalView({client,clubId,members,onContactSaved}:{client:SupabaseClient<any>;clubId:string;members:Member[];onContactSaved:(id:string,phone:string)=>void}) {
  const [tab,setTab]=useState<"connection"|"compose"|"templates"|"consent"|"history">("connection");
  const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [body,setBody]=useState(""),[audience,setAudience]=useState("active"),[selected,setSelected]=useState<string[]>([]),[search,setSearch]=useState("");
  const [phone,setPhone]=useState(""),[limit,setLimit]=useState("50"),[busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<{id:string;recipients:Recipient[]}|null>(null);
  const [templates,setTemplates]=useState<LocalTemplate[]>([]),[chosen,setChosen]=useState("");
  const [editing,setEditing]=useState<string|null>(null),[templateName,setTemplateName]=useState(""),[templateBody,setTemplateBody]=useState("");
  const [editingPreset,setEditingPreset]=useState<string|null>(null);
  const [deleteId,setDeleteId]=useState<string|null>(null);
  const [consentMember,setConsentMember]=useState(""),[source,setSource]=useState(""),[purpose,setPurpose]=useState("Comunicações do clube por WhatsApp Web");
  const [contactPhone,setContactPhone]=useState("");
  const consent=(m:Member)=>status?.consents?.[m.id]===true;
  const associates=members.filter(m=>m.member_type==="associate"||m.member_type==="athlete"||!!m.athlete_id);
  const matching=associates.filter(m=>(!search.trim()||` ${m.full_name} ${m.member_number}`.toLocaleLowerCase("pt-PT").includes(search.trim().toLocaleLowerCase("pt-PT"))));
  useEffect(()=>{
    let live=true;
    async function refresh() {
      const {data,error}=await client.rpc("wa_local_status",{p_club:clubId});
      if(!live)return;
      if(error){setError("Não foi possível consultar o serviço WhatsApp Web.");return;}
      setStatus(data as Status);
    }
    void refresh().catch(()=>{});
    const timer=setInterval(()=>void refresh().catch(()=>{}),5000);
    return()=>{live=false;clearInterval(timer);};
  },[client,clubId]);
  useEffect(()=>{setStatus(null);setTab("connection");setPreview(null);setSelected([]);setSearch("");setConsentMember("");setError("");setNotice("");},[clubId]);
  async function action(name:string,params:Record<string,unknown>) {
    setBusy(true);setError("");setNotice("");
    try {
      const {data,error}=await client.rpc(name,params);
      if(error)throw new Error(error.message);
      return data;
    } catch(e) {setError(e instanceof Error?e.message:"Não foi possível concluir a operação.");return null;}
    finally {setBusy(false);}
  }
  async function loadTemplates() {
    const {data,error}=await client.from("wa_local_templates").select("id,name,body,preset_key").eq("club_id",clubId).order("name");
    if(error){setError("Não foi possível carregar os modelos personalizados.");return;}
    setTemplates((data??[]) as LocalTemplate[]);
  }
  useEffect(()=>{
    let live=true;
    void client.from("wa_local_templates").select("id,name,body,preset_key").eq("club_id",clubId).order("name").then(({data,error})=>{
      if(!live)return;
      if(error){setError("Não foi possível carregar os modelos personalizados.");return;}
      setTemplates((data??[]) as LocalTemplate[]);
    });
    return()=>{live=false;};
  },[client,clubId]);
  useEffect(()=>{setTemplates([]);setChosen("");setEditing(null);setEditingPreset(null);setTemplateName("");setTemplateBody("");setDeleteId(null);},[clubId]);
  function editTemplate(t?:LocalTemplate, preset=false) {
    setEditingPreset(null);
    setEditing(t&&!preset?t.id:null);setTemplateName(t?.name??"");setTemplateBody(t?.body??"");
    setDeleteId(null);setError("");setNotice("");
  }
  function editPreset(t:{id:string;name:string;body:string}) {
    setEditing(null);setEditingPreset(t.id);setTemplateName(t.name);setTemplateBody(t.body);
    setDeleteId(null);setError("");setNotice("");
    window.setTimeout(()=>document.getElementById("wa-template-editor")?.scrollIntoView({block:"center",behavior:"smooth"}),0);
  }
  async function saveTemplate() {
    const problem=validateLocalTemplate(templateName,templateBody);
    if(problem){setError(problem);return;}
    const result=editingPreset
      ? await action("wa_local_preset_save",{p_club:clubId,p_key:editingPreset,p_name:templateName,p_body:templateBody})
      : await action("wa_local_template_save",{p_club:clubId,p_id:editing,p_name:templateName,p_body:templateBody});
    if(result){setNotice("Modelo guardado.");setEditing(null);setEditingPreset(null);setTemplateName("");setTemplateBody("");setChosen("");await loadTemplates();}
  }
  async function deleteTemplate() {
    if(!deleteId)return;
    const result=await action("wa_local_template_delete",{p_club:clubId,p_id:deleteId});
    if(result){if(chosen==="custom:"+deleteId)setChosen("");if(editing===deleteId)editTemplate();
      setDeleteId(null);setNotice("Modelo eliminado.");await loadTemplates();}
  }
  function applyTemplate() {
    const t=chosen.startsWith("default:")?(templates.find(x=>x.preset_key===chosen.slice(8))??defaultLocalTemplates.find(x=>x.id===chosen.slice(8))):
      templates.find(x=>x.id===chosen.slice(7));
    if(t){setBody(t.body);setPreview(null);setNotice("Modelo aplicado. Podes editar a mensagem antes de enviar.");}
  }
  async function recordConsent(optedIn:boolean) {
    const result=await action("wa_local_record_consent",{p_club:clubId,p_member:consentMember,p_opted_in:optedIn,p_source:source,p_purpose:purpose});
    if(result!==null) {
      setNotice(optedIn?"Consentimento registado.":"Consentimento retirado.");
      setSource("");
      const {data}=await client.rpc("wa_local_status",{p_club:clubId});
      if(data)setStatus(data as Status);
    }
  }
  async function saveAthletePhone() {
    const result=await action("wa_local_set_athlete_phone",{p_club:clubId,p_member:consentMember,p_phone:contactPhone});
    if(result!==null) {
      setNotice("Contacto guardado. Se o número mudou, regista novamente a autorização.");
      onContactSaved(consentMember,contactPhone);
      const {data}=await client.rpc("wa_local_status",{p_club:clubId});
      if(data)setStatus(data as Status);
    }
  }
  async function control(command:string) {
    await action("wa_local_control_action",{p_club:clubId,p_action:command,p_limit:command==="limit"?Number(limit):null});
    if(command==="stop"||command==="disconnect")setPreview(null);
  }
  async function prepare(test=false) {
    const data=await action("wa_local_preview_filtered",{p_club:clubId,p_body:body,p_audience:test?"test":audience,
      p_ids:test?[]:selected,p_test_phone:test?phone:null,p_search:test||audience==="selected"?"":search});
    if(data)setPreview(data as {id:string;recipients:Recipient[]});
  }
  async function confirm() {
    if(!preview)return;
    const result=await action("wa_local_confirm",{p_preview:preview.id});
    if(result!==null){setNotice(result+" envio(s) colocado(s) em fila.");setPreview(null);}
  }
  const ready=status?.state==="ready";
  const qr=status?.qr&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(status.qr)?status.qr:null;
  const tabs=[["connection","Ligação"],["compose","Enviar mensagem"],["templates","Modelos"],["consent","Consentimentos"],["history","Histórico"]] as const;
  const authorized=associates.filter(consent).length;
  const presets=defaultLocalTemplates.map(t=>{const saved=templates.find(x=>x.preset_key===t.id);return saved?{id:t.id,name:saved.name,body:saved.body}:t;});
  const customTemplates=templates.filter(t=>!t.preset_key);
  return <section className="wa-local" aria-label="WhatsApp Web">
    <header className="wa-local-header">
      <div><h2>WhatsApp Web</h2><p>Comunicações com os sócios</p></div>
      <span className={"wa-local-state "+(ready?"is-ready":status?.state==="qr"?"is-waiting":"")} role="status">
        <span aria-hidden="true"/>{status?states[status.state]??"Desconhecido":"A consultar"}
      </span>
    </header>
    <nav className="wa-local-tabs" aria-label="Áreas de WhatsApp Web">
      {tabs.map(([key,label])=><button type="button" key={key} aria-current={tab===key?"page":undefined}
        onClick={()=>{setTab(key);setError("");setNotice("");}}>{label}</button>)}
    </nav>
    {error&&<p className="wa-local-feedback" role="alert">{error}</p>}
    {notice&&<p className="wa-local-feedback" role="status">{notice}</p>}
    {tab==="connection"&&<div className="wa-local-content">
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Ligação do clube</h3><p>Associa o número utilizado pelo clube.</p></div></div>
        {qr?<div className="wa-local-qr">
          <img width={250} height={250} src={qr} alt="Código QR para ligar o WhatsApp do clube"/>
          <div><h4>Ler código QR</h4><p>No telemóvel do clube, abre o WhatsApp e entra em <strong>Dispositivos associados → Associar dispositivo</strong>.</p>
            <p>O código é atualizado automaticamente.</p></div>
        </div>:<div className="wa-local-connection">
          <div><strong>{ready?"Número associado":status?.state==="connecting"?"A preparar ligação":"Estado da ligação"}</strong>
            <p>{ready?"O serviço está pronto para processar a fila.":status?.state==="offline"?"O serviço local está indisponível. Verifica o Mac onde está instalado.":status?.desired?"A aguardar o código QR do serviço.":"Inicia a ligação para obter o código QR."}</p></div>
        </div>}
        <div className="wa-local-actions">
          {!status?.desired&&<button type="button" className="button button-primary" disabled={busy||!status||status.state==="offline"} onClick={()=>void control("connect")}>Ligar por QR</button>}
          {status?.desired&&<button type="button" className="button button-secondary" disabled={busy} onClick={()=>void control("disconnect")}>Desligar número</button>}
          {ready&&<button type="button" className="button button-primary" onClick={()=>setTab("compose")}>Preparar mensagem</button>}
        </div>
      </section>
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Controlo da fila</h3><p>Limite atual de {status?.daily_limit??"—"} envios por dia.</p></div></div>
        <div className="wa-local-settings">
          <label>Limite diário<input type="number" min={1} max={1000} value={limit} onChange={e=>setLimit(e.target.value)}/></label>
          <button type="button" className="button button-secondary" disabled={busy||!Number.isInteger(Number(limit))||Number(limit)<1||Number(limit)>1000} onClick={()=>void control("limit")}>Guardar limite</button>
        </div>
        <div className="wa-local-stop"><p>Parar cancela os envios ainda em espera.</p>
          <button type="button" className="button button-secondary" disabled={busy||!!status?.stopped} onClick={()=>void control("stop")}>Parar fila</button></div>
      </section>
      <details className="wa-local-note"><summary>Sobre esta ligação</summary><p>O serviço local precisa de estar ligado. A biblioteca é não oficial e o WhatsApp pode bloquear o número.</p></details>
    </div>}
    {tab==="compose"&&<div className="wa-local-content">
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Preparar mensagem</h3><p>Escolhe os destinatários e revê o texto antes de enviar.</p></div></div>
        {!ready&&<p className="wa-local-hint">Liga o número na área Ligação antes de confirmar envios.</p>}
        <div className="wa-local-template-picker">
          <label>Mensagem pré-definida<select value={chosen} onChange={e=>setChosen(e.target.value)}>
            <option value="">Escolher modelo</option>
            <optgroup label="Modelos do clube">{presets.map(t=><option key={t.id} value={"default:"+t.id}>{t.name}</option>)}</optgroup>
            {!!customTemplates.length&&<optgroup label="Modelos personalizados">{customTemplates.map(t=><option key={t.id} value={"custom:"+t.id}>{t.name}</option>)}</optgroup>}
          </select></label>
          <button type="button" className="button button-secondary" disabled={!chosen} onClick={applyTemplate}>Aplicar modelo</button>
        </div>
        <div className="wa-local-fields">
          <label>Mensagem<textarea rows={5} maxLength={2000} value={body} onChange={e=>{setBody(e.target.value);setPreview(null);}}/></label>
          <small>Usa {"{nome}"} para personalizar a mensagem.</small>
          <label>Destinatários<select value={audience} onChange={e=>{setAudience(e.target.value);setPreview(null);}}>
            <option value="all">Todos os sócios</option><option value="active">Sócios ativos</option><option value="inactive">Sócios inativos</option>
            <option value="arrears">Sócios com quotas em atraso</option><option value="regularized">Sócios com quotas regularizadas</option>
            <option value="birthdays">Sócios aniversariantes de hoje</option><option value="youth_arrears">Atletas com mensalidades em atraso</option>
            <option value="selected">Seleção individual / múltipla</option></select></label>
          <label>Pesquisar destinatários<input value={search} onChange={e=>{setSearch(e.target.value);setPreview(null);}} placeholder="Nome ou número de sócio"/></label>
          {audience==="selected"&&<div className="wa-local-member-list">{matching.map(m=><label key={m.id}><input type="checkbox" disabled={!consent(m)} checked={consent(m)&&selected.includes(m.id)} onChange={e=>{const checked=e.target.checked;setSelected(s=>checked?[...s,m.id]:s.filter(id=>id!==m.id));setPreview(null);}}/><span>{m.full_name}{!consent(m)?" · sem consentimento":""}</span></label>)}</div>}
          <small>Só entram no envio os destinatários com consentimento e número português válido. Os contactos dos atletas podem ser registados em Consentimentos.</small>
        </div>
        <div className="wa-local-actions"><button type="button" className="button button-primary" disabled={busy||!body.trim()} onClick={()=>void prepare()}>Pré-visualizar envio</button></div>
      </section>
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Enviar teste</h3><p>Prepara uma mensagem para o teu número.</p></div></div>
        <div className="wa-local-fields"><label>O teu número<input type="tel" value={phone} onChange={e=>{setPhone(e.target.value);setPreview(null);}} placeholder="+351…"/></label></div>
        <div className="wa-local-actions"><button type="button" className="button button-secondary" disabled={busy||!body.trim()||!phone.trim()} onClick={()=>void prepare(true)}>Pré-visualizar teste</button></div>
      </section>
      {preview&&<section className="panel wa-local-panel" aria-label="Pré-visualização">
        <div className="wa-local-heading"><div><h3>Confirmar envio</h3><p>{preview.recipients.length} destinatário(s)</p></div></div>
        <div className="wa-local-member-list">{preview.recipients.length?preview.recipients.map((r,i)=><article className="wa-local-row" key={i}><strong>{r.name} · +{r.phone}</strong><p>{r.message}</p></article>):<p>Não existem destinatários elegíveis.</p>}</div>
        <div className="wa-local-actions"><button type="button" className="button button-primary" disabled={busy||!ready||!preview.recipients.length} onClick={()=>void confirm()}>Confirmar e colocar em fila</button>
          <button type="button" className="button button-secondary" onClick={()=>setPreview(null)}>Cancelar</button></div>
      </section>}
    </div>}
    {tab==="templates"&&<div className="wa-local-content">
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Modelos pré-definidos</h3><p>Edita o nome e o texto para guardar a versão do clube.</p></div></div>
        <div className="wa-local-template-list">{presets.map(t=><article className="wa-local-template-card" key={t.id}>
          <div><strong>{t.name}</strong><p>{t.body}</p></div>
          <div className="wa-local-actions"><button type="button" className="button button-secondary" onClick={()=>{setChosen("default:"+t.id);setBody(t.body);setPreview(null);setTab("compose");setNotice("Modelo aplicado.");}}>Usar modelo</button>
            <button type="button" className="button button-secondary" onClick={()=>editPreset(t)}>Editar modelo</button></div>
        </article>)}</div>
      </section>
      <section className="panel wa-local-panel">
        <div className="wa-local-heading"><div><h3>Modelos personalizados</h3><p>Guardados para a equipa de gestão do clube.</p></div></div>
        {customTemplates.length?<div className="wa-local-template-list">{customTemplates.map(t=><article className="wa-local-template-card" key={t.id}>
          <div><strong>{t.name}</strong><p>{t.body}</p></div>
          <div className="wa-local-actions">
            <button type="button" className="button button-secondary" onClick={()=>{setChosen("custom:"+t.id);setBody(t.body);setPreview(null);setTab("compose");setNotice("Modelo aplicado.");}}>Usar modelo</button>
            <button type="button" className="button button-secondary" onClick={()=>editTemplate(t)}>Editar</button>
            <button type="button" className="button button-secondary" onClick={()=>setDeleteId(t.id)}>Eliminar</button>
          </div>
          {deleteId===t.id&&<div className="wa-local-actions"><span>Eliminar este modelo?</span>
            <button type="button" className="button button-secondary" disabled={busy} onClick={()=>void deleteTemplate()}>Confirmar</button>
            <button type="button" className="button button-secondary" onClick={()=>setDeleteId(null)}>Cancelar</button></div>}
        </article>)}</div>:<p className="wa-local-hint">Ainda não existem modelos personalizados.</p>}
        <div className="wa-local-fields" id="wa-template-editor">
          <h4>{editing||editingPreset?"Editar modelo":"Criar modelo"}</h4>
          <label>Nome do modelo<input maxLength={80} value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder="Ex. Aviso de assembleia"/></label>
          <label>Texto<textarea rows={4} maxLength={2000} value={templateBody} onChange={e=>setTemplateBody(e.target.value)}/></label>
          <small>Usa {"{nome}"} para personalizar.</small>
        </div>
        <div className="wa-local-actions"><button type="button" className="button button-primary" disabled={busy||!templateName.trim()||!templateBody.trim()} onClick={()=>void saveTemplate()}>Guardar modelo</button>
          {(editing||editingPreset||templateName||templateBody)&&<button type="button" className="button button-secondary" onClick={()=>editTemplate()}>Limpar formulário</button>}</div>
      </section>
    </div>}
    {tab==="consent"&&<div className="wa-local-content"><section className="panel wa-local-panel">
      <div className="wa-local-heading"><div><h3>Consentimento dos destinatários</h3><p>{authorized} de {associates.length} destinatários com autorização.</p></div></div>
      <p className="wa-local-hint">Regista a autorização expressa para o número atual de cada sócio ou atleta. Para menores, confirma a autorização do responsável pelo contacto.</p>
      <div className="wa-local-fields">
        <label>Sócio ou atleta<select value={consentMember} onChange={e=>{setConsentMember(e.target.value);setSource("");setContactPhone(associates.find(m=>m.id===e.target.value)?.phone??"");}}>
          <option value="">Escolher destinatário</option>{associates.map(m=><option key={m.id} value={m.id}>{m.full_name} · {consent(m)?"Autorizado":"Sem autorização"}</option>)}
        </select></label>
        {associates.some(m=>m.id===consentMember&&(m.member_type==="athlete"||!!m.athlete_id))&&<>
          <label>Contacto autorizado do atleta<input type="tel" value={contactPhone} onChange={e=>setContactPhone(e.target.value)} placeholder="+351…" maxLength={40}/></label>
          <p className="wa-local-hint">Para menores, indica o contacto do responsável autorizado. Alterar o número invalida as autorizações anteriores.</p>
          <button type="button" className="button button-secondary" disabled={busy||!contactPhone.trim()} onClick={()=>void saveAthletePhone()}>Guardar contacto</button>
        </>}
        <label>Origem do registo<input maxLength={250} value={source} onChange={e=>setSource(e.target.value)} placeholder="Ex. formulário assinado"/></label>
        <label>Finalidade<input maxLength={250} value={purpose} onChange={e=>setPurpose(e.target.value)}/></label>
      </div>
      <div className="wa-local-actions">
        <button type="button" className="button button-primary" disabled={busy||!consentMember||!source.trim()||!purpose.trim()} onClick={()=>void recordConsent(true)}>Registar autorização</button>
        <button type="button" className="button button-secondary" disabled={busy||!consentMember||!source.trim()||!purpose.trim()||!status?.consents?.[consentMember]} onClick={()=>void recordConsent(false)}>Retirar autorização</button>
      </div>
    </section></div>}
    {tab==="history"&&<div className="wa-local-content"><section className="panel wa-local-panel">
      <div className="wa-local-heading"><div><h3>Histórico de envios</h3><p>Últimos envios e respetivos estados.</p></div></div>
      {!status?.jobs.length?<p className="wa-local-hint">Sem envios registados.</p>:<div className="wa-local-member-list">{status.jobs.map(j=><article className="wa-local-row" key={j.id}>
        <strong>{j.is_test?"Teste":members.find(m=>m.id===j.member_id)?.full_name??"Sócio"}</strong>
        <span>{labels[j.status]??j.status}</span><small>{new Date(j.created_at).toLocaleString("pt-PT",{timeZone:"Europe/Lisbon"})}{j.reason?" · "+j.reason:""}</small>
      </article>)}</div>}
    </section></div>}
  </section>;
}
