import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { isNewerVersion, updateUrl, versionJsonUrl } = require("../assets/version-check.js");

// Só avisa quando a publicada é realmente mais nova
assert.equal(isNewerVersion("20261216.1", "20261216.2"), true);
assert.equal(isNewerVersion("20261216.2", "20261217.1"), true);
assert.equal(isNewerVersion("20261216.1", "20261216.1"), false);
assert.equal(isNewerVersion("20261216.2", "20261216.1"), false);
assert.equal(isNewerVersion("", "20261216.1"), false);
assert.equal(isNewerVersion("20261216.1", ""), false);
assert.equal(isNewerVersion("20261216.9", "20261216.10"), true);

// Atualizar fura o cache sem perder link de captação/convite nem o hash
assert.equal(
  updateUrl("https://retenly.com.br/?merchant=abc#termos", "20261216.2"),
  "https://retenly.com.br/?merchant=abc&v=20261216.2#termos"
);
assert.equal(
  updateUrl("http://retenly.com.br/?v=2", "20261216.2"),
  "http://retenly.com.br/?v=20261216.2"
);

// version.json é buscado ao lado da página, sempre sem cache
assert.equal(
  versionJsonUrl("https://retenly.com.br/index.html#termos", 123),
  "https://retenly.com.br/version.json?t=123"
);

// As duas cópias da versão (index.html e version.json) precisam ser iguais,
// senão o aviso aparece (ou some) errado depois da publicação.
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const published = JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8"));
const embedded = index.match(/window\.RETENLY_VERSION\s*=\s*"([^"]+)"/);
assert.ok(embedded, "index.html precisa declarar window.RETENLY_VERSION");
assert.equal(embedded[1], published.version);

console.log("version-check: ok");

// Rótulo do botão de confirmação é simples para o comerciante em toda a UI.
assert.doesNotMatch(index, />Agendou\/pediu</);
assert.equal((index.match(/createAppointment\([^)]*\)">Confirmado</g) || []).length, 2);
const legacyApp = readFileSync(new URL("../app.js", import.meta.url), "utf8");
assert.doesNotMatch(legacyApp, />Agendou\/pediu</);
assert.match(legacyApp, /createAppointment\([^)]*\)">Confirmado</);

// Logo da capa (print do Bio): arte com margem preta em volta expande
// para ocupar o quadro de 160px sem cortar coroa nem nome.
const fitSrc = index.match(/function coverLogoFit\([\s\S]*?\n\}/);
assert.ok(fitSrc, "index.html precisa de coverLogoFit");
const coverLogoFit = eval(`(${fitSrc[0].replace("function coverLogoFit", "function")})`);
// Quadro ~302x160, logo retrato 667x1000, arte entre 20,5% e 80,2% da altura
const bio = coverLogoFit(302, 160, 667, 1000, { x0: 0.02, y0: 0.205, x1: 0.98, y1: 0.802 });
assert.ok(bio.scale > 1.5, `arte do Bio precisa ampliar (scale=${bio.scale})`);
assert.ok(bio.artH <= 160 && bio.artH > 150, `arte ocupa a altura sem cortar (artH=${bio.artH})`);
assert.ok(bio.artW <= 302, `arte não vaza na largura (artW=${bio.artW})`);
// Logo sem margem já ocupando o quadro não amplia nem corta
const cheia = coverLogoFit(302, 160, 1000, 530, { x0: 0, y0: 0, x1: 1, y1: 1 });
assert.equal(cheia.scale, 1);
assert.match(index, /onload="fitMerchantCoverLogo\(this\)"/);
assert.match(index, /\.merchant-cover-logo-wrap\{[^}]*height:160px/);
console.log("cover-logo: ok");


// Receita de serviços (caso Bio): fallback do registro preserva o valor
assert.match(index, /status:'atendido',revenue_cents:valueCents/);
assert.doesNotMatch(index, /status:'atendido',revenue_cents:0/);
console.log("service-revenue-fallback: ok");

// Comanda fechada contabiliza (caso Bio 17/12): fechar não usa prompt()
// do navegador, o Confirmado distingue horário de comanda fechada e
// Resultados tem botão explícito de fechar com valor final visível.
assert.doesNotMatch(index, /prompt\('Atendimento/);
assert.match(index, /value="fechado"/);
assert.match(index, /Comanda fechada \/ atendimento feito/);
assert.match(index, /startCloseAppointment/);
assert.match(index, />Fechar comanda</);
assert.match(index, />Confirmar horário</);
assert.doesNotMatch(index, />Confirmar</);
assert.match(index, /revenueMetricsAll/);
console.log("comanda-fechada: ok");

// Selo perdido antigo x fato novo (Bio 17/12): horário marcado/resposta
// recente classificam em acompanhamento ANTES do perdido explícito.
const clsSrc = index.match(/function contactRecoveryClass\(c\)\{[\s\S]*?\n\}/);
assert.ok(clsSrc, "index.html precisa de contactRecoveryClass");
assert.ok(clsSrc[0].indexOf("recentActive||recentReply") < clsSrc[0].indexOf("explicit==='perdido'"),
  "agendamento ativo/resposta recente precisam vencer o perdido antigo");
assert.match(index, /hasRecentActiveAppointment/);
assert.match(index, /hasRecentReplyEngagement/);
console.log("perdido-x-fato-novo: ok");
