-- Retenly — áudio pendente de transcrição + anti-duplicidade de aviso (010)
-- Idempotente. Áudio sem texto nunca é "outra": intent
-- pendente_transcricao e transcription_status pendente/concluida/falha.
alter table public.replies add column if not exists transcription_status text
  check (transcription_status in ('pendente','concluida','falha'));
update public.replies set transcription_status =
  case when transcription is not null and transcription <> '' then 'concluida' else 'pendente' end
  where message_type = 'audio' and transcription_status is null;
update public.replies set intent = 'pendente_transcricao'
  where message_type = 'audio' and (transcription is null or transcription = '')
    and intent in ('outra','outro');
-- Um sucesso/fila por reply+merchant+canal: redundância sem duplicar.
-- (Tentativas falhas repetem livremente para recuperação.)
create unique index if not exists push_delivery_logs_reply_channel_uidx
  on public.push_delivery_logs (reply_id, merchant_id, channel)
  where reply_id is not null
    and status in ('sent','fallback_sent','queued_fallback','skipped_no_secret');
