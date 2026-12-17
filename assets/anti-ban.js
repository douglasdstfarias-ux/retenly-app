/* Retenly — proteções anti-banimento do número do comerciante.
   Regras puras (navegador + Node) usadas pela fila manual assistida e,
   no futuro, pela automação oficial: só autorizado, teto diário,
   aquecimento gradual, intervalo mínimo por cliente e pausa de
   segurança quando SAIR/negativas sobem. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.RetenlyAntiBan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const DEFAULTS = { dailyLimit: 50, cooldownDays: 15, batchLimit: 10 };
  const CAPS = { dailyLimit: 100, cooldownDays: 60, batchLimit: 25 };

  function clampInt(value, fallback, min, max) {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }
  function normalizeSettings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    return {
      dailyLimit: clampInt(s.dailyLimit, DEFAULTS.dailyLimit, 5, CAPS.dailyLimit),
      cooldownDays: clampInt(s.cooldownDays, DEFAULTS.cooldownDays, 7, CAPS.cooldownDays),
      batchLimit: clampInt(s.batchLimit, DEFAULTS.batchLimit, 1, CAPS.batchLimit),
    };
  }
  function timeOf(value) {
    const t = value ? new Date(value).getTime() : NaN;
    return Number.isFinite(t) ? t : null;
  }
  function sendTime(send) {
    return timeOf(send && (send.sent_at || send.responded_at || send.updated_at || send.created_at || send.scheduled_for));
  }
  function isSentStatus(status) {
    return ['enviado', 'respondido'].includes(String(status || '').toLowerCase());
  }
  function localDayKey(t) {
    const d = new Date(t);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* Aquecimento: número/negócio novo não sai disparando. O teto sobe com
     idade do negócio e histórico de envios; SAIR/reclamação freia a subida. */
  function warmupProfile(merchant, sends, replies, now) {
    const at = now || Date.now();
    const created = timeOf(merchant && merchant.created_at);
    const ageDays = created === null ? 999 : Math.max(0, Math.floor((at - created) / DAY));
    const sent = (sends || []).filter((s) => isSentStatus(s.status));
    const totalSent = sent.length;
    const sair = (replies || []).filter((r) => String(r.intent || '').toLowerCase() === 'sair').length;
    let stage, cap, label;
    if (ageDays < 3 || totalSent < 20) { stage = 1; cap = 10; label = 'começando (aquecimento)'; }
    else if (ageDays < 7 || totalSent < 50) { stage = 2; cap = 20; label = 'aquecendo'; }
    else if (ageDays < 14 || totalSent < 150) { stage = 3; cap = 35; label = 'quase aquecido'; }
    else { stage = 4; cap = CAPS.dailyLimit; label = 'aquecido'; }
    if (sair >= 3 && stage > 1) { stage -= 1; cap = [10, 10, 20, 35][stage]; label += ' — freado por pedidos de SAIR'; }
    return { stage, cap, ageDays, totalSent, sair, label };
  }

  function effectiveLimits(settings, merchant, sends, replies, now) {
    const s = normalizeSettings(settings);
    const warm = warmupProfile(merchant, sends, replies, now);
    const dailyLimit = Math.min(s.dailyLimit, warm.cap);
    const batchLimit = Math.min(s.batchLimit, dailyLimit, CAPS.batchLimit);
    return { settings: s, warmup: warm, dailyLimit, batchLimit, cooldownDays: s.cooldownDays };
  }

  function dailyUsage(sends, now) {
    const at = now || Date.now();
    const today = localDayKey(at);
    let sentToday = 0, pending = 0;
    (sends || []).forEach((s) => {
      const st = String(s.status || '').toLowerCase();
      if (st === 'pendente') pending += 1;
      else if (isSentStatus(st)) {
        const t = sendTime(s);
        if (t !== null && localDayKey(t) === today) sentToday += 1;
      }
    });
    return { sentToday, pending, reserved: sentToday + pending };
  }

  function lastContactById(sends) {
    const map = new Map();
    (sends || []).forEach((s) => {
      if (!isSentStatus(s.status)) return;
      const t = sendTime(s);
      if (t === null) return;
      const prev = map.get(s.contact_id);
      if (!prev || t > prev) map.set(s.contact_id, t);
    });
    return map;
  }
  function pendingContactIds(sends) {
    const ids = new Set();
    (sends || []).forEach((s) => {
      if (String(s.status || '').toLowerCase() === 'pendente') ids.add(s.contact_id);
    });
    return ids;
  }

  /* Elegibilidade de um cliente para ser chamado. Sem botão de forçar:
     pendente e SAIR nunca entram; chamado há pouco espera o intervalo. */
  function contactEligibility(contact, ctx) {
    const c = ctx || {};
    const now = c.now || Date.now();
    const cooldownDays = clampInt(c.cooldownDays, DEFAULTS.cooldownDays, 7, CAPS.cooldownDays);
    const consent = String((contact && contact.consent_status) || 'pendente').toLowerCase();
    if (consent === 'optout') return { ok: false, reason: 'sair', message: 'Pediu SAIR — nunca entra na fila.' };
    if (consent !== 'autorizado') return { ok: false, reason: 'pendente', message: 'Autorização pendente — só entra depois de autorizar.' };
    if (c.pendingIds && c.pendingIds.has(contact.id)) return { ok: false, reason: 'na-fila', message: 'Já está na fila pendente.' };
    const last = c.lastContact && c.lastContact.get(contact.id);
    if (last) {
      const days = Math.floor((now - last) / DAY);
      if (days < cooldownDays) {
        return { ok: false, reason: 'recente', daysSince: days, waitDays: cooldownDays - days,
          message: 'Chamado há ' + days + ' dia(s) — espera ' + (cooldownDays - days) + ' dia(s) para não incomodar.' };
      }
    }
    return { ok: true, reason: 'ok', message: 'Autorizado e fora do intervalo de espera.' };
  }

  function negativeIntent(intent) {
    return ['sair', 'nao_agora', 'motivo'].includes(String(intent || '').toLowerCase());
  }

  /* Pausa de segurança: SAIR acima de 2% (com base mínima), 3+ SAIR na
     campanha ou 3 negativas seguidas pausam os envios até revisão manual.
     `acknowledgedAt` (revisão confirmada pelo comerciante) zera a conta. */
  function safetyPause(replies, sends, options) {
    const opts = options || {};
    const ack = timeOf(opts.acknowledgedAt) || 0;
    // Janela de 30 dias: negativa antiga não pausa para sempre. Sem data
    // conhecida, a resposta não entra na conta (não dá para provar que é
    // recente) — o ack da revisão continua zerando o que veio antes.
    const now = opts.now || Date.now();
    const windowStart = now - 30 * DAY;
    const sendCampaign = new Map((sends || []).map((s) => [s.id, s.campaign_id]));
    const relevant = (replies || [])
      .filter((r) => {
        if (opts.campaignId) {
          const cid = r.campaign_id || sendCampaign.get(r.send_id);
          if (cid && cid !== opts.campaignId) return false;
        }
        const t = timeOf(r.created_at);
        return t !== null && t > ack && t >= windowStart;
      })
      .slice()
      .sort((a, b) => (timeOf(a.created_at) || 0) - (timeOf(b.created_at) || 0));
    const sair = relevant.filter((r) => String(r.intent || '').toLowerCase() === 'sair').length;
    let streak = 0, maxStreak = 0;
    relevant.forEach((r) => {
      streak = negativeIntent(r.intent) ? streak + 1 : 0;
      if (streak > maxStreak) maxStreak = streak;
    });
    const sentCount = (sends || []).filter((s) => {
      if (!isSentStatus(s.status)) return false;
      if (opts.campaignId && s.campaign_id !== opts.campaignId) return false;
      const t = sendTime(s);
      return t !== null && t > ack && t >= windowStart;
    }).length;
    const base = Math.max(relevant.length, Math.min(sentCount, relevant.length * 4));
    const sairRate = base ? sair / base : 0;
    const reasons = [];
    if (sair >= 3) reasons.push(sair + ' pedidos de SAIR');
    if (base >= 20 && sairRate > 0.02) reasons.push('SAIR em ' + Math.round(sairRate * 100) + '% das respostas (acima de 2%)');
    if (maxStreak >= 3) reasons.push(maxStreak + ' respostas negativas seguidas');
    return {
      paused: reasons.length > 0,
      reasons,
      sair,
      replies: relevant.length,
      sairRate,
      negativeStreak: maxStreak,
      message: reasons.length
        ? 'Envios pausados para proteger seu número: ' + reasons.join(' · ') +
          '. Revise a mensagem e a base (só quem autorizou) antes de continuar.'
        : '',
    };
  }

  /* Quantos ainda podem entrar na fila hoje, já descontando enviados e
     pendentes reservados, lote pequeno e pausa de segurança. */
  function queueAllowance(limits, usage, safety) {
    if (safety && safety.paused) return { allowed: 0, remainingToday: 0, paused: true, message: safety.message };
    const remainingToday = Math.max(0, limits.dailyLimit - (usage ? usage.reserved : 0));
    const allowed = Math.min(limits.batchLimit, remainingToday);
    return {
      allowed,
      remainingToday,
      paused: remainingToday === 0,
      message: remainingToday === 0
        ? 'Limite de hoje atingido (' + limits.dailyLimit + ' chamadas). A fila pausa até amanhã para proteger seu número de bloqueio.'
        : '',
    };
  }

  return {
    DEFAULTS, CAPS, normalizeSettings, warmupProfile, effectiveLimits,
    dailyUsage, lastContactById, pendingContactIds, contactEligibility,
    safetyPause, queueAllowance,
  };
});
