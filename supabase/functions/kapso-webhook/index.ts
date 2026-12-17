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

import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyWithAI, generateSuggestedReply, normalizePhoneBR, phoneVariants, safeFirstName } from "../_shared/classify.ts";
import { hotReplyPush, sendPushToMerchant } from "../_shared/push.ts";
import { parseKapsoWebhook, type KapsoInbound, type KapsoStatus } from "../_shared/kapso.ts";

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
