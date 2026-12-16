// Retenly — envio de notificação push (Web Push / VAPID)
//
// Secrets necessários (Edge Functions → Secrets no painel do Supabase):
//   VAPID_PUBLIC_KEY   mesma chave pública que está no config.js do app
//   VAPID_PRIVATE_KEY  chave privada do par (NUNCA vai para o repositório)
//   VAPID_SUBJECT      mailto:contato@retenly.com.br
// Sem os secrets, sendPushToMerchant apenas registra no log e retorna 0 —
// o webhook continua gravando a resposta normalmente.

import webpush from "npm:web-push@3.6.7";

export interface PushPayload {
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

// Envia para todos os aparelhos inscritos do negócio. Inscrição morta
// (404/410) é apagada para não tentar de novo. Retorna quantos receberam.
// deno-lint-ignore no-explicit-any
export async function sendPushToMerchant(
  supabase: any,
  merchantId: string,
  payload: PushPayload,
): Promise<number> {
  if (!merchantId || !ensureVapid()) return 0;
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("merchant_id", merchantId);
  if (error) {
    console.warn("push: tabela push_subscriptions indisponível", error.message);
    return 0;
  }
  let sent = 0;
  for (const sub of subs || []) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60, urgency: "high" },
      );
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", sub.id);
      } else {
        console.warn("push: falha ao enviar", status, String(err).slice(0, 200));
      }
    }
  }
  return sent;
}

export function hotReplyPush(contactName: string, replyId: string | null): PushPayload {
  const first = String(contactName || "Cliente").trim().split(/\s+/)[0] || "Cliente";
  return {
    title: `🔥 ${first} quer agendar`,
    body: "Cliente quente esperando. Toque para responder agora e não perder a venda.",
    url: replyId ? `./?resposta=${encodeURIComponent(replyId)}` : "./?resposta=",
    tag: replyId ? `retenly-quente-${replyId}` : "retenly-cliente-quente",
  };
}
