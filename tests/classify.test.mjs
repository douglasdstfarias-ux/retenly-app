import assert from "node:assert/strict";
import { classifyReply, classifyWithAI, strongReplyIntent, normalizePhoneBR, phoneVariants, suggestedReplyFor, generateSuggestedReply, safeFirstName, parseServicePrices, findServicePrice } from "../supabase/functions/_shared/classify.ts";

assert.equal(classifyReply("sim"), "quer_agendar");
assert.equal(classifyReply("Quero marcar pra sábado"), "quer_agendar");
assert.equal(classifyReply("SAIR"), "sair");
assert.equal(classifyReply("para de mandar mensagem"), "sair");
assert.equal(classifyReply("quanto custa?"), "preco");
assert.equal(classifyReply("onde fica?"), "duvida");
assert.equal(classifyReply("agora não posso"), "nao_agora");
assert.equal(classifyReply("obrigado, mas me mudei de cidade"), "agradecimento");
assert.equal(classifyReply("não posso hoje, mas quero sábado"), "quer_agendar");
assert.equal(classifyReply(""), "outra");

// Respostas só com emoji (cliente que responde sem digitar)
assert.equal(classifyReply("👍"), "quer_agendar");
assert.equal(classifyReply("❤️"), "quer_agendar");
assert.equal(classifyReply("👍🏽"), "quer_agendar"); // tom de pele
assert.equal(classifyReply("😍😍🔥"), "quer_agendar");
assert.equal(classifyReply("🙏👍"), "quer_agendar"); // positivo domina o obrigado
assert.equal(classifyReply("👎"), "nao_agora"); // negativo nunca vira SAIR
assert.equal(classifyReply("😡"), "nao_agora");
assert.equal(classifyReply("😂"), "outra"); // ambíguo: registrado, sem inventar intenção
assert.equal(classifyReply("🤔"), "outra");
assert.equal(classifyReply("🙏"), "agradecimento");
assert.equal(classifyReply("👍👎"), "outra"); // empate não vira cliente quente

// Emoji junto com texto: o texto manda, o emoji reforça
assert.equal(classifyReply("quero 😍"), "quer_agendar");
assert.equal(classifyReply("sim 👍"), "quer_agendar");
assert.equal(classifyReply("agora não 👍"), "nao_agora");
assert.equal(classifyReply("talvez 👍"), "outra");
assert.equal(classifyReply("obrigado 👍"), "agradecimento");
assert.equal(classifyReply("quanto? 💰"), "preco");
assert.equal(classifyReply("SAIR 😡"), "sair"); // SAIR sempre vence
assert.equal(classifyReply("💰"), "outra");

assert.equal(normalizePhoneBR("(81) 99999-1234"), "5581999991234");
assert.equal(normalizePhoneBR("5581999991234"), "5581999991234");
assert.ok(phoneVariants("5581999991234").includes("81999991234"));
assert.ok(phoneVariants("5581999991234").includes("558199991234"));


// "Tem vaga?" é cliente quente, nunca dúvida/outra
assert.equal(classifyReply("Tem vaga?"), "quer_agendar");
assert.equal(classifyReply("tem vaga pra hoje?"), "quer_agendar");
assert.equal(classifyReply("vaga pra amanhã?"), "quer_agendar");
assert.equal(classifyReply("tem horário sábado?"), "quer_agendar");
assert.equal(classifyReply("você tem horário essa semana?"), "quer_agendar");
assert.equal(classifyReply("sobrou algum encaixe hoje?"), "quer_agendar");
assert.equal(classifyReply("não tem vaga"), "outra");
assert.equal(classifyReply("tem vag"), "quer_agendar"); // truncado pelo cliente
assert.equal(classifyReply("Tem vagav"), "quer_agendar");
assert.equal(classifyReply("vaga pra sábado?"), "quer_agendar");
assert.equal(classifyReply("tem horario"), "quer_agendar");
assert.equal(classifyReply("tem encaixe?"), "quer_agendar");
assert.notEqual(classifyReply("sem vaga"), "quer_agendar");
assert.notEqual(classifyReply("sem horário"), "quer_agendar");
// --- Classificação por IA (mock, sem chamar a API real) ---
// O mock "entende" como a IA entenderia; o que se testa é o encanamento:
// prompt/JSON, SAIR sem IA, fallback sem chave/erro/timeout/inválido.
const aiAnswers = {
  "tá livre sábado?": "quer_agendar",
  "me encaixa aí": "quer_agendar",
  "meu cabelo tá horrível preciso de você": "quer_agendar",
  "consegue me atender hoje?": "quer_agendar",
};
let aiCalls = 0;
const mockFetch = async (url, init) => {
  aiCalls++;
  assert.equal(url, "https://api.openai.com/v1/chat/completions");
  assert.match(init.headers.Authorization, /^Bearer chave-de-teste$/);
  const body = JSON.parse(init.body);
  assert.equal(body.model, "gpt-4o-mini");
  assert.match(body.messages[0].content, /barbearia/); // segmento no prompt
  assert.match(body.messages[0].content, /saudacao/);
  assert.match(body.messages[0].content, /boa noite, quanto é/);
  const texto = body.messages[1].content;
  return {
    ok: true,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({ intent: aiAnswers[texto] || "outra", confidence: 0.92 }) } }],
    }),
  };
};
for (const [frase, esperado] of Object.entries(aiAnswers)) {
  const r = await classifyWithAI(frase, "barbearia", { apiKey: "chave-de-teste", fetchFn: mockFetch });
  assert.equal(r.intent, esperado, frase);
  assert.equal(r.source, "ai", frase);
  assert.equal(r.confidence, 0.92, frase);
}

// SAIR explícito vence sem chamar a IA; emoji puro também não chama.
const antes = aiCalls;
assert.deepEqual(
  await classifyWithAI("SAIR", "barbearia", { apiKey: "chave-de-teste", fetchFn: mockFetch }),
  { intent: "sair", confidence: 1, source: "rules" },
);
assert.equal((await classifyWithAI("👍", "barbearia", { apiKey: "chave-de-teste", fetchFn: mockFetch })).intent, "quer_agendar");
assert.equal(aiCalls, antes);

// Sem chave: comportamento atual, por regras.
const semChave = await classifyWithAI("tem vaga?", "barbearia", { apiKey: null, fetchFn: mockFetch });
assert.deepEqual(semChave, { intent: "quer_agendar", confidence: 1, source: "rules" });
assert.equal(aiCalls, antes);

// Erro HTTP, exceção, timeout e JSON inválido: fallback para regras.
const erroHttp = async () => ({ ok: false, json: async () => ({}) });
assert.equal((await classifyWithAI("tem vaga?", null, { apiKey: "x", fetchFn: erroHttp })).source, "rules");
const excecao = async () => { throw new Error("rede"); };
assert.equal((await classifyWithAI("tem vaga?", null, { apiKey: "x", fetchFn: excecao })).intent, "quer_agendar");
const lento = (url, init) => new Promise((_, reject) => {
  init.signal.addEventListener("abort", () => reject(new Error("abort")));
});
assert.equal((await classifyWithAI("tem vaga?", null, { apiKey: "x", fetchFn: lento, timeoutMs: 10 })).source, "rules");
const invalido = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "não é json" } }] }) });
assert.equal((await classifyWithAI("tem vaga?", null, { apiKey: "x", fetchFn: invalido })).source, "rules");
const intentInvalida = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"intent":"comprar","confidence":0.9}' } }] }) });
assert.equal((await classifyWithAI("tem vaga?", null, { apiKey: "x", fetchFn: intentInvalida })).source, "rules");

// IA lendo "sair" numa recusa comum nunca vira opt-out silencioso.
const aiSair = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"intent":"sair","confidence":0.8}' } }] }) });
assert.equal((await classifyWithAI("não quero agora", null, { apiKey: "x", fetchFn: aiSair })).intent, "nao_agora");

// Vaga é determinístico ANTES da IA: nem chama, mesmo se a IA diria dúvida.
let vagaCalls = 0;
const aiDuvida = async () => { vagaCalls++; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"intent":"duvida","confidence":0.9}' } }] }) }; };
for (const frase of ["tem vaga", "tem vag", "vaga pra hoje", "tem horario", "tem encaixe"]) {
  const r = await classifyWithAI(frase, "barbearia", { apiKey: "x", fetchFn: aiDuvida });
  assert.equal(r.intent, "quer_agendar", frase);
  assert.equal(r.source, "rules", frase);
}
assert.equal(vagaCalls, 0);

// --- Mensagens comuns que caíam em "outra" (reclamação do dono) ---
// Saudação pura é saudação; saudação + pergunta vale a pergunta.
for (const frase of ["oi", "Olá!", "bom dia", "boa tarde", "boa noite", "boa", "oi, tudo bem?", "bom dia, tudo bem?", "boa noite pessoal", "tudo bem?", "opa", "eae"]) {
  assert.equal(classifyReply(frase), "saudacao", frase);
}
assert.equal(classifyReply("boa noite, quanto é o corte?"), "preco");
assert.equal(classifyReply("oi, tem vaga amanhã?"), "quer_agendar");
assert.equal(classifyReply("bom dia, quero marcar sábado"), "quer_agendar");
assert.equal(classifyReply("boa noite, obrigado"), "agradecimento");

// Pergunta de valor em qualquer jeito de falar.
for (const frase of ["quanto tá o corte?", "quanto ta?", "qual o valor?", "qual valor do corte", "valor?", "preço?", "me passa os valores", "sai por quanto?", "fica quanto pra fazer a barba?", "você cobra quanto?", "tem desconto?", "faz orçamento?", "quanto pra cortar o cabelo?", "obrigado, quanto custa?"]) {
  assert.equal(classifyReply(frase), "preco", frase);
}
assert.equal(classifyReply("quanto tempo demora?"), "duvida"); // duração não é preço

// Dúvida clara.
for (const frase of ["onde fica?", "qual o endereço?", "que horas abre?", "funciona domingo?", "tá aberto hoje?", "aceita pix?", "aceita cartão?", "vocês fazem progressiva?", "queria saber se atende criança", "como funciona?", "precisa agendar?"]) {
  assert.equal(classifyReply(frase), "duvida", frase);
}
assert.equal(classifyReply("quero saber o valor"), "preco"); // saber + valor = preço

// Agradecimento, motivo e não-agora.
for (const frase of ["obrigado", "muito obrigada!", "valeu", "brigado", "obg"]) {
  assert.equal(classifyReply(frase), "agradecimento", frase);
}
for (const frase of ["me mudei de cidade", "tô viajando", "estou sem dinheiro", "já cortei em outro lugar", "tô na correria", "meu carro quebrou", "fiquei doente"]) {
  assert.equal(classifyReply(frase), "motivo", frase);
}
for (const frase of ["agora não", "depois eu vejo", "vou pensar", "semana que vem", "hoje não posso", "tô ocupado", "qualquer coisa te chamo", "ainda não"]) {
  assert.equal(classifyReply(frase), "nao_agora", frase);
}
assert.equal(classifyReply("hoje não, amanhã pode"), "quer_agendar"); // alternativa vence
assert.equal(classifyReply("quero semana que vem"), "quer_agendar");

// Regra forte decide antes da IA: comum nem chama (custo/latência zero).
let forteCalls = 0;
const aiNunca = async () => { forteCalls++; throw new Error("não era pra chamar"); };
for (const [frase, esperado] of [["boa noite", "saudacao"], ["quanto tá o corte?", "preco"], ["onde fica?", "duvida"], ["valeu", "agradecimento"], ["me mudei", "motivo"], ["agora não", "nao_agora"], ["tem vaga?", "quer_agendar"]]) {
  const r = await classifyWithAI(frase, "barbearia", { apiKey: "x", fetchFn: aiNunca });
  assert.equal(r.intent, esperado, frase);
  assert.equal(r.source, "rules", frase);
  assert.equal(strongReplyIntent(frase), esperado, frase);
}
assert.equal(forteCalls, 0);
assert.equal(strongReplyIntent("tá livre sábado?"), null); // ambíguo: IA lê

console.log("classify: todos os testes passaram");


// --- Resposta sugerida responde à pergunta real (caso Bio 16/12/2026) ---
const barbearia = {
  business_name: "Barbearia Douglas Santos", segment: "Barbearia",
  business_hours: "Seg a sáb, 9h às 19h · domingo fechado",
  address: "Rua Exemplo, 123 - Recife/PE",
  services_prices: "Corte: R$ 35,00\nBarba: R$ 25,00\nCorte + barba: R$ 50,00",
  booking_url: "https://barb.page.link/R5iZn",
};
const clienteNumero = { name: "558179050902", phone: "558179050902" };
assert.equal(safeFirstName("558179050902"), "");
assert.equal(safeFirstName("Maria Silva"), "Maria");

// "Abre amanhã?" com horário cadastrado: responde o horário, sem número.
const abre = suggestedReplyFor({ text: "Abre amanha?", intent: "duvida", merchant: barbearia, contact: clienteNumero });
assert.match(abre, /9h às 19h/);
assert.match(abre, /domingo fechado/);
assert.doesNotMatch(abre, /558179050902|te ajudo sim/);

// Sem horário cadastrado: pede confirmação, não inventa abertura.
const semHorario = suggestedReplyFor({ text: "Abre amanhã?", intent: "duvida", merchant: { segment: "Barbearia" }, contact: clienteNumero });
assert.match(semHorario, /Confirma antes de enviar/);
assert.doesNotMatch(semHorario, /\b9h\b|abrimos|abre sim/i);

// Preço do serviço certo; genérico lista a tabela; sem cadastro confirma.
assert.match(suggestedReplyFor({ text: "quanto é o corte?", intent: "preco", merchant: barbearia, contact: { name: "Maria" } }), /Oi, Maria! Corte é R\$ 35,00/);
assert.match(suggestedReplyFor({ text: "qual o valor do corte + barba?", intent: "preco", merchant: barbearia, contact: {} }), /Corte \+ barba é R\$ 50,00/);
assert.match(suggestedReplyFor({ text: "quais os valores?", intent: "preco", merchant: barbearia, contact: {} }), /Barba: R\$ 25,00/);
assert.match(suggestedReplyFor({ text: "quanto custa?", intent: "preco", merchant: {}, contact: {} }), /Confirma antes de enviar/);
assert.equal(findServicePrice("quanto tá a barba?", parseServicePrices(barbearia.services_prices)).name, "Barba");

// Endereço e serviço cadastrados; pagamento sem cadastro confirma.
assert.match(suggestedReplyFor({ text: "onde fica?", intent: "duvida", merchant: barbearia, contact: {} }), /Rua Exemplo, 123/);
assert.match(suggestedReplyFor({ text: "vocês fazem barba?", intent: "duvida", merchant: barbearia, contact: {} }), /Fazemos Barba sim/);
assert.match(suggestedReplyFor({ text: "aceita cartão?", intent: "duvida", merchant: barbearia, contact: {} }), /Confirma antes de enviar/);

// Histórico: último serviço entra no quer_agendar.
assert.match(
  suggestedReplyFor({ text: "tem vaga sábado?", intent: "quer_agendar", merchant: barbearia, contact: { name: "João", last_service: "Corte" } }),
  /Da última vez foi corte/,
);

// IA elabora o ambíguo com contexto; tema forte nem chama a IA.
let suggestCalls = 0;
const aiSuggest = async (url, init) => {
  suggestCalls++;
  const body = JSON.parse(init.body);
  assert.match(body.messages[0].content, /Seg a sáb, 9h às 19h/);
  assert.match(body.messages[0].content, /NUNCA invente/);
  return { ok: true, json: async () => ({ choices: [{ message: { content: "Oi! Consigo sim, me diz o que você precisa que eu já separo pra você." } }] }) };
};
const aiOut = await generateSuggestedReply(
  { text: "você consegue me ajudar com uma coisa?", intent: "duvida", merchant: barbearia, contact: clienteNumero },
  { apiKey: "chave-de-teste", fetchFn: aiSuggest },
);
assert.equal(aiOut.source, "ai");
const callsBefore = suggestCalls;
const ruleOut = await generateSuggestedReply(
  { text: "Abre amanhã?", intent: "duvida", merchant: barbearia, contact: clienteNumero },
  { apiKey: "chave-de-teste", fetchFn: aiSuggest },
);
assert.equal(ruleOut.source, "rules");
assert.equal(suggestCalls, callsBefore); // horário cadastrado não chama IA

// IA inventando preço fora do contexto é descartada.
const aiInventa = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "Oi! Sai por R$ 99,00, pode vir às 8h." } }] }) });
const guarded = await generateSuggestedReply(
  { text: "consegue fazer um esquema pra mim?", intent: "duvida", merchant: barbearia, contact: {} },
  { apiKey: "chave-de-teste", fetchFn: aiInventa },
);
assert.equal(guarded.source, "rules");
assert.doesNotMatch(guarded.text, /99|8h/);

// --- Catálogo com foto + horário estruturado (Bio 16/12/2026) ---
import { parseCatalog, merchantServices, parseOpeningHours, formatOpeningHours, askedWeekday } from "../supabase/functions/_shared/classify.ts";

const catalogo = [
  { id: "c1", name: "Corte degradê", price_cents: 4000, description: "Degradê na máquina e tesoura, com acabamento.", photo: "data:image/jpeg;base64,xxx" },
  { id: "c2", name: "Barba desenhada", price_cents: 3000, description: "", photo: "" },
  { id: "c3", name: "", price_cents: 1000 },
];
assert.equal(parseCatalog(catalogo).length, 2);
assert.equal(parseCatalog(JSON.stringify(catalogo))[0].priceText, "R$ 40,00");
assert.deepEqual(parseCatalog("lixo"), []);
// Catálogo primeiro; legado fora do catálogo continua valendo.
const servicos = merchantServices({ catalog: catalogo, services_prices: "Corte degradê: R$ 35,00\nSobrancelha: R$ 15,00" });
assert.equal(servicos[0].priceText, "R$ 40,00");
assert.ok(servicos.some((s) => s.name === "Sobrancelha"));

const semana = [1,2,3,4,5,6].map((day) => ({ day, open: "09:00", close: "19:00", closed: false }))
  .concat([{ day: 0, open: "", close: "", closed: true }]);
assert.equal(parseOpeningHours(semana).length, 7);
assert.equal(formatOpeningHours(semana), "seg a sáb, 9h às 19h · domingo fechado");
assert.equal(formatOpeningHours([{ day: 1, open: "08:30", close: "18:00", closed: false }]), "seg, 8h30 às 18h");

// "Abre amanhã?" responde o dia certo: sábado abre, domingo é folga.
const sexta = new Date(2026, 11, 18, 10, 0); // 18/12/2026 é sexta
const sabado = new Date(2026, 11, 19, 10, 0);
const comHorario = { segment: "Barbearia", opening_hours: semana, catalog: catalogo };
assert.match(
  suggestedReplyFor({ text: "Abre amanhã?", intent: "duvida", merchant: comHorario, contact: {}, now: sexta }),
  /Amanhã \(sábado\) a gente abre sim: das 9h às 19h/,
);
assert.match(
  suggestedReplyFor({ text: "Abre amanhã?", intent: "duvida", merchant: comHorario, contact: {}, now: sabado }),
  /Amanhã \(domingo\) é nossa folga/,
);
assert.match(
  suggestedReplyFor({ text: "vocês abrem domingo?", intent: "duvida", merchant: comHorario, contact: {}, now: sexta }),
  /Domingo é nossa folga/,
);
assert.equal(askedWeekday("que horas abre hoje?", sexta).label, "hoje");

// Preço vem do catálogo, com descrição; foto só se o cliente pedir (Bio 16/12/2026).
const precoCatalogo = suggestedReplyFor({ text: "quanto é o corte degradê?", intent: "preco", merchant: comHorario, contact: { name: "Maria" } });
assert.match(precoCatalogo, /Corte degradê é R\$ 40,00/);
assert.match(precoCatalogo, /Degradê na máquina/);
assert.doesNotMatch(precoCatalogo, /foto/i);
assert.match(suggestedReplyFor({ text: "quanto é o corte degradê? manda foto", intent: "preco", merchant: comHorario, contact: { name: "Maria" } }), /foto/);

// IA recebe catálogo + horário estruturado no contexto (sem a foto em si).
let catalogContext = "";
const aiCatalog = async (url, init) => {
  catalogContext = JSON.parse(init.body).messages[0].content;
  return { ok: true, json: async () => ({ choices: [{ message: { content: "Oi! Consigo te ajudar sim." } }] }) };
};
await generateSuggestedReply(
  { text: "consegue me ajudar com uma coisa?", intent: "duvida", merchant: comHorario, contact: {} },
  { apiKey: "chave-de-teste", fetchFn: aiCatalog },
);
assert.match(catalogContext, /Corte degradê: R\$ 40,00/);
assert.match(catalogContext, /tem foto no catálogo/);
assert.match(catalogContext, /seg a sáb, 9h às 19h · domingo fechado/);
assert.doesNotMatch(catalogContext, /base64/);
console.log("classify: catálogo + horário estruturado ok");

// --- Sinal Pix: valor fixo ou porcentagem (Bio 16/12/2026) ---
import { pixDepositAmountCents, pixDepositText, pixDepositPercent } from "../supabase/functions/_shared/classify.ts";

const sinalPercent = { ...barbearia, pix_enabled: true, pix_key: "chave-exemplo", pix_deposit_type: "percent", pix_deposit_percent: 30, pix_amount_cents: 1000 };
const sinalFixo = { ...barbearia, pix_enabled: true, pix_key: "chave-exemplo", pix_deposit_type: "fixed", pix_deposit_percent: 30, pix_amount_cents: 1000 };

// Porcentagem calcula sobre o preço do serviço citado.
assert.equal(pixDepositAmountCents(sinalPercent, 3500), 1050);
assert.equal(pixDepositAmountCents(sinalPercent, null), null); // sem preço, não inventa
assert.equal(pixDepositAmountCents(sinalFixo, 3500), 1000); // fixo ignora o preço
assert.equal(pixDepositPercent({ pix_deposit_percent: "33,5" }), 33.5);
assert.equal(pixDepositPercent({ pix_deposit_percent: 150 }), null);
assert.equal(pixDepositPercent({ pix_deposit_percent: 0 }), null);
assert.match(pixDepositText(sinalPercent, 3500), /sinal Pix de 30% do valor do serviço \(30% de R\$ 35,00 = R\$ 10,50\) na chave chave-exemplo/);
assert.match(pixDepositText(sinalPercent), /sinal Pix de 30% do valor do serviço/);
assert.match(pixDepositText(sinalFixo, 3500), /sinal Pix de R\$ 10,00 na chave chave-exemplo/);
assert.equal(pixDepositText({ ...sinalPercent, pix_enabled: false }, 3500), "");
assert.equal(pixDepositText({ ...sinalPercent, pix_key: "" }, 3500), "");

// Resposta sugerida cita o sinal calculado: preço, agendamento e Pix.
assert.match(
  suggestedReplyFor({ text: "quanto é o corte?", intent: "preco", merchant: sinalPercent, contact: { name: "Maria" } }),
  /Corte é R\$ 35,00\..*sinal Pix de 30% do valor do serviço \(30% de R\$ 35,00 = R\$ 10,50\)/,
);
assert.match(
  suggestedReplyFor({ text: "tem vaga sábado?", intent: "quer_agendar", merchant: sinalPercent, contact: { name: "João", last_service: "Corte" } }),
  /sinal Pix de 30% do valor do serviço \(30% de R\$ 35,00 = R\$ 10,50\)/,
);
assert.match(
  suggestedReplyFor({ text: "quero marcar corte + barba", intent: "quer_agendar", merchant: sinalPercent, contact: {} }),
  /sinal Pix de 30% do valor do serviço \(30% de R\$ 50,00 = R\$ 15,00\)/,
);
assert.match(
  suggestedReplyFor({ text: "aceita pix?", intent: "duvida", merchant: sinalFixo, contact: {} }),
  /Aceitamos Pix sim.*sinal Pix de R\$ 10,00/,
);
// Sem serviço conhecido, porcentagem cita só o % (nunca valor chutado).
assert.match(
  suggestedReplyFor({ text: "tem vaga?", intent: "quer_agendar", merchant: sinalPercent, contact: {} }),
  /sinal Pix de 30% do valor do serviço/,
);
// Caso do print do Bio (16/12/2026): porcentagem primeiro, conta entre
// parênteses, para confirmar/garantir o horário — nas 5 variações.
const sinal50 = { ...sinalPercent, pix_deposit_percent: 50 };
for (let v = 0; v < 5; v++) {
  const t = pixDepositText(sinal50, 3000, v);
  assert.match(t, /sinal Pix[^.]* (de|é de|fica em) 50% do valor do serviço \(50% de R\$ 30,00 = R\$ 15,00\) na chave chave-exemplo\./);
  assert.match(t, /confirmar|garantir|confirmado/);
  assert.doesNotMatch(t, /segurar|peço um sinal Pix de R\$/);
}
assert.equal(new Set([0,1,2,3,4].map((v) => pixDepositText(sinal50, 3000, v))).size, 5);
console.log("classify: sinal Pix fixo/porcentagem ok");

// --- 5 variações na janela Responder agora (Bio 16/12/2026) ---
import { suggestedReplyVariations } from "../supabase/functions/_shared/classify.ts";

// "Tem vag" (print do Bio): 5 diálogos distintos, nenhum genérico, sem
// chamar pelo número e sem prometer vaga que não foi confirmada.
const temVag = suggestedReplyVariations({
  text: "Tem vag", intent: "quer_agendar",
  merchant: sinalPercent, contact: clienteNumero,
});
assert.equal(temVag.length, 5);
assert.equal(new Set(temVag).size, 5);
for (const t of temVag) {
  assert.doesNotMatch(t, /558179050902|Recebi sua mensagem|Já já a gente te responde/);
  assert.match(t, /sinal Pix.* 30% do valor do serviço/); // sem serviço, só %
  assert.match(t, /Você também pode agendar pelo 👇 https:\/\/barb\.page\.link/);
  assert.doesNotMatch(t, /Agenda aqui/);
}

// Preço do catálogo: todas citam preço/descrição/sinal; sem pedido, nenhuma cita foto.
const precoVars = suggestedReplyVariations({
  text: "quanto é o corte degradê?", intent: "preco",
  merchant: { ...comHorario, pix_enabled: true, pix_key: "chave-exemplo", pix_deposit_type: "percent", pix_deposit_percent: 30 },
  contact: { name: "Maria" },
});
assert.equal(new Set(precoVars).size, 5);
for (const t of precoVars) {
  assert.match(t, /Corte degradê/);
  assert.match(t, /R\$ 40,00/);
  assert.match(t, /Degradê na máquina/);
  assert.doesNotMatch(t, /foto/i);
  assert.match(t, /sinal Pix.* 30% do valor do serviço \(30% de R\$ 40,00 = R\$ 12,00\)/);
  assert.match(t, /Maria/);
}

// Horário: abre no dia certo e folga no domingo, nas 5 redações.
const abreVars = suggestedReplyVariations({ text: "Abre amanhã?", intent: "duvida", merchant: comHorario, contact: {}, now: sexta });
assert.equal(new Set(abreVars).size, 5);
for (const t of abreVars) assert.match(t, /sábado.*9h às 19h/);
const folgaVars = suggestedReplyVariations({ text: "Abre amanhã?", intent: "duvida", merchant: comHorario, contact: {}, now: sabado });
assert.equal(new Set(folgaVars).size, 5);
for (const t of folgaVars) {
  assert.match(t, /domingo.*folga|folga.*domingo/);
  assert.match(t, /seg a sáb, 9h às 19h · domingo fechado/);
}

// Sem cadastro: nenhuma variação inventa horário/preço — todas confirmam.
const semDadoVars = suggestedReplyVariations({ text: "Abre amanhã?", intent: "duvida", merchant: { segment: "Barbearia" }, contact: {} });
assert.equal(new Set(semDadoVars).size, 5);
for (const t of semDadoVars) {
  assert.match(t, /⚠️/);
  assert.doesNotMatch(t, /\b9h\b|abre sim|estamos abertos/i);
}
const semPrecoVars = suggestedReplyVariations({ text: "quanto custa?", intent: "preco", merchant: {}, contact: {} });
assert.equal(new Set(semPrecoVars).size, 5);
for (const t of semPrecoVars) assert.doesNotMatch(t, /R\$/);

// Segmento manda no fechamento: pet shop e loja não falam como barbearia.
const petVars = suggestedReplyVariations({ text: "tem vaga?", intent: "quer_agendar", merchant: { segment: "Pet shop" }, contact: { name: "Ana" } });
assert.equal(new Set(petVars).size, 5);
for (const t of petVars) assert.match(t, /pet/);
const lojaVars = suggestedReplyVariations({ text: "quanto é?", intent: "preco", merchant: { segment: "Vendedor/Loja", services_prices: "Corolla: R$ 90.000,00" }, contact: {} });
for (const t of lojaVars) assert.match(t, /separ/);

// SAIR e saudação também têm 5 redações; variação fora do intervalo cicla.
const sairVars = suggestedReplyVariations({ text: "SAIR", intent: "sair", merchant: barbearia, contact: { name: "João" } });
assert.equal(new Set(sairVars).size, 5);
for (const t of sairVars) assert.match(t, /não (vou|te|chamo)|paro por aqui|Encerro/i);
assert.equal(
  suggestedReplyFor({ text: "oi", intent: "saudacao", merchant: barbearia, contact: {}, variation: 5 }),
  suggestedReplyFor({ text: "oi", intent: "saudacao", merchant: barbearia, contact: {}, variation: 0 }),
);
console.log("classify: 5 variações Responder agora ok");

// SAIR só no contexto de parar de receber; palavra personalizada vale.
assert.notEqual(classifyReply("Vou sair de casa, chego aí"), "sair");
assert.notEqual(classifyReply("vou sair do trabalho e passo aí"), "sair");
assert.equal(classifyReply("quero sair"), "sair");
assert.equal(classifyReply("sair da lista"), "sair");
assert.equal(classifyReply("PARAR", "PARAR"), "sair");
assert.notEqual(classifyReply("vou parar aí rapidinho", "PARAR"), "sair");
console.log("classify: SAIR no contexto + palavra personalizada ok");
