import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  findServiceCycle,
  serviceReturnStatus,
  buildServiceReturns,
  serviceReturnMessage,
} = require("../assets/service-cycles.js");

const TODAY = "2026-12-16";

// Matching tolerante a acento, caixa e variação
assert.equal(findServiceCycle("Progressiva").cycleDays, 60);
assert.equal(findServiceCycle("COLORAÇÃO").key, "coloracao");
assert.equal(findServiceCycle("coloracao").cycleDays, 35);
assert.equal(findServiceCycle("Unhas").key, "manicure");
assert.equal(findServiceCycle("corte e barba").key, "corte-barba");
assert.equal(findServiceCycle("Troca de Óleo").cycleDays, 90);
assert.equal(findServiceCycle("serviço desconhecido xyz"), null);
assert.equal(findServiceCycle(""), null);

// Maria: progressiva há 61 dias -> vencida, chamada de retoque de raiz
const maria = {
  id: "c-maria",
  name: "Maria Silva",
  phone: "5581988888888",
  consent_status: "autorizado",
  last_service: "Progressiva",
  last_visit_date: "2026-10-16",
  professional_name: "Ana",
};
const mariaRet = serviceReturnStatus(maria, TODAY);
assert.equal(mariaRet.status, "vencido");
assert.equal(mariaRet.daysSince, 61);
assert.equal(mariaRet.overdueDays, 1);
assert.equal(mariaRet.cycle.returnLabel, "o retoque de raiz");

const msg = serviceReturnMessage(maria, mariaRet, { business_name: "Salão Bella" });
assert.match(msg, /Maria/);
assert.match(msg, /2 meses da sua progressiva com Ana/);
assert.match(msg, /retoque de raiz/);
assert.match(msg, /Responde QUERO/);
assert.match(msg, /responde SAIR/);

// Corte recente -> em dia; corte perto do ciclo -> vencendo
const corteEmDia = serviceReturnStatus(
  { last_service: "Corte", last_visit_date: "2026-12-10" },
  TODAY,
);
assert.equal(corteEmDia.status, "em_dia");
assert.equal(corteEmDia.dueInDays, 19);

const barbaVencendo = serviceReturnStatus(
  { last_service: "Barba", last_visit_date: "2026-12-06" },
  TODAY,
);
assert.equal(barbaVencendo.status, "vencendo");
assert.equal(barbaVencendo.dueInDays, 4);

// Sem serviço reconhecido ou sem data -> não entra no painel
assert.equal(serviceReturnStatus({ last_service: "Xyz", last_visit_date: "2026-01-01" }, TODAY), null);
assert.equal(serviceReturnStatus({ last_service: "Corte", last_visit_date: null }, TODAY), null);

// Lista: opt-out e pendente fora; vencido antes de vencendo antes de em dia
const lista = buildServiceReturns(
  [
    { id: "1", name: "Em Dia", consent_status: "autorizado", last_service: "Corte", last_visit_date: "2026-12-10" },
    maria,
    { id: "3", name: "Pediu SAIR", consent_status: "optout", last_service: "Progressiva", last_visit_date: "2026-09-01" },
    { id: "4", name: "Pendente", consent_status: "pendente", last_service: "Progressiva", last_visit_date: "2026-09-01" },
    { id: "5", name: "Vencendo", consent_status: "autorizado", last_service: "Barba", last_visit_date: "2026-12-06" },
  ],
  { today: TODAY },
);
assert.deepEqual(
  lista.map((x) => x.contact.name),
  ["Maria Silva", "Vencendo", "Em Dia"],
);

// Histórico/appointment mais recente enriquece serviço, profissional e data,
// inclusive profissional gravado em appointments.service_name ("— com Ana")
const enriquecida = buildServiceReturns(
  [
    {
      id: "c1",
      name: "Maria Silva",
      consent_status: "autorizado",
      last_service: "",
      last_visit_date: null,
    },
  ],
  {
    today: TODAY,
    appointments: [
      {
        contact_id: "c1",
        service_name: "Progressiva — com Ana",
        status: "realizado",
        created_at: "2026-10-16T12:00:00Z",
      },
    ],
  },
);
assert.equal(enriquecida.length, 1);
assert.equal(enriquecida[0].ret.status, "vencido");
assert.equal(enriquecida[0].ret.professional, "Ana");

// Regressão: registrar hoje um serviço feito há 61 dias não pode trocar a
// data do serviço pela data do registro (created_at do appointment)
const retroativo = buildServiceReturns(
  [
    {
      id: "c2",
      name: "Maria Silva",
      consent_status: "autorizado",
      last_service: "Progressiva",
      last_visit_date: "2026-10-16",
    },
  ],
  {
    today: TODAY,
    appointments: [
      {
        contact_id: "c2",
        service_name: "Progressiva — com Ana",
        status: "realizado",
        created_at: "2026-12-16T12:00:00Z",
      },
    ],
  },
);
assert.equal(retroativo[0].ret.daysSince, 61);
assert.equal(retroativo[0].ret.status, "vencido");
assert.equal(retroativo[0].ret.professional, "Ana");

console.log("service-cycles: todos os testes passaram");
