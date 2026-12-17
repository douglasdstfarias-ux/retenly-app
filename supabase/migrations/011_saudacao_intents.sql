-- Retenly — intenção "saudacao" + intents reais em replies (011)
-- Idempotente. Antes agradecimento/motivo/outra eram gravados como
-- "outro" por causa da constraint antiga; agora a intenção real fica
-- no banco (o painel também reclassifica os antigos na exibição).
alter table public.replies drop constraint if exists replies_intent_check;
alter table public.replies add constraint replies_intent_check
  check (intent in (
    'quer_agendar','preco','duvida','saudacao','nao_agora',
    'agradecimento','motivo','sair','outra','outro','pendente_transcricao'
  ));
