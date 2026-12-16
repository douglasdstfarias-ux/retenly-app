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

// Front: registra SW, pede permissão só no botão, grava inscrição
const index = read("index.html");
assert.match(index, /navigator\.serviceWorker\.register\('sw\.js'\)/);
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
