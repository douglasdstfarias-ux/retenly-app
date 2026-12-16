// Retenly — teste de notificação push
// O comerciante logado toca em "Testar aviso com o app fechado"
// (⚙️ → Notificações) e recebe um push de teste nos próprios aparelhos.
// Deploy: Verify JWT LIGADO (padrão) — só usuário logado chama.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ver _shared/push.ts).
// VERSAO DE ARQUIVO UNICO para colar no editor do painel do Supabase
// (Edge Functions > Deploy). Gerado por scripts/build-single.mjs de
// push-test/index.ts + _shared/ embutido; comportamento identico.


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

// ===== push-test/index.ts =====
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const { data: userData, error: userError } = await supabase.auth.getUser(
    authHeader.replace(/^Bearer\s+/i, ""),
  );
  const user = userData?.user;
  if (userError || !user) return json({ error: "não autorizado" }, 401);

  let merchantId = "";
  try {
    const body = await req.json().catch(() => ({}));
    merchantId = String(body?.merchant_id || "");
  } catch { /* corpo vazio: usa o negócio do usuário */ }

  if (!merchantId) {
    const { data } = await supabase
      .from("merchants")
      .select("id")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1);
    merchantId = data?.[0]?.id || "";
  } else {
    const { data } = await supabase
      .from("merchants")
      .select("id")
      .eq("id", merchantId)
      .eq("owner_id", user.id)
      .maybeSingle();
    if (!data) return json({ error: "negócio não é seu" }, 403);
  }
  if (!merchantId) return json({ error: "negócio não encontrado" }, 404);

  const sent = await sendPushToMerchant(supabase, merchantId, {
    title: "🔔 Teste do Retenly",
    body: "É assim que o aviso de cliente quente chega, mesmo com o app fechado.",
    url: "./?resposta=",
    tag: "retenly-teste-push",
  });
  return json({ ok: true, sent });
});
