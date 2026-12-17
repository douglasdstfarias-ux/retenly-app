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
  if (isOptoutText(t)) return false;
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

function isOptoutText(raw: string, keyword?: string | null): boolean {
  const t = normalizeText(raw)
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();
  if (!t) return false;
  if (/\b(para de mandar|parar de mandar|pare de enviar|para de enviar|nao quero receber|nao me manda mais|nao manda mais|cancela meu cadastro|cancelar meu cadastro|remover meu numero|descadastrar|me tira da lista|tirar meu numero|sair da lista|sair do grupo de mensagens|quero sair|pode me tirar)\b/.test(t)) return true;
  const kw = normalizeText(keyword || "SAIR").trim();
  // Palavra de saída sozinha (SAIR, PARAR ou personalizada) é opt-out;
  // no meio de frase comum não ("vou sair de casa, chego aí").
  if (kw && t === kw) return true;
  if (kw && new RegExp("^" + kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b.*\\b(mensagem|mensagens|lista|cadastro|receber)\\b").test(t)) return true;
  return false;
}

function strongReplyIntent(raw: string, optoutKeyword?: string | null): ReplyIntent | null {
  const emoji = analyzeEmoji(raw);
  const t0 = normalizeText(raw)
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!emoji.hasText) return emojiOnlyIntent(emoji);

  // SAIR explícito sempre vence: nunca tratar opt-out como interesse.
  if (isOptoutText(t0, optoutKeyword)) return "sair";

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

function classifyReply(raw: string, optoutKeyword?: string | null): ReplyIntent {
  const strong = strongReplyIntent(raw, optoutKeyword);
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
  optoutKeyword?: string | null;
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
  const byRules = classifyReply(raw, options.optoutKeyword);

  // Regra forte decide ANTES da IA: SAIR, vaga/horário, saudação pura,
  // preço, dúvida clara, agradecimento, motivo e "não agora" inequívocos
  // nem chamam a IA (ela já leu "boa noite" e pergunta de valor como
  // "outra"). A IA só lê o ambíguo que a regra não resolveu.
  const strong = strongReplyIntent(raw, options.optoutKeyword);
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

// --- Resposta sugerida que responde à pergunta real -------------------------
// Bio (16/12/2026): "Abre amanhã?" ganhava "te ajudo sim, me diz o que você
// precisa" chamando o cliente pelo número. Regra: horário/preço/endereço/
// pagamento/serviço respondem com o dado CADASTRADO do comerciante; sem
// cadastro, a sugestão pede confirmação visível e nunca inventa. IA só
// elabora o ambíguo, com o contexto do negócio, e a saída é validada
// contra preço/horário/telefone que não estejam no contexto.

interface MerchantReplyContext {
  business_name?: string | null;
  segment?: string | null;
  address?: string | null;
  booking_url?: string | null;
  business_hours?: string | null;
  services_prices?: string | null;
  // Catálogo do comerciante (migração 013): itens com foto/preço/descrição.
  catalog?: unknown;
  // Horário estruturado por dia da semana (migração 013).
  opening_hours?: unknown;
  pix_enabled?: boolean | null;
  pix_key?: string | null;
  pix_amount_cents?: number | null;
  // Sinal Pix nos dois formatos (Bio 16/12/2026): 'fixed' = valor em R$,
  // 'percent' = porcentagem do valor do serviço/agendamento.
  pix_deposit_type?: string | null;
  pix_deposit_percent?: number | string | null;
}

interface ContactReplyContext {
  name?: string | null;
  phone?: string | null;
  last_service?: string | null;
  last_visit_date?: string | null;
  pet_name?: string | null;
}

interface SuggestedReplyInput {
  text: string;
  intent?: string | null;
  merchant?: MerchantReplyContext | null;
  contact?: ContactReplyContext | null;
  history?: string[] | null;
  // "Agora" para responder hoje/amanhã pelo horário estruturado (testável).
  now?: Date | string | null;
  // Redação 0..4 da mesma resposta (janela Responder agora, Bio
  // 16/12/2026): muda o diálogo, nunca os dados cadastrados.
  variation?: number | null;
}

function replyVariationIndex(variation?: number | null): number {
  const v = Math.trunc(Number(variation) || 0);
  return ((v % 5) + 5) % 5;
}

// Nome que é só telefone (contato criado pelo webhook) nunca vira vocativo.
function safeFirstName(name?: string | null): string {
  const raw = String(name || "").trim();
  if (!raw) return "";
  const d = digits(raw);
  if (d.length >= 8 && d.length >= raw.replace(/[\s()+.-]/g, "").length - 1) return "";
  const first = raw.split(/\s+/)[0].replace(/[^\p{L}'-]/gu, "");
  if (!first || /^\d+$/.test(first)) return "";
  if (["cliente", "contato"].includes(normalizeText(first))) return "";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function greet(contact?: ContactReplyContext | null, variation = 0): string {
  const name = safeFirstName(contact?.name);
  const v = replyVariationIndex(variation);
  if (!name) return ["Oi!", "Opa!", "Fala!", "Oi, tudo bem?", "E aí!"][v];
  return [`Oi, ${name}!`, `Opa, ${name}!`, `Fala, ${name}!`, `Oi, ${name}, tudo bem?`, `E aí, ${name}!`][v];
}

interface ServicePrice { name: string; priceText: string | null; price_cents: number | null; line: string }

// "Corte: R$ 35,00" / "Barba - 25" / "Progressiva" (sem preço) por linha.
function parseServicePrices(raw?: string | null): ServicePrice[] {
  return String(raw || "")
    .split(/\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const money = line.match(/R\$\s*[\d.,]+|\b\d{1,4}(?:[.,]\d{2})?\s*(?:reais)?\s*$/i);
      const priceText = money
        ? (money[0].toUpperCase().startsWith("R$") ? money[0].replace(/\s+/, " ") : `R$ ${money[0].replace(/\s*reais$/i, "").trim()}`)
        : null;
      const name = line
        .replace(/R\$\s*[\d.,]+/i, "")
        .replace(/\b\d{1,4}(?:[.,]\d{2})?\s*(?:reais)?\s*$/i, "")
        .replace(/[:\-–—=]+\s*$/, "")
        .trim();
      const price_cents = priceText
        ? Math.round(Number(priceText.replace(/R\$\s*/, "").replace(/\./g, "").replace(",", ".")) * 100)
        : null;
      return { name: name || line, priceText, price_cents: Number.isFinite(price_cents as number) ? price_cents : null, line };
    })
    .filter((s) => s.name);
}

const SERVICE_STOP = new Set(
  "quanto custa fica sai cobra valor preco precos qual quais voces voce vc faz fazem tem ai o a os as de do da dos das pra para por um uma e ou que se me passa manda diz fala tabela desconto promocao orcamento servico servicos".split(" "),
);

function serviceTokens(value: string): string[] {
  return normalizeText(value).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
    .filter((w) => w.length >= 3 && !SERVICE_STOP.has(w));
}

function findServicePrice(
  question: string,
  services: ServicePrice[],
): ServicePrice | null {
  const qTokens = new Set(serviceTokens(question));
  if (!qTokens.size) return null;
  let best: ServicePrice | null = null;
  let bestScore = 0;
  for (const service of services) {
    const tokens = serviceTokens(service.name);
    if (!tokens.length) continue;
    const score = tokens.filter((tok) =>
      qTokens.has(tok) || [...qTokens].some((q) => q.startsWith(tok) || tok.startsWith(q))
    ).length;
    // Exige bater a maior parte do nome do serviço ("corte" em
    // "corte + barba" sozinho não decide entre os dois).
    if (score > bestScore && score >= Math.ceil(tokens.length / 2)) {
      best = service;
      bestScore = score;
    }
  }
  return best;
}

type ReplyTopic =
  | "horario" | "endereco" | "preco" | "pagamento" | "servico" | null;

function replyTopic(text: string, intent?: string | null): ReplyTopic {
  const t = normalizeText(text);
  if (/\b(abre|abrem|fecha|fecham|funciona|funcionam|atende|atendem|trabalha|trabalham)\b|\bhorario de funcionamento\b|\bque horas\b|\b(ta|esta|vai estar|fica)\s+aberto\b|\baberto\b/.test(t)) return "horario";
  if (/\bonde (fica|e)\b|\bfica onde\b|\bendereco\b|\blocalizacao\b|\bcomo chego\b/.test(t)) return "endereco";
  if (/\baceita(m)?\b.*\b(pix|cartao|dinheiro|debito|credito)\b|\bforma(s)? de pagamento\b|\bparcela(m|mento)?\b/.test(t)) return "pagamento";
  if (intent === "preco" || PRECO_FORTE.test(t)) return "preco";
  if (/\b(voces|voce|vc)\s+(faz|fazem|tem|trabalha|trabalham|atende|atendem)\b/.test(t)) return "servico";
  return null;
}

function segmentCta(segment?: string | null, variation = 0): string {
  const seg = normalizeText(segment || "");
  const v = replyVariationIndex(variation);
  if (/pet|veterin/.test(seg)) return [
    "Quer que eu reserve um horário pro seu pet?",
    "Quer que eu já deixe um horário reservado pro seu pet?",
    "Posso reservar um horário pro seu pet essa semana?",
    "Quer que eu veja um horário bom pro seu pet?",
    "Me diz o melhor dia que eu reservo pro seu pet, pode ser?",
  ][v];
  if (/oficina|mecanico|lava/.test(seg)) return [
    "Quer que eu agende uma avaliação pra você?",
    "Quer que eu já deixe uma avaliação agendada pra você?",
    "Posso agendar uma avaliação pra você essa semana?",
    "Quer que eu veja um horário de avaliação pra você?",
    "Me diz o melhor dia que eu agendo a avaliação, pode ser?",
  ][v];
  if (/loja|vendedor|varejo/.test(seg)) return [
    "Quer que eu separe pra você?",
    "Quer que eu já deixe separado pra você?",
    "Posso separar pra você essa semana?",
    "Quer que eu te mostre as opções e separe a melhor?",
    "Me diz o que você procura que eu separo pra você, pode ser?",
  ][v];
  if (/restaurante|lanchonete|pizzaria/.test(seg)) return [
    "Quer fazer seu pedido ou reservar uma mesa?",
    "Quer que eu já anote seu pedido ou reserve uma mesa?",
    "Posso reservar uma mesa pra você essa semana?",
    "Quer que eu te passe o cardápio pra fazer o pedido?",
    "Me diz o que vai querer que eu já deixo encaminhado, pode ser?",
  ][v];
  return [
    "Quer que eu reserve um horário pra você?",
    "Quer que eu já deixe um horário reservado pra você?",
    "Posso reservar um horário pra você essa semana?",
    "Quer que eu veja um horário bom pra você?",
    "Me diz o melhor dia que eu reservo pra você, pode ser?",
  ][v];
}

function confirmFirst(what: string, variation = 0): string {
  const v = replyVariationIndex(variation);
  return [
    `⚠️ Confirma antes de enviar: ainda não tenho ${what} cadastrado aqui no Retenly (⚙️ → Meu negócio). Me passa que eu já respondo certinho pro cliente — sem inventar.`,
    `⚠️ Antes de enviar, confirma pra mim: ${what} ainda não está cadastrado no Retenly (⚙️ → Meu negócio). Cadastra lá que a resposta sai certinha, sem chute.`,
    `⚠️ Não envia ainda: falta cadastrar ${what} no Retenly (⚙️ → Meu negócio). Com o dado salvo, eu monto a resposta na hora — sem inventar nada.`,
    `⚠️ Segura o envio um pouquinho: ${what} não está no cadastro do Retenly (⚙️ → Meu negócio). Me passa o dado que eu já deixo a resposta pronta.`,
    `⚠️ Confirma comigo antes: ainda não tenho ${what} aqui (⚙️ → Meu negócio). Assim que cadastrar, a resposta pro cliente sai com o dado certo.`,
  ][v];
}


// --- Catálogo do comerciante + horário estruturado (Bio 16/12/2026) --------
// "não temos a opção de colocar horário de funcionamento nem catálogos e
// preços com fotos... o comerciante mandando a mensagem do serviço com a
// foto e os valores juntos, horário para a IA saber quando trabalha e
// quando folga". Catálogo/horário estruturado são a fonte; business_hours/
// services_prices (texto) continuam como legado/fallback.

interface CatalogItem {
  id: string;
  name: string;
  price_cents: number | null;
  priceText: string | null;
  description: string;
  photo: string; // data URL redimensionada no painel ('' = sem foto)
}

function formatPriceCents(cents?: number | null): string | null {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return null;
  return "R$ " + (Number(cents) / 100).toFixed(2).replace(".", ",");
}

function parseCatalog(raw: unknown): CatalogItem[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item: any, i: number) => {
      const name = String(item?.name || "").trim();
      if (!name) return null;
      const cents = item?.price_cents === null || item?.price_cents === undefined
        ? null : Math.round(Number(item.price_cents));
      return {
        id: String(item?.id || `item-${i}`),
        name,
        price_cents: Number.isFinite(cents as number) ? cents : null,
        priceText: formatPriceCents(cents),
        description: String(item?.description || "").trim(),
        photo: String(item?.photo || ""),
      } as CatalogItem;
    })
    .filter(Boolean) as CatalogItem[];
}

// Serviços para responder preço: catálogo primeiro; linhas legadas que não
// estejam no catálogo entram depois (nada do cadastro antigo se perde).
function merchantServices(merchant: MerchantReplyContext): (ServicePrice & { description?: string; photo?: string })[] {
  const catalog = parseCatalog(merchant.catalog).map((item) => ({
    name: item.name, priceText: item.priceText, price_cents: item.price_cents, line: item.name,
    description: item.description, photo: item.photo,
  }));
  const seen = new Set(catalog.map((c) => normalizeText(c.name)));
  const legacy = parseServicePrices(merchant.services_prices)
    .filter((s) => !seen.has(normalizeText(s.name)));
  return [...catalog, ...legacy];
}

// --- Sinal Pix: valor fixo (R$) ou porcentagem do serviço -----------------
// Os dois formatos ficam salvos; vale o selecionado em Meu negócio.
// Porcentagem sem preço conhecido cita só o % — nunca inventa o valor.
function pixDepositPercent(merchant: MerchantReplyContext): number | null {
  const raw = merchant.pix_deposit_percent;
  const value = typeof raw === "string" ? Number(raw.replace(",", ".")) : Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
  return value;
}

function pixDepositAmountCents(
  merchant: MerchantReplyContext,
  servicePriceCents?: number | null,
): number | null {
  if (merchant.pix_deposit_type === "percent") {
    const percent = pixDepositPercent(merchant);
    const price = Number(servicePriceCents);
    if (!percent || !Number.isFinite(price) || price <= 0) return null;
    return Math.round(price * percent / 100);
  }
  const fixed = Math.round(Number(merchant.pix_amount_cents));
  return Number.isFinite(fixed) && fixed > 0 ? fixed : null;
}

function percentLabel(percent: number): string {
  return `${String(percent).replace(".", ",")}%`;
}

// Frase pronta para a resposta sugerida ('' quando o sinal está desligado,
// sem chave, ou sem valor válido no formato escolhido).
function pixDepositText(
  merchant: MerchantReplyContext,
  servicePriceCents?: number | null,
  variation = 0,
): string {
  // Redação do Bio (16/12/2026): a porcentagem vem primeiro, com a conta
  // entre parênteses, para confirmar/garantir o horário — ex.: "sinal Pix
  // de 50% do valor do serviço (50% de R$ 30,00 = R$ 15,00)".
  const lead = [
    "Para confirmar seu horário, peço um sinal Pix de",
    "Pra garantir seu horário, o sinal Pix é de",
    "Para deixar seu horário confirmado, peço um sinal Pix de",
    "O sinal Pix para garantir seu horário é de",
    "Pra confirmar a reserva, o sinal Pix fica em",
  ][replyVariationIndex(variation)];
  if (!merchant.pix_enabled || !String(merchant.pix_key || "").trim()) return "";
  const key = String(merchant.pix_key).trim();
  if (merchant.pix_deposit_type === "percent") {
    const percent = pixDepositPercent(merchant);
    if (!percent) return "";
    const amount = pixDepositAmountCents(merchant, servicePriceCents);
    if (amount !== null) {
      return ` ${lead} ${percentLabel(percent)} do valor do serviço (${percentLabel(percent)} de ${formatPriceCents(Number(servicePriceCents))} = ${formatPriceCents(amount)}) na chave ${key}.`;
    }
    return ` ${lead} ${percentLabel(percent)} do valor do serviço na chave ${key}.`;
  }
  const amount = pixDepositAmountCents(merchant, servicePriceCents);
  if (amount === null) return "";
  return ` ${lead} ${formatPriceCents(amount)} na chave ${key}.`;
}

interface OpeningDay { day: number; open: string; close: string; closed: boolean }
const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function parseOpeningHours(raw: unknown): OpeningDay[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  const byDay = new Map<number, OpeningDay>();
  for (const entry of list as any[]) {
    const day = Number(entry?.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    const validTime = (v: unknown) => /^\d{1,2}:\d{2}$/.test(String(v || "")) ? String(v) : "";
    byDay.set(day, {
      day,
      open: validTime(entry?.open),
      close: validTime(entry?.close),
      closed: Boolean(entry?.closed),
    });
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

function hourLabel(time: string): string {
  const [h, m] = time.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

// "seg a sáb, 9h às 19h · domingo fechado" a partir do estruturado.
function formatOpeningHours(raw: unknown): string {
  const days = parseOpeningHours(raw);
  if (!days.length) return "";
  // Ordem de exibição seg..dom.
  const order = [1, 2, 3, 4, 5, 6, 0];
  const sorted = order.map((d) => days.find((x) => x.day === d)).filter(Boolean) as OpeningDay[];
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const first = sorted[i];
    let j = i;
    while (
      j + 1 < sorted.length &&
      order.indexOf(sorted[j + 1].day) === order.indexOf(sorted[j].day) + 1 &&
      sorted[j + 1].closed === first.closed &&
      sorted[j + 1].open === first.open &&
      sorted[j + 1].close === first.close
    ) j++;
    const range = j > i
      ? `${WEEKDAY_SHORT[first.day]} a ${WEEKDAY_SHORT[sorted[j].day]}`
      : (first.closed ? WEEKDAY_NAMES[first.day] : WEEKDAY_SHORT[first.day]);
    parts.push(first.closed || !first.open
      ? `${range} fechado`
      : `${range}, ${hourLabel(first.open)} às ${hourLabel(first.close)}`);
    i = j + 1;
  }
  return parts.join(" · ");
}

// Dia perguntado: hoje/amanhã/dia da semana citado. Null = pergunta geral.
function askedWeekday(text: string, now: Date): { day: number; label: string } | null {
  const t = normalizeText(text);
  if (/\bamanha\b/.test(t)) {
    const d = new Date(now); d.setDate(d.getDate() + 1);
    return { day: d.getDay(), label: "amanhã" };
  }
  if (/\bhoje\b/.test(t)) return { day: now.getDay(), label: "hoje" };
  const names: [RegExp, number][] = [
    [/\bdomingo\b/, 0], [/\bsegunda\b/, 1], [/\bterca\b/, 2], [/\bquarta\b/, 3],
    [/\bquinta\b/, 4], [/\bsexta\b/, 5], [/\bsabado\b/, 6],
  ];
  for (const [re, day] of names) {
    if (re.test(t)) return { day, label: WEEKDAY_NAMES[day] };
  }
  return null;
}

// Determinística: tema forte com dado cadastrado responde na hora, sem IA.
// variation 0..4 = 5 redações da MESMA resposta (pergunta + segmento +
// catálogo/horário/sinal cadastrados); dado que não está cadastrado nunca
// entra em nenhuma variação — pede confirmação em todas.
function suggestedReplyFor(input: SuggestedReplyInput): string {
  const merchant = input.merchant || {};
  const contact = input.contact || {};
  const intent = String(input.intent || classifyReply(input.text));
  const topic = replyTopic(input.text, intent);
  const v = replyVariationIndex(input.variation);
  const oi = greet(contact, v);
  const cta = segmentCta(merchant.segment, v);
  const link = merchant.booking_url ? ` Você também pode agendar pelo 👇 ${merchant.booking_url}` : "";
  const services = merchantServices(merchant);
  const pick = (options: string[]) => options[v];

  if (topic === "horario") {
    const structured = parseOpeningHours(merchant.opening_hours);
    const hoursText = formatOpeningHours(merchant.opening_hours) ||
      String(merchant.business_hours || "").trim();
    if (!hoursText) return confirmFirst("o horário de funcionamento", v);
    // Com horário estruturado, "abre amanhã?" responde o dia certo —
    // inclusive folga — em vez de despejar a tabela inteira.
    const now = input.now ? new Date(input.now) : new Date();
    const asked = structured.length ? askedWeekday(input.text, now) : null;
    if (asked) {
      const entry = structured.find((d) => d.day === asked.day);
      const when = asked.label === "hoje" || asked.label === "amanhã"
        ? `${asked.label} (${WEEKDAY_NAMES[asked.day]})` : asked.label;
      const cap = when.charAt(0).toUpperCase() + when.slice(1);
      if (entry && !entry.closed && entry.open) {
        const range = `das ${hourLabel(entry.open)} às ${hourLabel(entry.close)}`;
        return pick([
          `${oi} ${cap} a gente abre sim: ${range}. ${cta}${link}`,
          `${oi} ${cap} estamos abertos, ${range}. ${cta}${link}`,
          `${oi} Pode vir ${when}: a gente funciona ${range}. ${cta}${link}`,
          `${oi} ${cap} tem atendimento sim, ${range}. ${cta}${link}`,
          `${oi} ${cap} a gente abre ${range}. ${cta}${link}`,
        ]);
      }
      if (entry?.closed) {
        return pick([
          `${oi} ${cap} é nossa folga, a gente não abre. Nosso horário é: ${hoursText}. ${cta}${link}`,
          `${oi} ${cap} a gente não abre — é dia de folga. Funcionamos assim: ${hoursText}. ${cta}${link}`,
          `${oi} ${cap} estamos fechados (folga). Nosso horário: ${hoursText}. ${cta}${link}`,
          `${oi} ${cap} não tem atendimento, é nossa folga. A gente funciona: ${hoursText}. ${cta}${link}`,
          `${oi} ${cap} a gente descansa — é folga, não abre. Nosso horário é: ${hoursText}. ${cta}${link}`,
        ]);
      }
    }
    return pick([
      `${oi} Nosso horário de funcionamento é: ${hoursText}. ${cta}${link}`,
      `${oi} A gente funciona assim: ${hoursText}. ${cta}${link}`,
      `${oi} Nosso horário é esse aqui: ${hoursText}. ${cta}${link}`,
      `${oi} Funcionamos ${hoursText}. ${cta}${link}`,
      `${oi} Te passo nosso horário: ${hoursText}. ${cta}${link}`,
    ]);
  }
  if (topic === "endereco") {
    const address = String(merchant.address || "").trim();
    if (!address) return confirmFirst("o endereço", v);
    return pick([
      `${oi} A gente fica em: ${address}. ${cta}${link}`,
      `${oi} Estamos em: ${address}. ${cta}${link}`,
      `${oi} Nosso endereço é: ${address}. ${cta}${link}`,
      `${oi} Pode vir pra cá: ${address}. ${cta}${link}`,
      `${oi} A gente atende em: ${address}. ${cta}${link}`,
    ]);
  }
  if (topic === "pagamento") {
    const t = normalizeText(input.text);
    if (/\bpix\b/.test(t) && merchant.pix_enabled && merchant.pix_key) {
      const found = findServicePrice(input.text, services);
      const sinal = pixDepositText(merchant, found?.price_cents, v);
      return pick([
        `${oi} Aceitamos Pix sim, na chave ${merchant.pix_key}.${sinal} ${cta}${link}`,
        `${oi} Pix aceitamos sim! A chave é ${merchant.pix_key}.${sinal} ${cta}${link}`,
        `${oi} Pode pagar no Pix, chave ${merchant.pix_key}.${sinal} ${cta}${link}`,
        `${oi} Aceitamos Pix: ${merchant.pix_key}.${sinal} ${cta}${link}`,
        `${oi} No Pix fica fácil: chave ${merchant.pix_key}.${sinal} ${cta}${link}`,
      ]);
    }
    return confirmFirst("as formas de pagamento aceitas", v);
  }
  if (topic === "preco" || topic === "servico") {
    const found = findServicePrice(input.text, services) as
      (ServicePrice & { description?: string; photo?: string }) | null;
    const desc = found?.description ? ` ${found.description}` : "";
    const pediuFoto = /\b(foto|fotinha|imagem|imagens)\b/.test(normalizeText(input.text));
    const foto = found?.photo && pediuFoto ? pick([
      " Te mando a foto dele aqui pra você ver 👇",
      " Já te mando a foto dele aqui 👇",
      " Te envio a foto pra você conferir 👇",
      " Olha a foto dele aqui embaixo 👇",
      " Te mando a foto dele pra você ver como fica 👇",
    ]) : "";
    const sinal = pixDepositText(merchant, found?.price_cents, v);
    if (found && topic === "servico") {
      const price = found.priceText ? ` — é ${found.priceText}` : "";
      return pick([
        `${oi} Fazemos ${found.name} sim${price}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} Fazemos sim: ${found.name}${price}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} Temos ${found.name} sim${price}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} ${found.name} a gente faz sim${price}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} Pode deixar: ${found.name} fazemos sim${price}.${desc}${foto}${sinal} ${cta}${link}`,
      ]);
    }
    if (found?.priceText) {
      return pick([
        `${oi} ${found.name} é ${found.priceText}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} O ${found.name} sai por ${found.priceText}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} Te passo o valor: ${found.name}, ${found.priceText}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} ${found.name} fica ${found.priceText}.${desc}${foto}${sinal} ${cta}${link}`,
        `${oi} Pra você: ${found.name} por ${found.priceText}.${desc}${foto}${sinal} ${cta}${link}`,
      ]);
    }
    if (services.length && topic === "preco") {
      const list = services.map((s) => s.priceText ? `${s.name}: ${s.priceText}` : s.name).join("; ");
      const sinalGeral = pixDepositText(merchant, null, v);
      return pick([
        `${oi} Te passo os valores certinhos: ${list}.${sinalGeral} ${cta}${link}`,
        `${oi} Nossos valores são esses: ${list}.${sinalGeral} ${cta}${link}`,
        `${oi} Olha a tabela: ${list}.${sinalGeral} ${cta}${link}`,
        `${oi} Te mando os preços: ${list}.${sinalGeral} ${cta}${link}`,
        `${oi} Valores atualizados pra você: ${list}.${sinalGeral} ${cta}${link}`,
      ]);
    }
    return confirmFirst(topic === "preco" ? "os serviços e preços" : "a lista de serviços", v);
  }

  const name = safeFirstName(contact.name);
  const voc = name ? `, ${name}` : "";
  const lastService = String(contact.last_service || "").trim();
  const lastPhrase = lastService ? pick([
    ` Da última vez foi ${lastService.toLowerCase()}, quer o mesmo?`,
    ` Da última vez você fez ${lastService.toLowerCase()} — quer repetir?`,
    ` Seu último foi ${lastService.toLowerCase()}; quer o mesmo de novo?`,
    ` Da vez passada foi ${lastService.toLowerCase()}, vai nele outra vez?`,
    ` Você fez ${lastService.toLowerCase()} da última vez — quer o mesmo?`,
  ]) : "";
  switch (intent) {
    case "quer_agendar": {
      const found = findServicePrice(input.text, services) ||
        (lastService ? findServicePrice(lastService, services) : null);
      const sinal = pixDepositText(merchant, found?.price_cents, v);
      const boa = name ? `Boa${voc}!` : "Boa!";
      return pick([
        `${boa} ${cta} Me diz o melhor dia e horário.${lastPhrase}${sinal}${link}`,
        `${oi} Consigo te encaixar sim. ${cta}${lastPhrase}${sinal}${link}`,
        `${boa} Vamos agendar então. ${cta}${lastPhrase}${sinal}${link}`,
        `${oi} Vamos combinar sim — me diz o dia que eu confirmo a vaga pra você. ${cta}${lastPhrase}${sinal}${link}`,
        `${boa} Já deixo encaminhado pra você. ${cta}${lastPhrase}${sinal}${link}`,
      ]);
    }
    case "saudacao":
      return pick([
        `${oi} Tudo bem? ${cta}${link}`,
        `${oi} Como posso te ajudar hoje? ${cta}${link}`,
        `${oi} Que bom te ver por aqui! ${cta}${link}`,
        `${oi} Tudo certo por aí? ${cta}${link}`,
        `${oi} Que bom falar com você! ${cta}${link}`,
      ]);
    case "nao_agora":
      return pick([
        `Sem problema${voc}. Quando ficar melhor pra você, me chama aqui que eu reservo.`,
        `Tranquilo${voc}, sem pressa. Quando quiser, me chama aqui.`,
        `Beleza${voc}, fica pra quando der pra você. Estou por aqui.`,
        `Sem problema nenhum${voc}. Me chama quando ficar bom pra você.`,
        `Entendido${voc}. Quando quiser retomar, é só chamar aqui.`,
      ]);
    case "agradecimento":
      return pick([
        `Eu que agradeço o retorno${voc}. Precisando de qualquer coisa, estou por aqui.`,
        `Imagina${voc}, obrigado você pelo retorno. Precisando, chama aqui.`,
        `Valeu pelo retorno${voc}! Qualquer coisa, estou por aqui.`,
        `Eu que agradeço${voc}. Quando precisar, me chama aqui.`,
        `Obrigado por responder${voc}. Estou por aqui pro que precisar.`,
      ]);
    case "motivo":
      return pick([
        `Entendi${voc}. Obrigado por me contar. Sem problema nenhum; precisando, estou por aqui.`,
        `Entendi sim${voc}, obrigado por avisar. Sem problema — quando der, me chama.`,
        `Compreendo${voc}. Valeu por me contar; precisando, estou por aqui.`,
        `Sem problema${voc}, entendi. Obrigado pelo retorno.`,
        `Tá certo${voc}, obrigado por explicar. Quando quiser, estou por aqui.`,
      ]);
    case "sair":
      return pick([
        `Entendido${voc}. Não vou mais te mandar mensagens por aqui. Obrigado pelo retorno.`,
        `Entendido${voc}, paro por aqui. Obrigado pelo retorno.`,
        `Tá certo${voc}. Não te mando mais mensagens. Obrigado por avisar.`,
        `Compreendido${voc}. Encerro as mensagens por aqui. Obrigado.`,
        `Beleza${voc}, não chamo mais. Obrigado pelo retorno.`,
      ]);
    default:
      return pick([
        `${oi} Recebi sua mensagem e já te confirmo certinho por aqui.${link}`,
        `${oi} Recebi aqui e já te respondo certinho.${link}`,
        `${oi} Vi sua mensagem — já te confirmo por aqui.${link}`,
        `${oi} Recebido! Já te retorno com a confirmação certinha.${link}`,
        `${oi} Sua mensagem chegou aqui; já te confirmo tudinho.${link}`,
      ]);
  }
}

// As 5 redações prontas da janela Responder agora: mesma pergunta, mesmo
// segmento e mesmos dados cadastrados — só muda o diálogo.
function suggestedReplyVariations(input: SuggestedReplyInput): string[] {
  return [0, 1, 2, 3, 4].map((variation) => suggestedReplyFor({ ...input, variation }));
}

interface SuggestedReplyResult {
  text: string;
  source: "rules" | "ai";
}

// IA elabora só o ambíguo, com contexto do comerciante e histórico.
// Saída com preço/horário/telefone fora do contexto é descartada.
async function generateSuggestedReply(
  input: SuggestedReplyInput,
  options: ClassifyAIOptions = {},
): Promise<SuggestedReplyResult> {
  const deterministic = suggestedReplyFor(input);
  const intent = String(input.intent || classifyReply(input.text));
  // Tema forte, SAIR e intenções fechadas: regra decide, IA não inventa.
  if (
    replyTopic(input.text, intent) ||
    ["sair", "nao_agora", "agradecimento", "motivo", "saudacao"].includes(intent)
  ) return { text: deterministic, source: "rules" };

  const apiKey = options.apiKey !== undefined ? options.apiKey : envValue("OPENAI_API_KEY");
  if (!apiKey) return { text: deterministic, source: "rules" };

  const merchant = input.merchant || {};
  const context = [
    merchant.business_name ? `Negócio: ${merchant.business_name}` : "",
    merchant.segment ? `Segmento: ${merchant.segment}` : "",
    formatOpeningHours(merchant.opening_hours) || merchant.business_hours
      ? `Horário de funcionamento cadastrado: ${formatOpeningHours(merchant.opening_hours) || merchant.business_hours} (dia marcado fechado é folga: não abre)`
      : "Horário de funcionamento: NÃO cadastrado",
    merchant.address ? `Endereço cadastrado: ${merchant.address}` : "Endereço: NÃO cadastrado",
    merchantServices(merchant).length
      ? `Catálogo de serviços/produtos cadastrados:\n${merchantServices(merchant).map((s) => { const dep = pixDepositAmountCents(merchant, s.price_cents); return `- ${s.name}${s.priceText ? `: ${s.priceText}` : ""}${s.description ? ` — ${s.description}` : ""}${s.photo ? " (tem foto no catálogo)" : ""}${dep !== null && merchant.pix_enabled ? ` (sinal Pix calculado: ${formatPriceCents(dep)})` : ""}`; }).join("\n")}`
      : "Catálogo de serviços/produtos: NÃO cadastrado",
    merchant.pix_enabled && merchant.pix_key
      ? `Sinal Pix cadastrado: ${merchant.pix_deposit_type === "percent" && pixDepositPercent(merchant) ? `${percentLabel(pixDepositPercent(merchant) as number)} do valor do serviço` : formatPriceCents(pixDepositAmountCents(merchant)) || "valor não cadastrado"}, chave ${merchant.pix_key}. Ao citar o sinal, escreva a porcentagem primeiro, com a conta entre parênteses, para confirmar/garantir o horário (ex.: "sinal Pix de 50% do valor do serviço (50% de R$ 30,00 = R$ 15,00)"); sem preço conhecido, cite só a porcentagem — nunca invente o valor.`
      : "Sinal Pix: NÃO cadastrado (não peça sinal).",
    merchant.booking_url ? `Link de agendamento: ${merchant.booking_url}` : "",
    input.contact?.last_service ? `Último serviço do cliente: ${input.contact.last_service}` : "",
    ...(input.history || []).slice(0, 3).map((h) => `Mensagem anterior do cliente: ${h}`),
  ].filter(Boolean).join("\n");
  const name = safeFirstName(input.contact?.name);

  const system = [
    "Você escreve a resposta sugerida que um comércio local brasileiro vai enviar no WhatsApp ao cliente. Responda SÓ com o texto da mensagem, curto e humano, em português.",
    "Responda à pergunta REAL do cliente usando apenas as informações cadastradas abaixo.",
    "NUNCA invente horário, preço, endereço, serviço ou disponibilidade. Se a informação não estiver cadastrada, diga que já confirma e retorna — sem chutar.",
    name ? `Chame o cliente de ${name}.` : "Não chame o cliente pelo número de telefone nem invente um nome.",
    "Não prometa vaga/horário específico que não foi confirmado.",
    "Não mencione nem prometa foto se o cliente não pediu foto.",
    "",
    context,
  ].join("\n");

  const model = options.model || envValue("OPENAI_CLASSIFY_MODEL") || "gpt-4o-mini";
  const fetchFn = options.fetchFn || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  try {
    const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 180,
        messages: [
          { role: "system", content: system },
          { role: "user", content: String(input.text || "").slice(0, 500) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { text: deterministic, source: "rules" };
    const json = await res.json();
    const out = String(json?.choices?.[0]?.message?.content || "").trim();
    if (!out || out.length > 600) return { text: deterministic, source: "rules" };
    // Validação anti-invenção: preço, horário ou telefone fora do contexto.
    const contextNorm = normalizeText(context);
    const prices = out.match(/R\$\s*[\d.,]+/g) || [];
    if (prices.some((p) => !contextNorm.includes(normalizeText(p).replace(/\s+/g, " ")))) {
      return { text: deterministic, source: "rules" };
    }
    const times = out.match(/\b\d{1,2}(?::\d{2}|h(?:\d{2})?)\b/g) || [];
    if (times.some((t) => !contextNorm.includes(normalizeText(t)))) {
      return { text: deterministic, source: "rules" };
    }
    if (/\b(foto|fotinha|imagem|imagens)\b/.test(normalizeText(out)) && !/\b(foto|fotinha|imagem|imagens)\b/.test(normalizeText(input.text))) {
      return { text: deterministic, source: "rules" };
    }
    const phoneDigits = digits(input.contact?.phone || "");
    if (phoneDigits.length >= 8 && digits(out).includes(phoneDigits.slice(-8))) {
      return { text: deterministic, source: "rules" };
    }
    return { text: out, source: "ai" };
  } catch {
    return { text: deterministic, source: "rules" };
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
// Contexto completo do comerciante (segmento, horário, endereço,
// serviços/preços) para classificar e sugerir resposta sem inventar.
// select("*") para não quebrar antes da migração 012.
async function merchantContext(merchantId: string) {
  try {
    const { data } = await supabase
      .from("merchants")
      .select("*")
      .eq("id", merchantId)
      .maybeSingle();
    return data || null;
  } catch {
    return null;
  }
}

// Histórico curto do cliente para a resposta sugerida ter contexto.
async function recentHistory(merchantId: string, contactId: string): Promise<string[]> {
  try {
    const { data } = await supabase
      .from("replies")
      .select("raw_text, transcription")
      .eq("merchant_id", merchantId)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(3);
    return (data || []).map((r) => String(r.transcription || r.raw_text || "")).filter(Boolean);
  } catch {
    return [];
  }
}

async function findContact(merchantId: string, fromPhone: string) {
  const { data } = await supabase
    .from("contacts")
    .select("*")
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
    name: ev.contactName || "Cliente",
    phone: normalizePhoneBR(ev.from),
    consent_status: "pendente",
  }).select("*").maybeSingle();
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

  const merchant = await merchantContext(merchantId);
  const audioPending = ev.type === "audio" && !ev.transcription;
  const intent = audioPending
    ? "pendente_transcricao"
    : (await classifyWithAI(ev.classifyText, merchant?.segment, { optoutKeyword: merchant?.optout_keyword })).intent;
  // Resposta sugerida responde à pergunta real com o cadastro do
  // comerciante; áudio sem transcrição nunca ganha sugestão.
  const suggestedReply = audioPending ? null : (await generateSuggestedReply({
    text: ev.transcription || ev.classifyText || ev.rawText,
    intent,
    merchant,
    contact,
    history: await recentHistory(merchantId, contact.id),
  })).text;
  const { data: lastSend } = await supabase
    .from("sends")
    .select("id")
    .eq("merchant_id", merchantId)
    .eq("contact_id", contact.id)
    .in("status", ["enviado", "pendente"])
    .order("created_at", { ascending: false })
    .limit(1);

  const replyRow = {
    merchant_id: merchantId,
    contact_id: contact.id,
    send_id: lastSend?.[0]?.id || null,
    raw_text: ev.rawText,
    intent,
    status: "novo",
    whatsapp_message_id: ev.messageId,
    message_type: ev.type,
    transcription: ev.transcription,
    transcription_status: ev.transcriptionStatus,
    suggested_reply: suggestedReply,
    source: "whatsapp",
  };
  let { data: insertedReply, error: replyError } = await supabase
    .from("replies").insert(replyRow).select("id").maybeSingle();
  // Banco sem a migração 011 recusa intent novo (23514): regrava como
  // "outro" para nunca perder a resposta; o painel reclassifica na tela.
  if (replyError?.code === "23514") {
    ({ data: insertedReply, error: replyError } = await supabase
      .from("replies").insert({ ...replyRow, intent: "outro" }).select("id").maybeSingle());
  }
  if (replyError) console.error("kapso-webhook insert replies", replyError.message);

  // Cliente quente apita mesmo com o app fechado (push). Falha de push
  // nunca derruba o webhook: a resposta já está gravada.
  if (intent === "quer_agendar") {
    try {
      await sendPushToMerchant(
        supabase,
        merchantId,
        hotReplyPush(safeFirstName(contact.name) || "Cliente", insertedReply?.id || null),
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
