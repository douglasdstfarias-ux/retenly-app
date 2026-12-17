const cfg = window.RETENLY_CONFIG || {};
const hasSupabase = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
const sb = hasSupabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
const app = document.getElementById('app');
const sessionBox = document.getElementById('sessionBox');
let state = { user:null, profile:null, merchants:[], merchant:null, contacts:[], campaigns:[], sends:[], replies:[], appointments:[], adminMetrics:[], tab:'painel', demo:!hasSupabase };

const money = cents => (Number(cents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const digits = s => String(s||'').replace(/\D/g,'');
const waLink = (phone,text) => `https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}`;
const today = () => new Date().toISOString().slice(0,10);
function classify(text){
  const t = String(text||'').toLowerCase();
  if(/\b(sair|para de mandar|parar de mandar|não quero receber|nao quero receber)\b/.test(t)) return 'sair';
  if(/\b(não quero|nao quero|depois eu vejo|agora não|agora nao|outro dia)\b/.test(t)) return 'nao_agora';
  if(/(quanto custa|qual o valor|preço|preco|valor)/.test(t)) return 'preco';
  if(/(quero|marcar|agendar|horário|horario|amanhã|amanha|sábado|sabado|tem vaga|pode ser)/.test(t)) return 'quer_agendar';
  return 'duvida';
}
function suggestedReply(intent, contact){
  const m = state.merchant || {}; const name = (contact?.name||'').split(' ')[0] || 'tudo bem';
  const link = m.booking_url ? ` Você também pode agendar pelo 👇 ${m.booking_url}` : '';
  const pix = m.pix_enabled && m.pix_key ? ` Para segurar horário disputado, peço sinal Pix de ${money(m.pix_amount_cents)} na chave ${m.pix_key}.` : '';
  return {
    quer_agendar:`Boa, ${name}! Quer que eu reserve um horário pra você? Me diz o melhor dia e horário.${link}${pix}`,
    preco:`${name}, te passo os valores certinhos e já vejo um horário bom pra você. Quer que eu reserve?${link}`,
    duvida:`${name}, te ajudo sim. Me diz o que você precisa que eu já te passo a melhor opção.${link}`,
    nao_agora:`Sem problema, ${name}. Quando ficar melhor pra você, me chama aqui que eu reservo.`,
    sair:`Entendido, ${name}. Não vou mais te mandar mensagens por aqui. Obrigado pelo retorno.`,
    outro:`Recebi sua mensagem, ${name}. Já te respondo por aqui.`
  }[intent] || `Recebi sua mensagem, ${name}.`;
}
function demoSeed(){
  const raw = localStorage.getItem('retenly-demo-v1');
  if(raw) return JSON.parse(raw);
  const data = {
    user:{email:'demo@retenly.local'}, profile:{role:'admin',email:'demo@retenly.local'},
    merchants:[{id:'demo-merchant',business_name:'Oxente Comida Caseira (demo)',segment:'Restaurante',whatsapp_number:'5581999999999',booking_url:'',booking_keyword:'QUERO',optout_keyword:'SAIR',status:'pilot',last_activity_at:new Date().toISOString()}],
    contacts:[{id:'c1',merchant_id:'demo-merchant',name:'Cliente Exemplo',phone:'5581988888888',last_visit_date:'2026-11-01',last_service:'Almoço',tags:'demo',consent_status:'autorizado',expected_value_cents:3500}],
    campaigns:[], sends:[], replies:[], appointments:[]
  };
  localStorage.setItem('retenly-demo-v1', JSON.stringify(data)); return data;
}
function saveDemo(){
  if(!state.demo) return;
  localStorage.setItem('retenly-demo-v1', JSON.stringify({user:state.user,profile:state.profile,merchants:state.merchants,contacts:state.contacts,campaigns:state.campaigns,sends:state.sends,replies:state.replies,appointments:state.appointments}));
}
async function load(){
  if(state.demo){
    const d = demoSeed(); Object.assign(state,d); state.merchant = state.merchants[0] || null; render(); return;
  }
  const {data:{session}} = await sb.auth.getSession();
  state.user = session?.user || null;
  if(!state.user){ render(); return; }
  const {data:profile} = await sb.from('profiles').select('*').eq('id',state.user.id).single();
  state.profile = profile;
  const {data:merchants} = await sb.from('merchants').select('*').order('created_at',{ascending:false});
  state.merchants = merchants || []; state.merchant = state.merchant || state.merchants[0] || null;
  if(state.profile?.role === 'admin'){
    const {data} = await sb.rpc('admin_merchant_metrics'); state.adminMetrics = data || [];
  }
  if(state.merchant) await loadMerchantData(state.merchant.id);
  render();
}
async function loadMerchantData(mid){
  if(state.demo) return;
  const [contacts,campaigns,sends,replies,appointments] = await Promise.all([
    sb.from('contacts').select('*').eq('merchant_id',mid).order('last_visit_date',{ascending:true}),
    sb.from('campaigns').select('*').eq('merchant_id',mid).order('created_at',{ascending:false}),
    sb.from('sends').select('*').eq('merchant_id',mid).order('created_at',{ascending:false}).limit(500),
    sb.from('replies').select('*').eq('merchant_id',mid).order('created_at',{ascending:false}).limit(500),
    sb.from('appointments').select('*').eq('merchant_id',mid).order('created_at',{ascending:false}).limit(500)
  ]);
  state.contacts=contacts.data||[]; state.campaigns=campaigns.data||[]; state.sends=sends.data||[]; state.replies=replies.data||[]; state.appointments=appointments.data||[];
}
function metrics(){
  const revenue = state.appointments.reduce((a,x)=>a+Number(x.revenue_cents||0),0) + state.sends.reduce((a,x)=>a+Number(x.revenue_cents||0),0);
  return {
    contacts:state.contacts.length,
    authorized:state.contacts.filter(c=>c.consent_status==='autorizado').length,
    sent:state.sends.filter(s=>['enviado','respondido'].includes(s.status)).length,
    replies:state.replies.length,
    quero:state.replies.filter(r=>r.intent==='quer_agendar').length,
    appointments:state.appointments.length,
    attended:state.appointments.filter(a=>a.status==='atendido').length,
    optout:state.contacts.filter(c=>c.consent_status==='optout').length,
    revenue
  };
}
function render(){
  sessionBox.innerHTML = state.demo
    ? `<span class="badge warn">Modo demonstração local</span><br>Configure o Supabase em config.js`
    : state.user ? `${esc(state.user.email)}<br><span class="badge">${esc(state.profile?.role||'merchant')}</span> <button class="secondary" onclick="logout()">Sair</button>` : 'Piloto de 30 dias';
  if(location.hash === '#termos') return renderTerms();
  if(!state.demo && !state.user) return renderAuth();
  if(!state.merchant) return renderCreateMerchant();
  renderApp();
}
function renderAuth(){
  app.innerHTML = `<section class="hero"><h1>Cliente sumido não é cliente perdido.</h1><p>Entre para chamar de volta quem já comprou, responder cliente quente e medir receita. Cada comerciante vê só os próprios dados; o admin acompanha todos os pilotos.</p></section>
  <div class="split">
    <form class="card" onsubmit="login(event)"><h2>Entrar</h2><label>E-mail<input name="email" type="email" required></label><label>Senha<input name="password" type="password" required></label><button>Entrar</button><p class="muted">Esqueceu a senha? Use “Enviar link de recuperação”.</p><button type="button" class="secondary" onclick="resetPassword(this.form)">Enviar link de recuperação</button></form>
    <form class="card" onsubmit="signup(event)"><h2>Criar conta do comerciante</h2><label>Seu nome<input name="display_name" required></label><label>Nome do negócio<input name="business_name" required></label><label>Segmento<select name="segment"><option>Barbearia/Salão</option><option>Estética</option><option>Restaurante</option><option>Pet shop</option><option>Oficina/Lava-jato</option><option>Loja</option><option>Serviços</option></select></label><label>WhatsApp do negócio<input name="whatsapp" placeholder="5581999999999"></label><label>E-mail<input name="email" type="email" required></label><label>Senha<input name="password" type="password" minlength="6" required></label><button>Criar conta e começar piloto</button><p class="muted">Ao criar conta, você aceita os termos e a privacidade básicos.</p></form>
  </div>`;
}
async function login(e){e.preventDefault();const f=new FormData(e.target);const {error}=await sb.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});if(error)return alert(error.message);await load();}
async function signup(e){e.preventDefault();const f=new FormData(e.target);const {data,error}=await sb.auth.signUp({email:f.get('email'),password:f.get('password'),options:{data:{display_name:f.get('display_name')}}});if(error)return alert(error.message);if(!data.session){alert('Conta criada. Confirme o e-mail e depois entre.');return;}const {error:rpcError}=await sb.rpc('create_merchant_for_current_user',{p_business_name:f.get('business_name'),p_segment:f.get('segment'),p_whatsapp_number:digits(f.get('whatsapp'))});if(rpcError)alert(rpcError.message);await load();}
async function resetPassword(form){const email=new FormData(form).get('email');if(!email)return alert('Digite seu e-mail.');const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.href.split('#')[0]});alert(error?error.message:'Link enviado para seu e-mail.');}
async function logout(){await sb.auth.signOut();location.reload();}
function renderCreateMerchant(){
  app.innerHTML=`<section class="hero"><h1>Vamos criar seu negócio no Retenly</h1><p>Isso separa seus clientes, envios, respostas e receita dos outros comerciantes.</p></section>
  <form class="card" onsubmit="createMerchant(event)"><label>Nome do negócio<input name="business_name" required></label><label>Segmento<input name="segment" value="Serviços"></label><label>WhatsApp<input name="whatsapp"></label><button>Criar negócio</button></form>`;
}
async function createMerchant(e){e.preventDefault();const f=new FormData(e.target);const {error}=await sb.rpc('create_merchant_for_current_user',{p_business_name:f.get('business_name'),p_segment:f.get('segment'),p_whatsapp_number:digits(f.get('whatsapp'))});if(error)return alert(error.message);await load();}
function tabs(){
  const items=[['painel','Painel'],['contatos','Clientes'],['campanhas','Campanhas'],['envios','Envios'],['respostas','Respostas'],['resultados','Resultados'],['suporte','Suporte'],['ajustes','Ajustes']];
  if(state.profile?.role==='admin') items.unshift(['admin','Admin Douglas']);
  return `<nav class="tabs">${items.map(([id,label])=>`<button class="${state.tab===id?'active':''}" onclick="setTab('${id}')">${label}</button>`).join('')}</nav>`;
}
function setTab(tab){state.tab=tab;render();}
function merchantSwitcher(){
  if(state.merchants.length<2) return '';
  return `<label>Negócio<select onchange="switchMerchant(this.value)">${state.merchants.map(m=>`<option value="${m.id}" ${state.merchant.id===m.id?'selected':''}>${esc(m.business_name)}</option>`).join('')}</select></label>`;
}
async function switchMerchant(id){state.merchant=state.merchants.find(m=>m.id===id);await loadMerchantData(id);render();}
function renderApp(){
  const m=metrics();
  let body='';
  if(state.tab==='admin') body=adminView();
  else if(state.tab==='contatos') body=contactsView();
  else if(state.tab==='campanhas') body=campaignsView();
  else if(state.tab==='envios') body=sendsView();
  else if(state.tab==='respostas') body=repliesView();
  else if(state.tab==='resultados') body=resultsView(m);
  else if(state.tab==='suporte') body=supportView();
  else if(state.tab==='ajustes') body=settingsView();
  else body=dashboardView(m);
  app.innerHTML=`<section class="hero"><h1>${esc(state.merchant.business_name)}</h1><p>${state.demo?'<strong>Modo demonstração local:</strong> dados ficam só neste navegador e não são o sistema real. Configure Supabase para contas separadas e admin.':'Dados salvos no Supabase com isolamento por comerciante. O admin acompanha métricas sem depender de relatório manual.'}</p>${merchantSwitcher()}</section>${tabs()}${body}`;
}
function dashboardView(m){
  const hot=state.replies.filter(r=>r.intent==='quer_agendar'&&r.status==='novo');
  const due=state.contacts.filter(c=>c.consent_status==='autorizado').slice(0,10);
  return `<div class="grid">
    ${metricCard('Clientes autorizados',m.authorized)}${metricCard('Enviados',m.sent)}${metricCard('QUERO / quer agendar',m.quero)}${metricCard('Receita registrada',money(m.revenue))}
  </div>
  ${hot.length?`<div class="notice" style="margin:16px 0"><strong>${hot.length} cliente(s) quente(s) esperando.</strong> Responda agora na aba Respostas.</div>`:''}
  <div class="card" style="margin-top:16px"><h2>Quem precisa voltar hoje</h2>${due.length?`<div class="table"><table><tr><th>Cliente</th><th>Última visita</th><th>Serviço</th><th>Valor provável</th><th>Ação</th></tr>${due.map(c=>`<tr><td>${esc(c.name)}<br><span class="muted">${esc(c.phone)}</span></td><td>${esc(c.last_visit_date||'-')}</td><td>${esc(c.last_service||'-')}</td><td>${money(c.expected_value_cents)}</td><td><a class="btn" target="_blank" href="${waLink(c.phone,defaultMessage(c))}">WhatsApp</a></td></tr>`).join('')}</table></div>`:'<p class="muted">Cadastre/importe clientes autorizados para começar.</p>'}</div>`;
}
function metricCard(label,value){return `<div class="card"><div class="label">${label}</div><div class="metric">${value}</div></div>`;}
function defaultMessage(c){
  const m=state.merchant; const first=(c.name||'').split(' ')[0];
  return `Fala, ${first}! Aqui é do ${m.business_name}. Faz um tempo que você não aparece por aqui. Quer que eu reserve um horário pra você essa semana? Responde ${m.booking_keyword||'QUERO'} que eu te passo os horários${m.booking_url?`, ou agenda aqui: ${m.booking_url}`:''}. Se não quiser receber, responde ${m.optout_keyword||'SAIR'}.`;
}
// ---------- Importação em lote de clientes ----------
let importPreview = null; // {rows:[], sourceLabel:''} — prévia antes de salvar
let importSettings = {consent:'pendente', source:'Importação do comerciante', tags:'', paste:''};
function captureImportSettings(){
  const c=document.getElementById('importConsent'), src=document.getElementById('importSource'), t=document.getElementById('importTags'), paste=document.getElementById('importPaste');
  if(c) importSettings.consent=c.value;
  if(src) importSettings.source=src.value;
  if(t) importSettings.tags=t.value;
  if(paste) importSettings.paste=paste.value;
}

function normalizePhoneBR(raw){
  let d = digits(raw);
  if(d.startsWith('00')) d = d.slice(2);
  if((d.length===12 || d.length===13) && d.startsWith('55')) d = d.slice(2);
  if(d.length!==10 && d.length!==11) return {phone:'', valid:false, reason:'telefone incompleto'};
  const ddd = Number(d.slice(0,2));
  if(ddd<11 || ddd>99) return {phone:'', valid:false, reason:'DDD inválido'};
  const local = d.slice(2);
  if(local.length===9 && !local.startsWith('9')) return {phone:'', valid:false, reason:'celular de 9 dígitos deve começar com 9'};
  if(local.length===8 && !/^[2-9]/.test(local)) return {phone:'', valid:false, reason:'número local inválido'};
  return {phone:'55'+d, valid:true, reason: local.length===8 ? 'fixo/sem 9 — confira se tem WhatsApp' : ''};
}
function formatPhoneBR(phone){
  const d = digits(phone);
  if(d.length===13) return `+55 (${d.slice(2,4)}) ${d.slice(4,9)}-${d.slice(9)}`;
  if(d.length===12) return `+55 (${d.slice(2,4)}) ${d.slice(4,8)}-${d.slice(8)}`;
  return phone || '';
}
const normKey = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const HEADER_ALIASES = {
  name:['nome','nomecompleto','cliente','contato','name','fullname','razaosocial','apelido'],
  firstName:['firstname','primeironome','givenname'],
  lastName:['lastname','sobrenome','familyname','surname'],
  phone:['telefone','celular','whatsapp','phone','mobile','fone','telefonecelular','numero','numerowhatsapp','whats','tel','phone1value','telefone1valor','phone1','telefone1','mobilephone','primaryphone'],
  lastVisit:['ultimavisita','ultimoatendimento','ultimacompra','datavisita','dataultimavisita','lastvisit','ultimopedido'],
  service:['ultimoservico','servico','lastservice','produto','ultimoproduto'],
  tags:['etiquetas','etiqueta','tags','tag','grupo','segmento','categoria'],
  value:['valorprovavel','ticketmedio','valor','ticket','expectedvalue']
};
function headerField(cell){
  const k = normKey(cell);
  if(!k) return null;
  for(const [field,aliases] of Object.entries(HEADER_ALIASES)){
    if(aliases.includes(k)) return field;
    // Google Contacts: "Phone 1 - Value", "Telefone 2 - Valor" etc.
    if(field==='phone' && /^(phone|telefone|celular|mobile)\d*(value|valor)?$/.test(k)) return 'phone';
  }
  return null;
}
function parseDelimited(text){
  const clean = String(text||'').replace(/^\uFEFF/,'');
  const firstLines = clean.split(/\r?\n/).filter(l=>l.trim()).slice(0,5);
  const candidates = [';',',','\t','|'];
  let delimiter = ',';
  let best = -1;
  for(const c of candidates){
    const score = firstLines.reduce((a,l)=>a+(l.split(c).length-1),0);
    if(score>best){best=score;delimiter=c;}
  }
  const rows=[]; let row=[], cell='', inQuotes=false;
  for(let i=0;i<clean.length;i++){
    const ch=clean[i], next=clean[i+1];
    if(inQuotes){
      if(ch==='"' && next==='"'){cell+='"';i++;}
      else if(ch==='"'){inQuotes=false;}
      else cell+=ch;
    } else if(ch==='"'){ inQuotes=true; }
    else if(ch===delimiter){ row.push(cell.trim()); cell=''; }
    else if(ch==='\n' || ch==='\r'){
      if(ch==='\r' && next==='\n') i++;
      row.push(cell.trim()); cell='';
      if(row.some(x=>x!=='')) rows.push(row);
      row=[];
    } else cell+=ch;
  }
  row.push(cell.trim());
  if(row.some(x=>x!=='')) rows.push(row);
  return rows;
}
function parseDateBR(value){
  const s=String(value||'').trim();
  if(!s) return null;
  let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return `${m[1]}-${m[2]}-${m[3]}`;
  m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if(m){const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;}
  return null;
}
function extractPhoneFromText(text){
  const matches = String(text||'').match(/\+?\d[\d\s().\-]{7,}\d/g) || [];
  for(const m of matches){
    const n = normalizePhoneBR(m);
    if(n.valid) return {raw:m, ...n};
  }
  return null;
}
function cleanImportedName(name, phoneRaw){
  let n = String(name||'').replace(phoneRaw||'',' ')
    .replace(/https?:\/\/wa\.me\/\S+/gi,' ')
    .replace(/^[\s\-–—:;,.|()\[\]]+|[\s\-–—:;,.|()\[\]]+$/g,'')
    .replace(/\s{2,}/g,' ').trim();
  if(!n || /^\+?[\d\s().\-]+$/.test(n)) n='';
  return n;
}
function rowsFromDelimited(text){
  const table = parseDelimited(text);
  if(!table.length) return [];
  const headerMap = table[0].map(headerField);
  const hasHeader = headerMap.includes('phone') && (headerMap.includes('name')||headerMap.includes('firstName'));
  const out=[];
  const start = hasHeader ? 1 : 0;
  for(let i=start;i<table.length;i++){
    const cells=table[i];
    if(hasHeader){
      const get=f=>{const idx=headerMap.indexOf(f);return idx>=0?(cells[idx]||''):'';};
      const phoneRaw=get('phone');
      const name=(get('name') || [get('firstName'),get('lastName')].filter(Boolean).join(' ')).trim();
      const valueRaw=get('value').replace(/[^\d,.-]/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.');
      out.push({name, phoneRaw, last_visit_date:parseDateBR(get('lastVisit')), last_service:get('service')||'', tags:get('tags')||'', expected_value_cents:Math.round(Number(valueRaw||0)*100)||0});
    } else {
      // Sem cabeçalho: acha a célula que é telefone; o nome é o texto mais longo restante.
      let phoneRaw='', phoneIdx=-1;
      cells.forEach((c,idx)=>{ if(phoneIdx<0 && normalizePhoneBR(c).valid){phoneRaw=c;phoneIdx=idx;} });
      if(phoneIdx<0){
        const found=extractPhoneFromText(cells.join(' '));
        if(found){phoneRaw=found.raw;}
      }
      const rest=cells.filter((c,idx)=>idx!==phoneIdx);
      const dateCell=rest.find(c=>parseDateBR(c));
      const name=rest.filter(c=>c!==dateCell).sort((a,b)=>b.length-a.length)[0]||'';
      out.push({name:cleanImportedName(name,phoneRaw), phoneRaw, last_visit_date:parseDateBR(dateCell), last_service:'', tags:'', expected_value_cents:0});
    }
  }
  return out;
}
function rowsFromPastedList(text){
  const lines=String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  // Se parece planilha (delimitador consistente ou cabeçalho), usa o parser de CSV.
  const looksDelimited = lines.length>1 && lines.slice(0,5).some(l=>headerField(l.split(/[,;\t|]/)[0])||/[,;\t|]/.test(l));
  if(looksDelimited){
    const rows=rowsFromDelimited(text);
    if(rows.some(r=>normalizePhoneBR(r.phoneRaw).valid)) return rows;
  }
  return lines.map(line=>{
    const found=extractPhoneFromText(line);
    if(!found) return {name:cleanImportedName(line,''), phoneRaw:'', last_visit_date:null, last_service:'', tags:'', expected_value_cents:0};
    return {name:cleanImportedName(line,found.raw), phoneRaw:found.raw, last_visit_date:null, last_service:'', tags:'', expected_value_cents:0};
  });
}
function decodeVCardValue(value){
  let v=String(value||'').trim();
  if(/=[0-9A-F]{2}/i.test(v)){
    try{
      const bytes=v.replace(/=\r?\n/g,'').split(/=([0-9A-F]{2})/i).reduce((acc,part,idx)=>{
        if(idx%2===1) acc.push(parseInt(part,16));
        else for(const ch of part) acc.push(ch.charCodeAt(0)&0xff);
        return acc;
      },[]);
      v=new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }catch(e){/* mantém valor original */}
  }
  return v.replace(/\\n/gi,' ').replace(/\\,/g,',').replace(/\\;/g,';').trim();
}
function rowsFromVCard(text){
  const unfolded=String(text||'').replace(/\r?\n[ \t]/g,'');
  const cards=unfolded.split(/BEGIN:VCARD/i).slice(1);
  const out=[];
  for(const card of cards){
    let name='';
    const phones=[];
    for(const rawLine of card.split(/\r?\n/)){
      const line=rawLine.trim();
      const colon=line.indexOf(':');
      if(colon<0) continue;
      const key=line.slice(0,colon).split(';')[0].toUpperCase();
      const value=decodeVCardValue(line.slice(colon+1));
      if(key==='FN') name=value;
      else if(key==='N' && !name){
        const parts=value.split(';').map(x=>x.trim()).filter(Boolean);
        name=[parts[1],parts[0]].filter(Boolean).join(' ')||parts.join(' ');
      }
      else if(key==='TEL') phones.push(value);
    }
    if(!phones.length) out.push({name, phoneRaw:'', last_visit_date:null, last_service:'', tags:'', expected_value_cents:0});
    phones.forEach(p=>out.push({name, phoneRaw:p, last_visit_date:null, last_service:'', tags:'', expected_value_cents:0}));
  }
  return out;
}
function buildImportPreview(rawRows, sourceLabel){
  captureImportSettings();
  const existingByPhone=new Map(state.contacts.map(c=>[digits(c.phone),c]));
  const seen=new Map();
  const rows=rawRows.map((r,idx)=>{
    const n=normalizePhoneBR(r.phoneRaw);
    const name=(r.name||'').trim() || (n.valid?`Cliente ${n.phone.slice(-4)}`:'Sem nome');
    let issue=n.valid?n.reason:'telefone inválido ou ausente';
    let duplicate='';
    if(n.valid){
      if(seen.has(n.phone)) duplicate='repetido na lista';
      else seen.set(n.phone,idx);
      const existing=existingByPhone.get(n.phone);
      if(existing?.consent_status==='optout') duplicate='já pediu SAIR — não será reativado';
      else if(existing && !duplicate) duplicate='já está cadastrado';
    }
    const blocked=!n.valid || duplicate==='repetido na lista' || duplicate.startsWith('já pediu SAIR');
    return {...r, name, phone:n.phone, valid:n.valid, issue, duplicate, blocked, selected:!blocked && !duplicate};
  });
  importPreview={rows, sourceLabel};
  render();
  setTimeout(()=>document.getElementById('importPreview')?.scrollIntoView({behavior:'smooth',block:'start'}),50);
}
function importPreviewHtml(){
  if(!importPreview) return '';
  const rows=importPreview.rows;
  const valid=rows.filter(r=>r.valid).length;
  const selected=rows.filter(r=>r.selected).length;
  const dup=rows.filter(r=>r.duplicate).length;
  const invalid=rows.filter(r=>!r.valid).length;
  return `<div id="importPreview" class="card import-preview">
    <h3>Prévia da importação — ${esc(importPreview.sourceLabel)}</h3>
    <p class="muted">${rows.length} contato(s) lidos · ${valid} telefone(s) válido(s) · ${dup} duplicado(s) · ${invalid} inválido(s). Nada foi salvo ainda. Desmarque quem não quiser importar. Duplicado já cadastrado só entra se você marcar, e aí atualiza sem apagar dados bons. Quem pediu SAIR nunca é reativado pela importação.</p>
    <div class="row"><button type="button" class="secondary" onclick="toggleImportSelection(true)">Marcar válidos</button><button type="button" class="secondary" onclick="toggleImportSelection(false)">Desmarcar todos</button><button type="button" class="secondary" onclick="cancelImportPreview()">Cancelar prévia</button></div>
    <div class="table"><table><tr><th>Importar?</th><th>Nome</th><th>WhatsApp</th><th>Situação</th><th></th></tr>
    ${rows.map((r,i)=>`<tr class="${r.blocked?'import-blocked':''}"><td><input type="checkbox" style="width:auto" ${r.selected?'checked':''} ${r.blocked?'disabled':''} onchange="toggleImportRow(${i},this.checked)"></td>
      <td><input value="${esc(r.name)}" onchange="editImportRow(${i},'name',this.value)" aria-label="Nome"></td>
      <td><input value="${esc(r.valid?formatPhoneBR(r.phone):r.phoneRaw||'')}" onchange="editImportRow(${i},'phoneRaw',this.value)" aria-label="Telefone"></td>
      <td>${r.duplicate?`<span class="badge warn-badge">${esc(r.duplicate)}</span>`:''} ${r.issue?`<span class="muted">${esc(r.issue)}</span>`:''} ${r.valid&&!r.duplicate&&!r.issue?'<span class="badge ok">pronto</span>':''}</td>
      <td><button type="button" class="secondary" onclick="removeImportRow(${i})">Remover</button></td></tr>`).join('')}
    </table></div>
    <button type="button" onclick="confirmImport()" ${selected?'':'disabled'}>Salvar ${selected} cliente(s) selecionado(s)</button>
  </div>`;
}
function toggleImportRow(i,checked){ if(importPreview) importPreview.rows[i].selected=Boolean(checked); render(); }
function toggleImportSelection(all){
  if(!importPreview) return;
  importPreview.rows.forEach(r=>{ r.selected = all ? !r.blocked : false; });
  render();
}
function removeImportRow(i){ if(importPreview){importPreview.rows.splice(i,1); render();} }
function cancelImportPreview(){ importPreview=null; render(); }
function editImportRow(i,field,value){
  if(!importPreview) return;
  const raw=importPreview.rows.map(r=>({name:r.name,phoneRaw:r.valid?r.phone:r.phoneRaw,last_visit_date:r.last_visit_date,last_service:r.last_service,tags:r.tags,expected_value_cents:r.expected_value_cents}));
  raw[i][field]=value;
  const selectedBefore=importPreview.rows.map(r=>r.selected);
  buildImportPreview(raw, importPreview.sourceLabel);
  importPreview.rows.forEach((r,idx)=>{ if(!r.blocked && selectedBefore[idx]!==undefined) r.selected=selectedBefore[idx]; });
  render();
}
function previewPastedList(){
  const text=document.getElementById('importPaste')?.value||'';
  if(!text.trim()) return alert('Cole a lista primeiro: nome e telefone, um cliente por linha, ou CSV da planilha.');
  buildImportPreview(rowsFromPastedList(text),'lista colada');
}
async function previewImportFile(input){
  const file=input.files?.[0];
  if(!file) return;
  const name=file.name.toLowerCase();
  if(/\.(xlsx|xls|ods)$/.test(name)){
    alert('Planilha Excel ainda não abre direto aqui. No AppBarber/Trinks/Google, exporte ou salve como CSV e envie o CSV. É rapidinho e evita erro de coluna.');
    input.value=''; return;
  }
  const text=await file.text();
  const isVCard=/\.vcf$/.test(name) || /BEGIN:VCARD/i.test(text);
  buildImportPreview(isVCard?rowsFromVCard(text):rowsFromDelimited(text), isVCard?`arquivo de contatos ${file.name}`:`arquivo ${file.name}`);
  input.value='';
}
async function pickPhoneContacts(){
  const supported = 'contacts' in navigator && 'ContactsManager' in window;
  if(!supported){
    alert('Este navegador não libera escolher contatos do celular. Alternativa rápida: na agenda do celular, compartilhe/exporte os contatos como arquivo .vcf e envie aqui em “Arquivo CSV ou contatos (.vcf)”, ou cole a lista de nomes e telefones.');
    return;
  }
  try{
    let props=['name','tel'];
    if(navigator.contacts.getProperties){
      const available=await navigator.contacts.getProperties();
      props=props.filter(p=>available.includes(p));
      if(!props.includes('tel')) throw new Error('sem telefone');
    }
    const picked=await navigator.contacts.select(props,{multiple:true});
    if(!picked?.length) return;
    const rows=[];
    picked.forEach(c=>{
      const name=Array.isArray(c.name)?c.name[0]:c.name;
      const tels=Array.isArray(c.tel)?c.tel:[c.tel];
      tels.filter(Boolean).forEach(t=>rows.push({name:name||'',phoneRaw:t,last_visit_date:null,last_service:'',tags:'',expected_value_cents:0}));
    });
    buildImportPreview(rows,'contatos do celular');
  }catch(e){
    if(e?.name==='AbortError') return;
    alert('Não consegui abrir os contatos do celular aqui. Use exportar .vcf da agenda, CSV ou colar a lista.');
  }
}
async function confirmImport(){
  if(!importPreview) return;
  captureImportSettings(); const consent=importSettings.consent||'pendente';
  const source=importSettings.source||'Importação do comerciante';
  const extraTags=(importSettings.tags||'').trim();
  const existingByPhone=new Map(state.contacts.map(c=>[digits(c.phone),c]));
  const selected=importPreview.rows.filter(r=>r.selected&&r.valid&&!r.blocked);
  if(!selected.length) return alert('Nenhum cliente válido selecionado.');
  const rows=selected.map(r=>{
    const existing=existingByPhone.get(r.phone);
    // Nunca rebaixa consentimento: autorizado continua autorizado; SAIR já foi bloqueado na prévia.
    const consentStatus = existing?.consent_status==='autorizado' ? 'autorizado' : consent;
    const tags=[existing?.tags||'', r.tags||'', extraTags].flatMap(t=>String(t).split(',').map(x=>x.trim()).filter(Boolean));
    return {
      merchant_id:state.merchant.id,
      name:r.name||existing?.name||`Cliente ${r.phone.slice(-4)}`,
      phone:r.phone,
      last_visit_date:r.last_visit_date||existing?.last_visit_date||null,
      last_service:r.last_service||existing?.last_service||'',
      tags:[...new Set(tags)].join(','),
      consent_status:consentStatus,
      consent_source:existing?.consent_source||source,
      consent_at:consentStatus==='autorizado'?(existing?.consent_at||new Date().toISOString()):(existing?.consent_at||null),
      expected_value_cents:r.expected_value_cents||existing?.expected_value_cents||0
    };
  });
  if(state.demo){
    rows.forEach(row=>{
      const idx=state.contacts.findIndex(c=>digits(c.phone)===row.phone);
      if(idx>=0) state.contacts[idx]={...state.contacts[idx],...row};
      else state.contacts.push({id:'c'+Date.now()+Math.random(),...row});
    });
    importPreview=null; saveDemo(); render();
    alert(`${rows.length} cliente(s) importado(s) no modo demonstração.`);
    return;
  }
  for(let i=0;i<rows.length;i+=200){
    const {error}=await sb.from('contacts').upsert(rows.slice(i,i+200),{onConflict:'merchant_id,phone'});
    if(error) return alert(`Erro ao importar: ${error.message}`);
  }
  importPreview=null;
  await loadMerchantData(state.merchant.id); render();
  alert(`${rows.length} cliente(s) importado(s).`);
}
function contactsView(){
  const pickerSupported = 'contacts' in navigator && 'ContactsManager' in window;
  return `<div class="card import-card">
    <h2>Trazer seus clientes de uma vez</h2>
    <p>Não precisa cadastrar um por um. Escolha o caminho mais fácil para você:</p>
    <div class="import-methods">
      <div><strong>1. Colar lista</strong><p class="muted">Copie nomes e telefones de onde estiverem e cole abaixo. Aceita “Maria - (81) 99999-9999”, “5581999999999 Maria”, CSV e lista de planilha.</p></div>
      <div><strong>2. Arquivo do sistema</strong><p class="muted">CSV exportado do AppBarber, Trinks ou Google Contacts. O Retenly reconhece colunas de nome, telefone, celular e WhatsApp mesmo com nomes diferentes.</p></div>
      <div><strong>3. Contatos do celular</strong><p class="muted">${pickerSupported?'Toque no botão e escolha vários contatos da agenda.':'Este navegador não libera escolher da agenda. Exporte/compartilhe os contatos como arquivo .vcf e envie no campo de arquivo.'}</p></div>
    </div>
    <div class="notice"><strong>Sobre o WhatsApp:</strong> por segurança e privacidade, o WhatsApp não libera exportar todos os seus contatos de uma vez para outro sistema. O caminho que funciona é usar a <strong>agenda do celular</strong> (botão de contatos ou arquivo .vcf), o <strong>CSV</strong> do seu sistema ou <strong>colar a lista</strong>. Antes de salvar, você confere a prévia, duplicados saem e telefone inválido fica marcado.</div>
    <div class="split" style="margin-top:14px">
      <div>
        <label>Consentimento desses clientes
          <select id="importConsent" onchange="captureImportSettings()">
            <option value="pendente" ${importSettings.consent==='pendente'?'selected':''}>Pendente — confirmar antes de enviar</option>
            <option value="autorizado" ${importSettings.consent==='autorizado'?'selected':''}>Autorizado — já são clientes e aceitaram receber</option>
          </select>
        </label>
        <label>Fonte da lista<input id="importSource" value="${esc(importSettings.source)}" onchange="captureImportSettings()"></label>
        <label>Etiqueta para todos (opcional)<input id="importTags" value="${esc(importSettings.tags)}" placeholder="sem-retorno-45" onchange="captureImportSettings()"></label>
      </div>
      <div>
        <label>Arquivo CSV ou contatos (.vcf)
          <input type="file" accept=".csv,.txt,.tsv,.vcf,text/csv,text/vcard,text/plain" onchange="previewImportFile(this)">
        </label>
        <button type="button" onclick="pickPhoneContacts()">Escolher contatos do celular</button>
        <p class="muted">No Android/Chrome esse botão costuma funcionar. No iPhone e em alguns navegadores, use o arquivo .vcf exportado da agenda.</p>
      </div>
    </div>
    <label>Ou cole a lista aqui
      <textarea id="importPaste" style="min-height:150px" placeholder="Maria Silva - (81) 99999-9999&#10;João Santos, 81 98888-8888&#10;5581977777777 Ana Paula" onchange="captureImportSettings()">${esc(importSettings.paste)}</textarea>
    </label>
    <button type="button" onclick="previewPastedList()">Conferir lista antes de salvar</button>
  </div>
  ${importPreviewHtml()}
  <div class="split" style="margin-top:16px"><form class="card" onsubmit="addContact(event)"><h2>Adicionar um cliente</h2>
  <label>Nome<input name="name" required></label><label>WhatsApp<input name="phone" required placeholder="(81) 99999-9999"></label>
  <label>Última visita<input name="last_visit_date" type="date"></label><label>Último serviço<input name="last_service"></label>
  <label>Etiquetas<input name="tags" placeholder="sem-retorno-45"></label><label>Consentimento<select name="consent_status"><option value="autorizado">Autorizado</option><option value="pendente">Pendente</option><option value="optout">SAIR / opt-out</option></select></label>
  <label>Fonte do consentimento<input name="consent_source" placeholder="Cliente existente, balcão, WhatsApp"></label>
  <label>Valor provável (R$)<input name="expected_value" type="number" step="0.01" min="0"></label><button>Salvar cliente</button></form>
  <div class="card"><h2>Como exportar rápido</h2>
    <p><strong>Google Contacts:</strong> Exportar → Google CSV ou vCard.</p>
    <p><strong>Celular Android:</strong> Contatos → Gerenciar/Compartilhar → exportar .vcf.</p>
    <p><strong>AppBarber/Trinks:</strong> relatórios/clientes → exportar CSV/planilha; se vier Excel, salve como CSV.</p>
    <p class="muted">Importe só cliente existente/autorizado ou marque pendente e confirme antes de enviar. Quem pedir SAIR sai da lista.</p>
  </div></div>
  <div class="card" style="margin-top:16px"><h2>Clientes (${state.contacts.length})</h2><div class="table"><table><tr><th>Nome</th><th>Telefone</th><th>Última visita</th><th>Consentimento</th><th>Ações</th></tr>
  ${state.contacts.map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(formatPhoneBR(c.phone))}</td><td>${esc(c.last_visit_date||'-')}</td><td><span class="badge ${c.consent_status==='autorizado'?'ok':''}">${esc(c.consent_status)}</span></td><td><a class="btn secondary" target="_blank" href="${waLink(c.phone,defaultMessage(c))}">WhatsApp</a><button class="secondary" onclick="setConsent('${c.id}','optout')">Marcar SAIR</button></td></tr>`).join('')}</table></div></div>`;
}
async function addContact(e){e.preventDefault();const f=new FormData(e.target);const n=normalizePhoneBR(f.get('phone'));if(!n.valid)return alert('Telefone inválido. Use DDD + número, ex.: (81) 99999-9999.');const row={merchant_id:state.merchant.id,name:f.get('name'),phone:n.phone,last_visit_date:f.get('last_visit_date')||null,last_service:f.get('last_service'),tags:f.get('tags'),consent_status:f.get('consent_status'),consent_source:f.get('consent_source'),consent_at:f.get('consent_status')==='autorizado'?new Date().toISOString():null,expected_value_cents:Math.round(Number(f.get('expected_value')||0)*100)};
  if(state.demo){const idx=state.contacts.findIndex(c=>digits(c.phone)===row.phone);if(idx>=0)state.contacts[idx]={...state.contacts[idx],...row};else{row.id='c'+Date.now();state.contacts.push(row);}saveDemo();render();return;}
  const {error}=await sb.from('contacts').upsert(row,{onConflict:'merchant_id,phone'});if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();}

async function setConsent(id,status){
  if(state.demo){const c=state.contacts.find(x=>x.id===id);c.consent_status=status;c.optout_at=status==='optout'?new Date().toISOString():null;saveDemo();render();return;}
  const {error}=await sb.from('contacts').update({consent_status:status,optout_at:status==='optout'?new Date().toISOString():null}).eq('id',id);if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();
}
function campaignsView(){
  return `<div class="split"><form class="card" onsubmit="addCampaign(event)"><h2>Nova campanha</h2><label>Nome<input name="name" required value="Recuperar clientes sumidos"></label>
  <label>Etiqueta do segmento<input name="segment_tag" placeholder="vazio = autorizados"></label><label>Dias sem retorno<input name="segment_days" type="number" value="45"></label>
  <textarea name="message_template">Fala, {nome}! Aqui é do {negocio}. Faz um tempo que você não aparece por aqui. Quer que eu reserve um horário pra você essa semana? Responde QUERO que eu te passo os horários, ou agenda aqui: {link_agendamento}. Se não quiser receber, responde SAIR.</textarea>
  <button>Salvar campanha</button></form>
  <div class="card"><h2>Modelos rápidos</h2><p><span class="badge">Barbearia/Salão</span> retorno 30/45 dias, QUERO, SAIR.</p><p><span class="badge">Restaurante</span> cliente que pediu e sumiu, cardápio, pedido de hoje.</p><p><span class="badge">Estética/Pet/Oficina</span> manutenção, banho, revisão e recompra no ciclo certo.</p><p class="muted">Envio assistido pelo WhatsApp do comerciante. Não dispare para quem não autorizou.</p></div></div>
  <div class="card" style="margin-top:16px"><h2>Campanhas</h2>${state.campaigns.map(c=>`<p><strong>${esc(c.name)}</strong> <span class="badge">${esc(c.status)}</span><br><span class="muted">${esc(c.message_template)}</span><br><button onclick="buildQueue('${c.id}')">Gerar fila de envios</button></p>`).join('')||'<p class="muted">Nenhuma campanha ainda.</p>'}</div>`;
}
async function addCampaign(e){e.preventDefault();const f=new FormData(e.target);const row={merchant_id:state.merchant.id,name:f.get('name'),segment_tag:f.get('segment_tag'),segment_days:Number(f.get('segment_days')||45),message_template:f.get('message_template'),status:'ativa'};
  if(state.demo){row.id='camp'+Date.now();state.campaigns.push(row);saveDemo();render();return;}
  const {error}=await sb.from('campaigns').insert(row);if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();}
function renderTemplate(tpl,c){return tpl.replaceAll('{nome}',(c.name||'').split(' ')[0]).replaceAll('{negocio}',state.merchant.business_name).replaceAll('{link_agendamento}',state.merchant.booking_url||'');}
async function buildQueue(campaignId){
  const campaign=state.campaigns.find(c=>c.id===campaignId);
  const eligible=state.contacts.filter(c=>c.consent_status==='autorizado'&&(!campaign.segment_tag||String(c.tags||'').includes(campaign.segment_tag)));
  if(!eligible.length)return alert('Nenhum cliente autorizado nesse segmento.');
  const rows=eligible.map(c=>({merchant_id:state.merchant.id,campaign_id:campaign.id,contact_id:c.id,message:renderTemplate(campaign.message_template,c),scheduled_for:today(),status:'pendente'}));
  if(state.demo){rows.forEach(r=>{r.id='s'+Math.random();r.created_at=new Date().toISOString();state.sends.push(r)});saveDemo();state.tab='envios';render();return;}
  const {error}=await sb.from('sends').upsert(rows,{onConflict:'campaign_id,contact_id,scheduled_for',ignoreDuplicates:true});if(error)return alert(error.message);await loadMerchantData(state.merchant.id);state.tab='envios';render();
}
function sendsView(){
  const byId=Object.fromEntries(state.contacts.map(c=>[c.id,c]));
  return `<div class="card"><h2>Fila de envios</h2><p class="muted">Abra o WhatsApp, envie e marque como enviado. Sinal Pix só entra se estiver ativado nos Ajustes e você escolher usar na conversa.</p>
  <div class="table"><table><tr><th>Cliente</th><th>Mensagem</th><th>Status</th><th>Ações</th></tr>
  ${state.sends.map(s=>{const c=byId[s.contact_id]||{};return `<tr><td>${esc(c.name||s.contact_id)}<br><span class="muted">${esc(c.phone||'')}</span></td><td>${esc(s.message)}</td><td><span class="badge">${esc(s.status)}</span></td><td><a class="btn" target="_blank" href="${waLink(c.phone,s.message)}">Abrir WhatsApp</a><button class="secondary" onclick="markSent('${s.id}')">Marcar enviado</button><button class="secondary" onclick="quickReply('${s.contact_id}','${s.id}')">Registrar resposta</button></td></tr>`}).join('')}</table></div></div>`;
}
async function markSent(id){
  if(state.demo){const s=state.sends.find(x=>x.id===id);s.status='enviado';s.sent_at=new Date().toISOString();saveDemo();render();return;}
  const {error}=await sb.from('sends').update({status:'enviado',sent_at:new Date().toISOString()}).eq('id',id);if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();
}
function quickReply(contactId,sendId){state.tab='respostas';render();setTimeout(()=>{const el=document.querySelector('[name=contact_id]');if(el)el.value=contactId;const s=document.querySelector('[name=send_id]');if(s)s.value=sendId||'';},0);}
function repliesView(){
  const byId=Object.fromEntries(state.contacts.map(c=>[c.id,c]));
  return `<div class="split"><form class="card" onsubmit="addReply(event)"><h2>Registrar resposta do cliente</h2>
  <label>Cliente<select name="contact_id">${state.contacts.map(c=>`<option value="${c.id}">${esc(c.name)} — ${esc(c.phone)}</option>`).join('')}</select></label>
  <input type="hidden" name="send_id"><label>Mensagem recebida<textarea name="raw_text" placeholder="QUERO / quanto custa? / pode ser amanhã? / não quero / SAIR" required></textarea></label>
  <button>Classificar e salvar</button><p class="muted">“Não quero” vira “não agora/outro dia”. Só SAIR ou “para de mandar” vira opt-out.</p></form>
  <div class="card"><h2>Respostas prontas</h2>${['quer_agendar','preco','duvida','nao_agora','sair'].map(i=>`<p><span class="badge ${i==='quer_agendar'?'hot':''}">${i}</span><br>${esc(suggestedReply(i,state.contacts[0]||{name:'Cliente'}))}</p>`).join('')}</div></div>
  <div class="card" style="margin-top:16px"><h2>Respostas registradas</h2><div class="table"><table><tr><th>Cliente</th><th>Mensagem</th><th>Intenção</th><th>Status</th><th>Resposta pronta</th><th>Ações</th></tr>
  ${state.replies.map(r=>{const c=byId[r.contact_id]||{};return `<tr><td>${esc(c.name||'')}</td><td>${esc(r.raw_text)}</td><td><span class="badge ${r.intent==='quer_agendar'?'hot':''}">${esc(r.intent)}</span></td><td>${esc(r.status)}</td><td>${esc(r.suggested_reply||'')}</td><td><a class="btn" target="_blank" href="${waLink(c.phone,r.suggested_reply||'')}">Responder</a><button class="secondary" onclick="createAppointment('${r.id}')">Agendou/pediu</button><button class="secondary" onclick="handleReply('${r.id}')">Já tratei</button></td></tr>`}).join('')}</table></div></div>`;
}
async function addReply(e){e.preventDefault();const f=new FormData(e.target);const contact=state.contacts.find(c=>c.id===f.get('contact_id'));const intent=classify(f.get('raw_text'));const row={merchant_id:state.merchant.id,contact_id:f.get('contact_id'),send_id:f.get('send_id')||null,raw_text:f.get('raw_text'),intent,status:'novo',suggested_reply:suggestedReply(intent,contact)};
  if(intent==='sair') await setConsent(contact.id,'optout');
  if(state.demo){row.id='r'+Date.now();row.created_at=new Date().toISOString();state.replies.unshift(row);saveDemo();render();return;}
  const {error}=await sb.from('replies').insert(row);if(error)return alert(error.message);
  if(row.send_id) await sb.from('sends').update({status:'respondido',responded_at:new Date().toISOString()}).eq('id',row.send_id);
  await loadMerchantData(state.merchant.id);render();}
async function handleReply(id){
  if(state.demo){const r=state.replies.find(x=>x.id===id);r.status='respondido';saveDemo();render();return;}
  const {error}=await sb.from('replies').update({status:'respondido',handled_at:new Date().toISOString()}).eq('id',id);if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();
}
async function createAppointment(replyId){
  const reply=state.replies.find(r=>r.id===replyId);const value=prompt('Valor do agendamento/pedido em R$ (pode deixar 0):','0');if(value===null)return;
  const row={merchant_id:state.merchant.id,contact_id:reply.contact_id,reply_id:reply.id,service_name:'Retorno Retenly',status:'agendado',revenue_cents:Math.round(Number(String(value).replace(',','.'))*100)};
  if(state.demo){row.id='a'+Date.now();state.appointments.unshift(row);reply.status='agendado';saveDemo();state.tab='resultados';render();return;}
  const {error}=await sb.from('appointments').insert(row);if(error)return alert(error.message);
  await sb.from('replies').update({status:'agendado',handled_at:new Date().toISOString()}).eq('id',reply.id);
  await loadMerchantData(state.merchant.id);state.tab='resultados';render();
}
function resultsView(m){
  const byId=Object.fromEntries(state.contacts.map(c=>[c.id,c]));
  const summary=`Retenly — ${state.merchant.business_name}\nClientes autorizados: ${m.authorized}\nEnviados: ${m.sent}\nRespostas: ${m.replies}\nQUERO/quer agendar: ${m.quero}\nAgendamentos/pedidos: ${m.appointments}\nAtendidos: ${m.attended}\nReceita: ${money(m.revenue)}\nSAIR: ${m.optout}`;
  return `<div class="grid">${metricCard('Taxa de resposta',m.sent?Math.round(m.replies/m.sent*100)+'%':'0%')}${metricCard('Agendamentos/pedidos',m.appointments)}${metricCard('Atendidos',m.attended)}${metricCard('Receita recuperada',money(m.revenue))}</div>
  <div class="card" style="margin-top:16px"><h2>Resumo</h2><textarea readonly>${esc(summary)}</textarea><button onclick="navigator.clipboard.writeText(${JSON.stringify(summary)});alert('Resumo copiado')">Copiar resumo</button></div>
  <div class="card" style="margin-top:16px"><h2>Agendamentos/pedidos</h2><div class="table"><table><tr><th>Cliente</th><th>Status</th><th>Receita</th><th>Ações</th></tr>
  ${state.appointments.map(a=>`<tr><td>${esc(byId[a.contact_id]?.name||'')}</td><td>${esc(a.status)}</td><td>${money(a.revenue_cents)}</td><td><button onclick="updateAppointment('${a.id}','confirmado')">Confirmar</button><button onclick="updateAppointment('${a.id}','atendido')">Atendido</button><button class="secondary" onclick="requestReview('${a.id}')">Pedir avaliação</button></td></tr>`).join('')}</table></div></div>`;
}
async function updateAppointment(id,status){
  if(state.demo){const a=state.appointments.find(x=>x.id===id);a.status=status;saveDemo();render();return;}
  const {error}=await sb.from('appointments').update({status}).eq('id',id);if(error)return alert(error.message);await loadMerchantData(state.merchant.id);render();
}
async function requestReview(id){
  const a=state.appointments.find(x=>x.id===id);const c=state.contacts.find(x=>x.id===a.contact_id);
  const text=`Obrigado pela visita, ${(c.name||'').split(' ')[0]}! Se puder, deixa uma avaliação pra gente no Google: ${state.merchant.google_review_url||''}`;
  window.open(waLink(c.phone,text),'_blank');
  if(state.demo){a.review_requested_at=new Date().toISOString();saveDemo();return;}
  await sb.from('appointments').update({review_requested_at:new Date().toISOString()}).eq('id',id);
}
function supportView(){
  const support=cfg.supportWhatsApp||'5581996971788';
  return `<div class="grid">
  <div class="card"><h2>Começar em 5 passos</h2><ol><li>Cadastre/importe clientes autorizados.</li><li>Crie campanha de retorno.</li><li>Gere fila e envie em lotes pequenos.</li><li>Registre respostas e responda cliente quente.</li><li>Marque agendamento/pedido e receita.</li></ol><a class="btn" target="_blank" href="${waLink(support,'Olá, preciso de suporte no Retenly. Meu negócio é: ')}">Pedir ajuda no WhatsApp</a></div>
  <div class="card"><h2>Não virar spam</h2><p>Envie só para cliente existente/autorizado, em lotes pequenos, com SAIR claro. Se pedir para parar, marque SAIR e não envie mais.</p><p>“Não quero” pode ser só hoje: trate como outro dia, sem insistir.</p></div>
  <div class="card"><h2>Limite atual</h2><p>O envio é assistido pelo seu WhatsApp. Leitura automática, resposta automática e push com app fechado exigem API oficial/provedor em fase seguinte.</p></div>
  <form class="card" onsubmit="supportTicket(event)"><h2>Abrir chamado</h2><label>Assunto<input name="subject" required></label><label>Mensagem<textarea name="message" required></textarea></label><button>Enviar chamado</button></form>
  </div>`;
}
async function supportTicket(e){e.preventDefault();const f=new FormData(e.target);if(state.demo){alert('Demo: chamado não enviado. Configure Supabase.');return;}const {error}=await sb.from('support_tickets').insert({merchant_id:state.merchant.id,user_id:state.user.id,subject:f.get('subject'),message:f.get('message')});alert(error?error.message:'Chamado enviado.');}
function settingsView(){
  const m=state.merchant;
  return `<form class="card" onsubmit="saveSettings(event)"><h2>Ajustes do negócio</h2>
  <label>Nome<input name="business_name" value="${esc(m.business_name)}"></label><label>Segmento<input name="segment" value="${esc(m.segment||'')}"></label>
  <label>WhatsApp<input name="whatsapp_number" value="${esc(m.whatsapp_number||'')}"></label><label>Link de agendamento/cardápio<input name="booking_url" value="${esc(m.booking_url||'')}"></label>
  <label>Link avaliação Google<input name="google_review_url" value="${esc(m.google_review_url||'')}"></label><label>Endereço<input name="address" value="${esc(m.address||'')}"></label>
  <label>Palavra de interesse<input name="booking_keyword" value="${esc(m.booking_keyword||'QUERO')}"></label><label>Palavra de saída<input name="optout_keyword" value="${esc(m.optout_keyword||'SAIR')}"></label>
  <label><input type="checkbox" name="pix_enabled" ${m.pix_enabled?'checked':''} style="width:auto"> Ativar pedido de sinal Pix quando eu escolher</label>
  <label>Chave Pix<input name="pix_key" value="${esc(m.pix_key||'')}"></label><label>Valor do sinal (R$)<input name="pix_amount" type="number" step="0.01" value="${Number(m.pix_amount_cents||0)/100}"></label>
  <button>Salvar ajustes</button></form>`;
}
async function saveSettings(e){e.preventDefault();const f=new FormData(e.target);const row={business_name:f.get('business_name'),segment:f.get('segment'),whatsapp_number:digits(f.get('whatsapp_number')),booking_url:f.get('booking_url'),google_review_url:f.get('google_review_url'),address:f.get('address'),booking_keyword:f.get('booking_keyword'),optout_keyword:f.get('optout_keyword'),pix_enabled:Boolean(f.get('pix_enabled')),pix_key:f.get('pix_key'),pix_amount_cents:Math.round(Number(f.get('pix_amount')||0)*100),last_activity_at:new Date().toISOString()};
  Object.assign(state.merchant,row);
  if(state.demo){saveDemo();render();return;}
  const {error}=await sb.from('merchants').update(row).eq('id',state.merchant.id);if(error)return alert(error.message);await load();}
function adminView(){
  if(state.demo){
    const m=metrics();
    return `<div class="notice"><strong>Admin em demonstração:</strong> no Supabase real, esta tela lista todos os comerciantes e métricas via RLS/RPC admin.</div>
    <div class="card" style="margin-top:16px"><h2>Comerciantes</h2><div class="table"><table><tr><th>Negócio</th><th>Clientes</th><th>Enviados</th><th>Respostas</th><th>QUERO</th><th>Agend./pedidos</th><th>Receita</th><th>SAIR</th><th>Última atividade</th></tr>
    <tr><td>${esc(state.merchant.business_name)}</td><td>${m.contacts}</td><td>${m.sent}</td><td>${m.replies}</td><td>${m.quero}</td><td>${m.appointments}</td><td>${money(m.revenue)}</td><td>${m.optout}</td><td>${esc(state.merchant.last_activity_at||'-')}</td></tr></table></div></div>`;
  }
  return `<div class="card"><h2>Admin Douglas — todos os comerciantes</h2><p class="muted">Você não depende de relatório manual: envios, respostas, QUERO, agendamentos/pedidos, receita, SAIR e última atividade vêm do banco.</p>
  <div class="table"><table><tr><th>Negócio</th><th>Dono</th><th>Status</th><th>Clientes</th><th>Autorizados</th><th>Enviados</th><th>Respostas</th><th>QUERO</th><th>Agend./pedidos</th><th>Atendidos</th><th>Receita</th><th>SAIR</th><th>Última atividade</th></tr>
  ${state.adminMetrics.map(r=>`<tr><td><button class="secondary" onclick="adminOpenMerchant('${r.merchant_id}')">${esc(r.business_name)}</button><br><span class="muted">${esc(r.segment)}</span></td><td>${esc(r.owner_email||'')}</td><td>${esc(r.status)}</td><td>${r.contacts_count}</td><td>${r.authorized_contacts}</td><td>${r.sent_count}</td><td>${r.replies_count}</td><td>${r.quero_count}</td><td>${r.appointments_count}</td><td>${r.attended_count}</td><td>${money(r.revenue_cents)}</td><td>${r.optout_count}</td><td>${r.last_activity_at?new Date(r.last_activity_at).toLocaleString('pt-BR'):'-'}</td></tr>`).join('')}</table></div></div>`;
}
async function adminOpenMerchant(id){state.merchant=state.merchants.find(m=>m.id===id);await loadMerchantData(id);state.tab='painel';render();}
function renderTerms(){
  app.innerHTML=`<section class="hero"><h1>Termos e privacidade básicos</h1><p>Texto inicial para piloto. Antes de vender em escala, revise com advogado/contador.</p></section>
  <div class="card"><h2>Uso do Retenly</h2><p>O Retenly ajuda o comerciante a chamar clientes existentes/autorizados pelo WhatsApp, registrar respostas e medir retorno/receita. O envio nesta fase é assistido pelo próprio comerciante.</p>
  <h2>Dados e LGPD</h2><p>O comerciante é responsável por ter base legal/consentimento para contatar seus clientes, respeitar SAIR/opt-out e não enviar spam. O Retenly armazena dados necessários à operação: conta, negócio, clientes cadastrados pelo comerciante, campanhas, envios, respostas, agendamentos/pedidos e receita registrada.</p>
  <h2>Admin</h2><p>Para operar, suportar e medir o piloto, o administrador do Retenly pode acessar métricas e registros dos comerciantes cadastrados. Não venda nem compartilhe dados de clientes finais fora da operação sem base legal.</p>
  <h2>Limites</h2><p>Não há garantia de retorno ou receita. Automação oficial do WhatsApp, cobrança e integrações podem ter custos e regras próprias da Meta/provedores.</p>
  <button onclick="location.hash='';render()">Voltar</button></div>`;
}
window.addEventListener('hashchange',render);
load();
