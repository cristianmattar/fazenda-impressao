/**
 * Componentes compartilhados pelas páginas. Cada um é uma função que recebe as
 * propriedades escritas no marcador da página e o contexto do build, e devolve HTML.
 *
 * Na página: <!-- componente: nome {"prop":"valor"} -->  (o JSON é opcional)
 *
 * Contexto (ctx):
 *   rota    endereço público da página ("/", "/tecnologia/", "/privacidade"...)
 *   asset   (caminho) => caminho com ?v=<hash>, para cache imutável
 */
import site from '../compartilhado/site.json' with { type: 'json' };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

/** Itens do menu principal, na ordem em que aparecem. */
const MENU = [
  { href: '/tecnologia/', rotulo: 'Tecnologia' },
  { href: '/#como', rotulo: 'Como funciona' },
  { href: '/#fazendas', rotulo: 'Para fazendas' },
  { href: '/#designers', rotulo: 'Designers' },
];

/** Itens do rodapé. */
const RODAPE = [
  ...MENU,
  { href: '/#faq', rotulo: 'Perguntas frequentes' },
  { href: '/privacidade', rotulo: 'Política de privacidade' },
];

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%23243B8F'/%3E%3Ctext x='16' y='23' font-family='Arial' font-weight='700' font-size='20' text-anchor='middle' fill='white'%3EF%3C/text%3E%3C/svg%3E";

const ICONE_WHATSAPP =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>';

/** Na home, os links para as seções dela viram âncoras locais (rolam sem recarregar). */
const naInicio = (ctx) => ctx.rota === '/';
const href = (destino, ctx) => (naInicio(ctx) && destino.startsWith('/#') ? destino.slice(1) : destino);
const atual = (destino, ctx) => (destino === ctx.rota ? ' aria-current="page"' : '');

const links = (itens, ctx, indent) =>
  itens.map((i) => `${indent}<a href="${href(i.href, ctx)}"${atual(i.href, ctx)}>${esc(i.rotulo)}</a>`).join('\n');

/** Início do <head> comum: deve vir logo depois de <head>, porque o charset precisa ser o primeiro. */
export function head(_props, ctx) {
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="${FAVICON}">
<meta name="theme-color" content="#FFFFFF">
<link rel="preload" href="/fonts/work-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/familjen-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${ctx.asset('/css/base.css')}">`;
}

/** Cabeçalho do site. O item da página atual fica marcado. A página precisa de <main id="conteudo">. */
export function cabecalho(_props, ctx) {
  return `<a class="skip" href="#conteudo">Pular para o conteúdo</a>
<header class="wrap nav">
  <a class="brand" href="${naInicio(ctx) ? '#topo' : '/'}">${esc(site.nome)}</a>
  <nav class="nav-links" aria-label="Principal">
${links(MENU, ctx, '    ')}
    <a class="cta" href="${href('/#participar', ctx)}" data-role="marca">Encontrar minha fazenda</a>
  </nav>
</header>`;
}

/** Rodapé do site. "credito" troca a linha de créditos (ex.: páginas com imagens de terceiros). */
export function rodape({ credito = site.credito } = {}, ctx) {
  const ano = new Date().getFullYear();
  return `<footer class="site-foot">
  <div class="wrap foot">
    <div>
      <b>${esc(site.nome)}</b>
      <p>${esc(site.descricao)}</p>
    </div>
    <nav aria-label="Rodapé">
${links(RODAPE, ctx, '      ')}
    </nav>
  </div>
  <div class="wrap copy">© <span data-ano>${ano}</span> ${esc(site.nome)}. ${esc(credito)}</div>
</footer>
<script>document.querySelectorAll('[data-ano]').forEach(function (e) { e.textContent = new Date().getFullYear(); });</script>`;
}

/** Botão flutuante do WhatsApp, com a mensagem inicial da conversa. */
export function whatsapp({ mensagem = `Olá! Vim pelo site da ${site.nome} e gostaria de mais informações.` } = {}) {
  const url = `https://wa.me/${site.contato.whatsapp}?text=${encodeURIComponent(mensagem)}`;
  return `<a class="wa-float" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Conversar pelo WhatsApp" title="Conversar pelo WhatsApp">${ICONE_WHATSAPP}</a>`;
}
