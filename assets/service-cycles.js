// Retenly — ciclos de retorno por serviço (MVP "retornos por serviço").
// Módulo puro, sem dependência de DOM/Supabase: roda no navegador
// (window.RetenlyServiceCycles) e nos testes Node (module.exports).
(function (global) {
  'use strict';

  // Catálogo padrão de ciclos. cycleDays = dias esperados até o cliente
  // precisar voltar; returnLabel = a chamada específica daquele retorno.
  // aliases são comparados sem acento/caixa; o alias mais longo vence
  // (ex.: "corte e barba" ganha de "corte").
  var SERVICE_CYCLES = [
    // Beleza / salão
    { key: 'progressiva', label: 'Progressiva', article: 'a', cycleDays: 60, returnLabel: 'o retoque de raiz', aliases: ['progressiva', 'escova progressiva', 'alisamento', 'definitiva'] },
    { key: 'selagem', label: 'Selagem / botox capilar', article: 'a', cycleDays: 45, returnLabel: 'a manutenção do tratamento', aliases: ['selagem', 'botox capilar', 'botox', 'blindagem'] },
    { key: 'coloracao', label: 'Coloração / tintura', article: 'a', cycleDays: 35, returnLabel: 'o retoque da cor', aliases: ['coloracao', 'tintura', 'tinta', 'retoque de raiz', 'raiz'] },
    { key: 'mechas', label: 'Mechas / luzes', article: 'as', cycleDays: 60, returnLabel: 'o retoque das mechas', aliases: ['mechas', 'luzes', 'balayage', 'ombré', 'ombre'] },
    { key: 'corte-barba', label: 'Corte e barba', article: 'o', cycleDays: 20, returnLabel: 'o corte e a barba', aliases: ['corte e barba', 'corte + barba', 'corte barba', 'combo'] },
    { key: 'corte', label: 'Corte de cabelo', article: 'o', cycleDays: 25, returnLabel: 'o próximo corte', aliases: ['corte', 'corte de cabelo', 'cabelo', 'degrade', 'degradê'] },
    { key: 'barba', label: 'Barba', article: 'a', cycleDays: 14, returnLabel: 'a barba', aliases: ['barba', 'barboterapia'] },
    { key: 'escova', label: 'Escova / hidratação', article: 'a', cycleDays: 15, returnLabel: 'a escova', aliases: ['escova', 'hidratacao', 'hidratação', 'tratamento capilar', 'reconstrucao'] },
    { key: 'manicure', label: 'Manicure / unhas', article: 'a', cycleDays: 15, returnLabel: 'as unhas', aliases: ['manicure', 'unha', 'unhas', 'esmalte', 'alongamento de unha'] },
    { key: 'pedicure', label: 'Pedicure', article: 'a', cycleDays: 20, returnLabel: 'o pedicure', aliases: ['pedicure', 'pe', 'pé'] },
    { key: 'sobrancelha', label: 'Sobrancelha', article: 'a', cycleDays: 20, returnLabel: 'o design de sobrancelha', aliases: ['sobrancelha', 'design de sobrancelha', 'henna'] },
    { key: 'cilios', label: 'Cílios', article: 'os', cycleDays: 20, returnLabel: 'a manutenção dos cílios', aliases: ['cilios', 'cílios', 'extensao de cilios', 'lash'] },
    { key: 'depilacao', label: 'Depilação', article: 'a', cycleDays: 25, returnLabel: 'a depilação', aliases: ['depilacao', 'depilação', 'cera'] },
    // Estética
    { key: 'limpeza-pele', label: 'Limpeza de pele', article: 'a', cycleDays: 30, returnLabel: 'a limpeza de pele', aliases: ['limpeza de pele', 'limpeza facial'] },
    { key: 'peeling', label: 'Peeling', article: 'o', cycleDays: 30, returnLabel: 'a próxima sessão de peeling', aliases: ['peeling'] },
    { key: 'massagem', label: 'Massagem', article: 'a', cycleDays: 30, returnLabel: 'a massagem', aliases: ['massagem', 'drenagem', 'drenagem linfatica'] },
    { key: 'estetica-corporal', label: 'Tratamento corporal', article: 'o', cycleDays: 15, returnLabel: 'a próxima sessão', aliases: ['radiofrequencia', 'criolipolise', 'lipo sem corte', 'tratamento corporal'] },
    // Pet
    { key: 'banho-pet', label: 'Banho pet', article: 'o', cycleDays: 15, returnLabel: 'o banho do seu pet', aliases: ['banho', 'banho pet', 'banho e tosa'] },
    { key: 'tosa-pet', label: 'Tosa pet', article: 'a', cycleDays: 30, returnLabel: 'a tosa do seu pet', aliases: ['tosa'] },
    { key: 'vermifugo-pet', label: 'Vermífugo pet', article: 'o', cycleDays: 90, returnLabel: 'o vermífugo do seu pet', aliases: ['vermifugo', 'vermífugo'] },
    { key: 'vacina-pet', label: 'Vacina pet', article: 'a', cycleDays: 365, returnLabel: 'a vacina anual do seu pet', aliases: ['vacina', 'v10', 'antirrabica'] },
    // Oficina / lava-jato
    { key: 'troca-oleo', label: 'Troca de óleo', article: 'a', cycleDays: 90, returnLabel: 'a troca de óleo', aliases: ['troca de oleo', 'troca de óleo', 'oleo', 'óleo'] },
    { key: 'revisao-carro', label: 'Revisão do carro', article: 'a', cycleDays: 180, returnLabel: 'a revisão do carro', aliases: ['revisao', 'revisão', 'revisao completa'] },
    { key: 'alinhamento', label: 'Alinhamento / balanceamento', article: 'o', cycleDays: 90, returnLabel: 'o alinhamento', aliases: ['alinhamento', 'balanceamento', 'geometria'] },
    { key: 'lavagem-carro', label: 'Lavagem do carro', article: 'a', cycleDays: 15, returnLabel: 'a lavagem do carro', aliases: ['lavagem', 'lava jato', 'lava-jato', 'higienizacao'] },
    // Restaurante / loja
    { key: 'almoco', label: 'Almoço', article: 'o', cycleDays: 14, returnLabel: 'aquele almoço', aliases: ['almoco', 'almoço', 'refeicao', 'marmita'] },
    { key: 'pizza', label: 'Pizza', article: 'a', cycleDays: 21, returnLabel: 'aquela pizza', aliases: ['pizza'] },
    { key: 'compra-loja', label: 'Compra na loja', article: 'a', cycleDays: 45, returnLabel: 'as novidades da loja', aliases: ['compra', 'roupa', 'calcado', 'calçado'] }
  ];

  function normalizeServiceName(value) {
    return String(value || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map(function (w) { return w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w; })
      .join(' ');
  }

  // Remove o sufixo "— com Profissional" gravado em appointments.service_name.
  function splitServiceAndProfessional(serviceName) {
    var raw = String(serviceName || '').trim();
    var m = raw.match(/^(.*?)\s*[—–-]\s*com\s+(.+)$/i);
    if (m) return { service: m[1].trim(), professional: m[2].trim() };
    return { service: raw, professional: '' };
  }

  function findServiceCycle(serviceName) {
    var name = normalizeServiceName(splitServiceAndProfessional(serviceName).service);
    if (!name) return null;
    var padded = ' ' + name + ' ';
    var best = null;
    SERVICE_CYCLES.forEach(function (entry) {
      entry.aliases.forEach(function (alias) {
        var a = normalizeServiceName(alias);
        if (!a) return;
        var hit = name === a || padded.indexOf(' ' + a + ' ') !== -1;
        if (hit && (!best || a.length > best.aliasLength)) {
          best = { entry: entry, aliasLength: a.length };
        }
      });
    });
    return best ? best.entry : null;
  }

  function parseDateOnly(value) {
    if (!value) return null;
    var s = String(value).slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return isNaN(d) ? null : d;
  }

  function daysBetween(fromValue, toValue) {
    var from = parseDateOnly(fromValue);
    var to = toValue instanceof Date
      ? new Date(Date.UTC(toValue.getFullYear(), toValue.getMonth(), toValue.getDate()))
      : parseDateOnly(toValue) || parseDateOnly(new Date().toISOString());
    if (!from || !to) return null;
    return Math.floor((to - from) / 86400000);
  }

  // Status do retorno de um contato. Retorna null quando não dá para
  // calcular (sem serviço reconhecido ou sem data válida).
  function serviceReturnStatus(contact, today) {
    if (!contact) return null;
    var cycle = findServiceCycle(contact.last_service);
    if (!cycle) return null;
    var daysSince = daysBetween(contact.last_visit_date, today);
    if (daysSince === null || daysSince < 0) return null;
    var dueInDays = cycle.cycleDays - daysSince;
    var status = dueInDays <= 0 ? 'vencido' : (dueInDays <= 7 ? 'vencendo' : 'em_dia');
    return {
      cycle: cycle,
      serviceName: splitServiceAndProfessional(contact.last_service).service,
      professional: contact.professional_name || splitServiceAndProfessional(contact.last_service).professional || '',
      lastDate: String(contact.last_visit_date).slice(0, 10),
      daysSince: daysSince,
      cycleDays: cycle.cycleDays,
      dueInDays: dueInDays,
      overdueDays: Math.max(0, -dueInDays),
      status: status
    };
  }

  var STATUS_RANK = { vencido: 0, vencendo: 1, em_dia: 2 };

  // Lista priorizada: só autorizados (nunca opt-out), vencidos primeiro.
  // historyRows/appointments opcionais enriquecem serviço/profissional/data
  // quando são mais recentes que o snapshot em contacts.
  function buildServiceReturns(contacts, options) {
    options = options || {};
    var today = options.today || new Date();
    var latestByContact = {};
    function consider(row, service, professional, date) {
      if (!row || !row.contact_id || !service || !date) return;
      var prev = latestByContact[row.contact_id];
      if (!prev || String(date) > String(prev.date)) {
        latestByContact[row.contact_id] = { service: service, professional: professional || '', date: String(date).slice(0, 10) };
      }
    }
    (options.history || []).forEach(function (h) {
      consider(h, h.service_name, h.professional_name, h.performed_at || h.created_at);
    });
    var appointmentByContact = {};
    (options.appointments || []).forEach(function (a) {
      if (String(a.status || '').toLowerCase() === 'cancelado') return;
      var parts = splitServiceAndProfessional(a.service_name);
      if (normalizeServiceName(parts.service) === 'retorno retenly') return;
      // created_at é a data do registro, não a do serviço: appointment só
      // define serviço/data quando o contato ainda não tem snapshot;
      // senão ele apenas preenche o profissional (ver abaixo).
      var prev = appointmentByContact[a.contact_id];
      var date = a.performed_at || a.completed_at || a.created_at;
      if (!prev || String(date) > String(prev.date)) {
        appointmentByContact[a.contact_id] = { service: parts.service, professional: a.professional_name || parts.professional || '', date: String(date || '').slice(0, 10) };
      }
    });

    return (contacts || [])
      .filter(function (c) { return c && c.consent_status === 'autorizado'; })
      .map(function (c) {
        var latest = latestByContact[c.id];
        var enriched = c;
        if (latest && (!c.last_visit_date || latest.date >= String(c.last_visit_date).slice(0, 10))) {
          enriched = Object.assign({}, c, {
            last_service: latest.service,
            last_visit_date: latest.date,
            professional_name: latest.professional || c.professional_name || ''
          });
        }
        var appt = appointmentByContact[c.id];
        if (appt && !enriched.last_service && !enriched.last_visit_date) {
          enriched = Object.assign({}, enriched, {
            last_service: appt.service,
            last_visit_date: appt.date,
            professional_name: appt.professional || enriched.professional_name || ''
          });
        } else if (appt && appt.professional && !enriched.professional_name
          && normalizeServiceName(appt.service) === normalizeServiceName(splitServiceAndProfessional(enriched.last_service).service)) {
          enriched = Object.assign({}, enriched, { professional_name: appt.professional });
        }
        var ret = serviceReturnStatus(enriched, today);
        return ret ? { contact: enriched, ret: ret } : null;
      })
      .filter(Boolean)
      .sort(function (a, b) {
        return STATUS_RANK[a.ret.status] - STATUS_RANK[b.ret.status]
          || b.ret.overdueDays - a.ret.overdueDays
          || a.ret.dueInDays - b.ret.dueInDays
          || String(a.contact.name || '').localeCompare(String(b.contact.name || ''), 'pt-BR');
      });
  }

  function timePhrase(daysSince) {
    if (daysSince >= 45) {
      var months = Math.max(2, Math.round(daysSince / 30));
      return months + ' meses';
    }
    if (daysSince >= 14) return Math.round(daysSince / 7) + ' semanas';
    if (daysSince === 1) return '1 dia';
    return daysSince + ' dias';
  }

  // Mensagem personalizada citando serviço, profissional e retorno específico.
  function serviceReturnMessage(contact, ret, merchant) {
    merchant = merchant || {};
    var first = String(contact.name || '').split(' ')[0] || 'tudo bem';
    var cycle = ret.cycle;
    var possessive = cycle.article === 'a' ? 'da sua' : cycle.article === 'as' ? 'das suas' : cycle.article === 'os' ? 'dos seus' : 'do seu';
    var serviceLabel = String(ret.serviceName || cycle.label).toLowerCase();
    var professional = ret.professional ? ' com ' + ret.professional : '';
    var business = merchant.business_name ? ' Aqui é do ' + merchant.business_name + '.' : '';
    var booking = merchant.booking_url ? ' Agenda aqui: ' + merchant.booking_url : '';
    return 'Oi, ' + first + '!' + business
      + ' Já faz ' + timePhrase(ret.daysSince) + ' ' + possessive + ' ' + serviceLabel + professional
      + ' — que tal agendar ' + cycle.returnLabel + ' essa semana?'
      + ' Responde ' + (merchant.booking_keyword || 'QUERO') + ' que eu te passo os horários.' + booking
      + ' Se não quiser receber, responde ' + (merchant.optout_keyword || 'SAIR') + '.';
  }

  var api = {
    SERVICE_CYCLES: SERVICE_CYCLES,
    normalizeServiceName: normalizeServiceName,
    splitServiceAndProfessional: splitServiceAndProfessional,
    findServiceCycle: findServiceCycle,
    daysBetween: daysBetween,
    serviceReturnStatus: serviceReturnStatus,
    buildServiceReturns: buildServiceReturns,
    timePhrase: timePhrase,
    serviceReturnMessage: serviceReturnMessage
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RetenlyServiceCycles = api;
})(typeof window !== 'undefined' ? window : globalThis);
