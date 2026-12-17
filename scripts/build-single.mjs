// Gera as versões de arquivo único (.single.ts) para colar no editor do
// painel do Supabase: index.ts da função com os _shared/ embutidos.
// Uso: node scripts/build-single.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

// Remove `export ` das declarações e imports relativos de um _shared.
function embedShared(rel) {
  return read(rel)
    .replace(/^import .*;\n/gm, "") // imports npm sobem para o topo em build()
    .replace(/^export (async function|function|interface|type|const|class)/gm, "$1")
    .trim();
}

function build(fnName) {
  const indexRel = `supabase/functions/${fnName}/index.ts`;
  const source = read(indexRel);
  const lines = source.split("\n");

  // Cabeçalho de comentários da função + nota de arquivo único.
  const header = [];
  let i = 0;
  while (i < lines.length && (lines[i].startsWith("//") || lines[i].trim() === "")) {
    header.push(lines[i]);
    i++;
  }
  while (header.length && header[header.length - 1].trim() === "") header.pop();
  header.push(
    "// VERSAO DE ARQUIVO UNICO para colar no editor do painel do Supabase",
    "// (Edge Functions > Deploy). Gerado por scripts/build-single.mjs de",
    `// ${fnName}/index.ts + _shared/ embutido; comportamento identico.`,
    "",
  );

  const npmImports = [];
  const shared = [];
  const body = [];
  for (let li = i; li < lines.length; li++) {
    const line = lines[li];
    // Import de _shared pode vir em várias linhas (import {\n a,\n} from ...)
    if (/^import \{$/.test(line.trim())) {
      let block = line;
      while (li + 1 < lines.length && !/from "\.\.\/_shared\/[\w-]+\.ts";$/.test(lines[li])) {
        li++;
        block += "\n" + lines[li];
      }
      const m = block.match(/from "\.\.\/_shared\/([\w-]+)\.ts";$/);
      if (m) {
        const rel = `supabase/functions/_shared/${m[1]}.ts`;
        if (!shared.some((s) => s.rel === rel)) shared.push({ rel, name: m[1] });
        continue;
      }
      body.push(block);
      continue;
    }
    const sharedImport = line.match(/^import .* from "\.\.\/_shared\/([\w-]+)\.ts";$/);
    if (sharedImport) {
      const rel = `supabase/functions/_shared/${sharedImport[1]}.ts`;
      if (!shared.some((s) => s.rel === rel)) shared.push({ rel, name: sharedImport[1] });
      continue;
    }
    if (/^import .* from "npm:/.test(line)) {
      if (!npmImports.includes(line)) npmImports.push(line);
      continue;
    }
    body.push(line);
  }
  // Imports npm que vivem dentro dos _shared (ex.: web-push) sobem para o topo.
  for (const s of shared) {
    for (const line of read(s.rel).split("\n")) {
      if (/^import .* from "npm:/.test(line) && !npmImports.includes(line)) {
        npmImports.push(line);
      }
    }
  }

  const parts = [header.join("\n"), ...npmImports];
  for (const s of shared) {
    parts.push(`// ===== _shared/${s.name}.ts (embutido) =====\n${embedShared(s.rel)}`);
  }
  parts.push(`// ===== ${fnName}/index.ts =====\n${body.join("\n").trim()}`);
  const out = `supabase/functions/${fnName}.single.ts`;
  writeFileSync(join(root, out), parts.join("\n\n") + "\n");
  console.log("gerado", out);
}

for (const fn of ["kapso-webhook", "kapso-send", "push-test", "push-notify", "whatsapp-webhook"]) {
  build(fn);
}
