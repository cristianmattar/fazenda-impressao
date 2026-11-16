# Fazenda de Impressão

Site institucional da Fazenda de Impressão, publicado como Cloudflare Worker com static assets.

## Estrutura

- `public/`: páginas, imagens, fontes e cabeçalhos HTTP (`_headers`). Servido direto pela Cloudflare.
- `src/worker.ts`: roda só nas rotas `/api/*`. Hoje atende `POST /api/contato`, que valida os formulários e envia o e-mail pela API do Resend.
- `wrangler.jsonc`: configuração do Worker e variáveis públicas (remetente e destinatário dos e-mails).

## Desenvolvimento

```bash
npm install
cp .dev.vars.example .dev.vars   # coloque uma API key de teste do Resend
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
