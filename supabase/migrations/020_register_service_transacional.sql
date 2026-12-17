-- Retenly — register_service transacional e idempotente (020)
-- Antes: o app fazia três escritas separadas (service_history +
-- appointments + snapshot em contacts, + selo nos duplicados). Falha no
-- meio deixava receita sem histórico, histórico sem receita ou selo
-- velho; toque duplo/retry podia registrar o mesmo serviço duas vezes.
-- Agora: uma RPC só, numa transação só — ou grava tudo, ou nada.
-- Idempotente: a mesma p_idempotency_key (gerada pelo app por envio do
-- formulário) nunca cria segunda comanda/histórico; retry devolve o
-- registro já feito com already_registered=true.
-- NÃO executada por esta entrega — produção é passo separado.
-- O app usa a RPC quando ela existe e cai para o caminho antigo só
-- quando a função ainda não existe no banco (migração não rodada).

-- Chave de idempotência na comanda (nula nos registros antigos/manuais).
alter table public.appointments
  add column if not exists idempotency_key text;

-- Espelho ligado ao fato: service_history aponta para a comanda.
alter table public.service_history
  add column if not exists appointment_id uuid
    references public.appointments(id) on delete set null;

-- Colunas que a RPC grava (idempotente; algumas já vêm de 006/016/019).
alter table public.appointments
  add column if not exists professional_name text,
  add column if not exists completed_at timestamptz,
  add column if not exists sale_confirmed_at timestamptz,
  add column if not exists origin text,
  add column if not exists attribution_status text,
  add column if not exists attribution_send_id uuid,
  add column if not exists attribution_evidence jsonb,
  add column if not exists attribution_window_days integer not null default 30,
  add column if not exists attribution_decided_at timestamptz;

alter table public.contacts
  add column if not exists last_service text,
  add column if not exists last_visit_date date,
  add column if not exists last_visit_quality text,
  add column if not exists recovery_status text,
  add column if not exists recovered_at timestamptz,
  add column if not exists professional_name text,
  add column if not exists expected_value_cents integer;

-- Uma chave = uma comanda por negócio. Coluna nova nasce nula, então o
-- índice único parcial não encontra duplicado legado.
create unique index if not exists appointments_merchant_idempotency_uidx
  on public.appointments (merchant_id, idempotency_key)
  where idempotency_key is not null;

-- Um espelho por comanda. Se produção já tiver espelho duplicado com o
-- mesmo appointment_id, não travar a migração: cria índice comum e avisa
-- (a RPC confere existência + lock antes de inserir, então não duplica
-- de novo; limpar o legado é passo separado, com conferência).
do $$
begin
  if exists (
    select 1 from public.service_history
    where appointment_id is not null
    group by appointment_id having count(*) > 1
  ) then
    raise notice 'service_history tem appointment_id duplicado; indice unico nao criado (limpar legado depois)';
    create index if not exists service_history_appointment_idx
      on public.service_history (appointment_id)
      where appointment_id is not null;
  else
    create unique index if not exists service_history_appointment_uidx
      on public.service_history (appointment_id)
      where appointment_id is not null;
  end if;
end $$;

create or replace function public.register_service(
  p_merchant_id uuid,
  p_contact_id uuid,
  p_service_name text,
  p_professional_name text,
  p_performed_at date,
  p_value_cents integer,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service text := nullif(trim(coalesce(p_service_name, '')), '');
  v_professional text := nullif(trim(coalesce(p_professional_name, '')), '');
  v_key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  v_value integer := coalesce(p_value_cents, 0);
  v_stamp timestamptz;
  v_age_days integer;
  v_recovery text;
  v_contact public.contacts%rowtype;
  v_appointment_id uuid;
  v_history_id uuid;
begin
  -- Só usuário logado com acesso ao negócio (mesma porta das policies).
  if auth.uid() is null then
    raise exception 'register_service: login necessario' using errcode = '42501';
  end if;
  if p_merchant_id is null or not public.can_access_merchant(p_merchant_id) then
    raise exception 'register_service: sem acesso a este negocio' using errcode = '42501';
  end if;

  -- Validação no servidor (o app já valida; aqui é a trava de verdade).
  if v_service is null then
    raise exception 'register_service: informe o servico realizado' using errcode = '22023';
  end if;
  if length(v_service) > 120 then
    raise exception 'register_service: nome do servico muito longo' using errcode = '22023';
  end if;
  if p_performed_at is null or p_performed_at > current_date or p_performed_at < date '2000-01-01' then
    raise exception 'register_service: data invalida (servico realizado e hoje ou antes)' using errcode = '22023';
  end if;
  if v_value < 0 then
    raise exception 'register_service: valor nao pode ser negativo' using errcode = '22023';
  end if;
  if v_key is null or length(v_key) > 200 then
    raise exception 'register_service: chave de idempotencia obrigatoria' using errcode = '22023';
  end if;

  -- Cliente precisa existir DENTRO deste negócio (nunca de outro).
  select * into v_contact
  from public.contacts
  where id = p_contact_id and merchant_id = p_merchant_id;
  if not found then
    raise exception 'register_service: cliente nao encontrado neste negocio' using errcode = '22023';
  end if;

  -- Serializa retries simultâneos da mesma chave; o índice único é a
  -- segunda trava. Lock é da transação: solta no commit/rollback.
  perform pg_advisory_xact_lock(
    hashtextextended(p_merchant_id::text || ':' || v_key, 0));

  -- Retry do mesmo envio: devolve o que já foi gravado, sem duplicar
  -- comanda, histórico nem receita.
  select id into v_appointment_id
  from public.appointments
  where merchant_id = p_merchant_id and idempotency_key = v_key;
  if v_appointment_id is not null then
    select id into v_history_id
    from public.service_history
    where appointment_id = v_appointment_id
    order by created_at asc
    limit 1;
    return jsonb_build_object(
      'appointment_id', v_appointment_id,
      'service_history_id', v_history_id,
      'contact_id', p_contact_id,
      'already_registered', true);
  end if;

  v_stamp := (p_performed_at + time '12:00')::timestamptz;
  v_age_days := current_date - p_performed_at;
  -- Serviço recente recupera; retroativo antigo não ressuscita ninguém.
  v_recovery := case when v_age_days < 30 then 'recuperado'
                     else 'inatividade_confirmada' end;

  -- 1) Fato comercial: comanda de serviço, origem registro_servico,
  --    nunca receita recuperada de campanha (1A).
  insert into public.appointments (
    merchant_id, contact_id, service_name, professional_name, status,
    revenue_cents, completed_at, sale_confirmed_at,
    origin, attribution_status, attribution_evidence,
    attribution_window_days, attribution_decided_at, idempotency_key)
  values (
    p_merchant_id, p_contact_id,
    case when v_professional is not null
         then v_service || ' — com ' || v_professional else v_service end,
    v_professional, 'realizado',
    v_value, v_stamp, case when v_value > 0 then v_stamp else null end,
    'registro_servico', 'nao_atribuida',
    jsonb_build_object('type', 'registro_servico'),
    30, v_stamp, v_key)
  returning id into v_appointment_id;

  -- 2) Espelho no histórico, ligado à comanda (ritmo/ficha leem daqui
  --    sem contar duas vezes).
  insert into public.service_history (
    merchant_id, contact_id, appointment_id, professional_name,
    service_name, performed_at, value_cents)
  values (
    p_merchant_id, p_contact_id, v_appointment_id, v_professional,
    v_service, p_performed_at, v_value)
  returning id into v_history_id;

  -- 3) Snapshot do cliente (próximo ciclo de retorno + selo).
  update public.contacts
  set last_service = v_service,
      last_visit_date = p_performed_at,
      last_visit_quality = 'confirmada',
      recovery_status = v_recovery,
      recovered_at = case when v_recovery = 'recuperado' then now()
                          else recovered_at end,
      professional_name = coalesce(v_professional, professional_name),
      expected_value_cents = case when v_value > 0 then v_value
                                  else expected_value_cents end
  where id = p_contact_id and merchant_id = p_merchant_id;

  -- 4) Selo novo também nos cadastros duplicados da mesma pessoa
  --    (mesmos últimos 8 dígitos, inclusive telefone sem DDD).
  if length(regexp_replace(coalesce(v_contact.phone, ''), '\D', '', 'g')) >= 8 then
    update public.contacts
    set recovery_status = v_recovery
    where merchant_id = p_merchant_id
      and id <> p_contact_id
      and length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 8
      and right(regexp_replace(phone, '\D', '', 'g'), 8)
        = right(regexp_replace(v_contact.phone, '\D', '', 'g'), 8);
  end if;

  return jsonb_build_object(
    'appointment_id', v_appointment_id,
    'service_history_id', v_history_id,
    'contact_id', p_contact_id,
    'already_registered', false);
end;
$$;

-- RPC interna do comerciante logado: nada de anon/PUBLIC (018).
revoke execute on function public.register_service(uuid, uuid, text, text, date, integer, text)
  from public, anon;
grant execute on function public.register_service(uuid, uuid, text, text, date, integer, text)
  to authenticated, service_role;
