-- Retenly — prova de conceito WhatsApp Cloud API (005)
-- Rode uma vez no SQL Editor do Supabase. É idempotente: pode rodar de novo.

-- Envios: rastreio da mensagem oficial da Meta
alter table public.sends add column if not exists whatsapp_message_id text;
alter table public.sends add column if not exists whatsapp_status text;
alter table public.sends add column if not exists delivered_at timestamptz;
alter table public.sends add column if not exists read_at timestamptz;
alter table public.sends add column if not exists failed_at timestamptz;
alter table public.sends add column if not exists error_code text;
alter table public.sends add column if not exists error_message text;

create unique index if not exists sends_whatsapp_message_id_uidx
  on public.sends (whatsapp_message_id)
  where whatsapp_message_id is not null;

-- Respostas: origem, tipo e transcrição do áudio
alter table public.replies add column if not exists whatsapp_message_id text;
alter table public.replies add column if not exists message_type text default 'text';
alter table public.replies add column if not exists transcription text;
alter table public.replies add column if not exists source text default 'manual';

create unique index if not exists replies_whatsapp_message_id_uidx
  on public.replies (whatsapp_message_id)
  where whatsapp_message_id is not null;

-- Contatos: janela de atendimento de 24h do WhatsApp
alter table public.contacts add column if not exists last_whatsapp_at timestamptz;
alter table public.contacts add column if not exists whatsapp_window_expires_at timestamptz;

-- Números WhatsApp conectados (teste ou produção), um por comerciante/canal
create table if not exists public.whatsapp_numbers (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.merchants(id) on delete cascade,
  phone_number_id text not null unique,
  waba_id text,
  display_phone text,
  is_test boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Eventos brutos do webhook (auditoria + deduplicação)
create table if not exists public.whatsapp_events (
  id uuid primary key default gen_random_uuid(),
  whatsapp_message_id text,
  event_type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create unique index if not exists whatsapp_events_message_type_uidx
  on public.whatsapp_events (whatsapp_message_id, event_type)
  where whatsapp_message_id is not null;

-- Só o backend (service role) acessa estas tabelas; o painel não precisa delas.
alter table public.whatsapp_numbers enable row level security;
alter table public.whatsapp_events enable row level security;
