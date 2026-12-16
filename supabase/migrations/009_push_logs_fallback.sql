-- Retenly — logs de push + fila de recuperação/fallback (009)
-- Rode uma vez no SQL Editor do Supabase. É idempotente.
-- Cada tentativa de aviso vira uma linha: push enviado/falho/sem inscrição
-- e, quando o push não sai, uma linha queued_fallback para o aviso
-- alternativo (e-mail Zoho / WhatsApp suporte) ser tentado depois.
-- Sem esta tabela, as Edge Functions só logam no console (estruturado).

create table if not exists public.push_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  reply_id uuid,
  channel text not null check (channel in ('push','email','whatsapp','fallback')),
  status text not null check (status in (
    'sent','failed','no_subscription','queued_fallback',
    'fallback_sent','fallback_failed','skipped_no_secret'
  )),
  detail text,
  payload jsonb,
  attempts int not null default 0,
  next_attempt_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists push_delivery_logs_merchant_idx
  on public.push_delivery_logs (merchant_id, created_at desc);

create index if not exists push_delivery_logs_queue_idx
  on public.push_delivery_logs (status, next_attempt_at)
  where status = 'queued_fallback';

create index if not exists push_delivery_logs_reply_idx
  on public.push_delivery_logs (reply_id);

alter table public.push_delivery_logs enable row level security;

-- Comerciante lê só os logs do próprio negócio; escrita é das Edge
-- Functions com service role (fora do RLS).
drop policy if exists push_delivery_logs_select on public.push_delivery_logs;
create policy push_delivery_logs_select on public.push_delivery_logs
  for select to authenticated
  using (exists (
    select 1 from public.merchants m
    where m.id = push_delivery_logs.merchant_id
      and m.owner_id = auth.uid()
  ));
