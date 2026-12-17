-- Retenly — franquia de automação com débito atômico (024)
-- A .27 só exibia o saldo. Agora o servidor debita antes de enviar e
-- bloqueia sem saldo / fora do plano automação. Automação NUNCA ilimitada.
-- Executar no Supabase antes de republicar kapso-send/whatsapp-send:
-- sem esta migration as funções falham fechado (503), não enviam.

create or replace function public.consume_automation_message(p_merchant_id uuid)
returns table (allowed boolean, remaining integer, reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.subscriptions%rowtype;
begin
  select * into v_sub
  from public.subscriptions
  where merchant_id = p_merchant_id
  limit 1
  for update;

  if not found then
    return query select false, 0, 'sem_assinatura'::text;
    return;
  end if;

  if coalesce(v_sub.plan_code, 'manual') <> 'automacao' then
    return query select false, 0, 'plano_sem_automacao'::text;
    return;
  end if;

  if coalesce(v_sub.automation_used_cycle, 0)
       >= coalesce(v_sub.automation_included_messages, 0)
          + coalesce(v_sub.automation_extra_balance, 0) then
    return query select false, 0, 'sem_saldo'::text;
    return;
  end if;

  update public.subscriptions
  set automation_used_cycle = coalesce(automation_used_cycle, 0) + 1
  where id = v_sub.id;

  insert into public.message_balance_ledger (merchant_id, kind, messages, notes)
  values (p_merchant_id, 'uso', -1, 'Mensagem de automação debitada antes do envio');

  return query select true,
    (coalesce(v_sub.automation_included_messages, 0)
     + coalesce(v_sub.automation_extra_balance, 0)
     - coalesce(v_sub.automation_used_cycle, 0) - 1)::integer,
    'ok'::text;
end;
$$;

-- Estorno quando o provedor recusa depois do débito: saldo volta e o
-- livro registra o ajuste. Nunca deixa usado negativo.
create or replace function public.refund_automation_message(p_merchant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id
  from public.subscriptions
  where merchant_id = p_merchant_id
  limit 1
  for update;

  if v_id is null then
    return;
  end if;

  update public.subscriptions
  set automation_used_cycle = greatest(0, coalesce(automation_used_cycle, 0) - 1)
  where id = v_id;

  insert into public.message_balance_ledger (merchant_id, kind, messages, notes)
  values (p_merchant_id, 'ajuste', 1, 'Estorno: provedor recusou o envio após o débito');
end;
$$;

-- Só o servidor (service_role das Edge Functions) debita/estorna.
revoke all on function public.consume_automation_message(uuid) from public, anon, authenticated;
revoke all on function public.refund_automation_message(uuid) from public, anon, authenticated;
grant execute on function public.consume_automation_message(uuid) to service_role;
grant execute on function public.refund_automation_message(uuid) to service_role;
