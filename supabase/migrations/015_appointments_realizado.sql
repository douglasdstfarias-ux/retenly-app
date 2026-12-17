-- Retenly — appointments aceita status 'realizado' (015)
-- Causa do bug "registrei serviço e Receita de serviços ficou R$ 0":
-- a constraint antiga de status recusava 'realizado', o app caía no
-- fallback 'atendido' zerado e o valor dependia só do service_history.
-- O app já preserva o valor no fallback; esta migração libera o status
-- certo para o registro nascer como serviço realizado. Idempotente.

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.appointments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.appointments drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.appointments
  add constraint appointments_status_check
  check (status in ('agendado', 'confirmado', 'atendido', 'cancelado', 'realizado'));
