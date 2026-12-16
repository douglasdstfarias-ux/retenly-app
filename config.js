// Configuração pública do Retenly. A publishable key pode ir no frontend; a segurança é o RLS.
window.RETENLY_CONFIG = {
  supabaseUrl: "https://laaewdnfzxozgzlmrffp.supabase.co",
  supabaseAnonKey: "sb_publishable_VPGr7MFuDxswFpmNX8mi-g_PN_AbxlJ",
  supportWhatsApp: "5581979050902",
  // Chave pública VAPID do push (a privada fica só como secret no Supabase)
  vapidPublicKey: "BGei7xHFS0Mb3TSsRKGArwPPYdjvzLMAZoVDb1Y1MbcNz7Bp-_KceYdH9jxKPqnaRM4RT__Zxd2d7i0mKo_mNHQ"
};
