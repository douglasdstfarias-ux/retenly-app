# Retenly — prova de conceito WhatsApp Cloud API

Objetivo: validar, com o **número de teste gratuito da Meta**, o ciclo completo —
enviar template, receber resposta de texto e de áudio, transcrever, classificar
e registrar no painel sem intervenção manual. Custo nesta fase: zero.

## O que já está no código

- `supabase/migrations/005_whatsapp_poc.sql` — colunas de rastreio em
  `sends`/`replies`, janela de 24h em `contacts`, tabelas `whatsapp_numbers`
  e `whatsapp_events` (auditoria + deduplicação de webhook).
- `supabase/functions/whatsapp-webhook` — verificação do webhook, assinatura,
  status de entrega/leitura/falha, respostas de texto/áudio/botão, transcrição
  via OpenAI, classificação de intenção e opt-out automático no SAIR.
- `supabase/functions/whatsapp-send` — envio de template aprovado com bloqueio
  de opt-out e registro em `sends`.
- `supabase/functions/_shared/classify.ts` — mesma classificação do painel.
  Testes: `node tests/classify.test.mjs`.

## Passo a passo de ativação

### 1. Banco (Supabase)
Rodar `005_whatsapp_poc.sql` no SQL Editor do projeto.

### 2. App na Meta (só o dono da conta faz)
1. Entrar em developers.facebook.com com a conta do Retenly e criar um app
   do tipo **Business**.
2. Adicionar o produto **WhatsApp** — a Meta cria uma WABA de teste com um
   número gratuito e permite cadastrar até 5 números destinatários de teste.
3. Anotar: **Phone number ID**, **WhatsApp Business Account ID** e gerar o
   **token de acesso** (temporário na POC; permanente via system user depois).
4. Em WhatsApp → Configuration, configurar o webhook:
   - Callback URL: `https://<projeto>.supabase.co/functions/v1/whatsapp-webhook`
   - Verify token: o mesmo valor do secret `WHATSAPP_VERIFY_TOKEN`
   - Assinar o campo **messages**.

### 3. Secrets e deploy das funções
```bash
supabase link --project-ref laaewdnfzxozgzlmrffp
supabase secrets set \
  WHATSAPP_VERIFY_TOKEN=<token-que-voce-inventar> \
  WHATSAPP_ACCESS_TOKEN=<token-da-meta> \
  WHATSAPP_PHONE_NUMBER_ID=<phone-number-id> \
  WHATSAPP_APP_SECRET=<app-secret-da-meta> \
  WHATSAPP_SEND_SECRET=<segredo-interno> \
  RETENLY_POC_MERCHANT_ID=<uuid-do-comerciante-de-teste> \
  OPENAI_API_KEY=<chave-openai>
supabase functions deploy whatsapp-webhook --no-verify-jwt
supabase functions deploy whatsapp-send --no-verify-jwt
```
`--no-verify-jwt` porque quem chama é a Meta (webhook) e o nosso backend com
segredo próprio (send). Nunca expor `WHATSAPP_SEND_SECRET` no frontend.

### 4. Teste de aceitação
1. Cadastrar o número pessoal de teste como destinatário na tela da Meta e
   como contato autorizado do comerciante de teste no Retenly.
2. Enviar o template `hello_world` (já aprovado no número de teste):
```bash
curl -X POST https://<projeto>.supabase.co/functions/v1/whatsapp-send \
  -H 'content-type: application/json' \
  -H 'x-retenly-secret: <segredo-interno>' \
  -d '{"merchant_id":"<uuid>","contact_id":"<uuid>","template_name":"hello_world","language":"en_US"}'
```
3. Responder no WhatsApp com texto (“quero marcar sábado”) e depois com áudio.
4. Conferir no painel: resposta registrada e classificada, envio marcado como
   respondido, status de entrega atualizado.
5. Responder **SAIR** e confirmar que o contato vira opt-out e um novo envio
   é bloqueado com erro 409.

## Depois da POC (produção)
- Portfólio Meta próprio do Retenly + WABA + número dedicado + pagamento.
- Template de marketing em pt_BR aprovado (categoria marketing:
  R$ 0,3217/mensagem entregue no Brasil).
- Token permanente de system user e rotação de secrets.
- Decidir o modelo multi-comerciante (Embedded Signup x número central)
  e a precificação dos pacotes de mensagens.

## Proteção anti-banimento (obrigatório em produção)
- Envio oficial só com **template aprovado** pela Meta, para contato
  **autorizado**; pendente e SAIR nunca recebem, sem exceção.
- Monitorar a **qualidade do número** (quality rating) e os limites de
  envio da WABA; queda de qualidade ou muitos SAIR/denúncias pausam os
  envios automaticamente até revisão de mensagem e base.
- Manter os mesmos guardrails do manual assistido (`assets/anti-ban.js`):
  teto diário com aquecimento, lote pequeno, intervalo mínimo por
  cliente e pausa de segurança por SAIR/negativas.
- Número do comerciante é o número do comércio dele: nenhuma automação
  pode colocar esse número em risco por volume ou lista sem consentimento.

## Kapso (sandbox) — ligação preparada em 16/12/2026

A Kapso espelha a API da Meta e tem sandbox gratuito. Código pronto:
- `supabase/functions/kapso-webhook` — recebe eventos da Kapso (formato
  próprio `whatsapp.message.*` ou cru da Meta, kind "meta"), valida
  HMAC `X-Webhook-Signature`, grava em `whatsapp_events`/`replies`/`sends`,
  classifica e respeita SAIR. Parser puro em `_shared/kapso.ts`,
  testes em `tests/kapso.test.mjs`.
- `supabase/functions/kapso-send` — envia texto (janela 24h) ou template
  via `https://api.kapso.ai/meta/whatsapp/v24.0/{phone_number_id}/messages`
  com `X-API-Key`; bloqueia opt-out e registra em `sends`.

Ativação (painéis, sem expor secrets no chat/repo):
1. Kapso → Integrations → API keys → criar chave do projeto Default.
2. Supabase → Edge Functions → Secrets: `KAPSO_API_KEY`,
   `KAPSO_PHONE_NUMBER_ID` (ID do número sandbox no painel da Kapso),
   `KAPSO_WEBHOOK_SECRET` (valor inventado, mesmo do passo 4),
   `WHATSAPP_SEND_SECRET` (valor inventado),
   `RETENLY_POC_MERCHANT_ID` (UUID do comerciante de teste).
3. Deploy: `supabase functions deploy kapso-webhook --no-verify-jwt` e
   `kapso-send --no-verify-jwt` (ou pelo painel do Supabase).
   Webhook URL: `https://laaewdnfzxozgzlmrffp.supabase.co/functions/v1/kapso-webhook`
4. Kapso → número sandbox → Webhooks → novo webhook kind `kapso`, URL acima,
   eventos `whatsapp.message.received`, `whatsapp.message.sent`,
   `whatsapp.message.delivered`, `whatsapp.message.read`,
   `whatsapp.message.failed`, secret_key = `KAPSO_WEBHOOK_SECRET`.
5. Teste: celular cadastrado como contato autorizado manda texto/áudio/
   figurinha/SAIR para o sandbox; conferir `replies` classificado e
   opt-out; responder via `kapso-send` com texto.
Regras: só sandbox na POC; nunca conectar número real/barbearia; nada pago.

## Classificação por IA (16/12/2026)

Cliente não fala por palavra-chave ("tá livre sábado?", "me encaixa aí",
"meu cabelo tá horrível, preciso de você"). Os dois webhooks
(`kapso-webhook` e `whatsapp-webhook`) classificam com
`classifyWithAI(texto, segmento)` de `_shared/classify.ts`: a IA
(OpenAI `gpt-4o-mini`, prompt curto em pt-BR com o segmento do negócio)
lê a mensagem inteira e devolve JSON `{intent, confidence}` entre
`quer_agendar`, `preco`, `duvida`, `nao_agora`, `agradecimento`,
`motivo`, `sair`, `outra`. Timeout de 4s.

Guardrails:
- **SAIR explícito sempre vence sem IA** (regra decide, opt-out na hora);
  resposta só de emoji/figurinha também não chama a IA.
- IA lendo "sair" numa recusa comum vira `nao_agora`, nunca opt-out
  silencioso — opt-out só com palavra explícita.
- Sem chave, erro, timeout ou JSON inválido: volta para o classificador
  por regras (`classifyReply`), comportamento anterior intacto.

Ativação: cadastrar o secret **`OPENAI_API_KEY`** em Supabase →
Edge Functions → Secrets (mesma chave já usada para transcrição no
caminho Meta direto) e republicar `kapso-webhook` e `whatsapp-webhook`
(pelos `.single.ts` gerados com `node scripts/build-single.mjs`,
Verify JWT desligado). Modelo trocável pelo secret opcional
`OPENAI_CLASSIFY_MODEL`.

Custo estimado: prompt + mensagem curta ≈ 300 tokens de entrada e
~20 de saída por resposta no `gpt-4o-mini` ≈ **US$ 0,00006 por
mensagem** (menos de R$ 0,001). Mil respostas classificadas ≈
US$ 0,06 — desprezível perto do custo da mensagem da Meta.

Teste após ativar (mandar para o sandbox, uma de cada vez, e conferir
`replies.intent` + alerta de cliente quente nas de agendamento):
"tá livre sábado?", "me encaixa aí",
"meu cabelo tá horrível preciso de você" → `quer_agendar`;
"quanto tá o corte?" → `preco`; "agora não" → `nao_agora`;
"SAIR" → `sair` + opt-out (sem chamar a IA).
