#!/usr/bin/env bash
# Baixa as mídias originais do catálogo e gera as versões para a web.
#
#   scripts/midia-otimizar.sh [lista-de-urls] [pasta-de-saida]
#
# Padrão: media/_fonte/urls.txt → media/. Pode ser rodado de novo: pula o que já existe.
#   media/_bruto/   originais baixados (podem ser apagados depois)
#   media/v/        vídeos H.264, no máximo 1600 px de largura e 30 fps, com faststart  → R2
#   media/doc/      PDFs                                                              → R2
#   media/img/      imagens WebP em 1920 e 800 px de largura                         → public/catalogo/img
#   media/poster/   primeiro quadro útil de cada vídeo, WebP 960 px                  → public/catalogo/poster
set -uo pipefail
export LC_ALL=C   # ponto como separador decimal no awk e no ffmpeg

URLS=${1:-media/_fonte/urls.txt}
OUT=${2:-media}
RAW="$OUT/_bruto"
mkdir -p "$RAW" "$OUT/v" "$OUT/img" "$OUT/doc" "$OUT/poster"
rm -f "$OUT"/v/*.tmp.mp4

# Nome de arquivo estável: hash do base44 + nome original, em minúsculas e sem espaços.
slug() { basename "$1" | tr 'A-Z' 'a-z' | sed -E 's/_/-/; s/[^a-z0-9.-]+/-/g; s/-+/-/g'; }

pronto() {  # $1 = nome do original
  local stem=${1%.*} ext=${1##*.}
  case "$ext" in
    mp4|mov) [ -s "$OUT/v/$stem.mp4" ] && [ -s "$OUT/poster/$stem.webp" ] ;;
    png|jpg|jpeg) [ -s "$OUT/img/$stem.webp" ] && [ -s "$OUT/img/$stem-800.webp" ] ;;
    pdf) [ -s "$OUT/doc/$1" ] ;;
    *) false ;;
  esac
}

processar() {  # $1 = caminho do original
  local src=$1 b stem ext
  b=$(basename "$src"); stem=${b%.*}; ext=${b##*.}
  case "$ext" in
    mp4|mov)
      if [ ! -s "$OUT/v/$stem.mp4" ]; then
        local audio
        audio=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$src" | head -1)
        local mapa=(-map 0:v:0) som=(-an)
        [ -n "$audio" ] && mapa+=(-map 0:a:0) && som=(-c:a aac -b:a 128k -ac 2)
        ffmpeg -nostdin -v error -y -i "$src" "${mapa[@]}" \
          -vf "scale='min(1600,iw)':-2:flags=lanczos,fps=fps='min(30,source_fps)'" \
          -c:v libx264 -preset slow -crf 25 -profile:v high -pix_fmt yuv420p -threads 4 \
          "${som[@]}" -movflags +faststart "$OUT/v/$stem.tmp.mp4" \
          && mv "$OUT/v/$stem.tmp.mp4" "$OUT/v/$stem.mp4" || { echo "FALHOU $b"; return; }
      fi
      posterizar "$OUT/v/$stem.mp4"
      ;;
    png|jpg|jpeg)
      ffmpeg -nostdin -v error -y -i "$src" -vf "scale='min(1920,iw)':-2:flags=lanczos" -c:v libwebp -quality 80 "$OUT/img/$stem.webp" || echo "FALHOU $b"
      ffmpeg -nostdin -v error -y -i "$src" -vf "scale='min(800,iw)':-2:flags=lanczos" -c:v libwebp -quality 78 "$OUT/img/$stem-800.webp" || echo "FALHOU $b (800)"
      ;;
    pdf) cp "$src" "$OUT/doc/$b" ;;
  esac
}

posterizar() {  # gera o pôster a partir do vídeo já otimizado
  local mp4=$1 stem d t
  stem=$(basename "${mp4%.mp4}")
  [ -s "$OUT/poster/$stem.webp" ] && return
  d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$mp4")
  t=$(awk -v d="$d" 'BEGIN { t = d * 0.15; if (t > 3) t = 3; printf "%.2f", t }')
  ffmpeg -nostdin -v error -y -ss "$t" -i "$mp4" -frames:v 1 -vf "scale='min(960,iw)':-2" -c:v libwebp -quality 72 "$OUT/poster/$stem.webp" || echo "FALHOU pôster $stem"
}

export OUT RAW
export -f slug pronto processar posterizar

echo "== pôsteres dos vídeos já otimizados"
for f in "$OUT"/v/*.mp4; do [ -e "$f" ] && posterizar "$f"; done

echo "== baixando e processando o que falta"
# Cada arquivo é baixado e processado em sequência, 4 por vez, para não precisar de todo o espaço bruto de uma vez.
xargs -P 4 -I{} bash -c '
  url="{}"; nome=$(slug "$url")
  pronto "$nome" && exit 0
  f="$RAW/$nome"
  [ -s "$f" ] || curl -sSL --retry 3 -m 1800 -o "$f.part" "$url" && mv "$f.part" "$f" 2>/dev/null
  [ -s "$f" ] || { echo "FALHOU download $url"; exit 0; }
  processar "$f"
' < "$URLS"

echo "== resumo"
du -sh "$OUT"/v "$OUT"/doc "$OUT"/img "$OUT"/poster
ls "$OUT"/v | wc -l
