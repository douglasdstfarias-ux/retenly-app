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

export interface KapsoInbound {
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

export interface KapsoStatus {
  kind: "status";
  phoneNumberId: string;
  messageId: string;
  status: string; // sent | delivered | read | failed
  errorCode: string | null;
  errorMessage: string | null;
  payload: unknown;
}

export type KapsoEvent = KapsoInbound | KapsoStatus;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

// Extrai texto/classificação de uma mensagem no formato Meta (messages[]),
// reaproveitando as regras do whatsapp-webhook: mídia sem legenda não
// inventa intenção; reação classifica pelo emoji; legenda classifica.
export function messageText(message: Obj): {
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
export function parseMetaPayload(payload: unknown): KapsoEvent[] {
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
export function parseKapsoPayload(eventName: string, payload: unknown): KapsoEvent[] {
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
export function parseKapsoWebhook(eventName: string, payload: unknown): KapsoEvent[] {
  const root = obj(payload);
  if (Array.isArray(root.entry)) return parseMetaPayload(payload);
  return parseKapsoPayload(eventName, payload);
}
