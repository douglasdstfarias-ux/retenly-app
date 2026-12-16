// Classificação de intenções das respostas — mesma lógica do painel (index.html),
// compartilhada pelas Edge Functions do WhatsApp.

export type ReplyIntent =
  | "quer_agendar"
  | "preco"
  | "duvida"
  | "nao_agora"
  | "agradecimento"
  | "motivo"
  | "sair"
  | "outra";

export function normalizeText(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function digits(value: string): string {
  return String(value || "").replace(/\D/g, "");
}

// Telefone brasileiro no formato internacional que a Meta usa (55 + DDD + número).
export function normalizePhoneBR(value: string): string {
  let d = digits(value);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = "55" + d;
  return d;
}

// Variantes para procurar o contato no banco (com/sem 55, com/sem nono dígito).
export function phoneVariants(value: string): string[] {
  const full = normalizePhoneBR(value);
  const variants = new Set<string>([full]);
  if (full.startsWith("55")) variants.add(full.slice(2));
  // Celular BR: 55 + DDD + 9 + 8 dígitos. Alguns cadastros antigos não têm o 9.
  if (full.length === 13 && full[4] === "9") {
    variants.add(full.slice(0, 4) + full.slice(5));
    variants.add(full.slice(2, 4) + full.slice(5));
  }
  if (full.length === 12) {
    variants.add(full.slice(0, 4) + "9" + full.slice(4));
  }
  return [...variants].filter(Boolean);
}

const MOTIVO =
  /\b(mudei|me mudei|viajando|viagem|doente|doenca|sem dinheiro|sem grana|aperto|desempregad|fiz em outro|fui em outro|ja fiz|ja cortei|ja resolvi|nao moro mais|longe|gravida|gestante|operacao|cirurgia|internad)/;

export function classifyReply(raw: string): ReplyIntent {
  const t = normalizeText(raw);
  const clean = t.replace(/[.!?]+$/, "").trim();
  if (!clean) return "outra";

  // SAIR explícito sempre vence: nunca tratar opt-out como interesse.
  if (
    /\b(sair|para de mandar|parar de mandar|nao quero receber|nao me manda mais|cancela meu cadastro|remover meu numero|descadastrar|pare de enviar)\b/
      .test(t)
  ) return "sair";

  const naoAgora = /^(nao)$/.test(clean) ||
    /\b(nao quero|depois eu vejo|agora nao|outro dia|nao posso|nao pode|nao consigo|nao tenho horario|hoje nao|amanha nao|semana que vem eu vejo|mes que vem)\b/
      .test(t);
  const alternativa =
    /(?:^|[\s,])(mas|porem|so)(?:[\s,]|$)[^.]*\b(quero|pode|consigo|segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t) ||
    /\b(quero|marca|marcar|agendar)\b[^.]*\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha)\b/
      .test(t);
  if (naoAgora && alternativa) return "quer_agendar";

  if (
    /^(sim|sim quero|quero sim|pode|pode marcar|beleza|ok|vamos|marca|agenda|fechado|isso|claro|com certeza|bora|quero)$/
      .test(clean)
  ) return "quer_agendar";
  if (
    /\b(sim quero|quero sim|pode marcar|com certeza|quero agendar|quero marcar|pode reservar|reserva pra mim|reserva para mim)\b/
      .test(t)
  ) return "quer_agendar";
  if (/\b(marcar|agendar|reservar|quero um horario)\b/.test(t) && !naoAgora) {
    return "quer_agendar";
  }

  const agradecimento =
    /\b(obrigado|obrigada|agradeco|valeu|muito obrigado|muito obrigada)\b/.test(t);
  const motivo = MOTIVO.test(t);
  if (
    agradecimento &&
    (motivo || /\b(mas|porem|mesmo assim|nao vou|nao quero|nao preciso)\b/.test(t))
  ) return "agradecimento";
  if (motivo) return "motivo";
  if (agradecimento) return "agradecimento";
  if (naoAgora) return "nao_agora";
  if (/(quanto custa|qual o valor|qual valor|preco|valor|quanto fica|quanto e)/.test(t)) {
    return "preco";
  }
  if (/(quero|horario|amanha|sabado|tem vaga|pode ser|tem horario)/.test(t)) {
    return "quer_agendar";
  }
  if (
    /(\?|onde fica|endereco|que horas|abre|fecha|funciona|aceita|pix|cartao|como faco|duvida|informacao)/
      .test(t)
  ) return "duvida";
  return "outra";
}
