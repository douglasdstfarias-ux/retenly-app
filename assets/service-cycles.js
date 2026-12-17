// Retenly — ciclos de retorno por serviço, POR SEGMENTO do negócio.
// Barbearia é barbearia, salão é salão, pet shop é pet shop: cada segmento
// tem serviços próprios, ciclo de retorno, chamada específica e rótulo do
// profissional. Módulo puro, sem DOM/Supabase: roda no navegador
// (window.RetenlyServiceCycles) e nos testes Node (module.exports).
(function (global) {
  'use strict';

  function S(key, label, article, cycleDays, returnLabel, aliases) {
    return { key: key, label: label, article: article, cycleDays: cycleDays, returnLabel: returnLabel, aliases: aliases };
  }

  // ---- Perfis por segmento -------------------------------------------------
  // cycleDays = dias esperados até o cliente precisar voltar;
  // returnLabel = a chamada específica daquele retorno;
  // aliases são comparados sem acento/caixa/plural; o alias mais longo vence
  // (ex.: "corte e barba" ganha de "corte", "banho e tosa" ganha de "banho").
  var SEGMENT_PROFILES = {
    barbearia: {
      key: 'barbearia', label: 'Barbearia',
      professionalLabel: 'barbeiro', professionalExample: 'Ex.: Douglas',
      defaultCycleDays: 25,
      example: 'Ex.: João cortou o cabelo com o Douglas hoje. Daqui a 25 dias ele aparece aqui para a chamada do próximo corte.',
      messageExample: 'Oi, João! Já faz 4 semanas do seu corte com Douglas — que tal agendar o próximo corte essa semana?',
      services: [
        S('corte-barba', 'Corte e barba', 'o', 20, 'o corte e a barba', ['corte e barba', 'corte + barba', 'corte barba', 'combo']),
        S('corte', 'Corte de cabelo', 'o', 25, 'o próximo corte', ['corte', 'corte de cabelo', 'cabelo', 'degrade', 'degradê', 'navalhado', 'social']),
        S('barba', 'Barba', 'a', 14, 'a barba', ['barba', 'barboterapia', 'barbear']),
        S('pigmentacao', 'Pigmentação', 'a', 20, 'o retoque da pigmentação', ['pigmentacao', 'pigmentação']),
        S('sobrancelha', 'Sobrancelha', 'a', 20, 'o design de sobrancelha', ['sobrancelha', 'design de sobrancelha', 'henna']),
        S('platinado', 'Platinado / descoloração', 'o', 30, 'o retoque do platinado', ['platinado', 'descoloracao', 'descoloração', 'nevou', 'luzes masculina']),
        S('relaxamento', 'Relaxamento', 'o', 30, 'o retoque do relaxamento', ['relaxamento', 'alisamento masculino'])
      ]
    },
    salao: {
      key: 'salao', label: 'Salão de beleza',
      professionalLabel: 'cabeleireira(o)', professionalExample: 'Ex.: Ana',
      defaultCycleDays: 30,
      example: 'Ex.: Maria fez progressiva com a Ana hoje. Daqui a 60 dias ela aparece aqui para a chamada de retoque de raiz.',
      messageExample: 'Oi, Maria! Já faz 2 meses da sua progressiva com Ana — que tal agendar o retoque de raiz essa semana?',
      services: [
        S('progressiva', 'Progressiva', 'a', 60, 'o retoque de raiz', ['progressiva', 'escova progressiva', 'alisamento', 'definitiva', 'organica', 'orgânica']),
        S('coloracao', 'Coloração / tintura', 'a', 35, 'o retoque da cor', ['coloracao', 'coloração', 'tintura', 'tinta', 'retoque de raiz', 'raiz']),
        S('mechas', 'Mechas / luzes', 'as', 60, 'o retoque das mechas', ['mechas', 'luzes', 'balayage', 'ombré', 'ombre', 'morena iluminada']),
        S('corte-feminino', 'Corte feminino', 'o', 45, 'o próximo corte', ['corte feminino', 'corte', 'corte de cabelo', 'cabelo', 'franja']),
        S('hidratacao', 'Hidratação', 'a', 21, 'a hidratação', ['hidratacao', 'hidratação', 'tratamento capilar', 'reconstrucao', 'reconstrução', 'cronograma capilar']),
        S('escova', 'Escova', 'a', 7, 'a escova', ['escova', 'escova modelada', 'babyliss']),
        S('selagem', 'Selagem / botox capilar', 'a', 45, 'a manutenção do tratamento', ['selagem', 'botox capilar', 'botox', 'blindagem']),
        S('penteado', 'Penteado', 'o', 30, 'o próximo penteado', ['penteado', 'tranca', 'trança', 'coque']),
        S('sobrancelha', 'Sobrancelha', 'a', 20, 'o design de sobrancelha', ['sobrancelha', 'design de sobrancelha', 'henna'])
      ]
    },
    manicure: {
      key: 'manicure', label: 'Manicure / Unhas',
      professionalLabel: 'manicure', professionalExample: 'Ex.: Juliana',
      defaultCycleDays: 15,
      example: 'Ex.: Carla fez alongamento com a Juliana hoje. Daqui a 21 dias ela aparece aqui para a chamada de manutenção.',
      messageExample: 'Oi, Carla! Já faz 3 semanas do seu alongamento com Juliana — que tal agendar a manutenção essa semana?',
      services: [
        S('alongamento', 'Alongamento de unhas', 'o', 21, 'a manutenção do alongamento', ['alongamento', 'alongamento de unha', 'alongamento de unhas', 'fibra de vidro', 'gel moldado', 'acrilico', 'acrílico']),
        S('esmaltacao-gel', 'Esmaltação em gel', 'a', 21, 'a manutenção da esmaltação em gel', ['esmaltação em gel', 'esmaltacao em gel', 'gel', 'blindagem de unha']),
        S('manicure', 'Manicure', 'a', 15, 'as unhas', ['manicure', 'unha', 'unhas', 'esmalte', 'esmaltação', 'esmaltacao']),
        S('pedicure', 'Pedicure', 'a', 20, 'o pedicure', ['pedicure', 'pe', 'pé']),
        S('spa-pes', 'Spa dos pés', 'o', 30, 'o spa dos pés', ['spa dos pes', 'spa dos pés', 'spa']),
        S('nail-art', 'Nail art / decoração', 'a', 15, 'a nova decoração das unhas', ['nail art', 'decoracao', 'decoração', 'francesinha'])
      ]
    },
    estetica: {
      key: 'estetica', label: 'Estética',
      professionalLabel: 'esteticista', professionalExample: 'Ex.: Camila',
      defaultCycleDays: 30,
      example: 'Ex.: Paula fez limpeza de pele com a Camila hoje. Daqui a 30 dias ela aparece aqui para a próxima sessão.',
      messageExample: 'Oi, Paula! Já faz 1 mês da sua limpeza de pele com Camila — que tal agendar a próxima sessão essa semana?',
      services: [
        S('limpeza-pele', 'Limpeza de pele', 'a', 30, 'a limpeza de pele', ['limpeza de pele', 'limpeza facial']),
        S('peeling', 'Peeling', 'o', 30, 'a próxima sessão de peeling', ['peeling', 'peeling quimico', 'peeling químico']),
        S('drenagem', 'Drenagem linfática', 'a', 14, 'a próxima drenagem', ['drenagem', 'drenagem linfatica', 'drenagem linfática']),
        S('massagem', 'Massagem', 'a', 21, 'a massagem', ['massagem', 'massagem relaxante', 'massagem modeladora']),
        S('depilacao', 'Depilação', 'a', 25, 'a depilação', ['depilacao', 'depilação', 'cera', 'laser']),
        S('sobrancelha', 'Design de sobrancelha', 'o', 20, 'o design de sobrancelha', ['sobrancelha', 'design de sobrancelha', 'henna', 'micropigmentacao', 'micropigmentação']),
        S('cilios', 'Extensão de cílios', 'a', 20, 'a manutenção dos cílios', ['cilios', 'cílios', 'extensao de cilios', 'extensão de cílios', 'lash', 'lash lifting']),
        S('estetica-corporal', 'Tratamento corporal', 'o', 15, 'a próxima sessão', ['radiofrequencia', 'radiofrequência', 'criolipolise', 'criolipólise', 'lipo sem corte', 'tratamento corporal', 'corrente russa'])
      ]
    },
    petshop: {
      key: 'petshop', label: 'Pet shop',
      professionalLabel: 'tosador(a)', professionalExample: 'Ex.: Rafael',
      defaultCycleDays: 15,
      example: 'Ex.: o Thor tomou banho com o Rafael hoje. Daqui a 15 dias ele aparece aqui para a chamada do próximo banho.',
      messageExample: 'Oi, Maria! Já faz 2 semanas do banho do Thor — que tal agendar o próximo banho essa semana?',
      services: [
        S('banho-tosa-pet', 'Banho e tosa', 'o', 21, 'o banho e a tosa do seu pet', ['banho e tosa', 'banho + tosa', 'banho tosa']),
        S('banho-pet', 'Banho pet', 'o', 15, 'o banho do seu pet', ['banho', 'banho pet']),
        S('tosa-pet', 'Tosa pet', 'a', 30, 'a tosa do seu pet', ['tosa', 'tosa higienica', 'tosa higiênica', 'tosa na tesoura', 'tosa na maquina', 'tosa na máquina']),
        S('hidratacao-pet', 'Hidratação pet', 'a', 30, 'a hidratação do seu pet', ['hidratacao pet', 'hidratação pet', 'hidratacao', 'hidratação']),
        S('vermifugo-pet', 'Vermífugo pet', 'o', 90, 'o vermífugo do seu pet', ['vermifugo', 'vermífugo']),
        S('vacina-pet', 'Vacina pet', 'a', 365, 'a vacina anual do seu pet', ['vacina', 'v10', 'antirrabica', 'antirrábica']),
        S('consulta-pet', 'Consulta veterinária', 'a', 365, 'o check-up anual do seu pet', ['consulta', 'consulta veterinaria', 'consulta veterinária', 'checkup', 'check-up'])
      ]
    },
    mecanico: {
      key: 'mecanico', label: 'Mecânico / Oficina',
      professionalLabel: 'mecânico', professionalExample: 'Ex.: Carlos',
      defaultCycleDays: 90,
      example: 'Ex.: o carro do Roberto trocou o óleo com o Carlos hoje. Daqui a 90 dias ele aparece aqui para a chamada da próxima troca.',
      messageExample: 'Oi, Roberto! Já faz 3 meses da troca de óleo do seu carro — que tal agendar a revisão preventiva essa semana?',
      services: [
        S('troca-oleo', 'Troca de óleo', 'a', 90, 'a próxima troca de óleo', ['troca de oleo', 'troca de óleo', 'oleo', 'óleo', 'oleo e filtro', 'óleo e filtro']),
        S('revisao-carro', 'Revisão preventiva', 'a', 180, 'a revisão preventiva do carro', ['revisao', 'revisão', 'revisao completa', 'revisão completa', 'revisao preventiva', 'revisão preventiva']),
        S('alinhamento', 'Alinhamento', 'o', 90, 'o alinhamento', ['alinhamento', 'geometria']),
        S('balanceamento', 'Balanceamento', 'o', 90, 'o balanceamento', ['balanceamento']),
        S('freios', 'Freios', 'os', 180, 'a revisão dos freios', ['freio', 'freios', 'pastilha de freio', 'disco de freio']),
        S('ar-condicionado', 'Ar-condicionado', 'o', 180, 'a manutenção do ar-condicionado', ['ar condicionado', 'ar-condicionado', 'higienizacao do ar', 'higienização do ar']),
        S('suspensao', 'Suspensão', 'a', 180, 'a revisão da suspensão', ['suspensao', 'suspensão', 'amortecedor']),
        S('bateria', 'Bateria', 'a', 365, 'o teste da bateria', ['bateria'])
      ]
    },
    lavajato: {
      key: 'lavajato', label: 'Lava-jato',
      professionalLabel: 'equipe', professionalExample: 'Ex.: equipe do lava-jato',
      defaultCycleDays: 15,
      example: 'Ex.: o carro da Fernanda foi lavado hoje. Daqui a 15 dias ela aparece aqui para a chamada da próxima lavagem.',
      messageExample: 'Oi, Fernanda! Já faz 2 semanas da lavagem do seu carro — que tal agendar a próxima essa semana?',
      services: [
        S('higienizacao-interna', 'Higienização interna', 'a', 60, 'a higienização interna', ['higienizacao interna', 'higienização interna', 'higienizacao', 'higienização', 'limpeza interna']),
        S('enceramento', 'Enceramento', 'o', 45, 'o enceramento', ['enceramento', 'cera', 'polimento', 'cristalizacao', 'cristalização', 'vitrificacao', 'vitrificação']),
        S('lavagem-carro', 'Lavagem do carro', 'a', 15, 'a lavagem do carro', ['lavagem', 'lava jato', 'lava-jato', 'lavagem completa', 'ducha'])
      ]
    },
    restaurante: {
      key: 'restaurante', label: 'Restaurante',
      professionalLabel: 'equipe', professionalExample: 'Ex.: equipe da cozinha',
      defaultCycleDays: 14,
      example: 'Ex.: o Marcos almoçou aqui hoje. Daqui a 14 dias ele aparece aqui para o convite de voltar.',
      messageExample: 'Oi, Marcos! Já faz 2 semanas do seu almoço aqui — que tal passar aqui essa semana?',
      services: [
        S('almoco', 'Almoço / marmita', 'o', 14, 'aquele almoço caprichado', ['almoco', 'almoço', 'refeicao', 'refeição', 'marmita', 'quentinha', 'prato feito', 'pf']),
        S('rodizio', 'Rodízio', 'o', 30, 'aquele rodízio', ['rodizio', 'rodízio']),
        S('pizza', 'Pizza', 'a', 21, 'aquela pizza', ['pizza']),
        S('jantar', 'Jantar', 'o', 21, 'aquele jantar', ['jantar']),
        S('lanche', 'Lanche / hambúrguer', 'o', 14, 'aquele lanche', ['lanche', 'hamburguer', 'hambúrguer', 'burger', 'sanduiche', 'sanduíche']),
        S('cafe', 'Café da manhã', 'o', 14, 'aquele café da manhã', ['cafe da manha', 'café da manhã', 'cafe', 'café'])
      ]
    },
    loja: {
      key: 'loja', label: 'Loja',
      professionalLabel: 'vendedor(a)', professionalExample: 'Ex.: Beatriz',
      defaultCycleDays: 30,
      example: 'Ex.: a Juliana comprou com a Beatriz hoje. Daqui a 30 dias ela aparece aqui para ver as novidades.',
      messageExample: 'Oi, Juliana! Chegaram novidades por aqui — que tal passar na loja essa semana?',
      services: [
        S('compra-loja', 'Compra na loja', 'a', 45, 'as novidades da loja', ['compra', 'roupa', 'calcado', 'calçado', 'tenis', 'tênis', 'vestido', 'camisa']),
        S('atendimento-loja', 'Atendimento na loja', 'o', 30, 'as novidades da loja', ['atendimento', 'visita', 'prova'])
      ]
    },
    servicos: {
      key: 'servicos', label: 'Serviços',
      professionalLabel: 'profissional', professionalExample: 'Ex.: nome de quem atendeu',
      defaultCycleDays: 30,
      example: 'Ex.: registre o serviço, quem atendeu e a data. O Retenly chama o cliente de volta quando o ciclo vencer.',
      messageExample: 'Oi! Já faz um tempo do seu último atendimento — que tal agendar o retorno essa semana?',
      services: [
        S('atendimento', 'Atendimento', 'o', 30, 'o próximo atendimento', ['atendimento']),
        S('consulta', 'Consulta', 'a', 30, 'a consulta de retorno', ['consulta', 'retorno']),
        S('sessao', 'Sessão', 'a', 15, 'a próxima sessão', ['sessao', 'sessão']),
        S('manutencao', 'Manutenção', 'a', 90, 'a manutenção preventiva', ['manutencao', 'manutenção'])
      ]
    }
  };

  // Perfis de transição para segmentos antigos combinados. Quem tem esses
  // segmentos deve escolher o segmento certo nas configurações; até lá, o
  // catálogo une os dois lados sem misturar os ciclos (corte = barbearia).
  function unionProfile(key, label, professionalLabel, defaultCycleDays, example, messageExample, profileKeys) {
    var seen = {};
    var services = [];
    profileKeys.forEach(function (pk) {
      SEGMENT_PROFILES[pk].services.forEach(function (entry) {
        if (!seen[entry.key]) { seen[entry.key] = true; services.push(entry); }
      });
    });
    return {
      key: key, label: label, professionalLabel: professionalLabel,
      professionalExample: 'Ex.: Ana', defaultCycleDays: defaultCycleDays,
      example: example, messageExample: messageExample, services: services, legacy: true
    };
  }
  SEGMENT_PROFILES['barbearia-salao'] = unionProfile(
    'barbearia-salao', 'Barbearia/Salão', 'profissional', 30,
    'Ex.: Maria fez progressiva com a Ana hoje. Daqui a 60 dias ela aparece aqui para a chamada de retoque de raiz. Dica: ajuste o segmento nas configurações para Barbearia ou Salão de beleza.',
    SEGMENT_PROFILES.salao.messageExample, ['barbearia', 'salao', 'manicure']);
  SEGMENT_PROFILES['oficina-lavajato'] = unionProfile(
    'oficina-lavajato', 'Oficina/Lava-jato', 'profissional', 30,
    'Ex.: o carro do Roberto trocou o óleo hoje. Daqui a 90 dias ele aparece aqui para a chamada da próxima troca. Dica: ajuste o segmento nas configurações para Mecânico/Oficina ou Lava-jato.',
    SEGMENT_PROFILES.mecanico.messageExample, ['mecanico', 'lavajato']);

  // Catálogo genérico (chamadas sem segmento): união de todos os perfis,
  // primeira ocorrência vence — "corte" genérico é o da barbearia (25d).
  var SERVICE_CYCLES = [];
  (function () {
    var seen = {};
    ['barbearia', 'salao', 'manicure', 'estetica', 'petshop', 'mecanico', 'lavajato', 'restaurante', 'loja', 'servicos']
      .forEach(function (pk) {
        SEGMENT_PROFILES[pk].services.forEach(function (entry) {
          if (!seen[entry.key]) { seen[entry.key] = true; SERVICE_CYCLES.push(entry); }
        });
      });
  })();

  var GENERIC_PROFILE = {
    key: 'generico', label: 'Genérico',
    professionalLabel: 'profissional', professionalExample: 'Ex.: nome de quem atendeu',
    defaultCycleDays: 30,
    example: 'Ex.: registre o serviço, quem atendeu e a data. O Retenly chama o cliente de volta quando o ciclo vencer.',
    messageExample: 'Oi! Já faz um tempo do seu último atendimento — que tal agendar o retorno essa semana?',
    services: SERVICE_CYCLES
  };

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

  // Resolve o segmento do merchant (rótulo do cadastro, chave do perfil ou
  // objeto merchant) para o perfil. Desconhecido/vazio cai no genérico.
  function resolveSegmentProfile(segment) {
    if (segment && typeof segment === 'object') segment = segment.segment;
    var raw = String(segment || '').trim();
    if (SEGMENT_PROFILES[raw]) return SEGMENT_PROFILES[raw];
    var seg = normalizeServiceName(raw);
    if (!seg) return GENERIC_PROFILE;
    if (/manicure|unha|nail/.test(seg)) return SEGMENT_PROFILES.manicure;
    if (/barbearia/.test(seg) && /salao/.test(seg)) return SEGMENT_PROFILES['barbearia-salao'];
    if (/barbearia|barbeiro/.test(seg)) return SEGMENT_PROFILES.barbearia;
    if (/salao|cabeleir|beleza/.test(seg)) return SEGMENT_PROFILES.salao;
    if (/estetica/.test(seg)) return SEGMENT_PROFILES.estetica;
    if (/pet|veterin/.test(seg)) return SEGMENT_PROFILES.petshop;
    if (/(oficina|mecanica|mecanico)/.test(seg) && /lava/.test(seg)) return SEGMENT_PROFILES['oficina-lavajato'];
    if (/lava/.test(seg)) return SEGMENT_PROFILES.lavajato;
    if (/oficina|mecanica|mecanico|automot|borracharia|auto center/.test(seg)) return SEGMENT_PROFILES.mecanico;
    if (/restaurante|lanchonete|pizzaria|comida|delivery|marmita|bar\b/.test(seg)) return SEGMENT_PROFILES.restaurante;
    if (/loja|varejo|roupa|calcado|moda/.test(seg)) return SEGMENT_PROFILES.loja;
    if (/servico/.test(seg)) return SEGMENT_PROFILES.servicos;
    return GENERIC_PROFILE;
  }

  function listSegmentServices(segment) {
    return resolveSegmentProfile(segment).services.slice();
  }

  // Remove o sufixo "— com Profissional" gravado em appointments.service_name.
  function splitServiceAndProfessional(serviceName) {
    var raw = String(serviceName || '').trim();
    var m = raw.match(/^(.*?)\s*[—–-]\s*com\s+(.+)$/i);
    if (m) return { service: m[1].trim(), professional: m[2].trim() };
    return { service: raw, professional: '' };
  }

  // Com segmento conhecido, só procura nos serviços DAQUELE segmento:
  // "corte" na barbearia é 25d, no salão é 45d, e "progressiva" não é
  // reconhecida numa barbearia. Sem segmento, usa o catálogo genérico.
  function findServiceCycle(serviceName, segment) {
    var name = normalizeServiceName(splitServiceAndProfessional(serviceName).service);
    if (!name) return null;
    var profile = (segment === undefined || segment === null || segment === '')
      ? GENERIC_PROFILE : resolveSegmentProfile(segment);
    var padded = ' ' + name + ' ';
    var best = null;
    profile.services.forEach(function (entry) {
      entry.aliases.forEach(function (alias) {
        var a = normalizeServiceName(alias);
        if (!a) return;
        var hit = name === a || padded.indexOf(' ' + a + ' ') !== -1;
        if (hit && (!best || a.length > best.aliasLength)) {
          best = { entry: entry, aliasLength: a.length };
        }
      });
    });
    return best ? Object.assign({}, best.entry, { segment: profile.key }) : null;
  }

  // Serviço fora do catálogo do segmento continua aceito: ciclo padrão do
  // segmento (configurável via options.defaultCycleDays).
  function defaultServiceCycle(serviceName, segment, defaultCycleDays) {
    var profile = resolveSegmentProfile(segment);
    var label = splitServiceAndProfessional(serviceName).service || 'Serviço';
    return {
      key: 'personalizado', label: label, article: 'o',
      cycleDays: Number(defaultCycleDays) > 0 ? Number(defaultCycleDays) : profile.defaultCycleDays,
      returnLabel: 'o retorno', aliases: [], segment: profile.key, custom: true
    };
  }

  function recifeDateKey(date) {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
      var get = function (t) { var x = parts.find(function (y) { return y.type === t; }); return x ? x.value : ''; };
      if (get('year')) return get('year') + '-' + get('month') + '-' + get('day');
    } catch (e) {}
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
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
      : parseDateOnly(toValue) || parseDateOnly(recifeDateKey(new Date()));
    if (!from || !to) return null;
    return Math.floor((to - from) / 86400000);
  }

  // Status do retorno de um contato. `segment` pode ser o segmento do
  // merchant ou um objeto de opções {segment, defaultCycleDays}. Sem
  // segmento, serviço desconhecido retorna null (compatibilidade); com
  // segmento, serviço fora do catálogo usa o ciclo padrão do segmento.
  function serviceReturnStatus(contact, today, segment) {
    if (!contact) return null;
    var options = (segment && typeof segment === 'object' && !segment.segment && segment.defaultCycleDays !== undefined)
      ? segment : { segment: segment };
    var hasSegment = !(options.segment === undefined || options.segment === null || options.segment === '');
    var cycle = findServiceCycle(contact.last_service, hasSegment ? options.segment : undefined);
    if (!cycle) {
      if (!hasSegment || !splitServiceAndProfessional(contact.last_service).service) return null;
      cycle = defaultServiceCycle(contact.last_service, options.segment, options.defaultCycleDays);
    }
    var daysSince = daysBetween(contact.last_visit_date, today);
    if (daysSince === null || daysSince < 0) return null;
    var dueInDays = cycle.cycleDays - daysSince;
    var status = dueInDays <= 0 ? 'vencido' : (dueInDays <= 7 ? 'vencendo' : 'em_dia');
    return {
      cycle: cycle,
      segment: cycle.segment,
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
  // options.segment = segmento do merchant; history/appointments opcionais
  // enriquecem serviço/profissional/data quando mais recentes que contacts.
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
        // Duplicado antigo não vence visita recente do outro cadastro:
        // a pessoa é uma só, vale a visita mais nova entre os cadastros.
        var siblings = (contacts || []).filter(function (x) {
          return x && (String(x.id) === String(c.id) || samePersonPhone(x.phone, c.phone));
        });
        var latest = null;
        siblings.forEach(function (x) {
          var cand = latestByContact[x.id];
          if (cand && (!latest || String(cand.date) > String(latest.date))) latest = cand;
          if (x.last_visit_date && (!latest || String(x.last_visit_date).slice(0, 10) > String(latest.date))) {
            latest = { service: splitServiceAndProfessional(x.last_service).service, professional: x.professional_name || '', date: String(x.last_visit_date).slice(0, 10) };
          }
        });
        var enriched = c;
        if (latest && (!c.last_visit_date || latest.date >= String(c.last_visit_date).slice(0, 10))) {
          enriched = Object.assign({}, c, {
            last_service: latest.service,
            last_visit_date: latest.date,
            professional_name: latest.professional || c.professional_name || ''
          });
        }
        var appt = null;
        siblings.forEach(function (x) {
          var cand = appointmentByContact[x.id];
          if (cand && (!appt || String(cand.date) > String(appt.date))) appt = cand;
        });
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
        var ret = serviceReturnStatus(enriched, today, options.segment);
        if (!ret) return null;
        // P2: ritmo pessoal manda antes do ciclo do segmento. Com
        // histórico real (2+ visitas), a janela é mediana ±20% (mín. 3d):
        // vencendo dentro da janela, vencido depois dela.
        var prof = clientProfile(c, options.appointments || [], options.history || [], contacts || [], { today: today });
        if (prof && prof.intervalDays && prof.lastVisitDate) {
          var margin = Math.max(3, Math.round(prof.intervalDays * 0.2));
          var daysSince = daysBetween(prof.lastVisitDate, today);
          if (daysSince !== null && daysSince >= 0) {
            ret = Object.assign({}, ret, {
              source: 'ritmo_pessoal',
              cycleDays: prof.intervalDays,
              segmentCycleDays: ret.cycleDays,
              marginDays: margin,
              intervalConfidence: prof.intervalConfidence,
              lastDate: prof.lastVisitDate,
              daysSince: daysSince,
              dueInDays: prof.intervalDays - daysSince,
              overdueDays: Math.max(0, daysSince - (prof.intervalDays + margin)),
              status: daysSince > prof.intervalDays + margin ? 'vencido'
                : daysSince >= prof.intervalDays - margin ? 'vencendo' : 'em_dia'
            });
          }
        } else {
          ret = Object.assign({}, ret, { source: 'ciclo_segmento', marginDays: 7 });
        }
        var siblingIds = {};
        siblings.forEach(function (x) { siblingIds[String(x.id)] = true; });
        var hasOpenAppointment = (options.appointments || []).some(function (a) {
          return a && siblingIds[String(a.contact_id)]
            && ['agendado', 'confirmado'].indexOf(String(a.status || '').toLowerCase()) >= 0
            && !isClosedAppointment(a);
        });
        if (hasOpenAppointment && (ret.status === 'vencido' || ret.status === 'vencendo')) {
          ret = Object.assign({}, ret, { status: 'em_dia', overdueDays: 0, hasOpenAppointment: true });
        }
        return { contact: enriched, ret: ret };
      })
      .filter(Boolean)
      .filter(function (row, idx, arr) {
        var key = phonePersonKey(row.contact.phone) || ('id:' + row.contact.id);
        return arr.findIndex(function (r) { return (phonePersonKey(r.contact.phone) || ('id:' + r.contact.id)) === key; }) === idx;
      })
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

  // Mensagem personalizada no tom do segmento, citando serviço,
  // profissional e a chamada específica daquele retorno.
  function serviceReturnMessage(contact, ret, merchant) {
    merchant = merchant || {};
    var profile = resolveSegmentProfile(merchant.segment || ret.segment);
    var first = String(contact.name || '').split(' ')[0] || 'tudo bem';
    var cycle = ret.cycle;
    var possessive = cycle.article === 'a' ? 'da sua' : cycle.article === 'as' ? 'das suas' : cycle.article === 'os' ? 'dos seus' : 'do seu';
    var serviceLabel = String(ret.serviceName || cycle.label).toLowerCase();
    var professional = ret.professional ? ' com ' + ret.professional : '';
    var business = merchant.business_name ? ' Aqui é do ' + merchant.business_name + '.' : '';
    var booking = merchant.booking_url ? ' Você também pode agendar pelo 👇 ' + merchant.booking_url : '';
    var returnLabel = cycle.returnLabel;
    var petName = String(contact.pet_name || '').trim();
    if (profile.key === 'petshop' && petName) {
      returnLabel = returnLabel.replace(/seu pet/g, petName);
      serviceLabel = serviceLabel.replace(/\s*pet$/, '') + ' do ' + petName;
    }
    // Pet shop chama dono(a) e animal pelo nome: isso cria conexão.
    // Sem nome do pet, o texto continua natural com "seu pet".
    if (profile.key === 'petshop') {
      var petSubject = petName ? 'O ' + petName : 'Seu pet';
      var epochLabel = returnLabel
        .replace(/^o /, 'do ').replace(/^a /, 'da ')
        .replace(/^os /, 'dos ').replace(/^as /, 'das ')
        .replace(/ do seu pet$/, '')
        .replace(petName ? new RegExp(' do ' + petName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') : /$^/, '');
      return 'Oi, ' + first + '!' + business
        + ' ' + petSubject + ' já está na época ' + epochLabel
        + ' — já faz ' + timePhrase(ret.daysSince) + ' desde a última vez.'
        + ' Que tal agendar ' + returnLabel + ' essa semana?'
        + ' Responde ' + (merchant.booking_keyword || 'QUERO') + ' que eu te passo os horários.' + booking
        + ' Se preferir não receber, é só responder ' + (merchant.optout_keyword || 'SAIR') + '.';
    }
    var callToAction;
    if (profile.key === 'restaurante') {
      callToAction = 'que tal passar aqui para ' + returnLabel + ' essa semana?';
    } else if (profile.key === 'loja') {
      callToAction = 'que tal passar na loja para ver ' + returnLabel + ' essa semana?';
    } else if (profile.key === 'mecanico' || profile.key === 'oficina-lavajato') {
      callToAction = 'que tal agendar ' + returnLabel + ' essa semana e rodar tranquilo?';
    } else {
      callToAction = 'que tal agendar ' + returnLabel + ' essa semana?';
    }
    var rhythm = ret.source === 'ritmo_pessoal'
      ? ' Você costuma voltar a cada ' + ret.cycleDays + ' dias, então já está na sua época.'
      : '';
    return 'Oi, ' + first + '!' + business
      + ' Já faz ' + timePhrase(ret.daysSince) + ' ' + possessive + ' ' + serviceLabel + professional + '.' + rhythm
      + ' — ' + callToAction
      + ' Responde ' + (merchant.booking_keyword || 'QUERO') + ' que eu te passo os horários.' + booking
      + ' Se preferir não receber, é só responder ' + (merchant.optout_keyword || 'SAIR') + '.';
  }

  // ---- Busca/resolução de cliente e validação do registro de serviço ----
  // Lógica pura para o formulário "Registrar serviço realizado": o dono
  // digita nome ou telefone em vez de rolar um <select> enorme, e a
  // validação é explícita (a HTML5 dentro de <details> pode ficar invisível).
  function normalizeSearchText(value) {
    return String(value || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function phoneDigits(value) {
    var d = String(value || '').replace(/\D/g, '');
    if ((d.length === 12 || d.length === 13) && d.indexOf('55') === 0) d = d.slice(2);
    return d;
  }

  function formatPhoneForLabel(value) {
    var d = phoneDigits(value);
    if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return String(value || '').trim();
  }

  // Rótulo que desambigua nomes repetidos: "Maria Silva — (81) 99999-8888".
  function serviceClientLabel(contact) {
    if (!contact) return '';
    var phone = formatPhoneForLabel(contact.phone);
    return String(contact.name || 'Cliente sem nome') + (phone ? ' — ' + phone : '');
  }

  function eligibleServiceClients(contacts) {
    return (contacts || []).filter(function (c) {
      return c && String(c.consent_status || '').toLowerCase() !== 'optout';
    });
  }

  // Filtra por nome (sem acento, por palavras) ou por trecho do telefone.
  function searchServiceClients(contacts, query, limit) {
    var clients = eligibleServiceClients(contacts).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
    });
    var q = normalizeSearchText(query);
    var qDigits = String(query || '').replace(/\D/g, '');
    if (!q && !qDigits) return clients.slice(0, limit || 8);
    var tokens = q.split(' ').filter(Boolean);
    return clients.filter(function (c) {
      var name = normalizeSearchText(c.name);
      var label = normalizeSearchText(serviceClientLabel(c));
      var byName = tokens.length && tokens.every(function (t) { return name.indexOf(t) !== -1 || label.indexOf(t) !== -1; });
      var byPhone = qDigits.length >= 3 && phoneDigits(c.phone).indexOf(qDigits.replace(/^55(?=\d{10,11}$)/, '')) !== -1;
      return byName || byPhone;
    }).slice(0, limit || 8);
  }

  // Resolve o texto digitado (+ id escolhido no autocomplete) para UM cliente.
  // Nunca adivinha entre homônimos: devolve erro pedindo o telefone.
  function resolveServiceClient(contacts, query, selectedId) {
    var clients = eligibleServiceClients(contacts);
    var text = String(query || '').trim();
    if (selectedId) {
      var byId = clients.find(function (c) { return String(c.id) === String(selectedId); });
      if (byId && (!text || normalizeSearchText(text) === normalizeSearchText(serviceClientLabel(byId))
        || normalizeSearchText(text) === normalizeSearchText(byId.name))) {
        return { contact: byId, error: '', candidates: [byId] };
      }
      if (byId && !text) return { contact: byId, error: '', candidates: [byId] };
    }
    if (!text) return { contact: null, error: 'Digite o nome do cliente e escolha na lista que aparece.', candidates: [] };
    var exactLabel = clients.filter(function (c) {
      return normalizeSearchText(serviceClientLabel(c)) === normalizeSearchText(text);
    });
    if (exactLabel.length === 1) return { contact: exactLabel[0], error: '', candidates: exactLabel };
    var qDigits = phoneDigits(text);
    if (qDigits.length >= 8) {
      var byPhone = clients.filter(function (c) { return phoneDigits(c.phone) === qDigits; });
      if (byPhone.length === 1) return { contact: byPhone[0], error: '', candidates: byPhone };
      if (byPhone.length > 1) return { contact: null, error: 'Esse telefone aparece em mais de um cliente. Escolha o nome certo na lista.', candidates: byPhone };
    }
    var exactName = clients.filter(function (c) {
      return normalizeSearchText(c.name) === normalizeSearchText(text);
    });
    if (exactName.length === 1) return { contact: exactName[0], error: '', candidates: exactName };
    if (exactName.length > 1) {
      return { contact: null, error: 'Tem mais de um cliente com esse nome. Escolha pelo telefone na lista.', candidates: exactName };
    }
    var found = searchServiceClients(clients, text, 50);
    if (found.length === 1) return { contact: found[0], error: '', candidates: found };
    if (found.length > 1) {
      return { contact: null, error: 'Achei ' + found.length + ' clientes parecidos. Toque no nome certo da lista (confira o telefone).', candidates: found.slice(0, 8) };
    }
    return { contact: null, error: 'Não achei nenhum cliente com esse nome ou telefone. Confira a escrita ou cadastre o cliente antes.', candidates: [] };
  }

  // Valor em reais aceitando vírgula ou ponto: "35,50", "1.234,56", "35.50".
  function parseServiceValueCents(value) {
    var raw = String(value == null ? '' : value).trim().replace(/^R\$\s*/i, '');
    if (!raw) return { cents: 0, error: '' };
    if (!/^-?[\d.,]+$/.test(raw)) return { cents: 0, error: 'Valor inválido. Use só números, ex.: 35,50.' };
    var normalized = raw.indexOf(',') !== -1
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw;
    var amount = Number(normalized);
    if (!isFinite(amount)) return { cents: 0, error: 'Valor inválido. Use só números, ex.: 35,50.' };
    if (amount < 0) return { cents: 0, error: 'O valor não pode ser negativo.' };
    if (amount > 1000000) return { cents: 0, error: 'Valor muito alto. Confira se digitou certo.' };
    return { cents: Math.round(amount * 100), error: '' };
  }

  function isRealDateOnly(value) {
    var s = String(value || '').slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
  }

  // Validação completa do formulário. Retorna erros por campo para a tela
  // destacar o campo faltante e mostrar a mensagem junto ao formulário.
  function validateServiceRegistration(input) {
    input = input || {};
    var errors = {};
    var resolved = resolveServiceClient(input.contacts || [], input.clientQuery, input.contactId);
    if (!resolved.contact) errors.client = resolved.error;
    var service = String(input.serviceName || '').trim();
    if (!service) errors.service = 'Informe o serviço realizado (ex.: corte, progressiva, banho).';
    else if (service.length > 120) errors.service = 'Nome do serviço muito longo. Resuma em poucas palavras.';
    var performedAt = String(input.performedAt || '').slice(0, 10);
    var today = String(input.today || new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!performedAt) errors.date = 'Informe a data em que o serviço foi feito.';
    else if (!isRealDateOnly(performedAt)) errors.date = 'Data inválida. Confira dia, mês e ano.';
    else if (performedAt > today) errors.date = 'A data está no futuro. Serviço realizado precisa ser hoje ou antes.';
    else if (performedAt < '2000-01-01') errors.date = 'Data muito antiga. Confira o ano digitado.';
    var parsedValue = parseServiceValueCents(input.value);
    if (parsedValue.error) errors.value = parsedValue.error;
    return {
      ok: Object.keys(errors).length === 0,
      errors: errors,
      contact: resolved.contact,
      candidates: resolved.candidates,
      serviceName: service,
      professionalName: String(input.professionalName || '').trim(),
      performedAt: performedAt,
      valueCents: parsedValue.cents
    };
  }


  // ---- Receita de serviços realizados -------------------------------------
  // Registro de serviço grava appointments status 'realizado' + uma linha
  // espelho em service_history. Bancos antigos recusam 'realizado' na
  // constraint de status: o fallback grava 'atendido' COM o valor (nunca
  // zero) e service_name real, sem reply_id — é assim que ele se distingue
  // do atendimento de campanha ('Retorno Retenly', com reply_id), cuja
  // receita é a recuperada. Sem essa distinção, o valor do serviço ou
  // sumia (fallback zerado) ou inflava a receita recuperada.
  // Pessoa, não cadastro: duplicado de mesmo telefone (com/sem 55, com/sem
  // nono dígito) é a mesma pessoa para dedupe de legado/espelho.
  function phonePersonKey(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    if (d.length === 11 && d.charAt(2) === '9') d = d.slice(0, 2) + d.slice(3);
    return d.length >= 10 ? 'tel:' + d : '';
  }
  function phoneTailKey(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    return d.length >= 8 ? d.slice(-8) : '';
  }
  function isShortPhone(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    return d.length >= 8 && d.length <= 9;
  }
  // Telefone sem DDD é a mesma pessoa do cadastro completo quando o rabo
  // de 8 dígitos aponta para UM único número completo. Com dois DDDs
  // diferentes de mesmo rabo, não funde (pessoas diferentes).
  function personKeyOf(contactId, contacts) {
    var list = contacts || [];
    var c = list.find(function (x) { return x && String(x.id) === String(contactId); });
    if (!c) return 'id:' + String(contactId || '');
    var full = phonePersonKey(c.phone);
    if (full) return full;
    var tail = phoneTailKey(c.phone);
    if (tail && isShortPhone(c.phone)) {
      var matches = {};
      list.forEach(function (x) {
        var k = x && phonePersonKey(x.phone);
        if (k && phoneTailKey(x.phone) === tail) matches[k] = true;
      });
      var keys = Object.keys(matches);
      if (keys.length === 1) return keys[0];
      return 'tel-local:' + tail;
    }
    return 'id:' + String(contactId || '');
  }
  function samePersonPhone(a, b) {
    var ka = phonePersonKey(a), kb = phonePersonKey(b);
    if (ka && kb) return ka === kb;
    if (isShortPhone(a) || isShortPhone(b)) {
      var ta = phoneTailKey(a), tb = phoneTailKey(b);
      return Boolean(ta) && ta === tb;
    }
    return false;
  }
  function serviceRevenueKey(contactId, serviceName, valueCents) {
    var service = String(serviceName || '').split(' — com ')[0]
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    return [contactId, service, Number(valueCents || 0)].join('|');
  }

  // Comanda/atendimento fechado de verdade: atendido/realizado, ou
  // confirmado que já traz carimbo de fechamento (sale_confirmed_at/
  // completed_at). Só "confirmado" é horário confirmado com valor
  // PREVISTO — ainda não é dinheiro e não entra em receita nenhuma.
  // Era essa a divergência do Bio: fechar pelo botão de confirmar não
  // contabilizava no Painel nem em Resultados.
  function isClosedAppointment(a) {
    if (!a) return false;
    var status = String(a.status || '').toLowerCase();
    if (status === 'atendido' || status === 'realizado') return true;
    return status === 'confirmado' && Boolean(a.sale_confirmed_at || a.completed_at);
  }

  // Comanda fechada RECENTE (<=30 dias): é o fato novo que vence uma
  // marcação antiga de "perdido" no cadastro (Bio 17/12: 11 perdidos e
  // 11 concluídos ao mesmo tempo). Carimbo de fechamento manda; sem
  // carimbo, vale created/updated — exceto registro de serviço, cujo
  // created_at é a data do REGISTRO, não do serviço (retroativo antigo
  // não ressuscita ninguém; nesse caso quem decide é a última visita).
  function closedAppointmentAt(a) {
    if (!a || !isClosedAppointment(a)) return 0;
    var stamps = [a.completed_at, a.sale_confirmed_at];
    if (!isServiceRegistrationAppointment(a)) {
      stamps.push(a.updated_at, a.created_at);
    } else if (!stamps[0] && !stamps[1]) {
      // Serviço sem carimbo (coluna ausente no banco derrubava o patch
      // inteiro do fechamento): updated_at bem depois de created_at é o
      // momento em que a comanda foi FECHADA, não registrada — conta.
      // Nascida fechada (updated ~= created) é registro, possivelmente
      // retroativo: não ressuscita ninguém (quem decide é a última visita).
      var created = a.created_at ? new Date(a.created_at).getTime() : 0;
      var updated = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      if (created && updated && updated - created > 60000) stamps.push(a.updated_at);
    }
    // Carimbo ORIGINAL do fechamento: editar comanda antiga atualiza
    // updated_at (e às vezes sale_confirmed_at), mas a receita pertence
    // ao dia em que fechou — não pode pular para o relatório de 7 dias.
    var closing = [a.completed_at, a.sale_confirmed_at]
      .map(function (v) { return v ? new Date(v).getTime() : 0; })
      .filter(function (t) { return t && !isNaN(t); });
    if (closing.length) return Math.min.apply(null, closing);
    var best = 0;
    stamps.forEach(function (v) {
      var t = v ? new Date(v).getTime() : 0;
      if (t && !isNaN(t) && t > best) best = t;
    });
    return best;
  }
  function hasRecentClosedAppointment(appointments, contactId, now, withinDays) {
    var nowMs = now ? new Date(now).getTime() : Date.now();
    if (!nowMs || isNaN(nowMs)) nowMs = Date.now();
    var cutoff = nowMs - (withinDays || 30) * 86400000;
    var ids = (Array.isArray(contactId) ? contactId : [contactId]).map(String);
    return (appointments || []).some(function (a) {
      return a && ids.indexOf(String(a.contact_id)) >= 0 && closedAppointmentAt(a) >= cutoff;
    });
  }

  // Agendamento ativo RECENTE (agendado/confirmado sem fechamento, criado/
  // atualizado há <=30 dias ou marcado para o futuro): cliente com horário
  // marcado não está perdido, está em acompanhamento — mesmo com marcação
  // antiga de "perdido" no cadastro (Bio 17/12: confirmou horário para
  // testar e o relatório contou em perdidos). Valor segue PREVISTO: não
  // vira receita nem recuperado antes de fechar a comanda.
  function hasRecentActiveAppointment(appointments, contactId, now, withinDays) {
    var nowMs = now ? new Date(now).getTime() : Date.now();
    if (!nowMs || isNaN(nowMs)) nowMs = Date.now();
    var cutoff = nowMs - (withinDays || 30) * 86400000;
    var ids = (Array.isArray(contactId) ? contactId : [contactId]).map(String);
    return (appointments || []).some(function (a) {
      if (!a || ids.indexOf(String(a.contact_id)) < 0) return false;
      var status = String(a.status || '').toLowerCase();
      if (status !== 'agendado' && status !== 'confirmado') return false;
      if (isClosedAppointment(a)) return false;
      var stamps = [a.scheduled_for, a.scheduled_at, a.appointment_date, a.starts_at, a.updated_at, a.created_at];
      return stamps.some(function (v) {
        var t = v ? new Date(v).getTime() : 0;
        return t && !isNaN(t) && t >= cutoff;
      });
    });
  }

  // Resposta recente (<=30 dias, exceto SAIR) também é fato novo: quem
  // respondeu está em conversa/acompanhamento, não perdido — mesmo com
  // marcação antiga no cadastro e mesmo depois de "Já tratei".
  function hasRecentReplyEngagement(replies, contactId, now, withinDays, intentOf) {
    var nowMs = now ? new Date(now).getTime() : Date.now();
    if (!nowMs || isNaN(nowMs)) nowMs = Date.now();
    var cutoff = nowMs - (withinDays || 30) * 86400000;
    var ids = (Array.isArray(contactId) ? contactId : [contactId]).map(String);
    return (replies || []).some(function (r) {
      if (!r || ids.indexOf(String(r.contact_id)) < 0) return false;
      var intent = '';
      try { intent = String((intentOf ? intentOf(r) : r.intent) || '').toLowerCase().trim(); } catch (e) { intent = ''; }
      if (intent === 'sair' || intent === 'optout') return false;
      var t = Math.max(
        r.handled_at ? new Date(r.handled_at).getTime() || 0 : 0,
        r.created_at ? new Date(r.created_at).getTime() || 0 : 0
      );
      return t >= cutoff;
    });
  }

  var ATTRIBUTION_WINDOW_DAYS = 30;
  function appointmentOrigin(a) {
    if (!a) return '';
    var origin = String(a.origin || '').toLowerCase().trim();
    if (origin) return origin;
    if (a.reply_id) return 'resposta';
    return '';
  }
  function attributionStatus(a) {
    return String((a && a.attribution_status) || '').toLowerCase().trim();
  }
  // Decisão de atribuição (1A): receita recuperada só com evidência —
  // envio ao mesmo cliente dentro da janela de 30 dias antes da
  // resposta/fechamento. Sem evidência fica 'pendente' (não infla a
  // recuperada); registro de serviço é 'nao_atribuida' por origem.
  function attributionDecision(input) {
    input = input || {};
    var origin = String(input.origin || '').toLowerCase().trim() || 'registro_manual';
    var at = input.at ? new Date(input.at).getTime() : Date.now();
    if (!at || isNaN(at)) at = Date.now();
    var windowDays = Number(input.windowDays || ATTRIBUTION_WINDOW_DAYS) || ATTRIBUTION_WINDOW_DAYS;
    var base = {
      origin: origin,
      attribution_window_days: windowDays,
      attribution_decided_at: new Date(at).toISOString(),
      attribution_send_id: null,
      attribution_evidence: null
    };
    if (origin === 'registro_servico') {
      base.attribution_status = 'nao_atribuida';
      base.attribution_evidence = { type: 'registro_servico' };
      return base;
    }
    var reply = input.reply || null;
    var replyAt = reply && reply.created_at ? new Date(reply.created_at).getTime() : 0;
    var anchor = replyAt && !isNaN(replyAt) ? replyAt : at;
    var cutoff = anchor - windowDays * 86400000;
    var contactId = String(input.contactId || (reply && reply.contact_id) || '');
    // Duplicado é a mesma pessoa: envio gravado no outro cadastro
    // (com/sem 9, sem DDD) também é evidência.
    var contacts = input.contacts || [];
    var person = personKeyOf(contactId, contacts);
    var samePerson = function (id) {
      return String(id || '') === contactId
        || (contacts.length && personKeyOf(id, contacts) === person);
    };
    // Data real do envio é sent_at; created_at é quando a fila nasceu
    // (pode ser dias antes de o comerciante tocar em enviar).
    var sendAt = function (x) {
      var t = new Date((x && (x.sent_at || x.responded_at || x.created_at)) || 0).getTime();
      return t && !isNaN(t) ? t : 0;
    };
    var send = (input.sends || []).filter(function (x) {
      if (!x || !samePerson(x.contact_id)) return false;
      var st = String(x.status || '').toLowerCase();
      if (st && ['enviado', 'respondido'].indexOf(st) < 0) return false;
      var t = sendAt(x);
      return t && t <= anchor && t >= cutoff;
    }).sort(function (a, b) { return sendAt(b) - sendAt(a); })[0] || null;
    if (send) {
      base.attribution_status = 'atribuida';
      base.attribution_send_id = send.id || null;
      base.attribution_evidence = {
        type: reply ? 'envio_e_resposta' : 'envio',
        send_id: send.id || null,
        reply_id: reply ? reply.id || null : (input.replyId || null),
        sent_at: send.sent_at || send.created_at || null,
        replied_at: reply ? reply.created_at || null : null,
        window_days: windowDays
      };
    } else {
      base.attribution_status = 'pendente';
      base.attribution_evidence = {
        type: 'sem_evidencia_na_janela',
        reply_id: reply ? reply.id || null : (input.replyId || null),
        window_days: windowDays
      };
    }
    return base;
  }

  function isServiceRegistrationAppointment(a) {
    if (!a) return false;
    if (appointmentOrigin(a) === 'registro_servico') return isClosedAppointment(a);
    // Comanda manual/resposta com nome de serviço ("Corte") e venda
    // atribuída à chamada é receita RECUPERADA, não de serviços: quem
    // decide é origem/atribuição, não o nome digitado.
    var origin = appointmentOrigin(a);
    if (origin && origin !== 'registro_servico') return false;
    var st = attributionStatus(a);
    if (st === 'atribuida' || st === 'legado' || st === 'pendente') return false;
    if (a.reply_id) return false;
    if (!isClosedAppointment(a)) return false;
    var service = String(a.service_name || '').split(' — com ')[0]
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    return Boolean(service) && service !== 'retornoretenly';
  }

  // Soma o registro real uma única vez: appointment (realizado ou fallback
  // atendido) é a fonte principal; service_history sem appointment
  // correspondente (ex.: fallback antigo atendido/0) também conta, sem
  // duplicar o espelho do mesmo registro.
  function serviceRevenueMetrics(appointments, serviceHistory, contacts) {
    var primary = (appointments || []).filter(function (a) {
      return isServiceRegistrationAppointment(a) && Number(a.revenue_cents || 0) > 0;
    });
    var keys = new Map();
    primary.forEach(function (a) {
      var k = serviceRevenueKey(personKeyOf(a.contact_id, contacts), a.service_name, a.revenue_cents);
      keys.set(k, (keys.get(k) || 0) + 1);
    });
    var historyOnly = 0, historyCount = 0;
    (serviceHistory || []).forEach(function (h) {
      var value = Number(h.value_cents || 0);
      if (value <= 0) return;
      var k = serviceRevenueKey(personKeyOf(h.contact_id, contacts), h.service_name, value);
      if (keys.get(k) > 0) { keys.set(k, keys.get(k) - 1); return; }
      historyOnly += value; historyCount++;
    });
    return {
      revenue: primary.reduce(function (sum, a) { return sum + Number(a.revenue_cents || 0); }, 0) + historyOnly,
      count: primary.length + historyCount
    };
  }

  // Conta única do Painel e de Resultados: toda comanda fechada com valor
  // cai em exatamente uma receita — recuperada (voltou pela chamada:
  // Retorno Retenly/com reply_id, atendido/realizado/confirmado fechado)
  // ou serviços (registro de serviço). Agendado/confirmado sem fechamento
  // é valor previsto e não conta. Envio legado returned_at+valor conta
  // como recuperada só se o cliente ainda não tem comanda fechada.
  function revenueMetrics(appointments, sends, serviceHistory, contacts) {
    var appts = appointments || [];
    var service = serviceRevenueMetrics(appts, serviceHistory || [], contacts);
    var closed = appts.filter(function (a) {
      return isClosedAppointment(a) && !isServiceRegistrationAppointment(a);
    });
    // Fonte única (1A): com status novo, só 'atribuida' é receita
    // recuperada; 'pendente'/'nao_atribuida' fica fora (sem evidência
    // na janela de 30 dias). Legado sem status mantém a conta antiga.
    var sales = closed.filter(function (a) {
      if (Number(a.revenue_cents || 0) <= 0) return false;
      var st = attributionStatus(a);
      return !st || st === 'atribuida' || st === 'legado';
    });
    var unassigned = closed.filter(function (a) {
      var st = attributionStatus(a);
      return Number(a.revenue_cents || 0) > 0 && (st === 'pendente' || st === 'nao_atribuida');
    });
    var closedPeople = new Set(sales.map(function (a) { return personKeyOf(a.contact_id, contacts); }));
    var legacySeen = new Set();
    var legacy = (sends || []).filter(function (x) {
      if (!x || !x.returned_at || Number(x.revenue_cents || 0) <= 0) return false;
      var person = personKeyOf(x.contact_id, contacts);
      if (closedPeople.has(person)) return false;
      var k = [person, Number(x.revenue_cents || 0), String(x.returned_at).slice(0, 10)].join('|');
      if (legacySeen.has(k)) return false;
      legacySeen.add(k);
      return true;
    });
    var recovered = sales.concat(legacy);
    return {
      recoveredRevenue: recovered.reduce(function (sum, x) { return sum + Number(x.revenue_cents || 0); }, 0),
      recoveredCount: recovered.length,
      attendedCount: closed.length,
      serviceRevenue: service.revenue,
      serviceCount: service.count,
      unassignedRevenue: unassigned.reduce(function (sum, a) { return sum + Number(a.revenue_cents || 0); }, 0),
      unassignedCount: unassigned.length
    };
  }


  // Uma comanda, um lugar (Bio 17/12): Agendamentos/pedidos = só
  // abertos/confirmados ainda por acontecer; Atendimentos concluídos =
  // só fechadas. Vale para cards E funil — fechada nunca conta nos dois.
  function isOpenAppointment(a) {
    if (!a || isClosedAppointment(a)) return false;
    var status = String(a.status || '').toLowerCase();
    return status === 'agendado' || status === 'confirmado';
  }
  function activityMetrics(appointments, sends, replies, contacts) {
    var appts = appointments || [];
    var personOf = function (row) { return row && row.contact_id ? personKeyOf(row.contact_id, contacts) : ''; };
    var uniqClients = function (rows) {
      return new Set(rows.map(personOf).filter(Boolean)).size;
    };
    var sentRows = (sends || []).filter(function (x) {
      return ['enviado', 'respondido'].indexOf(String((x && x.status) || '').toLowerCase()) >= 0;
    });
    var replyRows = replies || [];
    var openRows = appts.filter(isOpenAppointment);
    var attendedRows = appts.filter(function (a) { return isClosedAppointment(a); });
    // Taxa honesta (Bio 17/12): cliente único que respondeu E recebeu
    // envio ÷ cliente único que recebeu. Resposta espontânea/de teste
    // sem envio ligado não infla a taxa, e não há teto mascarando
    // divergência — o numerador é subconjunto do denominador.
    var sentPeople = new Set(sentRows.map(personOf).filter(Boolean));
    // Ordem importa: resposta ANTES do primeiro envio não foi causada
    // por ele (espontânea/teste) e não entra na taxa.
    var firstSendAt = {};
    sentRows.forEach(function (x) {
      var person = personOf(x);
      var t = new Date(x.sent_at || x.responded_at || x.created_at || 0).getTime();
      if (person && t && !isNaN(t) && (!firstSendAt[person] || t < firstSendAt[person])) firstSendAt[person] = t;
    });
    var linkedReplyRows = replyRows.filter(function (r) {
      var person = personOf(r);
      if (!sentPeople.has(person)) return false;
      var replyAt = new Date(r.created_at || 0).getTime();
      return !replyAt || isNaN(replyAt) || !firstSendAt[person] || replyAt >= firstSendAt[person];
    });
    var linkedClients = uniqClients(linkedReplyRows);
    var rate = sentPeople.size ? Math.round(linkedClients / sentPeople.size * 100) : 0;
    return {
      sent: sentRows.length,
      sentClients: sentPeople.size,
      replies: replyRows.length,
      repliesClients: uniqClients(replyRows),
      linkedReplies: linkedReplyRows.length,
      linkedReplyClients: linkedClients,
      unlinkedReplies: replyRows.length - linkedReplyRows.length,
      unlinkedReplyClients: uniqClients(replyRows.filter(function (r) { return linkedReplyRows.indexOf(r) < 0; })),
      responseRate: rate,
      appointments: openRows.length,
      appointmentsClients: uniqClients(openRows),
      attended: attendedRows.length,
      attendedClients: uniqClients(attendedRows)
    };
  }

  // Conta única de "Esperando resposta" (Painel) x "Novas" (Respostas):
  // toda resposta ainda não tratada espera o comerciante, não só quem
  // quer agendar. Antes o card do Painel usava só cliente quente
  // (quer_agendar + novo): preço, dúvida, saudação e áudio pendente
  // chegavam, apareciam em Respostas e o card não mexia ("parou de
  // contabilizar", Bio 17/12). Cliente quente segue sendo o subconjunto
  // quer_agendar. SAIR não espera resposta (não chamar) e já
  // tratado/confirmado sai da conta pelo status/carimbo.
  // Banner é outra conta (Bio 17/12: "todo tipo de mensagem sem
  // exceção"): toda resposta nova não tratada aparece no banner,
  // inclusive SAIR — mas SAIR só como aviso informativo, sem botão de
  // responder nem incentivo a chamar (proteção do número/opt-out).
  function replyIntentOf(reply, intentOf) {
    try { return String((intentOf ? intentOf(reply) : reply.intent) || '').toLowerCase().trim(); } catch (e) { return ''; }
  }
  function isBannerReply(reply, intentOf) {
    if (!reply || reply.handled_at) return false;
    var status = String(reply.status || '').toLowerCase().trim();
    return ['novo', 'nova', 'new', 'pendente', 'aguardando', ''].indexOf(status) >= 0;
  }
  function isWaitingReply(reply, intentOf) {
    if (!isBannerReply(reply, intentOf)) return false;
    var intent = replyIntentOf(reply, intentOf);
    return intent !== 'sair' && intent !== 'optout';
  }
  function waitingReplyMetrics(replies, intentOf) {
    var banner = (replies || []).filter(function (r) { return isBannerReply(r, intentOf); });
    var rows = banner.filter(function (r) { return isWaitingReply(r, intentOf); });
    var hot = rows.filter(function (r) { return replyIntentOf(r, intentOf) === 'quer_agendar'; });
    var optout = banner.filter(function (r) {
      var intent = replyIntentOf(r, intentOf);
      return intent === 'sair' || intent === 'optout';
    });
    return { waiting: rows.length, hot: hot.length, waitingRows: rows, hotRows: hot,
      banner: banner.length, bannerRows: banner, optout: optout.length, optoutRows: optout };
  }


  // ---- 1B ficha individual: histórico real do cliente -------------------
  // Fonte: appointments fechados + service_history, deduplicando o espelho
  // (mesma pessoa/dia/serviço/valor ou appointment_id). Snapshot do contato
  // não entra como visita — só fato registrado conta.
  function clientProfile(contact, appointments, serviceHistory, contacts, options) {
    options = options || {};
    if (!contact) return null;
    var key = phonePersonKey(contact.phone) || ('id:' + String(contact.id || ''));
    var ids = {};
    (contacts || []).forEach(function (c) {
      if (c && (String(c.id) === String(contact.id) || samePersonPhone(c.phone, contact.phone))) ids[String(c.id)] = true;
    });
    ids[String(contact.id)] = true;
    function norm(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');}
    function day(t){var d=new Date(t);return isNaN(d)?'':d.toISOString().slice(0,10);}
    var events=[]; var seen={}; var apptIds={};
    (appointments||[]).forEach(function(a){
      if(!a||!ids[String(a.contact_id)]||!isClosedAppointment(a))return;
      var at=closedAppointmentAt(a)||new Date(a.created_at||0).getTime();
      if(!at||isNaN(at))return;
      var parts=splitServiceAndProfessional(a.service_name||'');
      var ev={id:a.id||null,source:'appointment',at:at,date:day(at),service:parts.service||'Atendimento',professional:a.professional_name||parts.professional||'',valueCents:Number(a.revenue_cents||0),origin:appointmentOrigin(a)||'',attributionStatus:attributionStatus(a)};
      events.push(ev); if(a.id)apptIds[String(a.id)]=true;
      seen[[day(at),norm(ev.service),ev.valueCents].join('|')]=true;
    });
    (serviceHistory||[]).forEach(function(h){
      if(!h||!ids[String(h.contact_id)])return;
      if(h.appointment_id&&apptIds[String(h.appointment_id)])return;
      var at=new Date(h.performed_at||h.created_at||0).getTime();
      if(!at||isNaN(at))return;
      var parts=splitServiceAndProfessional(h.service_name||'');
      var ev={id:h.id||null,source:'service_history',at:at,date:day(at),service:parts.service||'Atendimento',professional:h.professional_name||parts.professional||'',valueCents:Number(h.value_cents||0),origin:'registro_servico',attributionStatus:'nao_atribuida'};
      var k=[day(at),norm(ev.service),ev.valueCents].join('|');
      if(seen[k])return; seen[k]=true; events.push(ev);
    });
    events.sort(function(a,b){return b.at-a.at;});
    var visitDays=[]; var seenDay={};
    events.forEach(function(e){if(!seenDay[e.date]){seenDay[e.date]=true;visitDays.push(e.date);}});
    visitDays.sort();
    var intervals=[];
    for(var i=1;i<visitDays.length;i++)intervals.push(Math.round((new Date(visitDays[i]+'T12:00:00Z')-new Date(visitDays[i-1]+'T12:00:00Z'))/86400000));
    var sorted=intervals.slice().sort(function(a,b){return a-b;});
    var median=null;
    if(sorted.length){var mid=Math.floor(sorted.length/2);median=sorted.length%2?sorted[mid]:Math.round((sorted[mid-1]+sorted[mid])/2);}
    var total=events.reduce(function(sum,e){return sum+e.valueCents;},0);
    var paid=events.filter(function(e){return e.valueCents>0;});
    function top(field){var counts={},best='';events.forEach(function(e){var v=String(e[field]||'').trim();if(!v)return;counts[v]=(counts[v]||0)+1;if(!best||counts[v]>counts[best])best=v;});return best;}
    var last=events[0]||null;
    var today=options.today?new Date(String(options.today).slice(0,10)+'T12:00:00Z').getTime():Date.now();
    var daysSince=last?Math.max(0,Math.floor((today-last.at)/86400000)):null;
    var margin=median?Math.max(3,Math.round(median*0.2)):null;
    var status=!last?'sem_historico':!median?'sem_padrao':daysSince>median+margin?'vencido':daysSince>=median-margin?'vencendo':'em_dia';
    return {
      contactId:contact.id,events:events,visitCount:visitDays.length,eventCount:events.length,
      lastVisitAt:last?last.at:null,lastVisitDate:last?last.date:null,lastService:last?last.service:'',lastProfessional:last?last.professional:'',lastValueCents:last?last.valueCents:0,
      totalCents:total,averageTicketCents:paid.length?Math.round(total/paid.length):0,
      intervals:intervals,intervalDays:median,intervalCount:intervals.length,
      intervalConfidence:intervals.length>=3?'consolidado':intervals.length>=1?'inicial':'sem_padrao',
      nextExpectedDate:last&&median?day(last.at+median*86400000):null,daysSinceLastVisit:daysSince,returnStatus:status,
      topService:top('service'),topProfessional:top('professional')
    };
  }


  // ---- P3: inteligência de conversas (opt-in, sugestão confirmável) ----
  // Extrai serviço/profissional/data/hora/valor da mensagem do cliente.
  // É SUGESTÃO: nunca cria comanda/venda sozinha; o comerciante confere,
  // edita e confirma. Sem evidência no texto, campo fica vazio.
  function extractConversationSuggestion(text, options) {
    var opts = options || {};
    var raw = String(text || '');
    var t = ' ' + normalizeSearchText(raw) + ' ';
    var out = { service: '', professional: '', date: '', time: '', valueCents: 0, fields: [] };
    if (!raw.trim()) return out;
    // Negação não é pedido: "não quero corte amanhã" não gera sugestão
    // pronta (um toque viraria comanda/receita errada).
    if (/\b(nao quero|nao vou|nao posso|nao consigo|nao precisa|nao marca|nao agend\w*|sem interesse|desisti|cancela|cancelar)\b/.test(t)
      && !/\b(mas|porem)\b[^.]*\b(quero|pode|marca|agend\w*)\b/.test(t)) {
      out.negated = true;
      return out;
    }
    // Valor: R$ 45 / 45 reais / 45,50 (só com marcador de dinheiro)
    var vm = raw.match(/r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i)
      || raw.match(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:reais|conto)\b/i);
    if (vm) {
      var cents = parseServiceValueCents(vm[1]);
      if (cents && cents.cents > 0) { out.valueCents = cents.cents; out.fields.push('valor'); }
    }
    // Hora: 14h, 14h30, 14:30, às 9
    var hm = t.match(/\b(?:as\s+)?(\d{1,2})[:h](\d{2})?\b/) || t.match(/\bas\s+(\d{1,2})\b(?!\s*(?:reais|dias|semanas))/);
    if (hm) {
      var hh = Number(hm[1]), mm = Number(hm[2] || 0);
      if (hh >= 0 && hh <= 23 && mm <= 59 && !(hh < 6 && !hm[2])) {
        out.time = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
        out.fields.push('hora');
      }
    }
    // Data: hoje/amanhã/depois de amanhã, dia da semana, dd/mm
    var now = opts.now ? new Date(opts.now) : new Date();
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    var dm = raw.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (dm) {
      var y = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : base.getFullYear();
      var cand = new Date(y, Number(dm[2]) - 1, Number(dm[1]));
      if (!dm[3] && cand < base) cand = new Date(y + 1, Number(dm[2]) - 1, Number(dm[1]));
      if (cand.getDate() === Number(dm[1])) { out.date = iso(cand); out.fields.push('data'); }
    } else if (/\bdepois de amanha\b/.test(t)) { out.date = iso(new Date(base.getTime() + 2 * 86400000)); out.fields.push('data'); }
    else if (/\bamanha\b/.test(t)) { out.date = iso(new Date(base.getTime() + 86400000)); out.fields.push('data'); }
    else if (/\bhoje\b/.test(t)) { out.date = iso(base); out.fields.push('data'); }
    else {
      var weekdays = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
      for (var wi = 0; wi < 7; wi++) {
        if (new RegExp('\\b' + weekdays[wi] + '\\b').test(t)) {
          var delta = (wi - base.getDay() + 7) % 7;
          if (delta === 0) delta = 7; // "sábado" dito no sábado = próximo
          out.date = iso(new Date(base.getTime() + delta * 86400000));
          out.fields.push('data');
          break;
        }
      }
    }
    // Serviço: catálogo do comerciante primeiro; depois aliases do segmento
    var catalog = Array.isArray(opts.catalog) ? opts.catalog : [];
    var bestName = '', bestLen = 0, bestPrice = 0;
    catalog.forEach(function (item) {
      var name = String((item && item.name) || '').trim();
      var key = normalizeSearchText(name);
      if (key.length >= 3 && t.indexOf(' ' + key + ' ') >= 0 && key.length > bestLen) {
        bestName = name; bestLen = key.length;
        bestPrice = Number(item.price_cents || 0) || 0;
      }
    });
    if (!bestName && opts.segment) {
      var profile = resolveSegmentProfile(opts.segment);
      (profile.services || []).forEach(function (svc) {
        (svc.aliases || []).forEach(function (alias) {
          var key = normalizeSearchText(alias);
          if (key.length >= 3 && t.indexOf(' ' + key + ' ') >= 0 && key.length > bestLen) {
            bestName = svc.label; bestLen = key.length;
          }
        });
      });
    }
    if (bestName) {
      out.service = bestName; out.fields.push('servico');
      if (!out.valueCents && bestPrice > 0) { out.valueCents = bestPrice; out.fields.push('valor'); out.valueFromCatalog = true; }
    }
    // Profissional: lista conhecida; senão "com <Nome>" capitalizado no original
    var pros = Array.isArray(opts.professionals) ? opts.professionals : [];
    for (var pi = 0; pi < pros.length; pi++) {
      var pname = String(pros[pi] || '').trim();
      var pkey = normalizeSearchText(pname);
      if (pkey.length >= 3 && t.indexOf(' ' + pkey + ' ') >= 0) { out.professional = pname; break; }
    }
    if (!out.professional) {
      var pm = raw.match(/\bcom\s+(?:o\s+|a\s+)?([A-ZÀ-Ú][a-zà-ú]{2,})(?=[\s,.!?]|$)/);
      if (pm && !/^(hoje|amanha|você|voce|pix|cartão|cartao)$/i.test(pm[1])) out.professional = pm[1];
    }
    if (out.professional) out.fields.push('profissional');
    return out;
  }


  // ---- P4: oportunidades automáticas com aprovação humana ---------------
  // Junta cliente quente, orçamento vencendo e retorno vencido/vencendo
  // numa fila só, por prioridade. NADA é enviado daqui: a fila só sugere;
  // o comerciante aprova (abre o WhatsApp/resposta) ou descarta. SAIR e
  // autorização pendente ficam fora de tudo; elegibilidade anti-ban
  // (intervalo, já na fila) bloqueia a aprovação com o motivo visível.
  var OPPORTUNITY_RANK = { cliente_quente: 0, orcamento: 1, vencido: 2, vencendo: 3 };
  function buildOpportunities(input) {
    var opts = input || {};
    var contacts = opts.contacts || [];
    var byId = {};
    contacts.forEach(function (c) { if (c && c.id) byId[String(c.id)] = c; });
    var dismissed = {};
    (opts.dismissedKeys || []).forEach(function (k) { dismissed[String(k)] = true; });
    var todayKey = String(opts.todayKey || '').slice(0, 10);
    var tomorrowKey = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(todayKey)) {
      var d = new Date(todayKey + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + 1);
      tomorrowKey = d.toISOString().slice(0, 10);
    }
    var rows = [];
    function authorized(contact) {
      return contact && String(contact.consent_status || '').toLowerCase() === 'autorizado';
    }
    function push(row) {
      if (!authorized(row.contact)) return;
      if (dismissed[row.key]) return;
      if (typeof opts.eligibility === 'function') {
        var check = opts.eligibility(row.contact, row) || {};
        if (!check.ok) {
          if (check.reason === 'sair' || check.reason === 'pendente') return;
          row.blockedReason = check.reason || 'bloqueado';
          row.blockedMessage = check.message || 'Bloqueado pela proteção do número.';
        }
      }
      rows.push(row);
    }
    // Cliente quente: resposta quer_agendar ainda esperando o comerciante.
    (opts.replies || []).forEach(function (r) {
      if (!r || !isWaitingReply(r, opts.intentOf)) return;
      if (replyIntentOf(r, opts.intentOf) !== 'quer_agendar') return;
      var contact = byId[String(r.contact_id)];
      push({
        key: 'quente:' + String(r.id || r.contact_id),
        type: 'cliente_quente', rank: OPPORTUNITY_RANK.cliente_quente,
        contact: contact, replyId: r.id || null,
        title: '🔥 Cliente quente esperando',
        detail: 'Quer agendar e ainda não foi respondido — responder rápido fecha a venda.',
        at: r.created_at || ''
      });
    });
    // Orçamento: chamada programada pendente com validade hoje/amanhã/vencida.
    (opts.scheduledCalls || []).forEach(function (item) {
      if (!item || String(item.status || 'pendente') !== 'pendente') return;
      var validUntil = String(item.budget_valid_until || '').slice(0, 10);
      if (!validUntil || !todayKey || validUntil > tomorrowKey) return;
      var contact = byId[String(item.contact_id)];
      var when = validUntil < todayKey ? 'venceu' : validUntil === todayKey ? 'vence hoje' : 'vence amanhã';
      push({
        key: 'orcamento:' + String(item.id),
        type: 'orcamento', rank: OPPORTUNITY_RANK.orcamento,
        contact: contact, scheduledId: item.id,
        budgetCents: Number(item.budget_cents || 0), budgetValidUntil: validUntil,
        subject: item.subject || '',
        title: '💰 Orçamento ' + when,
        detail: (item.subject ? item.subject + ' · ' : '') + 'chamar antes de perder a validade.',
        at: validUntil
      });
    });
    // Retorno vencido/vencendo pelo ritmo pessoal ou ciclo do segmento.
    (opts.returns || []).forEach(function (row) {
      if (!row || !row.ret) return;
      var status = row.ret.status;
      if (status !== 'vencido' && status !== 'vencendo') return;
      push({
        key: 'retorno:' + String(row.contact && row.contact.id) + ':' + String(row.ret.serviceName || '') + ':' + String(row.ret.lastDate || ''),
        type: status, rank: OPPORTUNITY_RANK[status],
        contact: row.contact, ret: row.ret,
        title: status === 'vencido' ? '⏰ Passou da época de voltar' : '🗓️ Chegando na época de voltar',
        detail: row.ret.serviceName + (row.ret.source === 'ritmo_pessoal'
          ? ' · ritmo dele a cada ' + row.ret.cycleDays + ' dias'
          : ' · ciclo de ' + row.ret.cycleDays + ' dias')
          + (status === 'vencido' ? ' · há ' + row.ret.overdueDays + ' dia(s) além da janela' : ''),
        at: row.ret.lastDate || ''
      });
    });
    // Uma oportunidade por pessoa: vale a mais urgente; as outras viram
    // aviso "também" no mesmo cartão, sem chamar duas vezes.
    rows.sort(function (a, b) {
      return a.rank - b.rank || String(a.at).localeCompare(String(b.at))
        || String(a.contact.name || '').localeCompare(String(b.contact.name || ''), 'pt-BR');
    });
    var seen = {}, out = [];
    rows.forEach(function (row) {
      var person = phonePersonKey(row.contact.phone) || ('id:' + row.contact.id);
      if (seen[person]) { seen[person].also.push(row.type); return; }
      row.also = [];
      seen[person] = row;
      out.push(row);
    });
    return out;
  }

  // ---- P5: relatórios / inteligência comercial ------------------------
  // Período único dito na tela (7/30/90 dias ou tudo): receita em três
  // gavetas sem mistura — atribuída (evidência na janela de 30 dias ou
  // legado histórico), serviço (registro de serviço) e pendente (fechada
  // sem evidência, fora da recuperada). Retorno pelo ritmo pessoal da
  // ficha 1B: em dia / vencendo / vencido / sem padrão. Nada inventado:
  // sem registro no período, número é zero e a tela diz o período.
  function commercialReport(input) {
    var opts = input || {};
    var days = Number(opts.days || 0); // 0 = tudo
    var now = opts.now ? new Date(opts.now).getTime() : Date.now();
    var from = days > 0 ? now - days * 86400000 : 0;
    var inPeriod = function (t) { return t > 0 && t >= from && t <= now + 86400000; };
    var stamp = function (x, fields) {
      for (var i = 0; i < fields.length; i++) {
        var t = new Date(x && x[fields[i]] || 0).getTime();
        if (t > 0) return t;
      }
      return 0;
    };
    var contacts = opts.contacts || [];
    var appts = (opts.appointments || []).filter(function (a) {
      return isClosedAppointment(a) && inPeriod(closedAppointmentAt(a) || stamp(a, ['created_at']));
    });
    var history = (opts.serviceHistory || []).filter(function (h) {
      return inPeriod(stamp(h, ['performed_at', 'created_at']));
    });
    var sends = (opts.sends || []).filter(function (x) {
      return ['enviado', 'respondido'].indexOf(String((x && x.status) || '').toLowerCase()) >= 0
        && inPeriod(stamp(x, ['sent_at', 'created_at']));
    });
    var replies = (opts.replies || []).filter(function (r) {
      return inPeriod(stamp(r, ['created_at']));
    });
    var legacySends = (opts.sends || []).filter(function (x) { return x && x.returned_at && inPeriod(stamp(x, ['returned_at'])); });
    var rev = revenueMetrics(appts, legacySends, history, contacts);
    var act = activityMetrics(opts.appointments || [], sends, replies, contacts);
    var legacyRevenue = appts.filter(function (a) {
      return !isServiceRegistrationAppointment(a) && Number(a.revenue_cents || 0) > 0
        && attributionStatus(a) === 'legado';
    }).reduce(function (sum, a) { return sum + Number(a.revenue_cents || 0); }, 0);
    var totalRevenue = rev.recoveredRevenue + rev.serviceRevenue + rev.unassignedRevenue;
    // Ticket médio: numerador e denominador do MESMO universo — todas
    // as receitas pagas (comanda + histórico + legado), não só comandas.
    var paidCount = rev.recoveredCount + rev.serviceCount + rev.unassignedCount;
    // Retorno pelo ritmo: uma pessoa, uma contagem (duplicado não repete).
    var rhythm = { em_dia: 0, vencendo: 0, vencido: 0, sem_padrao: 0, sem_historico: 0 };
    var seenPerson = {};
    contacts.forEach(function (c) {
      if (!c) return;
      var person = phonePersonKey(c.phone) || ('id:' + c.id);
      if (seenPerson[person]) return;
      seenPerson[person] = true;
      var profile = clientProfile(c, opts.appointments || [], opts.serviceHistory || [], contacts, { today: new Date(now).toISOString() });
      var status = profile ? profile.returnStatus : 'sem_historico';
      if (Object.prototype.hasOwnProperty.call(rhythm, status)) rhythm[status]++;
    });
    var serviceCounts = {};
    appts.forEach(function (a) {
      var name = splitServiceAndProfessional(a.service_name || '').service;
      if (name && name.toLowerCase() !== 'retorno retenly') serviceCounts[name] = (serviceCounts[name] || 0) + 1;
    });
    var topService = Object.keys(serviceCounts).sort(function (a, b) { return serviceCounts[b] - serviceCounts[a]; })[0] || '';
    return {
      days: days,
      periodLabel: days > 0 ? 'Últimos ' + days + ' dias' : 'Todo o período',
      from: from ? new Date(from).toISOString() : null,
      to: new Date(now).toISOString(),
      attributedRevenue: rev.recoveredRevenue,
      attributedCount: rev.recoveredCount,
      legacyRevenue: legacyRevenue,
      serviceRevenue: rev.serviceRevenue,
      serviceCount: rev.serviceCount,
      pendingRevenue: rev.unassignedRevenue,
      pendingCount: rev.unassignedCount,
      totalRevenue: totalRevenue,
      closedCount: appts.length,
      averageTicketCents: paidCount ? Math.round(totalRevenue / paidCount) : 0,
      paidCount: paidCount,
      sent: act.sent, sentClients: act.sentClients,
      replies: act.replies, repliesClients: act.repliesClients,
      responseRate: act.responseRate,
      rhythm: rhythm,
      topService: topService,
      topServiceCount: topService ? serviceCounts[topService] : 0
    };
  }


  var APPOINTMENT_ITEM_CATEGORIES = ['corte','barba','combo','servico','produto','outros'];
  function normalizeAppointmentItems(items) {
    return (Array.isArray(items) ? items : []).map(function (item) {
      var name = String(item && item.name || '').trim().slice(0, 120);
      var category = APPOINTMENT_ITEM_CATEGORIES.indexOf(item && item.category) >= 0 ? item.category : 'servico';
      var quantity = Math.min(999, Math.max(1, Math.round(Number(item && item.quantity) || 1)));
      var unit = Math.max(0, Math.round(Number(item && (item.unit_value_cents != null ? item.unit_value_cents : item.unitValueCents)) || 0));
      return { category: category, name: name, quantity: quantity, unit_value_cents: unit, total_value_cents: quantity * unit };
    }).filter(function (item) { return item.name; });
  }
  function appointmentItemsTotalCents(items) {
    return normalizeAppointmentItems(items).reduce(function (sum, item) { return sum + item.total_value_cents; }, 0);
  }
  // Receita mora uma vez só em appointments.revenue_cents. Itens detalham
  // a comanda; somar itens + revenue_cents duplicaria o dinheiro.
  function appointmentRevenueCents(appointment) {
    return Math.max(0, Math.round(Number(appointment && appointment.revenue_cents) || 0));
  }

  // Planos/franquia: automação nunca ilimitada.
  var RETENLY_PLANS=[
    {code:'manual',name:'Manual assistido',amountCents:4990,includedMessages:0,description:'Você envia pelo seu próprio WhatsApp. Custo de mensagem zero.'},
    {code:'automacao',name:'Automação',amountCents:9990,includedMessages:150,description:'150 mensagens de automação inclusas por ciclo.'}
  ];
  var MESSAGE_PACKAGES=[
    {code:'pacote_100',messages:100,amountCents:4990},
    {code:'pacote_200',messages:200,amountCents:8990}
  ];
  function planByCode(code){return RETENLY_PLANS.find(function(x){return x.code===code;})||RETENLY_PLANS[0];}
  function subscriptionPlan(sub){
    if(!sub) return RETENLY_PLANS[0];
    if(sub.plan_code) return planByCode(sub.plan_code);
    var name=String(sub.plan_name||'').toLowerCase();
    if(name.indexOf('automa')>=0||Number(sub.amount_cents||0)>=9990) return RETENLY_PLANS[1];
    return RETENLY_PLANS[0];
  }
  function messageBalance(sub){
    var plan=subscriptionPlan(sub);
    var included=sub&&sub.automation_included_messages!=null?Math.max(0,Math.round(Number(sub.automation_included_messages)||0)):plan.includedMessages;
    var extra=Math.max(0,Math.round(Number(sub&&sub.automation_extra_balance)||0));
    var used=Math.max(0,Math.round(Number(sub&&sub.automation_used_cycle)||0));
    var total=included+extra;
    return {plan:plan,included:included,extra:extra,used:used,total:total,remaining:Math.max(0,total-used),unlimited:false,exhausted:plan.code==='automacao'&&total-used<=0};
  }
  function canSendAutomation(sub,count){
    var b=messageBalance(sub); var n=Math.max(1,Math.round(Number(count)||1));
    return b.plan.code==='automacao'&&b.remaining>=n;
  }


  var api = {
    SERVICE_CYCLES: SERVICE_CYCLES,
    SEGMENT_PROFILES: SEGMENT_PROFILES,
    GENERIC_PROFILE: GENERIC_PROFILE,
    normalizeServiceName: normalizeServiceName,
    resolveSegmentProfile: resolveSegmentProfile,
    getSegmentProfile: resolveSegmentProfile,
    listSegmentServices: listSegmentServices,
    splitServiceAndProfessional: splitServiceAndProfessional,
    findServiceCycle: findServiceCycle,
    defaultServiceCycle: defaultServiceCycle,
    daysBetween: daysBetween,
    serviceReturnStatus: serviceReturnStatus,
    buildServiceReturns: buildServiceReturns,
    timePhrase: timePhrase,
    serviceReturnMessage: serviceReturnMessage,
    normalizeSearchText: normalizeSearchText,
    serviceClientLabel: serviceClientLabel,
    searchServiceClients: searchServiceClients,
    resolveServiceClient: resolveServiceClient,
    parseServiceValueCents: parseServiceValueCents,
    validateServiceRegistration: validateServiceRegistration,
    isClosedAppointment: isClosedAppointment,
    closedAppointmentAt: closedAppointmentAt,
    hasRecentClosedAppointment: hasRecentClosedAppointment,
    hasRecentActiveAppointment: hasRecentActiveAppointment,
    hasRecentReplyEngagement: hasRecentReplyEngagement,
    isServiceRegistrationAppointment: isServiceRegistrationAppointment,
    appointmentOrigin: appointmentOrigin,
    attributionStatus: attributionStatus,
    attributionDecision: attributionDecision,
    ATTRIBUTION_WINDOW_DAYS: ATTRIBUTION_WINDOW_DAYS,
    serviceRevenueMetrics: serviceRevenueMetrics,
    revenueMetrics: revenueMetrics,
    activityMetrics: activityMetrics,
    isOpenAppointment: isOpenAppointment,
    phonePersonKey: phonePersonKey,
    personKeyOf: personKeyOf,
    samePersonPhone: samePersonPhone,
    isWaitingReply: isWaitingReply,
    isBannerReply: isBannerReply,
    waitingReplyMetrics: waitingReplyMetrics,
    clientProfile: clientProfile,
    extractConversationSuggestion: extractConversationSuggestion,
    buildOpportunities: buildOpportunities,
    commercialReport: commercialReport,
    APPOINTMENT_ITEM_CATEGORIES: APPOINTMENT_ITEM_CATEGORIES,
    normalizeAppointmentItems: normalizeAppointmentItems,
    appointmentItemsTotalCents: appointmentItemsTotalCents,
    appointmentRevenueCents: appointmentRevenueCents,
    RETENLY_PLANS: RETENLY_PLANS,
    MESSAGE_PACKAGES: MESSAGE_PACKAGES,
    planByCode: planByCode,
    subscriptionPlan: subscriptionPlan,
    messageBalance: messageBalance,
    canSendAutomation: canSendAutomation
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RetenlyServiceCycles = api;
})(typeof window !== 'undefined' ? window : globalThis);
