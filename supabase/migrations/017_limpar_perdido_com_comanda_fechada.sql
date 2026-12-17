-- Retenly — limpar marcação antiga "perdido" de quem já tem comanda
-- fechada (017). Causa: receita subia, mas o selo do cliente continuava
-- Perdido, principalmente em cadastro duplicado (telefone sem DDD ou
-- diferente) que a classificação não ligava ao cadastro da comanda.
-- Idempotente: só mexe em quem ainda está marcado perdido/lost.

alter table public.contacts
  add column if not exists recovery_status text,
  add column if not exists recovered_at timestamptz;

update public.contacts c
set recovery_status = 'recuperado',
    recovered_at = coalesce(c.recovered_at, f.closed_at),
    last_visit_date = greatest(
      coalesce(c.last_visit_date, f.closed_at::date),
      f.closed_at::date
    )
from (
  select c2.merchant_id,
         right(regexp_replace(coalesce(c2.phone, ''), '\D', '', 'g'), 8) as tail,
         max(coalesce(a.completed_at, a.sale_confirmed_at, a.updated_at, a.created_at)) as closed_at
  from public.appointments a
  join public.contacts c2 on c2.id = a.contact_id
  where a.status in ('atendido', 'realizado')
     or (a.status = 'confirmado' and a.completed_at is not null)
  group by c2.merchant_id,
           right(regexp_replace(coalesce(c2.phone, ''), '\D', '', 'g'), 8)
) f
where lower(coalesce(c.recovery_status, '')) in ('perdido', 'lost')
  and c.merchant_id = f.merchant_id
  and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 8
  and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = f.tail
  and f.closed_at is not null;
