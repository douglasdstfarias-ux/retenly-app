// Retenly — teste de notificação push
// O comerciante logado toca em "Testar aviso com o app fechado"
// (⚙️ → Notificações) e recebe um push de teste nos próprios aparelhos.
// Deploy: Verify JWT LIGADO (padrão) — só usuário logado chama.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ver _shared/push.ts).

import { createClient } from "npm:@supabase/supabase-js@2";
import { sendPushToMerchant } from "../_shared/push.ts";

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
