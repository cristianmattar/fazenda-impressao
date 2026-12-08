#!/usr/bin/env bash
# Envia os vídeos e PDFs do catálogo (media/v e media/doc) para o bucket R2.
#
#   scripts/midia-upload.sh local    # R2 simulado do `wrangler dev` (.wrangler/state)
#   scripts/midia-upload.sh remote   # bucket de produção na Cloudflare
#
# As chaves seguem o caminho público: media/v/x.mp4 → v/x.mp4 → /midia/v/x.mp4.
# Os nomes levam o hash do arquivo de origem, então reenviar um arquivo igual não muda nada.
set -euo pipefail

ALVO=${1:-}
case "$ALVO" in
  local) FLAG=--local ;;
  remote) FLAG=--remote ;;
  *) echo "Uso: $0 local|remote" >&2; exit 1 ;;
esac

BUCKET=fazenda-catalogo-midia
cd "$(dirname "$0")/.."
# Os comandos de R2 não leem o account_id do wrangler.jsonc: sem isto, quem tem acesso
# a mais de uma conta Cloudflare recebe erro em modo não interativo.
CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID:-$(grep -oE '"account_id": *"[0-9a-f]+"' wrangler.jsonc | grep -oE '[0-9a-f]{32}')}
export CLOUDFLARE_ACCOUNT_ID

enviar() {  # $1 = arquivo, $2 = content-type
  local chave=${1#media/}
  echo "→ $chave ($(du -h "$1" | cut -f1))"
  npx wrangler r2 object put "$BUCKET/$chave" --file "$1" --content-type "$2" \
    --cache-control "public, max-age=31536000, immutable" $FLAG > /dev/null
}

for f in media/v/*.mp4; do [[ $f == *.tmp.mp4 ]] || enviar "$f" video/mp4; done
for f in media/doc/*.pdf; do enviar "$f" application/pdf; done
echo "Envio concluído ($ALVO)."
