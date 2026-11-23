# Fazenda de Impressão

Site institucional da Fazenda de Impressão, publicado como Cloudflare Worker com static assets.

## Estrutura

- `public/`: páginas, imagens, fontes e cabeçalhos HTTP (`_headers`). Servido direto pela Cloudflare.
- `public/catalogo/`: catálogo virtual dos equipamentos. `catalogo.json` é a fonte dos dados (equipamentos, recursos, posição dos marcadores na imagem e mídias); `catalogo.js` monta as páginas e o visor.
- `src/worker.ts`: roda só nas rotas `/api/*`, `/midia/*` e `/catalogo/*`. Atende `POST /api/contato` (formulários, enviados pelo Resend), serve vídeos e PDFs do catálogo a partir do R2 em `/midia/*` e monta as páginas de cada equipamento (`/catalogo/atlas-matrix` etc.) com título e meta tags próprios.
- `scripts/`: preparo e envio das mídias do catálogo.
- `media/` (fora do git): originais e versões otimizadas das mídias do catálogo.
- `wrangler.jsonc`: configuração do Worker, bucket R2 e variáveis públicas (remetente e destinatário dos e-mails).

## Mídias do catálogo

Vídeos e PDFs passam do limite de 25 MiB por arquivo dos static assets, então ficam no bucket R2 `fazenda-catalogo-midia`. Imagens e pôsteres são pequenos e ficam em `public/catalogo/`.

```bash
npm run midia:otimizar        # baixa os originais e gera as versões para a web em media/
npm run midia:upload:local    # envia vídeos e PDFs para o R2 local do `npm run dev`
npm run midia:upload          # envia para o R2 de produção
```

Para trocar ou incluir uma mídia: coloque o arquivo otimizado em `media/v/` (vídeo) ou `media/doc/` (PDF), envie com `npm run midia:upload` e referencie em `catalogo.json` como `/midia/v/<arquivo>.mp4`. Use nomes novos a cada versão do arquivo: o cache é imutável.

## Desenvolvimento

```bash
npm install
cp .dev.vars.example .dev.vars   # coloque uma API key de teste do Resend
npm run midia:upload:local       # uma vez, para o catálogo ter vídeos no ambiente local
npm run dev                      # http://localhost:8787
npm run typecheck
```

## Deploy

```bash
npx wrangler login
npx wrangler secret put RESEND_API_KEY   # só na primeira vez ou ao trocar a chave
npm run deploy
```

O passo a passo completo da primeira publicação (DNS, domínio, Resend) está no `TODO.md`.
