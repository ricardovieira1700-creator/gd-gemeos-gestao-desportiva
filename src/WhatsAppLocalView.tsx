import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Member = { id: string; full_name: string; member_type: string; active: boolean; whatsapp_opt_in_at: string | null; whatsapp_opt_out_at: string | null; whatsapp_opt_in_source: string | null; whatsapp_opt_in_purpose: string | null };
type Recipient = { member_id: string | null; name: string; phone: string; message: string };
type Job = { id: string; member_id: string | null; is_test: boolean; status: string; reason: string | null; created_at: string };
type Status = { desired: boolean; state: string; qr: string | null; daily_limit: number; stopped: boolean; jobs: Job[]; consents: Record<string,boolean> };
const states: Record<string,string> = { offline:"Serviço desligado", disconnected:"Desligado", connecting:"A ligar", qr:"A aguardar leitura do QR", ready:"Ligado", error:"Erro de ligação" };
const labels: Record<string,string> = { pending:"Em fila", sending:"A enviar", sent:"Enviado", failed:"Falhou", no_whatsapp:"Sem WhatsApp", cancelled:"Cancelado", unknown:"Envio incerto" };

export default function WhatsAppLocalView({client,clubId,members}:{client:SupabaseClient<any>;clubId:string;members:Member[]}) {
  const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [body,setBody]=useState(""),[audience,setAudience]=useState("all"),[selected,setSelected]=useState<string[]>([]);
  const [phone,setPhone]=useState(""),[limit,setLimit]=useState("50"),[busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<{id:string;recipients:Recipient[]}|null>(null);
  const [consentMember,setConsentMember]=useState(""),[source,setSource]=useState(""),[purpose,setPurpose]=useState("Comunicações do clube por WhatsApp Web");
  const consent=(m:Member)=>status?.consents?.[m.id]===true;
  const associates=members.filter(m=>m.member_type==="associate"&&m.active);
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
  useEffect(()=>{setStatus(null);setPreview(null);setSelected([]);setConsentMember("");setError("");setNotice("");},[clubId]);
  async function action(name:string,params:Record<string,unknown>) {
    setBusy(true);setError("");setNotice("");
    try {
      const {data,error}=await client.rpc(name,params);
      if(error)throw new Error(error.message);
      return data;
    } catch(e) {setError(e instanceof Error?e.message:"Não foi possível concluir a operação.");return null;}
    finally {setBusy(false);}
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
  async function control(command:string) {
    await action("wa_local_control_action",{p_club:clubId,p_action:command,p_limit:command==="limit"?Number(limit):null});
    if(command==="stop"||command==="disconnect")setPreview(null);
  }
  async function prepare(test=false) {
    const data=await action("wa_local_preview",{p_club:clubId,p_body:body,p_audience:test?"test":audience,
      p_ids:test?[]:selected,p_test_phone:test?phone:null});
    if(data)setPreview(data as {id:string;recipients:Recipient[]});
  }
  async function confirm() {
    if(!preview)return;
    const result=await action("wa_local_confirm",{p_preview:preview.id});
    if(result!==null){setNotice(result+" envio(s) colocado(s) em fila.");setPreview(null);}
  }
  return <section className="page-stack">
    <div className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Alternativa ao WhatsApp Business</p><h2>WhatsApp Web</h2></div></div>
      <p className="muted">O serviço local tem de estar ligado. A biblioteca é não oficial e o número pode ser bloqueado pelo WhatsApp.</p>
      <p role="status">Estado · {states[status?.state??"offline"]??"Desconhecido"}</p>
      <div className="squad-print-actions">
        <button className="button button-primary" disabled={busy||!!status?.desired} onClick={()=>void control("connect")}>Ligar por QR</button>
        <button className="button button-secondary" disabled={busy||!status?.desired} onClick={()=>void control("disconnect")}>Desligar</button>
        <button className="button button-secondary" disabled={busy} onClick={()=>void control("stop")}>Parar fila</button>
      </div>
      {status?.qr&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(status.qr)&&<img width={250} height={250} src={status.qr} alt="Código QR para ligar o WhatsApp do clube"/>}
      <label>Limite diário<input type="number" min={1} max={1000} value={limit} onChange={e=>setLimit(e.target.value)}/></label>
      <button className="button button-secondary" disabled={busy||!Number.isInteger(Number(limit))||Number(limit)<1||Number(limit)>1000} onClick={()=>void control("limit")}>Guardar limite</button>
      <small>Limite atual · {status?.daily_limit??"—"}</small>
    </div>
    <div className="panel form-panel"><h2>Consentimento dos sócios</h2>
      <p className="muted">O envio começa desativado para todos. Regista a autorização expressa e a sua origem antes de ativar.</p>
      <label>Sócio<select value={consentMember} onChange={e=>{setConsentMember(e.target.value);setSource("");}}>
        <option value="">Escolher sócio</option>{associates.map(m=><option key={m.id} value={m.id}>{m.full_name} · {consent(m)?"Autorizado":"Sem autorização"}</option>)}
      </select></label>
      <label>Origem do registo<input maxLength={250} value={source} onChange={e=>setSource(e.target.value)} placeholder="Ex. formulário assinado ou autorização verbal registada"/></label>
      <label>Finalidade<input maxLength={250} value={purpose} onChange={e=>setPurpose(e.target.value)}/></label>
      <div className="squad-print-actions">
        <button className="button button-primary" disabled={busy||!consentMember||!source.trim()||!purpose.trim()} onClick={()=>void recordConsent(true)}>Registar autorização expressa</button>
        <button className="button button-secondary" disabled={busy||!consentMember||!source.trim()||!purpose.trim()} onClick={()=>void recordConsent(false)}>Retirar autorização</button>
      </div>
    </div>
    <div className="panel form-panel"><h2>Preparar mensagem</h2>
      <label>Mensagem · usa {"{nome}"} para personalizar<textarea maxLength={2000} value={body} onChange={e=>{setBody(e.target.value);setPreview(null);}}/></label>
      <label>Destinatários<select value={audience} onChange={e=>{setAudience(e.target.value);setPreview(null);}}>
        <option value="all">Todos os sócios ativos</option><option value="arrears">Quotas em atraso</option><option value="selected">Seleção manual</option></select></label>
      {audience==="selected"&&<div className="form-grid">{associates.map(m=><label key={m.id}><input type="checkbox" disabled={!consent(m)} checked={selected.includes(m.id)} onChange={e=>{setSelected(s=>e.target.checked?[...s,m.id]:s.filter(id=>id!==m.id));setPreview(null);}}/> {m.full_name}{!consent(m)?" · sem consentimento":""}</label>)}</div>}
      <p className="muted">Só entram sócios ativos com consentimento WhatsApp válido e número português.</p>
      <button className="button button-primary" disabled={busy||!body.trim()} onClick={()=>void prepare()}>Pré-visualizar destinatários</button>
      <label>O teu número para teste<input type="tel" value={phone} onChange={e=>{setPhone(e.target.value);setPreview(null);}} placeholder="+351…"/></label>
      <button className="button button-secondary" disabled={busy||!body.trim()||!phone.trim()} onClick={()=>void prepare(true)}>Preparar envio de teste</button>
      {preview&&<section><h3>Confirmar envio · {preview.recipients.length} destinatário(s)</h3>
        {preview.recipients.map((r,i)=><article className="portal-list-row" key={i}><strong>{r.name} · +{r.phone}</strong><p>{r.message}</p></article>)}
        <button className="button button-primary" disabled={busy||!preview.recipients.length} onClick={()=>void confirm()}>Confirmar e colocar em fila</button>
        <button className="button button-secondary" onClick={()=>setPreview(null)}>Cancelar</button></section>}
    </div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <div className="panel form-panel"><h2>Histórico de envios</h2>
      {!status?.jobs.length?<p>Sem envios registados.</p>:status.jobs.map(j=><article className="portal-list-row" key={j.id}>
        <strong>{j.is_test?"Teste":members.find(m=>m.id===j.member_id)?.full_name??"Sócio"} · {labels[j.status]??j.status}</strong>
        <small>{new Date(j.created_at).toLocaleString("pt-PT",{timeZone:"Europe/Lisbon"})}{j.reason?" · "+j.reason:""}</small></article>)}
    </div>
  </section>;
}
