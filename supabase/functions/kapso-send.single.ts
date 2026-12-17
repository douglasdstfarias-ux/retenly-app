// Retenly — envio pela Kapso (prova de conceito, sandbox gratuito)
//
// POST com header  x-retenly-secret: <WHATSAPP_SEND_SECRET>
// Body texto livre (janela de 24h aberta):
//   { "merchant_id": "...", "contact_id": "...", "text": "Oi! ..." }
// Body template aprovado:
//   { "merchant_id": "...", "contact_id": "...",
//     "template_name": "hello_world", "language": "en_US",
//     "parameters": ["Maria"] }
//
// A Kapso espelha a API da Meta: POST
// https://api.kapso.ai/meta/whatsapp/v24.0/{phone_number_id}/messages
// com header X-API-Key. Mesmo corpo da Cloud API.
//
// Secrets: KAPSO_API_KEY, KAPSO_PHONE_NUMBER_ID (número sandbox na POC),
// WHATSAPP_SEND_SECRET. Nunca expor a chave no frontend.
// Deploy: supabase functions deploy kapso-send --no-verify-jwt
// VERSAO DE ARQUIVO UNICO para colar no editor do painel do Supabase
// (Edge Functions > Deploy). Gerado por scripts/build-single.mjs de
// kapso-send/index.ts + _shared/ embutido; comportamento identico.


import { createClient } from "npm:@supabase/supabase-js@2";

// ===== _shared/classify.ts (embutido) =====
// Classificação de intenções das respostas — mesma lógica do painel (index.html),
// compartilhada pelas Edge Functions do WhatsApp.

type ReplyIntent =
  | "quer_agendar"
  | "preco"
  | "duvida"
  | "saudacao"
  | "nao_agora"
  | "agradecimento"
  | "motivo"
  | "sair"
  | "outra";

function normalizeText(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function digits(value: string): string {
  return String(value || "").replace(/\D/g, "");
}

// Telefone brasileiro no formato internacional que a Meta usa (55 + DDD + número).
function normalizePhoneBR(value: string): string {
  let d = digits(value);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = "55" + d;
  return d;
}

// Variantes para procurar o contato no banco (com/sem 55, com/sem nono dígito).
function phoneVariants(value: string): string[] {
  const full = normalizePhoneBR(value);
  const variants = new Set<string>([full]);
  if (full.startsWith("55")) variants.add(full.slice(2));
  // Celular BR: 55 + DDD + 9 + 8 dígitos. Alguns cadastros antigos não têm o 9.
  if (full.length === 13 && full[4] === "9") {
    variants.add(full.slice(0, 4) + full.slice(5));
    variants.add(full.slice(2, 4) + full.slice(5));
  }
  if (full.length === 12) {
    variants.add(full.slice(0, 4) + "9" + full.slice(4));
  }
  return [...variants].filter(Boolean);
}

// --- Respostas só com emoji -------------------------------------------------
// No contexto da chamada (QUERO/SAIR), emoji positivo forte sozinho é um "sim":
// cliente quente. Emoji negativo nunca vira SAIR (opt-out só com palavra
// explícita, por segurança/LGPD). Ambíguo é registrado como "outra".
const EMOJI_POSITIVE = new Set([..."👍❤😍🔥👏🙌💪😊😀🤩✅👌🫶"]);
const EMOJI_NEGATIVE = new Set([..."👎😡😤🙄😒"]);
const EMOJI_THANKS = new Set([..."🙏"]);
const EMOJI_AMBIGUOUS = new Set([..."😂🤣😅🤔👀"]);

interface EmojiSignal {
  positive: number;
  negative: number;
  thanks: number;
  ambiguous: number;
  hasText: boolean;
}

// Remove variation selectors, ZWJ e tons de pele para reconhecer 👍🏽, ❤️ etc.
function analyzeEmoji(raw: string): EmojiSignal {
  const stripped = String(raw || "").replace(/[\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/gu, "");
  const signal: EmojiSignal = {
    positive: 0,
    negative: 0,
    thanks: 0,
    ambiguous: 0,
    hasText: /[\p{L}\p{N}]/u.test(stripped),
  };
  for (const ch of stripped) {
    if (EMOJI_POSITIVE.has(ch)) signal.positive++;
    else if (EMOJI_NEGATIVE.has(ch)) signal.negative++;
    else if (EMOJI_THANKS.has(ch)) signal.thanks++;
    else if (EMOJI_AMBIGUOUS.has(ch)) signal.ambiguous++;
  }
  return signal;
}

// Intenção de uma resposta sem texto (só emoji/símbolos). null = sem sinal.
function emojiOnlyIntent(signal: EmojiSignal): ReplyIntent | null {
  if (signal.positive > signal.negative) return "quer_agendar";
  if (signal.negative > signal.positive) return "nao_agora";
  if (signal.positive > 0) return "outra"; // positivo e negativo empatados
  if (signal.thanks > 0) return "agradecimento";
  if (signal.ambiguous > 0) return "outra";
  return null;
}

const MOTIVO =
  /\b(mudei|me mudei|mudanca de cidade|viajando|viajo|viagem|de viagem|doente|doenca|hospital|internad|operacao|cirurgia|tratamento|acidente|machuquei|quebrei|sem dinheiro|sem grana|sem condicoes|aperto|contas|desempregad|perdi o emprego|demitid|fiz em outro|fui em outro|outro lugar|outro barbeiro|outro salao|ja fiz|ja cortei|ja resolvi|cortei ontem|cortei essa semana|nao moro mais|muito longe|fica longe|longe|gravida|gestante|bebe nasceu|filho nasceu|filha nasceu|luto|faleceu|trabalhando muito|sem tempo|na correria|muito corrido|esqueci|sem cabelo|pouco cabelo|ficando sem cabelo|calv|careca|deixei crescer|parei de|nao uso mais|nao preciso mais|carro quebrou|moto quebrou|sem carro)/;


// Cliente quente determinístico: pergunta de vaga/horário/encaixe NUNCA
// depende da IA (ela já leu "tem vaga" como dúvida e o aviso não disparou).
// Aceita truncamento/erro comum: "tem vag", "tem vagav", "tem horari".
// Exceções explícitas: "não tem vaga", "sem vaga/horário/encaixe".
function isDeterministicHotReply(raw: string): boolean {
  const t = normalizeText(raw)
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return false;
  if (/\b(sair|para de mandar|parar de mandar|nao quero receber|descadastrar)\b/.test(t)) return false;
  if (/\b(vaga|vagas)\s+(de\s+)?(emprego|estacionamento)\b/.test(t)) return false;
  if (/\bnao\s+(tem|teria|ha)\s+(vag\w*|horari\w*|encaixe)\b/.test(t)) return false;
  if (/\bsem\s+(vag\w*|horari\w*|encaixe)\b/.test(t)) return false;
  if (/horari\w*\s+de\s+funcionamento|que horas (abre|fecha)/.test(t)) return false;
  return (
    /\b(tem|teria|sobrou|ainda tem|voce tem|vc tem|voces tem|consegue)\b[^.]*\b(vag\w*|horari\w*|encaixe)\b/.test(t) ||
    /\bvag\w*\s+(pra|para|pro|hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.test(t) ||
    /\bhorari\w*\s+(pra|para|pro|hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.test(t) ||
    /\bencaixe\b/.test(t) ||
    /^(vag\w*|horari\w*)\s*\??$/.test(t)
  );
}

// Saudação no começo não é a intenção: "boa noite, quanto é o corte?" é
// preço, "oi, tem vaga?" é cliente quente. Tira a saudação e classifica o
// resto; se não sobra nada ("boa noite", "oi, tudo bem?"), é saudação.
const GREETING_PREFIX =
  /^(oi+|ola|opa|eae|e ai|fala|salve|hey|bom dia|boa tarde|boa noite|boa|tudo bem|tudo bom|como vai|como voce esta|como vc esta)\b[\s,!.?]*/;

function stripGreeting(t: string): string {
  let rest = t;
  for (let i = 0; i < 3; i++) {
    const next = rest.replace(GREETING_PREFIX, "").trim();
    if (next === rest) break;
    rest = next;
  }
  // Vocativo depois da saudação: "boa noite pessoal", "oi amigo".
  rest = rest.replace(/^(pessoal|amigo|amiga|irmao|chefe|patrao|gente)\b[\s,!.?]*/, "").trim();
  return rest;
}

const PRECO_FORTE =
  /(^quanto\b(?!\s+(tempo|demora))|\bquanto\s+(custa|fica|ta|esta|sai|seria|cobra|cobram|vai sair|e o|e a)\b|\b(custa|fica|sai|cobra|cobram)\s+quanto\b|\bqual\s+(o\s+)?(valor|preco|custo)\b|\bvalor\s+(do|da|de|pra|para|total)\b|\bpreco\s+(do|da|de|pra|para)\b|\bo\s+(valor|preco)\b|\b(me\s+)?(passa|manda|diz|fala)\s+(o\s+|os\s+)?(valor|preco|valores|precos)\b|\bquais\s+(os\s+)?(valores|precos)\b|\btabela\s+de\s+(precos|valores)\b|\b(tem|algum|faz|fazer)\s+(desconto|promocao|orcamento)\b|\borcamento\s*\?|^(valor|preco|valores|precos|quanto)\s*\??$|\bquanto\s*\?)/;

const DUVIDA_FORTE =
  /(\bonde\s+(fica|e|fica localizado)\b|\bfica\s+onde\b|\bendereco\b|\blocalizacao\b|\bcomo\s+(chego|funciona|faco)\b|\bhorario\s+de\s+funcionamento\b|\bque\s+horas\s+(abre|fecha|comeca|termina)\b|\b(abre|fecha|funciona|atende|atendem|trabalha|trabalham)\s+(hoje|amanha|domingo|segunda|terca|quarta|quinta|sexta|sabado|de domingo|no domingo)\b|\b(ta|esta|vai estar)\s+aberto\b|\baberto\s+(hoje|amanha|domingo)\b|\baceita(m)?\s+(pix|cartao|dinheiro|debito|credito)\b|\bforma(s)?\s+de\s+pagamento\b|\bparcela(m)?\b|\bquanto\s+tempo\s+(demora|dura|leva)\b|\bdemora\s+quanto\b|\b(voces|voce|vc)\s+(faz|fazem|atende|atendem|trabalha|trabalham)\s+(com\s+)?\w|\bqueria\s+saber\b|\bgostaria\s+de\s+saber\b|\bquero\s+saber\b|\bsabe\s+me\s+dizer\b|\bpode\s+me\s+(dizer|informar|explicar)\b|\bme\s+explica\b|\bduvida\b|\binformacao\b|\bestacionamento\b|\bprecisa\s+(agendar|marcar|reservar)\s*\?)/;

const NAO_AGORA_FORTE =
  /(^(nao|depois|mais tarde|outro dia|ainda nao|por enquanto nao|agora nao|hoje nao)$|\b(nao quero|depois eu vejo|depois eu falo|depois eu chamo|agora nao|outro dia|nao posso|nao pode|nao consigo|nao da|nao vai dar|nao tenho horario|hoje nao|amanha nao|semana que vem|mes que vem|deixa pra depois|deixa para depois|fica pra depois|fica para depois|vou pensar|preciso pensar|deixa eu pensar|to pensando|vou ver|te chamo depois|te aviso|qualquer coisa (eu )?(te )?(chamo|falo|aviso)|no momento nao|por enquanto nao|ainda nao|nao e o momento|to ocupado|to ocupada|estou ocupado|estou ocupada|mais tarde|dessa vez nao)\b)/;

const AGRADECIMENTO_FORTE =
  /\b(obrigado|obrigada|obrigadao|brigado|brigada|obg|agradeco|gratidao|valeu|vlw|muito obrigado|muito obrigada|thanks)\b/;

// Intenção inequívoca por regra: decide ANTES da IA (que já leu "boa noite"
// e pergunta de valor como "outra"). null = ambíguo, aí sim a IA lê.
function strongReplyIntent(raw: string): ReplyIntent | null {
  const emoji = analyzeEmoji(raw);
  const t0 = normalizeText(raw)
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!emoji.hasText) return emojiOnlyIntent(emoji);

  // SAIR explícito sempre vence: nunca tratar opt-out como interesse.
  if (
    /\b(sair|para de mandar|parar de mandar|nao quero receber|nao me manda mais|cancela meu cadastro|remover meu numero|descadastrar|pare de enviar)\b/
      .test(t0)
  ) return "sair";

  if (isDeterministicHotReply(raw)) return "quer_agendar";

  const t = stripGreeting(t0);
  if (!t) return "saudacao";
  const clean = t.replace(/[.!?]+$/, "").trim();

  const naoAgora = NAO_AGORA_FORTE.test(t) || NAO_AGORA_FORTE.test(clean);
  const alternativa =
    /(?:^|[\s,])(mas|porem|so)(?:[\s,]|$)[^.]*\b(quero|pode|consigo|segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t) ||
    /\b(quero|marca|marcar|agendar)\b[^.]*\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t) ||
    /\b(amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b[^.]*\b(sim|pode|quero|consigo|melhor|eu vou|vou ai)\b/
      .test(t);
  if (naoAgora && alternativa) return "quer_agendar";

  // Aceite curto no contexto da chamada é cliente quente.
  if (
    /^(sim|sim quero|quero sim|eu quero|quero|pode|pode sim|sim pode|pode marcar|beleza|ok|vamos|marca|agenda|fechado|fechou|combinado|topo|aceito|isso|claro|com certeza|bora|ta bom|certo|perfeito|otimo|pode ser)$/
      .test(clean)
  ) return "quer_agendar";
  if (
    /\b(sim quero|quero sim|eu quero|pode marcar|com certeza|quero agendar|quero marcar|quero ir|pode reservar|reserva pra mim|reserva para mim|marca pra mim|marca para mim|me agenda|agenda pra mim|agenda para mim|manda a chave|passa o pix|manda o pix)\b/
      .test(t)
  ) return "quer_agendar";
  if (
    /\bpode ser\s+(hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem)\b/.test(t) ||
    /\bquero\s+(pra|para)?\s*(semana que vem|amanha|hoje)\b/.test(t)
  ) return "quer_agendar";
  // "quero saber como marcar" é pergunta, não aceite: preço/dúvida decidem.
  const querSaber = /\b(quero|queria|gostaria de)\s+saber\b/.test(t) || /\bprecisa\s+(agendar|marcar|reservar)\s*\?/.test(t);
  if (!querSaber && /\b(marcar|agendar|reservar|quero um horario|preciso de um horario)\b/.test(t) && !naoAgora) {
    return "quer_agendar";
  }
  const perguntaVaga =
    /(\b(tem|teria|sobrou|consegue|ainda tem|voce tem|vc tem|voces tem)\b[^.]*\b(vaga|horario|encaixe)\b|\b(vaga|horario|encaixe)\b[^.]*\b(hoje|amanha|sabado|domingo|segunda|terca|quarta|quinta|sexta|essa semana|pra mim|para mim)\b|^(vaga|horario)\b|\b(quero|preciso de|preciso|me arruma|arruma)\b[^.]*\b(vaga|horario|encaixe)\b)/
      .test(t);
  if (perguntaVaga && !naoAgora && !/\bnao\s+(tem|teria)\b/.test(t)) {
    return "quer_agendar";
  }

  // Preço antes de agradecimento/motivo: "obrigado, quanto custa?" e
  // "to sem dinheiro, quanto fica?" são pergunta de valor.
  if (PRECO_FORTE.test(t)) return "preco";

  const agradecimento = AGRADECIMENTO_FORTE.test(t);
  const motivo = MOTIVO.test(t);
  if (
    agradecimento &&
    (motivo || /\b(mas|porem|mesmo assim|nao vou|nao quero|nao preciso)\b/.test(t))
  ) return "agradecimento";
  if (motivo) return "motivo";
  if (agradecimento) return "agradecimento";
  if (naoAgora) return "nao_agora";
  if (DUVIDA_FORTE.test(t)) return "duvida";
  return null;
}

function classifyReply(raw: string): ReplyIntent {
  const strong = strongReplyIntent(raw);
  if (strong) return strong;
  const t = stripGreeting(
    normalizeText(raw)
      .replace(/\p{Extended_Pictographic}/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  // Sinais fracos, só sem IA: dia da semana solto sugere interesse e
  // qualquer outra pergunta é dúvida — nunca "outra" por preguiça.
  if (
    /(quero|horario|amanha|sabado|tem vaga|pode ser|tem horario)/.test(t) &&
    !/\b(nao\s+(tem|teria)|sem\s+(vag\w*|horari\w*|encaixe))\b/.test(t)
  ) return "quer_agendar";
  if (t.includes("?")) return "duvida";
  return "outra";
}

// --- Classificação por IA ---------------------------------------------------
// Cliente não fala por palavra-chave: "tá livre sábado?", "me encaixa aí",
// "meu cabelo tá horrível, preciso de você". A IA lê a mensagem inteira e
// entende a intenção; as regras acima ficam como reserva (sem chave, erro,
// timeout ou resposta inválida). SAIR explícito e resposta só de emoji nem
// chamam a IA: regra decide na hora, sem custo e sem risco de a IA suavizar
// um opt-out. Ativa com o secret OPENAI_API_KEY nas Edge Functions.

interface AIClassification {
  intent: ReplyIntent;
  confidence: number; // 0..1
  source: "ai" | "rules";
}

interface ClassifyAIOptions {
  apiKey?: string | null;
  model?: string;
  timeoutMs?: number;
  // Injetável para teste com mock, sem chamar a API real.
  fetchFn?: typeof fetch;
}

const AI_INTENTS: ReplyIntent[] = [
  "quer_agendar",
  "preco",
  "duvida",
  "saudacao",
  "nao_agora",
  "agradecimento",
  "motivo",
  "sair",
  "outra",
];

function envValue(name: string): string | null {
  const deno = (globalThis as { Deno?: { env?: { get?: (n: string) => string | undefined } } }).Deno;
  try {
    return deno?.env?.get?.(name) || null;
  } catch {
    return null;
  }
}

function rulesResult(intent: ReplyIntent): AIClassification {
  return { intent, confidence: 1, source: "rules" };
}

async function classifyWithAI(
  texto: string,
  segmento?: string | null,
  options: ClassifyAIOptions = {},
): Promise<AIClassification> {
  const raw = String(texto || "");
  const byRules = classifyReply(raw);

  // Regra forte decide ANTES da IA: SAIR, vaga/horário, saudação pura,
  // preço, dúvida clara, agradecimento, motivo e "não agora" inequívocos
  // nem chamam a IA (ela já leu "boa noite" e pergunta de valor como
  // "outra"). A IA só lê o ambíguo que a regra não resolveu.
  const strong = strongReplyIntent(raw);
  if (strong) return rulesResult(strong);

  const apiKey = options.apiKey !== undefined
    ? options.apiKey
    : envValue("OPENAI_API_KEY");
  if (!apiKey) return rulesResult(byRules);

  const model = options.model || envValue("OPENAI_CLASSIFY_MODEL") || "gpt-4o-mini";
  const timeoutMs = options.timeoutMs ?? 4000;
  const fetchFn = options.fetchFn || fetch;
  const seg = String(segmento || "").trim();

  const system = [
    "Você classifica a intenção de uma resposta de cliente no WhatsApp para um comércio local brasileiro" +
      (seg ? ` do segmento ${seg}` : "") +
      ", depois de uma mensagem chamando o cliente de volta.",
    "Entenda gíria, erro de digitação e jeito informal de falar. Responda só JSON: {\"intent\":\"...\",\"confidence\":0.0}",
    "intent é um destes:",
    "quer_agendar = quer marcar, pergunta vaga/horário/disponibilidade, pede encaixe, aceita voltar (ex.: 'tá livre sábado?', 'me encaixa aí', 'preciso de você essa semana', 'consegue me atender hoje?');",
    "preco = pergunta preço/valor/custo, desconto ou orçamento (ex.: 'quanto tá o corte?', 'qual o valor?', 'sai por quanto?', 'tem desconto?');",
    "duvida = outra pergunta sobre o comércio (endereço, horário de funcionamento, pagamento, se faz determinado serviço, quanto tempo demora);",
    "saudacao = só cumprimenta, sem pedir nada (ex.: 'oi', 'boa noite', 'bom dia, tudo bem?');",
    "nao_agora = recusa ou adia sem pedir para parar de receber (ex.: 'agora não', 'depois eu vejo', 'vou pensar', 'semana que vem');",
    "agradecimento = só agradece (ex.: 'obrigado', 'valeu'); motivo = explica por que sumiu ou não pode (mudou, viajando, sem dinheiro, já fez em outro, doente, sem tempo);",
    "sair = pede explicitamente para parar de receber mensagens; outra = só se nada acima servir ou for incompreensível.",
    "Prioridade: saudação junto com pergunta vale a pergunta ('boa noite, quanto é?' = preco; 'oi, tem vaga?' = quer_agendar). Pergunta de valor nunca é duvida nem outra. Na dúvida entre quer_agendar e outra, se houver qualquer sinal de querer o serviço, escolha quer_agendar.",
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 40,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: raw.slice(0, 500) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return rulesResult(byRules);
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    const parsed = typeof content === "string" ? JSON.parse(content) : content;
    const intent = parsed?.intent as ReplyIntent;
    if (!AI_INTENTS.includes(intent)) return rulesResult(byRules);
    // Opt-out só com palavra explícita (já tratado acima): se a IA ler
    // "sair" numa recusa comum, vira nao_agora, nunca opt-out silencioso.
    if (intent === "sair") return { intent: "nao_agora", confidence: 0.5, source: "ai" };
    const confidence = Number(parsed?.confidence);
    return {
      intent,
      confidence: Number.isFinite(confidence)
        ? Math.min(1, Math.max(0, confidence))
        : 0.5,
      source: "ai",
    };
  } catch {
    return rulesResult(byRules); // timeout, rede, JSON inválido: regras decidem
  } finally {
    clearTimeout(timer);
  }
}

// ===== kapso-send/index.ts =====
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const KAPSO_BASE = Deno.env.get("KAPSO_API_BASE_URL") || "https://api.kapso.ai";
const GRAPH_VERSION = Deno.env.get("WHATSAPP_API_VERSION") || "v24.0";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const secret = Deno.env.get("WHATSAPP_SEND_SECRET");
  if (!secret || req.headers.get("x-retenly-secret") !== secret) {
    return json({ error: "unauthorized" }, 401);
  }

  const body = await req.json().catch(() => null);
  if (!body?.merchant_id || !body?.contact_id || (!body?.text && !body?.template_name)) {
    return json(
      { error: "merchant_id, contact_id e text ou template_name são obrigatórios" },
      400,
    );
  }

  const { data: contact } = await supabase
    .from("contacts")
    .select("id, phone, consent_status")
    .eq("id", body.contact_id)
    .eq("merchant_id", body.merchant_id)
    .maybeSingle();
  if (!contact) return json({ error: "contato não encontrado" }, 404);
  if (contact.consent_status === "optout") {
    return json({ error: "contato pediu SAIR (opt-out); envio bloqueado" }, 409);
  }

  const phoneNumberId = body.phone_number_id || Deno.env.get("KAPSO_PHONE_NUMBER_ID");
  const apiKey = Deno.env.get("KAPSO_API_KEY");
  if (!phoneNumberId || !apiKey) {
    return json({ error: "KAPSO_PHONE_NUMBER_ID/KAPSO_API_KEY não configurados" }, 500);
  }

  const parameters: string[] = Array.isArray(body.parameters) ? body.parameters : [];
  const payload = body.text
    ? {
      messaging_product: "whatsapp",
      to: normalizePhoneBR(contact.phone),
      type: "text",
      text: { body: String(body.text) },
    }
    : {
      messaging_product: "whatsapp",
      to: normalizePhoneBR(contact.phone),
      type: "template",
      template: {
        name: body.template_name,
        language: { code: body.language || "pt_BR" },
        ...(parameters.length
          ? {
            components: [{
              type: "body",
              parameters: parameters.map((text) => ({ type: "text", text: String(text) })),
            }],
          }
          : {}),
      },
    };

  const res = await fetch(
    `${KAPSO_BASE}/meta/whatsapp/${GRAPH_VERSION}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { "X-API-Key": apiKey, "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const result = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: "Kapso recusou o envio", detail: result }, 502);

  const whatsappMessageId = result.messages?.[0]?.id || null;
  const today = new Date().toISOString().slice(0, 10);
  const { data: send, error } = await supabase
    .from("sends")
    .insert({
      merchant_id: body.merchant_id,
      campaign_id: body.campaign_id || null,
      contact_id: contact.id,
      message: body.text
        ? String(body.text)
        : `[template ${body.template_name}] ${parameters.join(" · ")}`,
      scheduled_for: today,
      status: "enviado",
      sent_at: new Date().toISOString(),
      whatsapp_message_id: whatsappMessageId,
      whatsapp_status: "sent",
    })
    .select("id")
    .single();

  if (error) {
    return json({ sent: true, whatsapp_message_id: whatsappMessageId, warning: error.message });
  }
  return json({ sent: true, send_id: send.id, whatsapp_message_id: whatsappMessageId });
});
