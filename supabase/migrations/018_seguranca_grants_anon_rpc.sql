-- Retenly — segurança 1A (018): revogar grant direto de anon nas tabelas
-- e restringir EXECUTE das RPCs por papel. Executada em produção em
-- 17/12/2026 com autorização de Douglas. Fluxo público segue só pelas
-- RPCs públicas validadas. Idempotente.

revoke all on table
  public.activity_events, public.appointments, public.campaigns,
  public.contacts, public.merchant_members, public.merchants,
  public.profiles, public.push_delivery_logs, public.push_subscriptions,
  public.referrals, public.replies, public.sends, public.service_history,
  public.support_tickets, public.whatsapp_events, public.whatsapp_numbers
from anon;

-- RPCs administrativas/internas: sem execução anônima.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'admin_create_merchant_invite','admin_merchant_metrics',
        'admin_register_subscription_payment','can_access_merchant',
        'create_merchant_for_current_user','create_merchant_with_invite',
        'get_billing_instructions','handle_new_user','is_admin',
        'notify_hot_reply','preserve_contact_optout','touch_updated_at')
  loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;

-- Públicas mantidas para anon (captação/convite com validação própria):
-- capture_public_contact, public_capture_merchant, public_invite_info.
