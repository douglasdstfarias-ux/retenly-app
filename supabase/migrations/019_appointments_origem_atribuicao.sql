-- Retenly — Prioridade 1A: fonte única, origem e atribuição (019)
-- appointments é o fato comercial. Cada comanda passa a dizer de onde
-- veio (origin), se a receita é atribuível à chamada
-- (attribution_status) e qual é a evidência (attribution_evidence),
-- com a janela de atribuição de 30 dias congelada na linha.
-- Idempotente; não apaga nem reescreve valor/status de comanda.
-- NÃO executada por esta entrega — produção é passo separado.

alter table public.appointments
  add column if not exists origin text,
  add column if not exists attribution_status text,
  add column if not exists attribution_send_id uuid,
  add column if not exists attribution_evidence jsonb,
  add column if not exists attribution_window_days integer not null default 30,
  add column if not exists attribution_decided_at timestamptz;

-- Valores fechados (constraint só entra se ainda não existir).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'appointments_origin_check'
      and conrelid = 'public.appointments'::regclass
  ) then
    alter table public.appointments
      add constraint appointments_origin_check
      check (origin is null or origin in
        ('resposta', 'registro_servico', 'registro_manual', 'legado'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'appointments_attribution_status_check'
      and conrelid = 'public.appointments'::regclass
  ) then
    alter table public.appointments
      add constraint appointments_attribution_status_check
      check (attribution_status is null or attribution_status in
        ('atribuida', 'nao_atribuida', 'pendente', 'legado'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'appointments_attribution_window_check'
      and conrelid = 'public.appointments'::regclass
  ) then
    alter table public.appointments
      add constraint appointments_attribution_window_check
      check (attribution_window_days > 0);
  end if;
end $$;

-- Backfill conservador (só onde ainda está vazio):
-- 1) Registro de serviço (realizado, ou atendido com serviço real e
--    sem reply_id): origem registro_servico, nunca receita recuperada.
update public.appointments
set origin = 'registro_servico',
    attribution_status = 'nao_atribuida',
    attribution_evidence = jsonb_build_object('type', 'registro_servico', 'backfill', '019'),
    attribution_decided_at = coalesce(attribution_decided_at, now())
where origin is null
  and reply_id is null
  and status in ('atendido', 'realizado')
  and coalesce(nullif(trim(service_name), ''), '') <> ''
  and lower(trim(split_part(service_name, ' — com ', 1))) <> 'retorno retenly';

-- 2) Comanda de resposta com envio ao mesmo cliente dentro de 30 dias
--    antes da resposta: atribuída, com a evidência congelada.
update public.appointments a
set origin = 'resposta',
    attribution_status = 'atribuida',
    attribution_send_id = s.id,
    attribution_evidence = jsonb_build_object(
      'type', 'envio_e_resposta',
      'send_id', s.id,
      'reply_id', a.reply_id,
      'sent_at', s.created_at,
      'replied_at', r.created_at,
      'window_days', 30,
      'backfill', '019'),
    attribution_decided_at = coalesce(a.attribution_decided_at, now())
from public.replies r
join lateral (
  select snd.id, snd.created_at
  from public.sends snd
  where snd.merchant_id = r.merchant_id
    and snd.contact_id = r.contact_id
    and snd.status in ('enviado', 'respondido')
    and snd.created_at <= r.created_at
    and snd.created_at >= r.created_at - interval '30 days'
  order by snd.created_at desc
  limit 1
) s on true
where a.origin is null
  and a.reply_id is not null
  and r.id = a.reply_id;

-- 3) Restante legado (resposta sem envio na janela, Retorno Retenly
--    manual, abertos antigos): origem conhecida quando dá, status
--    'legado' — mantém a conta histórica sem inventar evidência.
--    Comanda nova nasce 'pendente'/'atribuida' pelo app, nunca legado.
update public.appointments
set origin = case when reply_id is not null then 'resposta' else 'legado' end,
    attribution_status = 'legado',
    attribution_evidence = jsonb_build_object('type', 'legado_sem_evidencia_congelada', 'backfill', '019'),
    attribution_decided_at = coalesce(attribution_decided_at, now())
where origin is null;
