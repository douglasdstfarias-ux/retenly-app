// Retenly — webhook da WhatsApp Cloud API (prova de conceito)
//
// Recebe da Meta: status de entrega/leitura e respostas de texto, áudio,
// figurinha, imagem/GIF, vídeo e reação (emoji).
// Grava em sends/replies, classifica a intenção e respeita o SAIR (opt-out).
//
// Secrets necessários (supabase secrets set):
//   WHATSAPP_VERIFY_TOKEN   token que você inventa e cola na tela da Meta
//   WHATSAPP_ACCESS_TOKEN   token do app na Meta for Developers
//   WHATSAPP_APP_SECRET     (opcional, recomendado) valida a assinatura
//   OPENAI_API_KEY          (opcional) transcrição de áudio e classificação
//                           de intenção por IA; sem ela, regras
//   RETENLY_POC_MERCHANT_ID (opcional) comerciante dono do número de teste,
//                           enquanto whatsapp_numbers não estiver preenchida
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem nas Edge Functions.

import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyWithAI, generateSuggestedReply, phoneVariants, safeFirstName } from "../_shared/classify.ts";
import { hotReplyPush, sendPushToMerchant } from "../_shared/push.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const GRAPH_VERSION = Deno.env.get("WHATSAPP_API_VERSION") || "v22.0";

async function validSignature(req: Request, rawBody: string): Promise<boolean> {
  const secret = Deno.env.get("WHATSAPP_APP_SECRET");
  if (!secret) return true; // sem secret configurado, não bloqueia a POC
  const header = req.headers.get("x-hub-signature-256") || "";
  const expected = header.replace(/^sha256=/, "");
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
  return hex === expected;
}

async function merchantForNumber(phoneNumberId: string): Promise<string | null> {
  const { data } = await supabase
    .from("whatsapp_numbers")
    .select("merchant_id")
    .eq("phone_number_id", phoneNumberId)
    .eq("active", true)
    .maybeSingle();
  return data?.merchant_id || Deno.env.get("RETENLY_POC_MERCHANT_ID") || null;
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
  const variants = phoneVariants(fromPhone);
  const { data } = await supabase
    .from("contacts")
    .select("*")
    .eq("merchant_id", merchantId)
    .in("phone", variants)
    .limit(1);
  return data?.[0] || null;
}

async function transcribeAudio(mediaId: string): Promise<string | null> {
  const waToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  if (!waToken || !openaiKey) return null;

  const metaRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${mediaId}`, {
    headers: { Authorization: `Bearer ${waToken}` },
  });
  if (!metaRes.ok) return null;
  const meta = await metaRes.json();

  const audioRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${waToken}` },
  });
  if (!audioRes.ok) return null;
  const audio = await audioRes.blob();

  const form = new FormData();
  form.append("file", audio, "audio.ogg");
  form.append("model", Deno.env.get("OPENAI_TRANSCRIBE_MODEL") || "gpt-transcribe");
  form.append("language", "pt");

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}` },
    body: form,
  });
  if (!res.ok) return null;
  const json = await res.json();
  return typeof json.text === "string" ? json.text.trim() : null;
}

async function handleStatus(status: Record<string, unknown>) {
  const messageId = String(status.id || "");
  const state = String(status.status || ""); // sent | delivered | read | failed
  if (!messageId || !state) return;

  await supabase.from("whatsapp_events").insert({
    whatsapp_message_id: messageId,
    event_type: `status:${state}`,
    payload: status,
  });

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { whatsapp_status: state };
  if (state === "delivered") patch.delivered_at = now;
  if (state === "read") patch.read_at = now;
  if (state === "failed") {
    patch.failed_at = now;
    patch.status = "falhou";
    const errors = status.errors as Array<Record<string, unknown>> | undefined;
    patch.error_code = errors?.[0]?.code ? String(errors[0].code) : null;
    patch.error_message = errors?.[0]?.title ? String(errors[0].title) : null;
  }
  await supabase.from("sends").update(patch).eq("whatsapp_message_id", messageId);
}

async function handleMessage(
  phoneNumberId: string,
  message: Record<string, unknown>,
) {
  const messageId = String(message.id || "");
  const from = String(message.from || "");
  const type = String(message.type || "text");
  if (!messageId || !from) return;

  const { error: eventError } = await supabase.from("whatsapp_events").insert({
    whatsapp_message_id: messageId,
    event_type: `message:${type}`,
    payload: message,
  });
  // Webhook duplicado da Meta: já processamos esta mensagem.
  if (eventError) return;

  const merchantId = await merchantForNumber(phoneNumberId);
  if (!merchantId) return;
  const contact = await findContact(merchantId, from);
  if (!contact) return; // POC: só registra resposta de contato já cadastrado

  let rawText = "";
  let transcription: string | null = null;
  // Texto usado na classificação; mídia sem legenda não inventa intenção.
  let classifyText: string | null = null;
  if (type === "text") {
    rawText = String((message.text as Record<string, unknown>)?.body || "");
  } else if (type === "audio") {
    const mediaId = String((message.audio as Record<string, unknown>)?.id || "");
    transcription = mediaId ? await transcribeAudio(mediaId) : null;
    rawText = transcription || "[áudio recebido — transcrição indisponível]";
  } else if (type === "button") {
    rawText = String((message.button as Record<string, unknown>)?.text || "");
  } else if (type === "interactive") {
    const interactive = message.interactive as Record<string, Record<string, unknown>>;
    rawText = String(
      interactive?.button_reply?.title || interactive?.list_reply?.title || "",
    );
  } else if (type === "sticker") {
    const sticker = message.sticker as Record<string, unknown> | undefined;
    rawText = sticker?.animated ? "[figurinha animada]" : "[figurinha]";
    classifyText = ""; // engajamento registrado, intenção desconhecida
  } else if (type === "image" || type === "video") {
    const media = message[type] as Record<string, unknown> | undefined;
    const caption = String(media?.caption || "").trim();
    const isGif = String(media?.mime_type || "").toLowerCase() === "image/gif" ||
      media?.gif === true;
    const label = isGif ? "[GIF]" : type === "image" ? "[imagem]" : "[vídeo]";
    rawText = caption ? `${label} ${caption}` : label;
    classifyText = caption; // legenda classifica como texto; sem legenda, outra
  } else if (type === "reaction") {
    const emoji = String(
      (message.reaction as Record<string, unknown>)?.emoji || "",
    ).trim();
    rawText = emoji ? `[reação ${emoji}]` : "[reação removida]";
    classifyText = emoji; // reação usa a classificação de emoji
  } else {
    rawText = `[mensagem do tipo ${type} recebida]`;
    classifyText = "";
  }

  const merchant = await merchantContext(merchantId);
  const audioPending = type === "audio" && !transcription;
  const intent = audioPending
    ? "pendente_transcricao"
    : (await classifyWithAI(
        classifyText ?? transcription ?? rawText,
        merchant?.segment,
        { optoutKeyword: merchant?.optout_keyword },
      )).intent;
  const suggestedReply = audioPending ? null : (await generateSuggestedReply({
    text: transcription || classifyText || rawText,
    intent,
    merchant,
    contact,
    history: await recentHistory(merchantId, contact.id),
  })).text;

  // Liga a resposta ao envio mais recente deste contato, se houver.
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
    raw_text: rawText,
    intent,
    status: "novo",
    whatsapp_message_id: messageId,
    message_type: type,
    transcription,
    transcription_status: type === "audio" ? (transcription ? "concluida" : "pendente") : null,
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
  if (replyError) console.error("whatsapp-webhook insert replies", replyError.message);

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
  const url = new URL(req.url);

  // Verificação do webhook na tela da Meta.
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (mode === "subscribe" && token === Deno.env.get("WHATSAPP_VERIFY_TOKEN")) {
      return new Response(challenge, { status: 200 });
    }
    return new Response("forbidden", { status: 403 });
  }

  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const rawBody = await req.text();
  if (!(await validSignature(req, rawBody))) {
    return new Response("invalid signature", { status: 403 });
  }

  try {
    const payload = JSON.parse(rawBody);
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const phoneNumberId = String(value.metadata?.phone_number_id || "");
        for (const status of value.statuses || []) await handleStatus(status);
        for (const message of value.messages || []) {
          await handleMessage(phoneNumberId, message);
        }
      }
    }
  } catch (error) {
    console.error("whatsapp-webhook", error);
  }

  // A Meta espera 200 rápido; erros internos ficam no log, não viram retry infinito.
  return new Response("ok", { status: 200 });
});
