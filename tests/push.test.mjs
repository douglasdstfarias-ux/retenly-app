import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL("../" + rel, import.meta.url), "utf8");

// Service worker trata push e toque abrindo a resposta
const sw = read("sw.js");
assert.match(sw, /addEventListener\('push'/);
assert.match(sw, /showNotification/);
assert.match(sw, /addEventListener\('notificationclick'/);
assert.match(sw, /retenly-open-reply/);
assert.match(sw, /requireInteraction: true/);
assert.match(sw, /renotify: true/);
assert.match(sw, /silent: false/);
assert.match(sw, /actions:/);
assert.match(sw, /Responder agora/);
assert.match(sw, /retenly-quente-/);
assert.match(read("supabase/functions/push-notify/index.ts"), /title:/);
assert.match(read("supabase/functions/push-notify/index.ts"), /body:/);
assert.match(read("supabase/functions/push-notify/index.ts"), /url:/);

// Front: registra SW, pede permissão só no botão, grava inscrição
const index = read("index.html");
assert.match(index, /navigator\.serviceWorker\.register\('sw\.js\?v=[^']+'\)/);
assert.match(index, /function enablePushNotifications/);
assert.match(index, /pushManager\.subscribe/);
assert.match(index, /from\('push_subscriptions'\)\.upsert/);
assert.match(index, /Ativar aviso com o app fechado/);
assert.match(index, /pushReplyId/);
assert.match(index, /Instalar na tela inicial e aviso com o app fechado/);
// chave pública presente, privada nunca no front
assert.match(index, /vapidPublicKey/);
assert.doesNotMatch(index, /VAPID_PRIVATE_KEY/);

// Migração com RLS por dono
const migration = read("supabase/migrations/008_push.sql");
assert.match(migration, /create table if not exists public\.push_subscriptions/);
assert.match(migration, /enable row level security/);
assert.match(migration, /endpoint text not null unique/);

// Backend: push só em cliente quente, nos dois webhooks + arquivo único
for (const rel of [
  "supabase/functions/kapso-webhook/index.ts",
  "supabase/functions/whatsapp-webhook/index.ts",
  "supabase/functions/kapso-webhook.single.ts",
]) {
  const code = read(rel);
  assert.match(code, /sendPushToMerchant/, rel);
  assert.match(code, /intent === "quer_agendar"/, rel);
  assert.doesNotMatch(code, /VAPID_PRIVATE_KEY\s*=\s*"/, rel);
}
const pushShared = read("supabase/functions/_shared/push.ts");
assert.match(pushShared, /Deno\.env\.get\("VAPID_PRIVATE_KEY"\)/);
assert.match(read("supabase/functions/push-test/index.ts"), /auth\.getUser/);
assert.match(read("supabase/functions/push-test.single.ts"), /sendPushToMerchant/);

console.log("push: ok");

// Heartbeat: last_seen_at renova a cada abertura/volta ao app
assert.match(index, /async function touchPushSubscription/);
assert.match(index, /last_seen_at:new Date\(\)\.toISOString\(\)/);
assert.match(index, /touchPushSubscription\(\)/);
assert.match(index, /pageshow.*touchPushSubscription\(true\)/s);

// Logs + recuperação + fallback sem secret = nada enviado
const mig009 = read("supabase/migrations/009_push_logs_fallback.sql");
assert.match(mig009, /create table if not exists public\.push_delivery_logs/);
assert.match(mig009, /queued_fallback/);
assert.match(mig009, /enable row level security/);
assert.match(pushShared, /sendPushToMerchantDetailed/);
assert.match(pushShared, /no_subscription/);
assert.match(pushShared, /queueFallback/);
const fallback = read("supabase/functions/_shared/fallback.ts");
assert.match(fallback, /ZOHO_SMTP_USER/);
assert.match(fallback, /smtp\.zoho\.com/);
assert.match(fallback, /FALLBACK_WHATSAPP_ENABLED/);
assert.match(fallback, /skipped_no_secret/);
assert.doesNotMatch(fallback, /ZOHO_SMTP_PASS\s*=\s*"/);
const notify = read("supabase/functions/push-notify/index.ts");
assert.match(notify, /attemptFallback/);
assert.match(read("supabase/functions/push-notify.single.ts"), /attemptFallback/);
console.log("push logs/fallback: ok");

// Redundância sem duplicar + áudio pendente (010)
assert.match(read("supabase/migrations/010_transcricao_redundancia.sql"), /push_delivery_logs_reply_channel_uidx/);
assert.match(read("supabase/migrations/010_transcricao_redundancia.sql"), /pendente_transcricao/);
assert.match(read("supabase/functions/_shared/fallback.ts"), /alreadyNotified/);
assert.match(read("supabase/functions/kapso-webhook/index.ts"), /pendente_transcricao/);
assert.match(index, /pendente_transcricao/);

// Fluxos .31: logout desliga push e toque não cai na aba do convite.
assert.match(index, /disablePushOnLogout/);
assert.match(index, /push_subscriptions'\)\.delete\(\)\.eq\('endpoint'/);
assert.match(index, /sub\.unsubscribe\(\)/);
assert.match(read("sw.js"), /convite\\.html/);
console.log("push: fluxos .31 ok");
