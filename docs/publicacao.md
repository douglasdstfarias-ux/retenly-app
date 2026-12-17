# Publicação do Retenly — checklist

Lição de 16/12/2026: funcionalidade entregue sem testar no celular fez o
Bio virar testador de madrugada (validação escondida, lista que não
selecionava no toque, tela antiga em cache). Não repetir.

## Antes de entregar qualquer funcionalidade

1. Validar o fluxo **tocando campo a campo como um comerciante no
   celular**: digitar, selecionar na lista, salvar e ver o resultado na
   tela. Teste de lógica sozinho não basta.
2. Nada de `<datalist>` nem validação nativa escondida: lista própria em
   fluxo normal abaixo do campo, erro visível junto ao formulário.
3. Rodar os testes: `node tests/service-cycles.test.mjs`,
   `node tests/classify.test.mjs`, `node tests/version-check.test.mjs`.

## Ao publicar

1. **Subir a versão nos dois lugares, iguais:**
   - `window.RETENLY_VERSION` no `index.html`
   - `version.json` na raiz
   Formato `AAAAMMDD.N` (ex.: `20261216.2`). O app aberto confere a
   cada 60s (e ao voltar/focar) e recarrega SOZINHO na versão nova —
   banner esperando toque não basta, cache velho no celular do cliente
   não pode existir (Bio, 17/12/2026). Se a pessoa está digitando ou
   alterou campo ainda na tela, a recarga adia e retesta a cada 10s,
   sem perder digitação.
2. Todo asset local (`assets/*.js`, `sw.js`, manifest) leva
   `?v=<versão publicada>` no `index.html` a cada publicação.
3. Depois do push, conferir a página ao vivo e confirmar que a versão
   nova é a que está no ar antes de pedir para alguém testar.

## Regra permanente do Bio (16/12/2026)
Aplicar sempre, sem o Bio precisar lembrar ou observar; na dúvida, perguntar antes:
- Campo de nome/cliente/produto/serviço: opções a partir de 3 letras (lista própria tocável), busca sem acento e por partes, clique preenche os dados ligados (telefone/WhatsApp). Homônimo diferenciado pelo telefone; nome livre continua possível.
- Redeployar a cópia estática retenly-app.pages.dev junto com cada publicação enquanto ela for o endereço temporário.
