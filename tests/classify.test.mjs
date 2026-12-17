import assert from "node:assert/strict";
import { classifyReply, classifyWithAI, strongReplyIntent, normalizePhoneBR, phoneVariants } from "../supabase/functions/_shared/classify.ts";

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
