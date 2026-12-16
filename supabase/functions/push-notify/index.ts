// Retenly — push-notify: chamada pelo trigger em replies (quer_agendar).
// Payload enviado ao aparelho SEMPRE com title/body/url/tag única por reply,
// para o service worker mostrar barra/banner visível (não só som).
import { sendPushToMerchantDetailed } from "../_shared/push.ts";
import { attemptFallback } from "../_shared/fallback.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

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
