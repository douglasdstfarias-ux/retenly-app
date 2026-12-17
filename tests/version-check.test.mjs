import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { isNewerVersion, updateUrl, versionJsonUrl, isEditableField, shouldAutoReload, CHECK_MS, RETRY_MS } = require("../assets/version-check.js");

// Só avisa quando a publicada é realmente mais nova
assert.equal(isNewerVersion("20261216.1", "20261216.2"), true);
assert.equal(isNewerVersion("20261216.2", "20261217.1"), true);
assert.equal(isNewerVersion("20261216.1", "20261216.1"), false);
assert.equal(isNewerVersion("20261216.2", "20261216.1"), false);
assert.equal(isNewerVersion("", "20261216.1"), false);
assert.equal(isNewerVersion("20261216.1", ""), false);
assert.equal(isNewerVersion("20261216.9", "20261216.10"), true);

// Atualizar fura o cache sem perder link de captação/convite nem o hash
assert.equal(
  updateUrl("https://retenly.com.br/?merchant=abc#termos", "20261216.2"),
  "https://retenly.com.br/?merchant=abc&v=20261216.2#termos"
);
assert.equal(
  updateUrl("http://retenly.com.br/?v=2", "20261216.2"),
  "http://retenly.com.br/?v=20261216.2"
);

// version.json é buscado ao lado da página, sempre sem cache
assert.equal(
  versionJsonUrl("https://retenly.com.br/index.html#termos", 123),
  "https://retenly.com.br/version.json?t=123"
);

// As duas cópias da versão (index.html e version.json) precisam ser iguais,
// senão o aviso aparece (ou some) errado depois da publicação.
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const published = JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8"));
const embedded = index.match(/window\.RETENLY_VERSION\s*=\s*"([^"]+)"/);
assert.ok(embedded, "index.html precisa declarar window.RETENLY_VERSION");
assert.equal(embedded[1], published.version);

console.log("version-check: ok");

// Rótulo do botão de confirmação é simples para o comerciante em toda a UI.
assert.doesNotMatch(index, />Agendou\/pediu</);
assert.equal((index.match(/confirmReplyButtonHtml\(/g) || []).length, 3); // helper + lista + janela
const legacyApp = readFileSync(new URL("../app.js", import.meta.url), "utf8");
assert.doesNotMatch(legacyApp, />Agendou\/pediu</);
assert.match(legacyApp, /createAppointment\([^)]*\)">Confirmado</);

// Logo da capa (print do Bio): arte com margem preta em volta expande
// para ocupar o quadro de 160px sem cortar coroa nem nome.
const fitSrc = index.match(/function coverLogoFit\([\s\S]*?\n\}/);
assert.ok(fitSrc, "index.html precisa de coverLogoFit");
const coverLogoFit = eval(`(${fitSrc[0].replace("function coverLogoFit", "function")})`);
// Quadro ~302x160, logo retrato 667x1000, arte entre 20,5% e 80,2% da altura
const bio = coverLogoFit(302, 160, 667, 1000, { x0: 0.02, y0: 0.205, x1: 0.98, y1: 0.802 });
assert.ok(bio.scale > 1.5, `arte do Bio precisa ampliar (scale=${bio.scale})`);
assert.ok(bio.artH <= 160 && bio.artH > 150, `arte ocupa a altura sem cortar (artH=${bio.artH})`);
assert.ok(bio.artW <= 302, `arte não vaza na largura (artW=${bio.artW})`);
// Logo sem margem já ocupando o quadro não amplia nem corta
const cheia = coverLogoFit(302, 160, 1000, 530, { x0: 0, y0: 0, x1: 1, y1: 1 });
assert.equal(cheia.scale, 1);
assert.match(index, /onload="fitMerchantCoverLogo\(this\)"/);
assert.match(index, /\.merchant-cover-logo-wrap\{[^}]*height:160px/);
console.log("cover-logo: ok");


// Receita de serviços (caso Bio): fallback do registro preserva o valor
assert.match(index, /status:'atendido',revenue_cents:valueCents/);
assert.doesNotMatch(index, /status:'atendido',revenue_cents:0/);
console.log("service-revenue-fallback: ok");

// Comanda fechada contabiliza (caso Bio 17/12): fechar não usa prompt()
// do navegador, o Confirmado distingue horário de comanda fechada e
// Resultados tem botão explícito de fechar com valor final visível.
assert.doesNotMatch(index, /prompt\('Atendimento/);
assert.match(index, /value="fechado"/);
assert.match(index, /Comanda fechada \/ atendimento feito/);
assert.match(index, /startCloseAppointment/);
assert.match(index, />Fechar comanda</);
assert.match(index, />Confirmar horário</);
assert.doesNotMatch(index, />Confirmar</);
assert.match(index, /revenueMetricsAll/);
console.log("comanda-fechada: ok");

// Selo perdido antigo x fato novo (Bio 17/12): horário marcado/resposta
// recente classificam em acompanhamento ANTES do perdido explícito.
const clsSrc = index.match(/function contactRecoveryClass\(c\)\{[\s\S]*?\n\}/);
assert.ok(clsSrc, "index.html precisa de contactRecoveryClass");
assert.ok(clsSrc[0].indexOf("recentActive||recentReply") < clsSrc[0].indexOf("explicit==='perdido'"),
  "agendamento ativo/resposta recente precisam vencer o perdido antigo");
assert.match(index, /hasRecentActiveAppointment/);
assert.match(index, /hasRecentReplyEngagement/);
console.log("perdido-x-fato-novo: ok");

// Atualização automática segura (Bio 17/12: cache velho no celular do
// cliente não pode existir; banner esperando toque não basta).
assert.equal(
  updateUrl("https://retenly.com.br/?merchant=abc#termos", "20261217.6", 999),
  "https://retenly.com.br/?merchant=abc&v=20261217.6&r=999#termos"
);
assert.equal(shouldAutoReload({}), true);
assert.equal(shouldAutoReload({ focusedEditable: true }), false);
assert.equal(shouldAutoReload({ dirtyFields: 1 }), false);
assert.equal(shouldAutoReload({ dialogOpen: true }), false);
assert.equal(shouldAutoReload({ attemptedRecently: true }), false);
assert.equal(isEditableField({ tagName: "TEXTAREA" }), true);
assert.equal(isEditableField({ tagName: "INPUT", type: "text" }), true);
assert.equal(isEditableField({ tagName: "INPUT", type: "checkbox" }), false);
assert.equal(isEditableField({ tagName: "BUTTON" }), false);
assert.equal(isEditableField(null), false);
assert.ok(CHECK_MS <= 60 * 1000, "conferência de versão frequente");
assert.ok(RETRY_MS <= 15 * 1000, "adiada por digitação retesta logo");
// Todos os assets locais levam ?v=<versão publicada>: nada de asset velho.
for (const asset of ["assets/supabase.js", "assets/service-cycles.js", "assets/version-check.js", "assets/anti-ban.js"]) {
  assert.ok(index.includes(`${asset}?v=${published.version}`), `${asset} sem cache-busting da versão`);
}
assert.ok(index.includes(`sw.js?v=${published.version}`), "sw.js sem cache-busting da versão");
const vc = readFileSync(new URL("../assets/version-check.js", import.meta.url), "utf8");
assert.doesNotMatch(vc, /Agora não/, "sem botão de adiar para sempre");
assert.match(vc, /data-retenly-dirty/, "digitação adia a recarga");
console.log("auto-update-segura: ok");

// Versão visível na engrenagem + duplicidade por telefone (Bio 17/12)
assert.match(index, /gear-version[^<]*Retenly · versão/, "versão visível no menu da engrenagem");
assert.match(index, /function samePhoneContactIds/, "duplicidade por telefone na classificação");
assert.match(index, /phoneKeyOf\(c\)\|\|String\(c\.id\)/, "contagem por pessoa única (telefone)");
console.log("versao-engrenagem-duplicidade: ok");

// Cards separados + trava toque duplo (Bio 17/12: 11 e 11 de uma só vez)
assert.match(index, /Agendamentos em aberto/, "card só abertos");
assert.match(index, /Agendamentos\/pedidos em aberto/, "funil só abertos/confirmados");
assert.doesNotMatch(index, /total do funil|appointmentsTotal/, "fechada não conta em pedidos também");
assert.match(index, /só comandas fechadas/, "concluídos só fechadas");
assert.match(index, /function appointmentForReply/, "uma resposta, uma comanda");
assert.match(index, /✓ Confirmado<\/button>/, "Confirmado em aberto trava desabilitado");
assert.match(index, /\.eq\('reply_id',reply\.id\)/, "confere no banco antes de inserir outra comanda");
assert.match(index, /function lockFormSaving/, "trava de salvamento existe");
assert.ok((index.match(/lockFormSaving\(e\.target\)/g) || []).length >= 2, "confirmar e fechar travam toque duplo");
console.log("cards-separados-tra-va: ok");

// Banner para todo tipo de mensagem, sem exceção (Bio 17/12)
assert.match(index, /function bannerReplies\(\)/, "banner inclui todo tipo");
assert.doesNotMatch(index, /\.hot-banner\.(waiting|optout)\{/, "sem cor azul/cinza: banner vermelho para todo tipo (Bio 17/12)");
assert.doesNotMatch(index, /\.home-hot\.(waiting|optout)\{/, "card do Painel também vermelho para todo tipo");
assert.doesNotMatch(index, /#0b4f6c|#374151/, "nenhum azul/cinza de banner/card");
assert.match(index, /\.home-hot\{[^}]*background:#7c1d12[^}]*animation:hotPulse/, "card vermelho pulsante");
assert.match(index, /kind==='optout'\?'Ver aviso':'Responder agora'/, "SAIR sem botão de responder");
assert.match(index, /Aviso informativo: cliente fora das chamadas\. Não responder nem chamar/, "SAIR informativo");
assert.match(index, /document\.title=`\(\$\{allBanner\.length\}\)/, "título com contagem total do banner");
console.log("banner-sem-excecao: ok");

// Já tratei sai da fila de verdade (Bio 17/12: "nada acontece")
assert.match(index, /function isHandledReply/, "tratada reconhecida por status/carimbo");
assert.match(index, /\['tratadas',`Já tratadas/, "filtro Já tratadas com contagem");
assert.match(index, /f===\'tratadas\'\?\(isHandledReply\(r\)&&!closedAppointmentForReply\(r\)\)/, "filtro Já tratadas exclui comanda fechada");
assert.match(index, /✓ Já tratado<\/button>/, "botão vira Já tratado desabilitado");
assert.match(index, /\.select\('id,status,handled_at'\)/, "gravação conferida na linha");
assert.match(index, /nada gravou\. Tente de novo/, "falha silenciosa vira aviso");
assert.match(index, /replyListState\.filter='novo'/, "cartão sai da vista para a fila Novas");
assert.match(index, /Saiu da fila: resposta em Já tratadas e cliente em acompanhamento/, "retorno diz o destino");
assert.ok((index.match(/handleReplyButtonHtml\(/g) || []).length >= 3, "lista e janela usam o mesmo botão");
console.log("ja-tratei-sai-da-fila: ok");

// Perdido duplicado + comanda fechada prioridade (Bio 17/12)
assert.match(index, /function phoneTailOf/, "telefone sem DDD liga pelos últimos 8 dígitos");
assert.match(index, /\.in\('id',ids\)\.eq\('merchant_id',state\.merchant\.id\)\.select\('id'\)/, "limpa selo em todos os duplicados");
assert.match(index, /completed_at:stamp,sale_confirmed_at:valueCents>0\?stamp:null/, "registro de serviço nasce carimbado");
assert.match(index, /value="fechado" checked/, "comanda fechada pré-marcada como prioridade (Bio)");
assert.doesNotMatch(index, /value="agendado" checked/, "confirmou horário não vem pré-marcado");
console.log("perdido-duplicado-fechado-prioridade: ok");

// Rótulos pedidos separados (Bio 17/12: lista e Admin)
assert.match(index, /<h2>Agendamentos e comandas<\/h2>/, "lista sem pedidos no título");
assert.doesNotMatch(index, /<h2>Agendamentos\/pedidos<\/h2>/, "fechada não lê pedidos");
assert.match(index, /comanda fechada/, "selo da fechada claro");
assert.match(index, /appointments_open_count/, "Admin separa em aberto");
assert.match(index, /appointments_closed_count/, "Admin separa concluídas");
assert.doesNotMatch(index, /agend\.\/pedidos/, "Admin sem agend./pedidos");
console.log("rotulos-pedidos-separados: ok");

// Comanda já fechada fora de Já tratadas (Bio 17/12: decisão aprovada)
assert.match(index, /function closedAppointmentForReply/, "comanda fechada da resposta reconhecida");
assert.match(index, /handledReplies\(\)\{return \(state\.replies\|\|\[\]\)\.filter\(r=>isHandledReply\(r\)&&!closedAppointmentForReply\(r\)\)/, "contagem de Já tratadas exclui fechada");
assert.match(index, /onclick="openReplyAppointment\('\$\{r\.id\}'\)"[^>]*>✓ Comanda fechada<\/button>/, "botão comanda fechada tocável, não travado");
assert.doesNotMatch(index, /disabled[^>]*>✓ Comanda fechada/, "comanda fechada nunca desabilitada sem motivo");
assert.match(index, /por isso ela saiu de <strong>Já tratadas<\/strong>/, "motivo visível no cartão");
assert.match(index, /Resposta com comanda fechada sai daqui e fica em Resultados/, "vazio de Já tratadas explica o destino");
assert.match(index, /function openReplyAppointment/, "botão leva à comanda em Resultados");
assert.match(index, /id="appointment-\$\{esc\(a\.id\)\}"/, "linha da comanda tem âncora em Resultados");
assert.ok((index.match(/replyAppointmentReasonHtml\(/g) || []).length >= 3, "motivo na lista e na janela Responder agora");
console.log("comanda-fechada-fora-ja-tratadas: ok");

// register_service transacional idempotente (020): uma RPC grava tudo
// ou nada; retry com a mesma chave não duplica comanda/receita.
const migration020 = readFileSync(new URL("../supabase/migrations/020_register_service_transacional.sql", import.meta.url), "utf8");
assert.match(migration020, /create or replace function public\.register_service\(/, "RPC register_service existe");
assert.match(migration020, /security definer\s*\nset search_path = public/, "DEFINER com search_path fixo");
assert.match(migration020, /auth\.uid\(\) is null/, "sem login não registra");
assert.match(migration020, /can_access_merchant\(p_merchant_id\)/, "só quem acessa o negócio");
assert.match(migration020, /where id = p_contact_id and merchant_id = p_merchant_id/, "cliente de outro negócio recusado");
assert.match(migration020, /pg_advisory_xact_lock/, "retry simultâneo serializado");
assert.match(migration020, /already_registered', true/, "retry devolve o já registrado");
assert.match(migration020, /create unique index if not exists appointments_merchant_idempotency_uidx/, "uma chave = uma comanda");
assert.match(migration020, /insert into public\.appointments/, "grava a comanda");
assert.match(migration020, /insert into public\.service_history/, "grava o espelho ligado");
assert.match(migration020, /appointment_id/, "espelho aponta para a comanda");
assert.match(migration020, /update public\.contacts/, "snapshot na mesma transação");
assert.match(migration020, /'registro_servico', 'nao_atribuida'/, "serviço nunca é receita recuperada");
assert.match(migration020, /revoke execute on function public\.register_service\(uuid, uuid, text, text, date, integer, text\)\s*\n\s*from public, anon/, "anon/PUBLIC sem execute");
assert.match(migration020, /grant execute on function public\.register_service\(uuid, uuid, text, text, date, integer, text\)\s*\n\s*to authenticated, service_role/, "só authenticated/service_role executam");
assert.match(index, /sb\.rpc\('register_service',\{/, "app usa a RPC");
assert.match(index, /p_idempotency_key:idempotencyKey/, "app manda a chave do envio");
assert.match(index, /function serviceFormIdempotencyKey\(sig\)/, "chave estável por campos iguais");
assert.match(index, /clearServiceFormIdempotency\(\);/, "chave limpa no sucesso");
assert.match(index, /already_registered/, "retry já registrado não soma linha local");
assert.match(index, /if\(!isMissingRegisterServiceRpc\(rpc\.error\)\) throw rpc\.error;/, "fallback só sem a RPC; outro erro mostra");
assert.match(index, /delete retry\.idempotency_key;/, "banco sem coluna cai no caminho antigo");
console.log("register-service-rpc: ok");

// Dados locais -> banco (021): merchants.settings jsonb, fallback local.
const migration021 = readFileSync(new URL("../supabase/migrations/021_merchants_settings_locais.sql", import.meta.url), "utf8");
assert.match(migration021, /add column if not exists settings jsonb not null default '\{\}'::jsonb/, "settings jsonb idempotente");
assert.match(migration021, /jsonb_typeof\(settings\) = 'object'/, "settings sempre objeto");
for (const key of ["logo_data_url","catalog","opening_hours","pix_deposit_type","scheduled_calls","pet_names","referrals"])
  assert.ok(migration021.includes(key), "chave documentada: " + key);
assert.match(index, /function syncMerchantSettings\(patch\)/, "sync para o banco");
assert.match(index, /if\(!sb\|\|!hasSettingsColumn\(m\)\) return;/, "sem 021 vale o aparelho, nada quebra");
assert.match(index, /function hydrateMerchantSettings\(\)/, "banco espelha no aparelho ao abrir");
assert.match(index, /hydrateMerchantSettings\(\);/, "hydrate no loadMerchantData");
assert.match(index, /syncMerchantSettings\(\{logo_data_url:dataUrl\|\|null\}\)/, "logo sincroniza");
assert.match(index, /syncMerchantSettings\(\{catalog,opening_hours:opening,\.\.\.legacy\}\)/, "catálogo/horário sincronizam");
assert.match(index, /syncMerchantSettings\(merchantInfo\)/, "sinal sincroniza");
assert.match(index, /syncMerchantSettings\(\{scheduled_calls:clean\}\)/, "chamadas sincronizam");
assert.match(index, /syncMerchantSettings\(\{pet_names:local\}\)/, "pet sincroniza");
assert.match(index, /syncMerchantSettings\(\{referrals:reg\}\)/, "indicações sincronizam");
assert.match(index, /merchantSettings\(merchant\)\.logo_data_url/, "logo lê do banco");
assert.match(index, /settings\.catalog/, "catálogo lê do banco");
assert.match(index, /if\(Object\.keys\(snap\)\.length\) syncMerchantSettings\(snap\);/, "aparelho com dados sobe uma vez");
console.log("dados-locais-banco-021: ok");

// Comanda multi-itens (022): detalhe sem duplicar receita.
const migration022 = readFileSync(new URL("../supabase/migrations/022_appointment_items.sql", import.meta.url), "utf8");
assert.match(migration022, /create table if not exists public\.appointment_items/, "tabela de itens");
assert.match(migration022, /appointment_id uuid not null references public\.appointments\(id\) on delete cascade/, "item ligado à comanda");
assert.match(migration022, /category in \('corte','barba','combo','servico','produto','outros'\)/, "categorias fechadas");
assert.match(migration022, /total_value_cents integer generated always as \(quantity \* unit_value_cents\) stored/, "total do item calculado");
assert.match(migration022, /enable row level security/, "RLS nos itens");
assert.match(migration022, /revoke all on table public\.appointment_items from public, anon/, "anon fora dos itens");
assert.match(migration022, /can_access_merchant\(merchant_id\)/, "policy pelo negócio");
assert.match(index, /Itens da comanda/, "editor de itens visível");
assert.match(index, /\+ Adicionar item/, "adicionar item tocável");
assert.match(index, /Total dos itens:/, "total visível");
assert.doesNotMatch(index, /parsed\.cents=itemRead\.totalCents/, "item zerado/desconto no total não sobrescreve a receita digitada");
assert.match(index, /saveAppointmentItems\(data\.id,itemRead\.items\)/, "itens gravam ligados à comanda nova");
assert.match(index, /saveAppointmentItems\(id,itemRead\.items\)/, "itens gravam ao fechar");
assert.match(index, /conta uma vez/, "resumo explica receita única");
assert.match(index, /fetchAllMerchantRows\('appointment_items'/, "itens carregam paginados com fallback");
console.log("comanda-multi-itens-022: ok");

// Críticos .29: proteção salva, SAIR da pessoa, franquia servidor, anti-ban.
assert.match(index, /function persistAntiBanSettings\(next\)/, "persistência da proteção sem colisão de nome");
assert.match(index, /const clean=persistAntiBanSettings\(/, "form da proteção chama a persistência");
assert.doesNotMatch(index, /const clean=saveAntiBanSettings\(/, "handler não chama a si mesmo");
assert.match(index, /function applyPersonOptout\(contacts\)/, "SAIR propaga para duplicados");
assert.match(index, /function personOptedOut\(contactOrPhone/, "SAIR é da pessoa");
assert.match(index, /personOptedOut\(r\.phone\)/, "importação não recria quem pediu SAIR");
assert.match(index, /function recordAntiBanOpen\(contact,message,kind\)/, "abertura de WhatsApp conta no anti-ban");
assert.match(index, /guardReplyWhatsApp\('/, "responder na lista conta e bloqueia SAIR");
assert.match(index, /queueOpenedIds\(\)/, "abrir fila acima do teto bloqueia");
assert.match(index, /resumeAntiBan\(''\)/, "pausa tem saída na tela de proteção");
const migration024 = readFileSync(new URL("../supabase/migrations/024_franquia_automacao_debito.sql", import.meta.url), "utf8");
assert.match(migration024, /consume_automation_message/, "débito atômico da franquia");
assert.match(migration024, /sem_saldo/, "sem saldo bloqueia");
assert.match(migration024, /revoke all on function public\.consume_automation_message\(uuid\) from public, anon, authenticated/, "só servidor debita");
const kapsoSend = readFileSync(new URL("../supabase/functions/kapso-send/index.ts", import.meta.url), "utf8");
assert.match(kapsoSend, /checkAutomationContact/, "kapso-send só autorizado/SAIR pessoa");
assert.match(kapsoSend, /consumeAutomationMessage/, "kapso-send debita antes de enviar");
assert.match(kapsoSend, /refundAutomationMessage/, "kapso-send estorna se provedor recusar");
console.log("criticos-029: ok");

// Contagens 8-14 (.30): pendente avisado, gaveta certa, taxa com ordem,
// sem DDD, edição sem mover receita, atribuição sent_at/duplicado, tetos.
assert.match(index, /function revenueDestinationLabel\(appointment\)/, "aviso usa a gaveta certa");
assert.match(index, /Receita pendente de evidência \(fora da recuperada/, "pendente não é anunciado como recuperada");
assert.match(index, /closedPendingValue/, "funil separa pendente da recuperada");
assert.match(index, /completed_at:appointment\.completed_at\|\|now/, "editar comanda preserva carimbo original");
assert.match(index, /fetchAllMerchantRows\('replies'/, "respostas carregam paginadas, sem teto de 500");
assert.match(index, /fetchAllMerchantRows\('appointments'/, "comandas carregam paginadas, sem teto de 500");
assert.match(index, /function loadWarningHtml\(\)/, "teto de carga avisa na tela");
assert.match(index, /Mescla com o já carregado/, "poll não apaga respostas antigas das contagens");
console.log("contagens-8-14: ok");

// Fluxos .31: atualização preserva trabalho em andamento e convite atualiza sozinho.
assert.equal(shouldAutoReload({ workInProgress: true }), false);
assert.match(vc, /#importPreview/);
const convite = readFileSync(new URL("../convite.html", import.meta.url), "utf8");
assert.match(convite, /RetenlyVersionCheck\.start/);
assert.match(convite, /public_invite_info/);
assert.doesNotMatch(convite, /piloto de 30 dias entra automaticamente ao criar a conta por este link/);
assert.match(index, /America\/Recife/);
assert.equal((index.match(/item\('conversas'/g) || []).length, 2, "Leitura inteligente uma vez no popover e uma no menu completo");
assert.match(index, /visibleHotWaitingReplies[\s\S]*?filter\(r=>!hotDismissedIds/);
assert.match(index, /data-name-picker="professional"/);
assert.match(index, /data-name-picker="item"/);
assert.match(index, /data-name-picker="contact"/);
assert.match(index, /postponeScheduledCall[\s\S]*?String\(item\.date\)>scheduledTodayKey\(\)/);
assert.match(index, /scheduledCallStatus\(item\)==='futura'/);
console.log("version-check: fluxos .31 ok");
