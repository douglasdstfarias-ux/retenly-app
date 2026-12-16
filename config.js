// Configuração pública do Retenly. A publishable key pode ir no frontend; a segurança é o RLS.
window.RETENLY_CONFIG = {
  supabaseUrl: "https://laaewdnfzxozgzlmrffp.supabase.co",
  supabaseAnonKey: "sb_publishable_VPGr7MFuDxswFpmNX8mi-g_PN_AbxlJ",
  supportWhatsApp: "5581979050902",
  // Chave pública VAPID do push (a privada fica só como secret no Supabase)
  vapidPublicKey: "BGXmsHk1Xp15QSsFvLkJul0Wc4ktFXwtHiliyvBsVZukvspW_SZVeVOsspcopb_5xdmsBfNe2dPk4aSaM86sGcQ"
};
