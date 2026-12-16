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
  /\b(mudei|me mudei|viajando|viagem|doente|doenca|sem dinheiro|sem grana|aperto|desempregad|fiz em outro|fui em outro|ja fiz|ja cortei|ja resolvi|nao moro mais|longe|gravida|gestante|operacao|cirurgia|internad)/;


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

function classifyReply(raw: string): ReplyIntent {
  const emoji = analyzeEmoji(raw);
  // Texto sem os emojis: "sim 👍" e "quero😍" classificam como o texto manda.
  const t = normalizeText(raw)
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const clean = t.replace(/[.!?]+$/, "").trim();
  if (!emoji.hasText) return emojiOnlyIntent(emoji) || "outra";

  // SAIR explícito sempre vence: nunca tratar opt-out como interesse.
  if (
    /\b(sair|para de mandar|parar de mandar|nao quero receber|nao me manda mais|cancela meu cadastro|remover meu numero|descadastrar|pare de enviar)\b/
      .test(t)
  ) return "sair";

  if (isDeterministicHotReply(raw)) return "quer_agendar";

  const naoAgora = /^(nao)$/.test(clean) ||
    /\b(nao quero|depois eu vejo|agora nao|outro dia|nao posso|nao pode|nao consigo|nao tenho horario|hoje nao|amanha nao|semana que vem eu vejo|mes que vem)\b/
      .test(t);
  const alternativa =
    /(?:^|[\s,])(mas|porem|so)(?:[\s,]|$)[^.]*\b(quero|pode|consigo|segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t) ||
    /\b(quero|marca|marcar|agendar)\b[^.]*\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t);
  if (naoAgora && alternativa) return "quer_agendar";

  if (
    /^(sim|sim quero|quero sim|pode|pode marcar|beleza|ok|vamos|marca|agenda|fechado|isso|claro|com certeza|bora|quero)$/
      .test(clean)
  ) return "quer_agendar";
  if (
    /\b(sim quero|quero sim|pode marcar|com certeza|quero agendar|quero marcar|pode reservar|reserva pra mim|reserva para mim)\b/
      .test(t)
  ) return "quer_agendar";
  if (/\b(marcar|agendar|reservar|quero um horario)\b/.test(t) && !naoAgora) {
    return "quer_agendar";
  }
  // "Tem vaga?", "vaga pra hoje?", "tem horario sabado?" = cliente quente.
  const perguntaVaga =
    /(\b(tem|teria|sobrou|consegue|ainda tem|voce tem|vc tem|voces tem)\b[^.]*\b(vaga|horario|encaixe)\b|\b(vaga|horario|encaixe)\b[^.]*\b(hoje|amanha|sabado|domingo|segunda|terca|quarta|quinta|sexta|essa semana|pra mim|para mim)\b|^(vaga|horario)\b|\b(quero|preciso de|preciso|me arruma|arruma)\b[^.]*\b(vaga|horario|encaixe)\b)/
      .test(t);
  if (perguntaVaga && !naoAgora && !/\bnao\s+(tem|teria)\b/.test(t)) {
    return "quer_agendar";
  }

  const agradecimento =
    /\b(obrigado|obrigada|agradeco|valeu|muito obrigado|muito obrigada)\b/.test(t);
  const motivo = MOTIVO.test(t);
  if (
    agradecimento &&
    (motivo || /\b(mas|porem|mesmo assim|nao vou|nao quero|nao preciso)\b/.test(t))
  ) return "agradecimento";
  if (motivo) return "motivo";
  if (agradecimento) return "agradecimento";
  if (naoAgora) return "nao_agora";
  if (/(quanto custa|qual o valor|qual valor|preco|valor|quanto fica|quanto e|quanto\s*\?|quanto$)/.test(t)) {
    return "preco";
  }
  if (/(quero|horario|amanha|sabado|tem vaga|pode ser|tem horario)/.test(t) && !/\b(nao\s+(tem|teria)|sem\s+(vag\w*|horari\w*|encaixe))\b/.test(t)) {
    return "quer_agendar";
  }
  if (
    /(\?|onde fica|endereco|que horas|abre|fecha|funciona|aceita|pix|cartao|como faco|duvida|informacao)/
      .test(t)
  ) return "duvida";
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

  // SAIR explícito sempre vence, sem IA. Sem texto (emoji/figurinha/vazio)
  // a regra de emoji já decide; IA não tem o que ler.
  if (byRules === "sair") return rulesResult("sair");
  if (!analyzeEmoji(raw).hasText) return rulesResult(byRules);
  // Vaga/horário/encaixe: determinístico, IA nem é chamada.
  if (isDeterministicHotReply(raw)) return rulesResult("quer_agendar");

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
    "quer_agendar = quer marcar, pergunta vaga/horário/disponibilidade, pede encaixe, aceita voltar (ex.: 'tá livre sábado?', 'me encaixa aí', 'preciso de você essa semana');",
    "preco = pergunta preço/valor; duvida = outra pergunta (endereço, horário de funcionamento, pagamento);",
    "nao_agora = recusa ou adia sem pedir para parar de receber (ex.: 'agora não', 'depois eu vejo');",
    "agradecimento = só agradece; motivo = explica por que sumiu (mudou, viajando, sem dinheiro, já fez em outro);",
    "sair = pede explicitamente para parar de receber mensagens; outra = nada disso ou incompreensível.",
    "Na dúvida entre quer_agendar e outra, se houver qualquer sinal de querer o serviço, escolha quer_agendar.",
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
