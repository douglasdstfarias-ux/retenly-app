// Retenly — guarda de envio da automação (servidor).
// Regras que NÃO dependem da tela: só autorizado recebe (pendente e
// SAIR bloqueiam), SAIR vale para a pessoa (duplicado com/sem 9 fora) e
// franquia debita antes de enviar — sem saldo, sem envio. Se a RPC da
// migration 024 não existir, falha fechado: nunca automação ilimitada.

export function personPhoneKey(phone: unknown): string {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11 && d[2] === "9") d = d.slice(0, 2) + d.slice(3);
  return d.length >= 10 ? d : "";
}

function phoneTail(phone: unknown): string {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length >= 8 ? d.slice(-8) : "";
}

function isShortPhone(phone: unknown): boolean {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length >= 8 && d.length <= 9;
}

export function samePersonPhone(a: unknown, b: unknown): boolean {
  const ka = personPhoneKey(a);
  const kb = personPhoneKey(b);
  if (ka && kb) return ka === kb;
  if (isShortPhone(a) || isShortPhone(b)) {
    const ta = phoneTail(a);
    return !!ta && ta === phoneTail(b);
  }
  return false;
}

export interface AutomationContact {
  id: string;
  phone: string;
  consent_status: string | null;
}

// deno-lint-ignore no-explicit-any
type SupabaseLike = any;

export async function checkAutomationContact(
  supabase: SupabaseLike,
  merchantId: string,
  contactId: string,
): Promise<
  | { ok: true; contact: AutomationContact }
  | { ok: false; status: number; error: string }
> {
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, phone, consent_status")
    .eq("id", contactId)
    .eq("merchant_id", merchantId)
    .maybeSingle();
  if (!contact) return { ok: false, status: 404, error: "contato não encontrado" };

  // SAIR da pessoa: qualquer duplicado (com/sem 9, sem DDD) em opt-out
  // bloqueia o envio para todos os cadastros dela.
  const { data: siblings } = await supabase
    .from("contacts")
    .select("id, phone, consent_status")
    .eq("merchant_id", merchantId)
    .eq("consent_status", "optout");
  const optedOut = (siblings || []).some((c: AutomationContact) =>
    samePersonPhone(c.phone, contact.phone)
  );
  if (optedOut || contact.consent_status === "optout") {
    return {
      ok: false,
      status: 409,
      error: "contato pediu SAIR (opt-out); envio bloqueado",
    };
  }
  if (contact.consent_status !== "autorizado") {
    return {
      ok: false,
      status: 409,
      error: "autorização pendente; só autorizado recebe automação",
    };
  }
  return { ok: true, contact };
}

export async function consumeAutomationMessage(
  supabase: SupabaseLike,
  merchantId: string,
): Promise<
  | { ok: true; remaining: number }
  | { ok: false; status: number; error: string }
> {
  const { data, error } = await supabase.rpc("consume_automation_message", {
    p_merchant_id: merchantId,
  });
  if (error) {
    // Migration 024 ainda não executada ou RPC indisponível: falha
    // fechado. Enviar sem debitar seria automação ilimitada.
    return {
      ok: false,
      status: 503,
      error:
        "franquia de automação não ativada no servidor (migration 024); envio bloqueado",
    };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.allowed) {
    const reason = row?.reason || "sem_saldo";
    return {
      ok: false,
      status: 402,
      error: reason === "plano_sem_automacao"
        ? "plano sem automação; envio bloqueado"
        : reason === "sem_assinatura"
        ? "sem assinatura de automação; envio bloqueado"
        : "saldo de mensagens de automação esgotado; envio bloqueado",
    };
  }
  return { ok: true, remaining: Number(row.remaining || 0) };
}

export async function refundAutomationMessage(
  supabase: SupabaseLike,
  merchantId: string,
): Promise<void> {
  try {
    await supabase.rpc("refund_automation_message", {
      p_merchant_id: merchantId,
    });
  } catch (_e) {
    // Estorno é best-effort; o débito registrado no livro permite ajuste.
  }
}
