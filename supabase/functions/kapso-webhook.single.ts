// Retenly — webhook da Kapso (prova de conceito, sandbox gratuito)
//
// Recebe os eventos da Kapso do número sandbox (e, no futuro, de números de
// produção conectados por ela): whatsapp.message.received|sent|delivered|
// read|failed, no formato próprio da Kapso ou no formato cru da Meta
// (kind "meta"). Grava em whatsapp_events/replies/sends, classifica a
// intenção com o mesmo classificador do painel e respeita o SAIR.
//
// Por que função separada do whatsapp-webhook: o caminho Meta direto segue
// intacto; aqui a autenticação é a da Kapso (HMAC X-Webhook-Signature com o
// secret_key do registro) e o payload é outro.
//
// Secrets (supabase secrets set):
//   KAPSO_WEBHOOK_SECRET    secret_key escolhido ao registrar o webhook
//   OPENAI_API_KEY          (opcional) classificação de intenção por IA;
//                           sem ela, vale o classificador por regras
//   RETENLY_POC_MERCHANT_ID (opcional) comerciante dono do número sandbox,
//                           enquanto whatsapp_numbers não estiver preenchida
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem nas Edge Functions.
// Deploy: supabase functions deploy kapso-webhook --no-verify-jwt
// VERSAO DE ARQUIVO UNICO para colar no editor do painel do Supabase
// (Edge Functions > Deploy). Gerado por scripts/build-single.mjs de
// kapso-webhook/index.ts + _shared/ embutido; comportamento identico.


import { createClient } from "npm:@supabase/supabase-js@2";

import webpush from "npm:web-push@3.6.7";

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

// ===== _shared/push.ts (embutido) =====
// Retenly — envio de notificação push (Web Push / VAPID)
//
// Secrets necessários (Edge Functions → Secrets no painel do Supabase):
//   VAPID_PUBLIC_KEY   mesma chave pública que está no config.js do app
//   VAPID_PRIVATE_KEY  chave privada do par (NUNCA vai para o repositório)
//   VAPID_SUBJECT      mailto:contato@retenly.com.br
// Sem os secrets, sendPushToMerchant apenas registra no log e retorna 0 —
// o webhook continua gravando a resposta normalmente.


interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

let vapidReady = false;

function ensureVapid(): boolean {
  if (vapidReady) return true;
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:contato@retenly.com.br";
  if (!publicKey || !privateKey) {
    console.warn("push: VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY não configurados; push desligado");
    return false;
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidReady = true;
  return true;
}

interface PushResult {
  sent: number;
  failed: number;
  subscriptions: number;
}

// Envia para todos os aparelhos inscritos do negócio, com log estruturado
// (console JSON + push_delivery_logs/009) de cada resultado. Inscrição
// morta (404/410) é apagada. Sem inscrição ou tudo falhando, o aviso entra
// na fila de recuperação (queued_fallback) para e-mail/WhatsApp alternativo.
// deno-lint-ignore no-explicit-any
async function sendPushToMerchantDetailed(
  supabase: any,
  merchantId: string,
  payload: PushPayload,
  replyId?: string | null,
): Promise<PushResult> {
  const result: PushResult = { sent: 0, failed: 0, subscriptions: 0 };
  if (!merchantId) return result;
  if (!ensureVapid()) {
    await logPushDelivery(supabase, { merchant_id: merchantId, reply_id: replyId || null,
      channel: "push", status: "failed", detail: "VAPID não configurado" });
    await queueFallback(supabase, { merchantId, replyId, title: payload.title, body: payload.body }, "push sem VAPID");
    return result;
  }
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("merchant_id", merchantId);
  if (error) {
    console.warn("push: tabela push_subscriptions indisponível", error.message);
    await queueFallback(supabase, { merchantId, replyId, title: payload.title, body: payload.body },
      "push_subscriptions indisponível: " + error.message);
    return result;
  }
  result.subscriptions = (subs || []).length;
  if (!result.subscriptions) {
    await logPushDelivery(supabase, { merchant_id: merchantId, reply_id: replyId || null,
      channel: "push", status: "no_subscription", detail: "nenhum aparelho inscrito" });
    await queueFallback(supabase, { merchantId, replyId, title: payload.title, body: payload.body },
      "sem inscrição push");
    return result;
  }
  for (const sub of subs || []) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60, urgency: "high" },
      );
      result.sent++;
      await logPushDelivery(supabase, { merchant_id: merchantId, reply_id: replyId || null,
        channel: "push", status: "sent", detail: "aceito pelo serviço de push",
        resolved_at: new Date().toISOString() });
    } catch (err) {
      result.failed++;
      const status = (err as { statusCode?: number })?.statusCode;
      await logPushDelivery(supabase, { merchant_id: merchantId, reply_id: replyId || null,
        channel: "push", status: "failed", detail: `status ${status || "?"}: ${String(err).slice(0, 160)}` });
      if (status === 404 || status === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", sub.id);
      }
    }
  }
  if (!result.sent) {
    await queueFallback(supabase, { merchantId, replyId, title: payload.title, body: payload.body },
      `push falhou em ${result.failed} aparelho(s)`);
  }
  return result;
}

// Compatível com os chamadores atuais (webhooks/push-test): só o total.
// deno-lint-ignore no-explicit-any
async function sendPushToMerchant(
  supabase: any,
  merchantId: string,
  payload: PushPayload,
): Promise<number> {
  return (await sendPushToMerchantDetailed(supabase, merchantId, payload)).sent;
}

function hotReplyPush(contactName: string, replyId: string | null): PushPayload {
  const first = String(contactName || "Cliente").trim().split(/\s+/)[0] || "Cliente";
  return {
    title: `🔥 ${first} quer agendar`,
    body: "Cliente quente esperando. Toque para responder agora e não perder a venda.",
    url: replyId ? `./?resposta=${encodeURIComponent(replyId)}` : "./?resposta=",
    tag: replyId ? `retenly-quente-${replyId}` : "retenly-cliente-quente",
  };
}

// ===== _shared/kapso.ts (embutido) =====
// Parsing dos webhooks da Kapso (docs.kapso.ai, conferido em 16/12/2026).
//
// A Kapso entrega dois formatos, registrados independentemente por número:
//  - kind "kapso" (padrão): um evento por ocorrência, nome no header
//    X-Webhook-Event (whatsapp.message.received|sent|delivered|read|failed),
//    payload achatado em { message, conversation, phone_number_id }.
//    message.kapso traz direction/status/content/transcript/media_url.
//  - kind "meta": payload cru da Meta (entry[].changes[].value), igual ao
//    whatsapp-webhook existente.
// Toda entrega é assinada: HMAC-SHA256 do corpo cru, hex em
// X-Webhook-Signature, com o secret_key escolhido no registro do webhook.
// X-Idempotency-Key identifica a entrega para deduplicação.
//
// Este módulo é puro (sem Deno/Supabase) para ser testável em Node.

interface KapsoInbound {
  kind: "message";
  phoneNumberId: string;
  messageId: string;
  from: string;
  contactName: string;
  type: string;
  rawText: string;
  classifyText: string;
  transcription: string | null;
  // Áudio: pendente (sem texto ainda) | concluida | falha; null = não é áudio.
  transcriptionStatus: "pendente" | "concluida" | "falha" | null;
  payload: unknown;
}

interface KapsoStatus {
  kind: "status";
  phoneNumberId: string;
  messageId: string;
  status: string; // sent | delivered | read | failed
  errorCode: string | null;
  errorMessage: string | null;
  payload: unknown;
}

type KapsoEvent = KapsoInbound | KapsoStatus;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

// Extrai texto/classificação de uma mensagem no formato Meta (messages[]),
// reaproveitando as regras do whatsapp-webhook: mídia sem legenda não
// inventa intenção; reação classifica pelo emoji; legenda classifica.
function messageText(message: Obj): {
  rawText: string;
  classifyText: string | null;
  transcription: string | null;
  transcriptionStatus: "pendente" | "concluida" | "falha" | null;
} {
  const type = str(message.type) || "text";
  const kapso = obj(message.kapso);
  const transcriptRaw = kapso.transcript;
  const transcript = (typeof transcriptRaw === "string" ? transcriptRaw : str(obj(transcriptRaw).text)).trim() || null;
  if (type === "text") {
    const body = str(obj(message.text).body) || (typeof message.text === "string" ? message.text : "") || str(message.body) || str(kapso.content);
    return { rawText: body, classifyText: null, transcription: null, transcriptionStatus: null };
  }
  if (type === "audio") {
    // Sem transcrição NÃO classifica: intent pendente_transcricao no webhook,
    // IA não inventa intenção sem texto. Erro explícito da Kapso = falha.
    const failed = Boolean(kapso.transcript_error || kapso.transcription_error ||
      str(kapso.transcription_status).toLowerCase() === "failed");
    return {
      rawText: transcript || "[áudio recebido — transcrição pendente]",
      classifyText: transcript,
      transcription: transcript,
      transcriptionStatus: transcript ? "concluida" : failed ? "falha" : "pendente",
    };
  }
  if (type === "button") {
    return { rawText: str(obj(message.button).text), classifyText: null, transcription: null, transcriptionStatus: null };
  }
  if (type === "interactive") {
    const i = obj(message.interactive);
    return {
      rawText: str(obj(i.button_reply).title || obj(i.list_reply).title),
      classifyText: null,
      transcription: null,
      transcriptionStatus: null,
    };
  }
  if (type === "sticker") {
    const animated = obj(message.sticker).animated === true;
    return { rawText: animated ? "[figurinha animada]" : "[figurinha]", classifyText: "", transcription: null, transcriptionStatus: null };
  }
  if (type === "image" || type === "video" || type === "document") {
    const media = obj(message[type]);
    const caption = str(media.caption || kapso.content).trim();
    const isGif = str(media.mime_type).toLowerCase() === "image/gif" || media.gif === true;
    const label = isGif ? "[GIF]" : type === "image" ? "[imagem]" : type === "video" ? "[vídeo]" : "[documento]";
    return {
      rawText: caption ? `${label} ${caption}` : label,
      classifyText: caption,
      transcription: null,
      transcriptionStatus: null,
    };
  }
  if (type === "reaction") {
    const emoji = str(obj(message.reaction).emoji).trim();
    return {
      rawText: emoji ? `[reação ${emoji}]` : "[reação removida]",
      classifyText: emoji,
      transcription: null,
      transcriptionStatus: null,
    };
  }
  const content = str(kapso.content).trim();
  return {
    rawText: content || `[mensagem do tipo ${type} recebida]`,
    classifyText: content,
    transcription: null,
  };
}

function inboundFromMessage(
  phoneNumberId: string,
  message: Obj,
  from: string,
  contactName: string,
  payload: unknown,
): KapsoInbound | null {
  const messageId = str(message.id || message.message_id || message.wamid);
  if (!messageId || !from) return null;
  const { rawText, classifyText, transcription, transcriptionStatus } = messageText(message);
  return {
    kind: "message",
    phoneNumberId,
    messageId,
    from,
    contactName,
    type: str(message.type) || "text",
    rawText,
    classifyText: classifyText ?? transcription ?? rawText,
    transcription,
    transcriptionStatus,
    payload,
  };
}

function statusFromMeta(phoneNumberId: string, status: Obj, payload: unknown): KapsoStatus | null {
  const messageId = str(status.id);
  const state = str(status.status);
  if (!messageId || !state) return null;
  const errors = Array.isArray(status.errors) ? status.errors : [];
  const first = obj(errors[0]);
  return {
    kind: "status",
    phoneNumberId,
    messageId,
    status: state,
    errorCode: first.code ? str(first.code) : null,
    errorMessage: str(first.title || first.message) || null,
    payload,
  };
}

// Formato cru da Meta (kind "meta" da Kapso ou webhook direto da Meta).
function parseMetaPayload(payload: unknown): KapsoEvent[] {
  const events: KapsoEvent[] = [];
  const root = obj(payload);
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    for (const change of Array.isArray(obj(entry).changes) ? obj(entry).changes as unknown[] : []) {
      const value = obj(obj(change).value);
      const phoneNumberId = str(obj(value.metadata).phone_number_id);
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contactName = str(obj(obj(contacts[0]).profile).name);
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) {
        const ev = statusFromMeta(phoneNumberId, obj(s), s);
        if (ev) events.push(ev);
      }
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const msg = obj(m);
        const ev = inboundFromMessage(phoneNumberId, msg, str(msg.from), contactName, msg);
        if (ev) events.push(ev);
      }
    }
  }
  return events;
}

const STATUS_BY_EVENT: Record<string, string> = {
  "whatsapp.message.sent": "sent",
  "whatsapp.message.delivered": "delivered",
  "whatsapp.message.read": "read",
  "whatsapp.message.failed": "failed",
};

// Formato próprio da Kapso (kind "kapso", payload v2). Aceita também o
// envelope em lote (batch: true, data: [...]).
function parseKapsoPayload(eventName: string, payload: unknown): KapsoEvent[] {
  const root = obj(payload);
  if (root.batch === true && Array.isArray(root.data)) {
    return root.data.flatMap((item) => parseKapsoPayload(eventName, item));
  }
  // Envelope pode vir com a mensagem dentro de data{message,conversation}
  // ou direto em {message,conversation}; payload.message.from/text.body é
  // o formato real gravado em whatsapp_events.
  const dataObj = obj(root.data);
  const inner = obj(dataObj.message).id || dataObj.conversation ? dataObj : root;
  const message = obj(inner.message);
  const conversation = obj(inner.conversation);
  const phoneNumberId = str(root.phone_number_id || inner.phone_number_id || conversation.phone_number_id);
  const name = eventName || str(root.type || root.event || inner.type || inner.event);

  if (name === "whatsapp.message.received") {
    const from = str(message.from || message.phone || message.wa_id || conversation.phone_number || conversation.wa_id || conversation.phone);
    const ev = inboundFromMessage(
      phoneNumberId,
      message,
      from,
      str(conversation.contact_name || conversation.name || obj(message.profile).name),
      payload,
    );
    return ev ? [ev] : [];
  }
  const status = STATUS_BY_EVENT[name];
  if (status) {
    const kapso = obj(message.kapso);
    const statuses = Array.isArray(kapso.statuses) ? kapso.statuses : [];
    const last = obj(statuses[statuses.length - 1]);
    const errors = Array.isArray(last.errors) ? last.errors : [];
    const first = obj(errors[0]);
    const messageId = str(message.id || message.message_id || message.wamid);
    if (!messageId) return [];
    return [{
      kind: "status",
      phoneNumberId,
      messageId,
      status,
      errorCode: first.code ? str(first.code) : null,
      errorMessage: str(first.title || first.message) || null,
      payload,
    }];
  }
  return []; // conversation.*, contact.*, etc.: ignorados na POC
}

// Detecta o formato pelo corpo: entry[] = Meta cru; message/conversation = Kapso.
function parseKapsoWebhook(eventName: string, payload: unknown): KapsoEvent[] {
  const root = obj(payload);
  if (Array.isArray(root.entry)) return parseMetaPayload(payload);
  return parseKapsoPayload(eventName, payload);
}

// ===== kapso-webhook/index.ts =====
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

async function validSignature(req: Request, rawBody: string): Promise<boolean> {
  const secret = Deno.env.get("KAPSO_WEBHOOK_SECRET");
  if (!secret) return true; // sem secret configurado, não bloqueia a POC
  const expected = (req.headers.get("x-webhook-signature") || "").trim().toLowerCase();
  if (!expected) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function merchantForNumber(phoneNumberId: string): Promise<string | null> {
  if (phoneNumberId) {
    const { data } = await supabase
      .from("whatsapp_numbers")
      .select("merchant_id")
      .eq("phone_number_id", phoneNumberId)
      .eq("active", true)
      .maybeSingle();
    if (data?.merchant_id) return data.merchant_id;
  }
  return Deno.env.get("RETENLY_POC_MERCHANT_ID") || null;
}

// Segmento do negócio para a IA classificar no contexto certo (barbearia,
// salão, pet shop...). Sem segmento, a IA classifica genérico; erro aqui
// nunca bloqueia a resposta.
async function merchantSegment(merchantId: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("merchants")
      .select("segment")
      .eq("id", merchantId)
      .maybeSingle();
    return data?.segment || null;
  } catch {
    return null;
  }
}

async function findContact(merchantId: string, fromPhone: string) {
  const { data } = await supabase
    .from("contacts")
    .select("id, merchant_id, name, phone, consent_status")
    .eq("merchant_id", merchantId)
    .in("phone", phoneVariants(fromPhone))
    .limit(1);
  return data?.[0] || null;
}

// Cliente que responde sem estar cadastrado não pode sumir: cria contato
// pendente (não entra em envio até autorizar) e a resposta é registrada.
async function ensureContact(merchantId: string, ev: KapsoInbound) {
  const existing = await findContact(merchantId, ev.from);
  if (existing) return existing;
  const { data, error } = await supabase.from("contacts").insert({
    merchant_id: merchantId,
    name: ev.contactName || normalizePhoneBR(ev.from),
    phone: normalizePhoneBR(ev.from),
    consent_status: "pendente",
  }).select("id, merchant_id, name, phone, consent_status").maybeSingle();
  if (error) {
    console.error("kapso-webhook contact", error.message);
    return await findContact(merchantId, ev.from); // corrida: outro insert criou
  }
  return data;
}

async function handleStatus(ev: KapsoStatus) {
  await supabase.from("whatsapp_events").insert({
    whatsapp_message_id: ev.messageId,
    event_type: `kapso:status:${ev.status}`,
    payload: ev.payload,
  });
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { whatsapp_status: ev.status };
  if (ev.status === "delivered") patch.delivered_at = now;
  if (ev.status === "read") patch.read_at = now;
  if (ev.status === "failed") {
    patch.failed_at = now;
    patch.status = "falhou";
    patch.error_code = ev.errorCode;
    patch.error_message = ev.errorMessage;
  }
  await supabase.from("sends").update(patch).eq("whatsapp_message_id", ev.messageId);
}

async function handleMessage(ev: KapsoInbound) {
  const { error: eventError } = await supabase.from("whatsapp_events").insert({
    whatsapp_message_id: ev.messageId,
    event_type: `kapso:message:${ev.type}`,
    payload: ev.payload,
  });
  if (eventError) {
    if (eventError.code === "23505") return; // duplicada: já processamos
    console.error("kapso-webhook whatsapp_events", eventError.message);
    // Falha ao gravar evento não pode perder a resposta do cliente.
  }

  const merchantId = await merchantForNumber(ev.phoneNumberId);
  if (!merchantId) return;
  const contact = await ensureContact(merchantId, ev);
  if (!contact) { console.error("kapso-webhook sem contato para gravar reply"); return; }

  const audioPending = ev.type === "audio" && !ev.transcription;
  const intent = audioPending
    ? "pendente_transcricao"
    : (await classifyWithAI(ev.classifyText, await merchantSegment(merchantId))).intent;
  const { data: lastSend } = await supabase
    .from("sends")
    .select("id")
    .eq("merchant_id", merchantId)
    .eq("contact_id", contact.id)
    .in("status", ["enviado", "pendente"])
    .order("created_at", { ascending: false })
    .limit(1);

  const { data: insertedReply, error: replyError } = await supabase.from("replies").insert({
    merchant_id: merchantId,
    contact_id: contact.id,
    send_id: lastSend?.[0]?.id || null,
    raw_text: ev.rawText,
    intent: ["agradecimento", "motivo", "outra"].includes(intent) ? "outro" : intent,
    status: "novo",
    whatsapp_message_id: ev.messageId,
    message_type: ev.type,
    transcription: ev.transcription,
    transcription_status: ev.transcriptionStatus,
    suggested_reply: null,
    source: "whatsapp",
  }).select("id").maybeSingle();
  if (replyError) console.error("kapso-webhook insert replies", replyError.message);

  // Cliente quente apita mesmo com o app fechado (push). Falha de push
  // nunca derruba o webhook: a resposta já está gravada.
  if (intent === "quer_agendar") {
    try {
      await sendPushToMerchant(
        supabase,
        merchantId,
        hotReplyPush(contact.name || "Cliente", insertedReply?.id || null),
      );
    } catch (pushError) {
      console.warn("push cliente quente falhou", String(pushError).slice(0, 200));
    }
  }

  const now = new Date();
  await supabase
    .from("contacts")
    .update({
      last_whatsapp_at: now.toISOString(),
      whatsapp_window_expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      ...(intent === "sair"
        ? { consent_status: "optout", optout_at: now.toISOString() }
        : {}),
    })
    .eq("id", contact.id);

  if (lastSend?.[0]?.id) {
    await supabase
      .from("sends")
      .update({ status: "respondido", responded_at: now.toISOString() })
      .eq("id", lastSend[0].id);
  }
}

Deno.serve(async (req) => {
  if (req.method === "GET") return new Response("ok", { status: 200 }); // health check
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const rawBody = await req.text();
  if (!(await validSignature(req, rawBody))) {
    return new Response("invalid signature", { status: 403 });
  }

  try {
    const payload = JSON.parse(rawBody);
    const eventName = req.headers.get("x-webhook-event") || "";
    for (const ev of parseKapsoWebhook(eventName, payload)) {
      if (ev.kind === "status") await handleStatus(ev);
      else await handleMessage(ev);
    }
  } catch (error) {
    console.error("kapso-webhook", error);
  }

  // A Kapso re-tenta 3x em ~50s se não receber 200; erro interno fica no log.
  return new Response("ok", { status: 200 });
});
