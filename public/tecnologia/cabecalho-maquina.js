/**
 * Topo da página de cada equipamento: trilha, troca de equipamento, nome, resumo e vídeo.
 *
 * Usado nos dois lados, para que o HTML seja sempre igual:
 * - no Worker (src/worker.ts), que entrega a página já montada para buscadores e primeira visita;
 * - no navegador (tecnologia.js), que monta a página ao trocar de equipamento sem recarregar.
 */

export const BASE = '/tecnologia';

export const ICONE_PLAY =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {unknown} s */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[/** @type {keyof typeof ESC} */ (c)]);

/**
 * /tecnologia/<equipamento>[/<item>]
 * @param {string} maquina
 * @param {string} [item]
 */
export const caminho = (maquina, item) => `${BASE}/${maquina}${item ? `/${item}` : ''}`;

/**
 * @typedef {{ id: string, title: string }} Item
 * @typedef {{ id: string, name: string, tagline: string, category: string, summary: string, overview: Item[], features: Item[] }} Maquina
 */

/**
 * @param {Maquina} m equipamento da página
 * @param {Maquina[]} maquinas todos, para a troca de equipamento
 * @returns {string}
 */
export function cabecalhoMaquina(m, maquinas) {
  const video = m.overview.find((o) => o.id === 'video-do-produto');
  return `
  <div class="wrap m-top">
    <nav class="crumbs" aria-label="Você está em"><a href="${BASE}/">Tecnologia</a><span aria-hidden="true">/</span><span aria-current="page">${esc(m.name)}</span></nav>
    <nav class="switch" aria-label="Equipamentos">${maquinas
      .map((x) => `<a href="${caminho(x.id)}"${x.id === m.id ? ' aria-current="page"' : ''}>${esc(x.name)}</a>`)
      .join('')}</nav>
  </div>
  <header class="wrap m-head">
    <div>
      <p class="eyebrow">${esc(m.category)}</p>
      <h1 tabindex="-1">${esc(m.name)}</h1>
      <p class="m-tag">${esc(m.tagline)}</p>
    </div>
    <div class="m-side">
      <p class="m-summary">${esc(m.summary)}</p>
      ${video ? `<a class="play-link" href="${caminho(m.id, video.id)}"><span class="mat-ico">${ICONE_PLAY}</span>Assistir ao vídeo do produto</a>` : ''}
    </div>
  </header>`;
}
