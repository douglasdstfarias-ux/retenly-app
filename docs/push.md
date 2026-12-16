# Notificação push — cliente quente com o app fechado

Estado em 16/12/2026 (versão 20261216.39): front, service worker,
migração e funções prontos no repositório. Para o push funcionar de
verdade faltam **três ativações no Supabase** (abaixo) e o comerciante
ativar no aparelho (⚙️ → Notificações → “Ativar aviso com o app
fechado”). Sem isso, o app avisa só com a tela aberta.

## Como funciona

1. Comerciante instala o Retenly na tela inicial, entra e ativa o aviso
   em ⚙️ → Notificações. O navegador cria a inscrição push e o app grava
   em `push_subscriptions` (negócio + usuário + aparelho).
2. Chega resposta `quer_agendar` pelo webhook (Kapso ou Meta direto):
   grava em `replies` e dispara push para todos os aparelhos do negócio.
3. Tocar no aviso abre o app direto na janela de responder daquele
   cliente (`?resposta=<id>` → `openHotReply`).
4. Inscrição morta (404/410) é apagada no envio. Falha de push nunca
   derruba o webhook.

## Ativações no Supabase (uma vez)

1. **Migração:** rodar `supabase/migrations/008_push.sql` no SQL Editor.
2. **Secrets** (Edge Functions → Secrets):
   - `VAPID_PUBLIC_KEY` — a mesma chave pública do `config.js`
     (`vapidPublicKey`).
   - `VAPID_PRIVATE_KEY` — a chave privada do par gerado em 16/12/2026.
     Ela **não** está neste repositório; fica guardada fora dele até ser
     cadastrada. Depois de cadastrar, apagar a cópia local.
   - `VAPID_SUBJECT` — `mailto:contato@retenly.com.br`
3. **Funções:**
   - `kapso-webhook` — republicar com o código novo (arquivo único
     `supabase/functions/kapso-webhook.single.ts`, Verify JWT desligado).
   - `push-test` — criar nova função com
     `supabase/functions/push-test.single.ts`, **Verify JWT ligado**.
   - `whatsapp-webhook` (Meta direto) já chama o push no código-fonte;
     republicar quando ele entrar em uso.

## Teste no aparelho

1. Abrir o Retenly pelo ícone da tela inicial (não pela aba do navegador).
2. ⚙️ → Notificações → “Ativar aviso com o app fechado” → permitir.
3. “Testar aviso” → fechar o app → o push de teste deve chegar.
4. Mandar “quero marcar sábado” para o número conectado → push de
   cliente quente deve chegar com o app fechado; tocar abre a resposta.

## Limites honestos

- iPhone: push só com o app adicionado à tela inicial (iOS 16.4+).
- Aparelho em Não Perturbe/silencioso pode segurar o som; a notificação
  continua na tela de bloqueio/central.
- Cada aparelho precisa ativar uma vez; trocar de celular = ativar de novo.

## Logs, recuperação e aviso alternativo (16/12/2026, v20261216.44)

- **Heartbeat:** a cada abertura/volta ao app o front renova
  `push_subscriptions.last_seen_at` (antes só na ativação — por isso
  ficava congelado). Aparelho com `last_seen_at` velho = app não aberto
  ou inscrição dormindo.
- **Logs:** cada tentativa grava em `push_delivery_logs` (migração
  `009_push_logs_fallback.sql`, rodar no SQL Editor) e no console
  estruturado JSON: `sent`, `failed`, `no_subscription`.
- **Recuperação/fallback:** push sem inscrição ou falhando entra como
  `queued_fallback` e a `push-notify` tenta aviso alternativo na hora:
  - E-mail Zoho SMTP: secrets `ZOHO_SMTP_USER` + `ZOHO_SMTP_PASS`
    (destino `owner_email` do negócio ou `FALLBACK_EMAIL_TO`).
  - WhatsApp via Kapso: `FALLBACK_WHATSAPP_ENABLED=true` +
    `KAPSO_API_KEY` + `KAPSO_PHONE_NUMBER_ID` (destino
    `FALLBACK_WHATSAPP_TO` ou `whatsapp_number` do negócio).
  - **Sem secret, nada é enviado**: registra `skipped_no_secret` e o
    aviso fica na fila para recuperação.
- **Deploy:** republicar `push-notify` pelo arquivo único
  `supabase/functions/push-notify.single.ts` (Verify JWT desligado,
  header `x-retenly-secret` do trigger) e rodar a migração 009.
