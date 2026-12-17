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
