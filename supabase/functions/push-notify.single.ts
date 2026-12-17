// Retenly — push-notify: chamada pelo trigger em replies (quer_agendar).
// Payload enviado ao aparelho SEMPRE com title/body/url/tag única por reply,
// para o service worker mostrar barra/banner visível (não só som).
// VERSAO DE ARQUIVO UNICO para colar no editor do painel do Supabase
// (Edge Functions > Deploy). Gerado por scripts/build-single.mjs de
// push-notify/index.ts + _shared/ embutido; comportamento identico.


import { createClient } from "npm:@supabase/supabase-js@2";

import webpush from "npm:web-push@3.6.7";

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

// ===== _shared/fallback.ts (embutido) =====
// Retenly — aviso alternativo quando o push não sai (e-mail / WhatsApp).
//
// NADA é enviado sem secret configurado:
//   E-mail (Zoho SMTP):  ZOHO_SMTP_USER + ZOHO_SMTP_PASS
//                        (host/porta opcionais: ZOHO_SMTP_HOST/ZOHO_SMTP_PORT,
//                         destino: owner_email do negócio ou FALLBACK_EMAIL_TO)
//   WhatsApp (Kapso):    FALLBACK_WHATSAPP_ENABLED=true + KAPSO_API_KEY +
//                        KAPSO_PHONE_NUMBER_ID
//                        (destino: FALLBACK_WHATSAPP_TO ou whatsapp_number
//                         do negócio; janela de 24h/template são da Kapso)
// Sem secret, o aviso fica registrado como queued_fallback em
// push_delivery_logs (migração 009) para recuperação posterior.

interface FallbackNotice {
  merchantId: string;
  replyId?: string | null;
  title: string;
  body: string;
}

function logEvent(event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...data }));
}

// deno-lint-ignore no-explicit-any
async function logPushDelivery(supabase: any, row: {
  merchant_id: string;
  reply_id?: string | null;
  channel: string;
  status: string;
  detail?: string;
  payload?: unknown;
  attempts?: number;
  next_attempt_at?: string | null;
  resolved_at?: string | null;
}): Promise<void> {
  logEvent("push_delivery", { ...row, payload: undefined });
  try {
    const { error } = await supabase.from("push_delivery_logs").insert(row);
    // 23505 = unique parcial (010) reply+merchant+canal: já avisado, ok.
    if (error?.code === "23505") return;
    if (error) logEvent("push_delivery_log_failed", { detail: error.message });
  } catch (err) {
    logEvent("push_delivery_log_failed", { detail: String(err).slice(0, 200) });
  }
}

// Registra o aviso alternativo na fila de recuperação (não envia nada).
// deno-lint-ignore no-explicit-any
async function queueFallback(supabase: any, notice: FallbackNotice, reason: string): Promise<void> {
  await logPushDelivery(supabase, {
    merchant_id: notice.merchantId,
    reply_id: notice.replyId || null,
    channel: "fallback",
    status: "queued_fallback",
    detail: reason,
    payload: { title: notice.title, body: notice.body },
    next_attempt_at: new Date().toISOString(),
  });
}

function b64(text: string): string {
  return btoa(unescape(encodeURIComponent(text)));
}

// SMTP mínimo (Zoho, TLS implícito 465) sem dependência externa.
async function sendZohoEmail(to: string, subject: string, text: string): Promise<void> {
  const user = Deno.env.get("ZOHO_SMTP_USER")!;
  const pass = Deno.env.get("ZOHO_SMTP_PASS")!;
  const host = Deno.env.get("ZOHO_SMTP_HOST") || "smtp.zoho.com";
  const port = Number(Deno.env.get("ZOHO_SMTP_PORT") || "465");
  const conn = await Deno.connectTls({ hostname: host, port });
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const buf = new Uint8Array(4096);
  async function readReply(): Promise<string> {
    let out = "";
    while (true) {
      const n = await conn.read(buf);
      if (!n) break;
      out += dec.decode(buf.subarray(0, n));
      // Última linha "NNN " (espaço) encerra a resposta multilinha.
      if (/^\d{3} /m.test(out.split("\r\n").slice(-2).join("\r\n"))) break;
      if (out.includes("\r\n") && !/^\d{3}-/m.test(out.slice(-6))) break;
    }
    return out;
  }
  async function cmd(line: string, expect: string): Promise<void> {
    await conn.write(enc.encode(line + "\r\n"));
    const reply = await readReply();
    if (!reply.startsWith(expect)) throw new Error(`SMTP ${line.slice(0, 12)}: ${reply.slice(0, 120)}`);
  }
  try {
    const greeting = await readReply();
    if (!greeting.startsWith("220")) throw new Error(`SMTP greeting: ${greeting.slice(0, 120)}`);
    await cmd("EHLO retenly.com.br", "250");
    await cmd("AUTH LOGIN", "334");
    await cmd(b64(user), "334");
    await cmd(b64(pass), "235");
    await cmd(`MAIL FROM:<${user}>`, "250");
    await cmd(`RCPT TO:<${to}>`, "250");
    await cmd("DATA", "354");
    const message = [
      `From: Retenly <${user}>`,
      `To: <${to}>`,
      `Subject: =?UTF-8?B?${b64(subject)}?=`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      text.replace(/^\./gm, ".."),
      ".",
    ].join("\r\n");
    await cmd(message, "250");
    await cmd("QUIT", "221").catch(() => {});
  } finally {
    try { conn.close(); } catch { /* já fechada */ }
  }
}

async function sendKapsoWhatsApp(to: string, text: string): Promise<void> {
  const apiKey = Deno.env.get("KAPSO_API_KEY")!;
  const phoneNumberId = Deno.env.get("KAPSO_PHONE_NUMBER_ID")!;
  const res = await fetch(
    `https://api.kapso.ai/meta/whatsapp/v24.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: to.replace(/\D/g, ""),
        type: "text",
        text: { body: text },
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) throw new Error(`Kapso ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

// Tenta o aviso alternativo agora. Retorna o canal que enviou, ou
// "skipped_no_secret"/"failed". Nunca lança.
// deno-lint-ignore no-explicit-any
// Já avisou este reply neste canal? Controle anti-duplicidade da
// redundância: e-mail primeiro, WhatsApp segundo, nunca os dois iguais.
// deno-lint-ignore no-explicit-any
async function alreadyNotified(supabase: any, notice: FallbackNotice, channel: string): Promise<boolean> {
  if (!notice.replyId) return false;
  try {
    const { data } = await supabase.from("push_delivery_logs").select("id")
      .eq("reply_id", notice.replyId).eq("merchant_id", notice.merchantId)
      .eq("channel", channel).in("status", ["sent", "fallback_sent"]).limit(1);
    return Boolean(data?.length);
  } catch { return false; }
}

async function attemptFallback(supabase: any, notice: FallbackNotice): Promise<string> {
  const { data: merchant } = await supabase
    .from("merchants")
    .select("business_name, owner_email, whatsapp_number")
    .eq("id", notice.merchantId)
    .maybeSingle();
  const text = `${notice.title}\n${notice.body}\nAbra o Retenly para responder: https://retenly.com.br`;

  const emailTo = Deno.env.get("FALLBACK_EMAIL_TO") || merchant?.owner_email || "";
  if (await alreadyNotified(supabase, notice, "email")) return "email";
  if (Deno.env.get("ZOHO_SMTP_USER") && Deno.env.get("ZOHO_SMTP_PASS") && emailTo) {
    try {
      await sendZohoEmail(emailTo, `[Retenly] ${notice.title}`, text);
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "email", status: "fallback_sent", detail: emailTo,
        resolved_at: new Date().toISOString(),
      });
      return "email";
    } catch (err) {
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "email", status: "fallback_failed", detail: String(err).slice(0, 200),
      });
    }
  }

  if (await alreadyNotified(supabase, notice, "whatsapp")) return "whatsapp";
  const waTo = Deno.env.get("FALLBACK_WHATSAPP_TO") || merchant?.whatsapp_number || "";
  if (
    Deno.env.get("FALLBACK_WHATSAPP_ENABLED") === "true" &&
    Deno.env.get("KAPSO_API_KEY") && Deno.env.get("KAPSO_PHONE_NUMBER_ID") && waTo
  ) {
    try {
      await sendKapsoWhatsApp(waTo, text);
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "whatsapp", status: "fallback_sent", detail: "kapso",
        resolved_at: new Date().toISOString(),
      });
      return "whatsapp";
    } catch (err) {
      await logPushDelivery(supabase, {
        merchant_id: notice.merchantId, reply_id: notice.replyId || null,
        channel: "whatsapp", status: "fallback_failed", detail: String(err).slice(0, 200),
      });
      return "failed";
    }
  }

  await logPushDelivery(supabase, {
    merchant_id: notice.merchantId, reply_id: notice.replyId || null,
    channel: "fallback", status: "skipped_no_secret",
    detail: "sem ZOHO_SMTP_* nem FALLBACK_WHATSAPP_ENABLED; aviso fica na fila",
  });
  return "skipped_no_secret";
}

// ===== push-notify/index.ts =====
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const expected = Deno.env.get("PUSH_NOTIFY_SECRET") || Deno.env.get("WHATSAPP_SEND_SECRET") || "";
  if (!expected || req.headers.get("x-retenly-secret") !== expected) {
    return new Response(JSON.stringify({ ok: false }), { status: 401, headers: { "content-type": "application/json" } });
  }
  const body = await req.json().catch(() => ({}));
  const merchantId = String(body.merchant_id || "");
  const replyId = String(body.reply_id || "");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const title = String(body.title || "🔥 Cliente quer agendar");
  const text = String(body.body || "Cliente quente esperando. Toque para responder agora.");
  const result = await sendPushToMerchantDetailed(supabase, merchantId, {
    title: title,
    body: text,
    url: replyId ? `./?resposta=${encodeURIComponent(replyId)}` : "./",
    tag: replyId ? `retenly-quente-${replyId}` : `retenly-quente-${Date.now()}`,
  }, replyId || null);
  // Push não saiu: tenta aviso alternativo (e-mail/WhatsApp). Sem secret,
  // attemptFallback só registra skipped_no_secret e o aviso fica na fila.
  let fallback = "";
  if (!result.sent && merchantId) {
    fallback = await attemptFallback(supabase, { merchantId, replyId: replyId || null, title, body: text })
      .catch(() => "failed");
  }
  return new Response(JSON.stringify({ ok: true, sent: result.sent, failed: result.failed,
    subscriptions: result.subscriptions, fallback }),
    { headers: { "content-type": "application/json" } });
});
