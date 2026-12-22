# Fazenda de Impressão

Site institucional da Fazenda de Impressão, publicado como Cloudflare Worker com static assets.

<p align="center">
  <img src="docs/captura-desktop.webp" alt="Abertura do site no computador" width="72%">
  &nbsp;
  <img src="docs/captura-celular.webp" alt="Abertura do site no celular" width="21%">
</p>

## Estrutura

- `public/`: páginas, imagens, fontes e cabeçalhos HTTP (`_headers`). Servido direto pela Cloudflare.
- `public/tecnologia/`: página de tecnologia, com o catálogo virtual dos equipamentos. `tecnologia.json` é a fonte dos dados (equipamentos, recursos, posição dos marcadores na imagem e mídias); `tecnologia.js` monta as páginas e o visor.
- `src/worker.ts`: roda só nas rotas `/api/*`, `/midia/*` e `/tecnologia/*`. Atende `POST /api/contato` (formulários: grava no D1 e avisa por e-mail pelo Resend), serve vídeos e PDFs da página de tecnologia a partir do R2 em `/midia/*` e monta as páginas de cada equipamento (`/tecnologia/atlas-matrix` etc.) com título e meta tags próprios.
- `migrations/`: esquema do banco D1 `fazenda-contatos`.
- `docs/`: capturas de tela usadas neste README (não vão para o ar).
- `scripts/`: preparo e envio das mídias da página de tecnologia.
- `media/` (fora do git): originais e versões otimizadas das mídias da página de tecnologia.
- `wrangler.jsonc`: configuração do Worker, bucket R2, banco D1, crons e variáveis públicas (remetente e destinatário dos e-mails).

## Contatos dos formulários

Cada envio é gravado na tabela `contatos` do D1 `fazenda-contatos`, que é a fonte da verdade. O e-mail ao time é só o aviso. Se o Resend falhar, o pedido é gravado mesmo assim, e o cron (a cada 15 min) reenvia o aviso até 8 vezes. Se o banco falhar, o e-mail sai mesmo assim; o visitante só vê erro quando as duas etapas falham.

O cron diário apaga os registros com mais de 2 anos (seção 6 da Política de Privacidade).

```bash
# Últimos contatos
npx wrangler d1 execute fazenda-contatos --remote --command "SELECT criado_em, perfil, nome, email, whatsapp FROM contatos ORDER BY criado_em DESC LIMIT 20"
# Avisos que não saíram depois de todas as tentativas
npx wrangler d1 execute fazenda-contatos --remote --command "SELECT id, criado_em, email_erro FROM contatos WHERE email_status <> 'enviado'"
# Pedido de exclusão de um titular (LGPD, art. 18)
npx wrangler d1 execute fazenda-contatos --remote --command "DELETE FROM contatos WHERE email = 'pessoa@exemplo.com'"
```

Para mudar o esquema, crie um arquivo novo em `migrations/` (nunca edite um já aplicado) e rode `npm run db:migrar` antes do deploy.

## Mídias da página de tecnologia

Vídeos e PDFs passam do limite de 25 MiB por arquivo dos static assets, então ficam no bucket R2 `fazenda-de-impressao-midia`. Imagens e pôsteres são pequenos e ficam em `public/tecnologia/`.

```bash
npm run midia:otimizar        # baixa os originais e gera as versões para a web em media/
npm run midia:upload:local    # envia vídeos e PDFs para o R2 local do `npm run dev`
npm run midia:upload          # envia para o R2 de produção
```

Para trocar ou incluir uma mídia: coloque o arquivo otimizado em `media/v/` (vídeo) ou `media/doc/` (PDF), envie com `npm run midia:upload` e referencie em `tecnologia.json` como `/midia/v/<arquivo>.mp4`. Use nomes novos a cada versão do arquivo: o cache é imutável.

## Desenvolvimento

```bash
npm install
cp .dev.vars.example .dev.vars   # coloque uma API key de teste do Resend
npm run db:migrar:local          # cria a tabela de contatos no D1 local
npm run midia:upload:local       # uma vez, para a página de tecnologia ter vídeos no ambiente local
npm run dev                      # http://localhost:8787
npm run typecheck
```

## Deploy

```bash
npx wrangler login
npx wrangler secret put RESEND_API_KEY   # só na primeira vez ou ao trocar a chave
npm run db:migrar                        # aplica as migrações pendentes do banco
npm run deploy
```
