// Parse the public FPF match page. Never render its HTML.
const entities = { amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">" };
export function decodeHtml(s) {
  return s.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|nbsp|lt|gt);/gi, (whole, v) => {
    if (v[0] !== "#") return entities[v.toLowerCase()] ?? whole;
    const n = v[1]?.toLowerCase() === "x" ? parseInt(v.slice(2), 16) : Number(v.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}
export const normalizeName = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\s*\(gr\)\s*$/i, "").replace(/[^a-z0-9]+/g, " ").trim();
const voidTags = new Set(["area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"]);
function tree(html) {
  const root = { tag: "", attrs: {}, children: [] }, stack = [root];
  const tokens = html.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) ?? [];
  for (const token of tokens) {
    if (token.startsWith("<!--") || token.startsWith("<!")) continue;
    if (token.startsWith("</")) {
      const tag = token.slice(2).match(/^[\w-]+/)?.[0]?.toLowerCase();
      for (let i=stack.length-1;i>0;i--) if (stack[i].tag===tag) { stack.length=i; break; }
    } else if (token.startsWith("<")) {
      const tag = token.slice(1).match(/^[\w-]+/)?.[0]?.toLowerCase();
      if (!tag) continue;
      const attrs = {};
      for (const m of token.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) attrs[m[1].toLowerCase()] = decodeHtml(m[2] ?? m[3] ?? m[4]);
      const n = { tag, attrs, children: [] };
      stack.at(-1).children.push(n);
      if (!voidTags.has(tag) && !token.endsWith("/>")) stack.push(n);
    } else stack.at(-1).children.push(decodeHtml(token));
  }
  return root;
}
const has = (n,c) => typeof n !== "string" && (n.attrs.class ?? "").split(/\s+/).includes(c);
function find(n, test, out=[]) {
  if (typeof n === "string") return out;
  if (test(n)) out.push(n);
  for (const child of n.children) find(child,test,out);
  return out;
}
function text(n) {
  return (typeof n === "string" ? n : n.children.map(text).join(" ")).replace(/\s+/g," ").trim();
}
const first = (n,c) => find(n,x=>has(x,c))[0];
export function parseFpfMatch(html, clubName="G.D. Gemeos") {
  if (html.length > 1500000) throw new Error("Ficha demasiado grande.");
  if (!html.includes("/Images/icon-end.png")) throw new Error("Ficha sem indicação de fim.");
  const root=tree(html), meta=find(root,n=>n.tag==="meta" && n.attrs.property==="og:title")[0];
  const title=meta?.attrs.content ?? "";
  const parts=title.match(/^(.+?) vs (.+?) — (\d{2}\/\d{2}\/\d{4})/);
  if (!parts) throw new Error("Ficha FPF sem identificação válida.");
  const home=normalizeName(parts[1])===normalizeName(clubName), away=normalizeName(parts[2])===normalizeName(clubName);
  if (home===away) throw new Error("O clube não foi identificado de forma única.");
  const sections=find(root,n=>n.tag==="section");
  const sectionFor=title=>sections.find(s=>text(first(s,"title-bar") ?? {children:[]})===title);
  const squad=[], substitutionMarked=new Set();
  for (const [label,role] of [["Equipas Iniciais","starter"],["Suplentes","substitute"]]) {
    const section=sectionFor(label);
    if (!section) continue;
    const side=find(section,n=>has(n,"lineup-team")).find(n=>has(n,home?"home-team":"away-team"));
    if (!side) continue;
    for (const p of find(side,n=>has(n,"player"))) {
      const number=Number(text(find(p,n=>n.tag==="strong")[0] ?? {children:[]}));
      const name=p.children.filter(x=>typeof x==="string").join(" ").replace(/\s+/g," ").replace(/\s*\(GR\)$/i,"").trim();
      const img=find(p,n=>n.tag==="img" && /^\/Player\/Logo\/\d+/.test(n.attrs.src ?? ""))[0];
      if (!name || !Number.isInteger(number) || number<1 || number>99) continue;
      squad.push({name,number,role,fpfId:img?.attrs.src?.match(/\d+/)?.[0] ?? null});
      if (find(p,n=>has(n,"icon-substitution")).length) substitutionMarked.add(normalizeName(name));
    }
  }
  if (squad.filter(p=>p.role==="starter").length!==11) throw new Error("Onze inicial incompleto.");
  const byName=new Map(squad.map(p=>[normalizeName(p.name),p]));
  if (byName.size!==squad.length || squad.some(p=>!p.fpfId)) throw new Error("Identidades inválidas.");
  const scoreNode=find(root,n=>has(n,"game-resume"))[0];
  const score=text(scoreNode ?? {children:[]}).match(/(\d+)\s*-\s*(\d+)/);
  if (!score) throw new Error("Resultado não encontrado.");
  const homeScore=Number(score[1]), awayScore=Number(score[2]);
  const events=[], warnings=[];
  let previousHome=0, previousAway=0;
  for (const item of find(root,n=>has(n,"timeline-item-container"))) {
    const minuteText=text(first(item,"top-tag") ?? {children:[]});
    const m=minuteText.match(/^(\d+)[′'](?:\s*\+\s*(\d+)[′'])?/);
    if (!m) continue;
    const minute=Number(m[1])+Number(m[2] ?? 0);
    if (minute>130) continue;
    const icon=find(item,n=>n.tag==="img")[0]?.attrs.src ?? "";
    const bottom=first(item,"bottom-tag");
    if (!bottom) continue;
    const player=text(find(bottom,n=>n.tag==="strong")[0] ?? {children:[]});
    const own=byName.get(normalizeName(player));
    const incoming=text(first(bottom,"in") ?? {children:[]}), outgoing=text(first(bottom,"out") ?? {children:[]});
    if (icon.includes("substitution")) {
      const out=byName.get(normalizeName(outgoing)), enter=byName.get(normalizeName(incoming));
      if (out || enter) {
        const markedOut=out && substitutionMarked.has(normalizeName(outgoing));
        const markedIn=enter && substitutionMarked.has(normalizeName(incoming));
        // A shared name can belong to the opposing side. The lineup icons identify
        // whether the club player actually took part in the substitution.
        if (!markedOut && !markedIn) continue;
        if (!out || !enter || !markedOut || !markedIn) warnings.push("Substituição com nome ambíguo: "+outgoing+" / "+incoming);
        else events.push({type:"substitution",minute,player:out.fpfId,related:enter.fpfId});
      }
    } else if (icon.includes("goal")) {
      const score=text(bottom).match(/^(\d+)\s*-\s*(\d+)/);
      if (!score) throw new Error("Golo sem resultado intermédio.");
      const h=Number(score[1]), a=Number(score[2]);
      if (!((h===previousHome+1 && a===previousAway)||(a===previousAway+1 && h===previousHome)))
        throw new Error("Sequência de golos incoerente.");
      const clubScored=home ? h>previousHome : a>previousAway;
      const isOwnGoal=icon.includes("own-goal");
      if (isOwnGoal) {
        if (own && clubScored || !own && !clubScored) throw new Error("Autogolo incoerente.");
        if (!own) warnings.push("Autogolo do adversário sem atleta do clube.");
        events.push({type:own?"own_goal":"goal",minute,player:own?.fpfId ?? null,related:null});
      } else {
        if (Boolean(own)!==clubScored) throw new Error("Marcador do golo por identificar.");
        events.push({type:clubScored?"goal":"opponent_goal",minute,player:own?.fpfId ?? null,related:null});
      }
      previousHome=h; previousAway=a;
    } else if (own && /(?:yellow-card|red-card|double-yellow-card)/.test(icon)) {
      const type=icon.includes("double-yellow") || icon.includes("red-card") ? "red_card" : "yellow_card";
      events.push({type,minute,player:own.fpfId,related:null});
    }
  }
  if (previousHome!==homeScore || previousAway!==awayScore)
    throw new Error("Os golos não coincidem com o resultado. Requer revisão.");
  const info=find(root,n=>has(n,"info-time-place"))[0];
  const clock=text(info ?? {children:[]}).match(/Data:\s*(\d{2})-(\d{2})-(\d{4})\s+Hora:\s*(\d{2}):(\d{2})/i);
  if (!clock || [clock[1],clock[2],clock[3]].join("/")!==parts[3]) throw new Error("Data ou hora inválida.");
  const kickoff=clock[3]+"-"+clock[2]+"-"+clock[1]+" "+clock[4]+":"+clock[5]+":00";
  return {home,opponent:home?parts[2]:parts[1],date:parts[3],kickoff,homeScore,awayScore,squad,events,warnings};
}

// Only fetch fixtures explicitly linked to the configured series on the official page.
export function parseFixtureIds(html, seriesId) {
  const root=tree(html), ids=new Set();
  for (const a of find(root,n=>n.tag==="a")) {
    if (!(a.attrs["data-ajax-success"] ?? "").includes("htmlSerieId_"+seriesId+"'")) continue;
    const id=(a.attrs.href ?? "").match(/^\/Competition\/GetClassificationAndMatchesByFixture\?fixtureId=(\d+)$/)?.[1];
    if (id) ids.add(id);
  }
  if (!ids.size || ids.size>50) throw new Error("Jornadas da série não encontradas.");
  return [...ids];
}
export function parseFixture(html, clubName="G.D. Gemeos") {
  const root=tree(html), result=[];
  for (const a of find(root,n=>n.tag==="a" && has(n,"game-link"))) {
    const id=(a.attrs.href ?? "").match(/^\/Match\/GetMatchInformation\?matchId=(\d+)$/)?.[1];
    const home=text(first(a,"home-team") ?? {children:[]});
    const away=text(first(a,"away-team") ?? {children:[]});
    if (!id || (normalizeName(home)===normalizeName(clubName))===(normalizeName(away)===normalizeName(clubName))) continue;
    const score=text(find(first(a,"score") ?? {children:[]},n=>n.tag==="span")[0] ?? {children:[]}).match(/^(\d+)\s*-\s*(\d+)$/);
    if (score) result.push({id,homeScore:Number(score[1]),awayScore:Number(score[2])});
  }
  return result;
}
