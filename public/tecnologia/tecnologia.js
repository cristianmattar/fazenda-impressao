/**
 * Tecnologia (catálogo virtual dos equipamentos): visão geral, página de cada equipamento e visor de mídias.
 *
 * Rotas (todas servidas pelo mesmo HTML; o Worker ajusta título e meta tags):
 *   /tecnologia/                     visão geral
 *   /tecnologia/<equipamento>        imagem com os recursos numerados + materiais
 *   /tecnologia/<equipamento>/<item> mesma página com o visor aberto no item
 *
 * Os dados vêm de /tecnologia/tecnologia.json. Os links são <a href> de verdade: funcionam
 * sem script, abrem em nova aba e são lidos pelos buscadores. O script só intercepta o
 * clique para trocar de página sem recarregar.
 */

const BASE = '/tecnologia';
const SITE = 'Fazenda de Impressão';
const TITULO_INICIO = `Tecnologia: impressoras Kornit por dentro | ${SITE}`;

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const reduzMovimento = matchMedia('(prefers-reduced-motion: reduce)');
const telaGrande = matchMedia('(min-width: 900px) and (pointer: fine)');

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

const ICONE = {
  video: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  abrir: '<svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  baixar: '<svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};

const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const tamanho = (bytes) => `${numero.format(bytes / 1048576)} MB`;
const duracao = (s) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Texto curto que descreve o que o item tem: "Vídeo · 2 min", "PDF · 4,1 MB", "3 imagens". */
function resumoMidia(media) {
  const videos = media.filter((m) => m.type === 'video' || m.type === 'youtube');
  const imagens = media.filter((m) => m.type === 'image');
  const pdf = media.find((m) => m.type === 'pdf');
  if (pdf) return `PDF · ${tamanho(pdf.size)}`;
  if (videos.length === 1 && !imagens.length) {
    return videos[0].dur ? `Vídeo · ${duracao(videos[0].dur)}` : 'Vídeo';
  }
  const partes = [];
  if (videos.length) partes.push(plural(videos.length, 'vídeo', 'vídeos'));
  if (imagens.length) partes.push(plural(imagens.length, 'imagem', 'imagens'));
  const texto = partes.join(' e ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// ---------------------------------------------------------------- estado

let dados;
const maquinas = new Map();
const telas = { inicio: $('#inicio'), maquina: $('#maquina') };
const visor = $('#visor');
const v = {
  eyebrow: $('.v-eyebrow', visor),
  titulo: $('#visor-titulo', visor),
  palco: $('.v-stage', visor),
  abas: $('.v-tabs', visor),
  desc: $('.v-desc', visor),
  cont: $('.v-count', visor),
  ant: $('.v-prev', visor),
  prox: $('.v-next', visor),
  num: $('.v-num', visor),
  cabeca: $('.v-head', visor),
  status: $('#visor-status', visor),
};
/** O que está aberto no visor. maquina é null para depoimentos (sem URL própria). */
let aberto = null; // { maquina, itens, indice, midia }
let maquinaAtual = null;
let fechandoPelaRota = false;
/** Elemento que abriu o visor (marcador, item da lista, material, botão). Define para onde o foco volta. */
let origemDoVisor = null;

const rotaDe = (pathname) => {
  const [maquina = null, item = null] = pathname
    .replace(/^\/tecnologia\/?/, '')
    .split('/')
    .filter(Boolean);
  return { maquina, item };
};
// ---------------------------------------------------------------- recursos vistos
// Fica só no navegador da pessoa. Serve para ela saber onde parou; não é dado importante.
const CHAVE_VISTOS = 'tecnologia:vistos:v1';
const vistos = (() => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_VISTOS) ?? '{}') ?? {};
  } catch {
    return {};
  }
})();
const foiVisto = (maquina, id) => Boolean(vistos[maquina]?.includes(id));
function marcarVisto(maquina, id) {
  if (foiVisto(maquina, id)) return;
  (vistos[maquina] ??= []).push(id);
  try {
    localStorage.setItem(CHAVE_VISTOS, JSON.stringify(vistos));
  } catch {
    /* modo privado ou armazenamento cheio: segue sem lembrar */
  }
  if (maquina === maquinaAtual) atualizarVistos();
}

const caminho = (maquina, item) => `${BASE}/${maquina}${item ? `/${item}` : ''}`;
// Mesma ordem da página: recursos numerados primeiro, depois vídeos e materiais.
const itensDa = (m) => [...m.features, ...m.overview];

// ---------------------------------------------------------------- início

async function iniciar() {
  $$('[data-ano]').forEach((e) => (e.textContent = String(new Date().getFullYear())));
  try {
    const r = await fetch(`${BASE}/tecnologia.json`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    dados = await r.json();
  } catch (erro) {
    console.error('[tecnologia] falha ao carregar os dados', erro);
    mostrarErroDeCarga();
    return;
  }
  for (const m of dados.machines) maquinas.set(m.id, m);

  preencherContagens();
  montarDepoimentos();
  document.addEventListener('click', aoClicar);
  telas.maquina.addEventListener('pointerover', destacar);
  telas.maquina.addEventListener('pointerout', destacar);
  telas.maquina.addEventListener('focusin', destacar);
  telas.maquina.addEventListener('focusout', destacar);
  window.addEventListener('popstate', () => aplicarRota({ voltando: true }));
  prepararVisor();
  aplicarRota({ inicial: true });
}

function mostrarErroDeCarga() {
  const { maquina } = rotaDe(location.pathname);
  const aviso = document.createElement('p');
  aviso.className = 'wrap noscript';
  aviso.setAttribute('role', 'alert');
  aviso.textContent =
    'Não foi possível carregar o catálogo por uma falha de conexão. Verifique a sua internet e recarregue a página.';
  (maquina ? telas.maquina : telas.inicio).prepend(aviso);
}

function preencherContagens() {
  for (const el of $$('[data-count]')) {
    const m = maquinas.get(el.dataset.count);
    if (m) el.textContent = `${plural(m.features.length, 'recurso', 'recursos')} e ${plural(m.overview.length, 'material', 'materiais')}`;
  }
}

function montarDepoimentos() {
  const lista = $('[data-testimonials]');
  if (!lista) return;
  lista.innerHTML = dados.testimonials
    .map(
      (t) => `<li><button class="t-card" type="button" data-depoimento="${esc(t.id)}">
        <span class="t-thumb"><img src="${BASE}/img/depoimentos-a900e7b29.webp" width="640" height="252" alt="" loading="lazy" decoding="async">
          <span class="t-play">${ICONE.video}Assistir ao depoimento</span></span>
        <span class="t-name">${esc(t.title)}</span>
      </button></li>`,
    )
    .join('');
}

// ---------------------------------------------------------------- rotas

function aoClicar(e) {
  const depo = e.target.closest('[data-depoimento]');
  if (depo) {
    const indice = dados.testimonials.findIndex((t) => t.id === depo.dataset.depoimento);
    abrirVisor({ maquina: null, itens: dados.testimonials, indice, rotulo: 'Depoimentos' });
    return;
  }

  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith(`${BASE}/`) || /\.[a-z0-9]+$/i.test(url.pathname)) return;

  e.preventDefault();
  if (url.pathname === location.pathname) return;
  const destino = rotaDe(url.pathname);
  const atual = rotaDe(location.pathname);
  // Abrir um item na mesma página empilha uma entrada no histórico: o "voltar" do celular fecha o visor.
  const abreVisor = Boolean(destino.item && destino.maquina === atual.maquina);
  if (abreVisor) origemDoVisor = a;
  history.pushState({ visor: abreVisor }, '', url.pathname);
  aplicarRota({ origem: a });
}

function aplicarRota({ inicial = false, voltando = false, origem = null } = {}) {
  const { maquina: id, item } = rotaDe(location.pathname);
  const m = id ? maquinas.get(id) : null;

  if (id && !m) {
    // Endereço antigo ou digitado errado: volta para a visão geral sem quebrar a página.
    history.replaceState({}, '', `${BASE}/`);
    return aplicarRota({ inicial });
  }

  const trocaDeTela = (m?.id ?? null) !== maquinaAtual;
  if (trocaDeTela) {
    const trocar = () => {
      if (m) mostrarMaquina(m);
      else mostrarInicio();
      maquinaAtual = m?.id ?? null;
      if (inicial) return;
      window.scrollTo(0, 0);
      // Leitores de tela anunciam a nova página a partir do título.
      if (!item) $('h1', m ? telas.maquina : telas.inicio)?.focus({ preventScroll: true });
    };
    if (inicial) trocar();
    else transicao(trocar, origem, Boolean(m));
  }

  if (m && item) {
    const itens = itensDa(m);
    const indice = itens.findIndex((i) => i.id === item);
    if (indice < 0) {
      history.replaceState({}, '', caminho(m.id));
      fecharVisorPelaRota();
    } else if (aberto?.maquina === m.id && visor.open) {
      if (aberto.indice !== indice) mostrarItem(indice, { animar: !voltando });
    } else {
      abrirVisor({ maquina: m.id, itens, indice, rotulo: m.name });
    }
  } else {
    fecharVisorPelaRota();
  }
  atualizarTitulo();
}

/** Troca de tela com View Transitions quando o navegador suporta. A imagem do card "vira" a imagem da página. */
function transicao(trocar, origem, paraMaquina) {
  if (!document.startViewTransition || reduzMovimento.matches) return trocar();
  const fonte = origem?.closest('.machine-card')?.querySelector('.mc-media');
  if (fonte && paraMaquina) fonte.style.viewTransitionName = 'maquina-img';
  const t = document.startViewTransition(() => {
    if (fonte) fonte.style.viewTransitionName = '';
    trocar();
    const palco = $('.stage', telas.maquina);
    if (fonte && palco) palco.style.viewTransitionName = 'maquina-img';
  });
  t.finished.finally(() => {
    const palco = $('.stage', telas.maquina);
    if (palco) palco.style.viewTransitionName = '';
  });
}

function atualizarTitulo() {
  const { maquina, item } = rotaDe(location.pathname);
  const m = maquina && maquinas.get(maquina);
  if (!m) return void (document.title = TITULO_INICIO);
  const i = item && itensDa(m).find((x) => x.id === item);
  document.title = [i?.title, m.name, 'Tecnologia', SITE].filter(Boolean).join(' | ');
}

function mostrarInicio() {
  telas.maquina.hidden = true;
  telas.inicio.hidden = false;
}

// ---------------------------------------------------------------- página do equipamento

function mostrarMaquina(m) {
  const { w, h } = m.image;
  const video = m.overview.find((o) => o.id === 'video-do-produto');
  telas.maquina.innerHTML = `
  <div class="wrap m-top">
    <nav class="crumbs" aria-label="Você está em"><a href="${BASE}/">Tecnologia</a><span aria-hidden="true">/</span><span aria-current="page">${esc(m.name)}</span></nav>
    <nav class="switch" aria-label="Equipamentos">${dados.machines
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
      ${video ? `<a class="play-link" href="${caminho(m.id, video.id)}"><span class="mat-ico">${ICONE.video}</span>Assistir ao vídeo do produto</a>` : ''}
    </div>
  </header>
  <section class="wrap explore" aria-labelledby="t-recursos">
    <div class="explore-head">
      <div>
        <h2 id="t-recursos" class="sec-title">Recursos do equipamento</h2>
        <p class="hint">Selecione um número na imagem ou um item da lista para ver o recurso em detalhes.</p>
      </div>
      <div class="tour-box">
        <div class="progress" hidden><span class="progress-bar"><span></span></span><span class="progress-txt"></span></div>
        <a class="btn-sm primary tour" href="${caminho(m.id, m.features[0].id)}">${ICONE.video}<span></span></a>
      </div>
    </div>
    <div class="explore-grid">
      <div class="stage-scroll">
      <div class="stage" style="aspect-ratio:${w}/${h}">
        <img src="${m.image.src}" srcset="${m.image.small} 800w, ${m.image.src} ${w}w"
          sizes="(max-width: 1000px) calc(100vw - 48px), 820px" width="${w}" height="${h}"
          alt="${esc(`Impressora Kornit ${m.name} com os recursos numerados`)}" fetchpriority="high" decoding="async">
        ${m.features
          .map(
            (f, i) => `<a class="pin" href="${caminho(m.id, f.id)}" data-item="${esc(f.id)}" tabindex="-1" aria-hidden="true"
              style="--x:${f.x};--y:${f.y};--i:${i}" data-align="${f.x > 80 ? 'end' : f.x < 20 ? 'start' : 'center'}"${f.y < 18 ? ' data-below' : ''}>
              ${i + 1}<span class="tip">${esc(f.title)}</span></a>`,
          )
          .join('')}
      </div>
      </div>
      <p class="pan-hint">Arraste a imagem para os lados para ver todos os números.</p>
      <ol class="feat-list">${m.features
        .map(
          (f, i) => `<li><a class="feat" href="${caminho(m.id, f.id)}" data-item="${esc(f.id)}">
            <span class="n" aria-hidden="true">${i + 1}</span>
            <span class="t">${esc(f.title)}</span>
            <span class="k">${ICONE[f.kind]}<span class="sr">${esc(resumoMidia(f.media))}</span></span>
          </a></li>`,
        )
        .join('')}</ol>
    </div>
  </section>
  <section class="wrap materials" aria-labelledby="t-materiais">
    <h2 id="t-materiais" class="sec-title">Vídeos e materiais</h2>
    <ul>${m.overview
      .map(
        (o) => `<li><a class="mat" href="${caminho(m.id, o.id)}" data-item="${esc(o.id)}">
          <span class="mat-ico">${ICONE[o.kind]}</span>
          <span class="mat-txt"><b>${esc(o.title)}</b><small>${esc(resumoMidia(o.media))}</small></span>
        </a></li>`,
      )
      .join('')}</ul>
  </section>
  <section class="wrap cta-band" aria-labelledby="t-cta-m">
    <h2 id="t-cta-m">Quer produzir com a ${esc(m.name)}?</h2>
    <p>Descreva o seu pedido e receba propostas das fazendas da rede, sem lote mínimo.</p>
    <a class="btn" href="/#participar">Encontrar uma fazenda</a>
  </section>`;
  telas.inicio.hidden = true;
  telas.maquina.hidden = false;
  ajustarAlturaDaLista();
  atualizarVistos(m.id);
  // No celular a imagem é mais larga que a tela: começa centralizada.
  const faixa = $('.stage-scroll', telas.maquina);
  faixa.scrollLeft = (faixa.scrollWidth - faixa.clientWidth) / 2;
  // Os marcadores só entram depois que a imagem está pronta, para não flutuarem sobre o vazio.
  const palco = $('.stage', telas.maquina);
  const img = $('img', palco);
  const pronto = () => palco.classList.add('is-ready');
  if (img.complete && img.naturalWidth) pronto();
  else img.decode().then(pronto, pronto);
}

/** Marca o que já foi visto, atualiza o progresso e o botão que continua o tour de onde parou. */
function atualizarVistos(id = maquinaAtual) {
  const m = maquinas.get(id);
  if (!m) return;
  for (const el of $$('[data-item]', telas.maquina)) el.classList.toggle('is-seen', foiVisto(m.id, el.dataset.item));
  const total = m.features.length;
  const n = m.features.filter((f) => foiVisto(m.id, f.id)).length;
  const progresso = $('.progress', telas.maquina);
  progresso.hidden = n === 0;
  $('.progress-bar span', progresso).style.transform = `scaleX(${n / total})`;
  $('.progress-txt', progresso).textContent =
    n === total ? `Você viu todos os ${total} recursos.` : `Você viu ${n} de ${total} recursos.`;
  const seguinte = m.features.findIndex((f) => !foiVisto(m.id, f.id));
  const tour = $('.tour', telas.maquina);
  const alvo = seguinte < 0 ? 0 : seguinte;
  tour.href = caminho(m.id, m.features[alvo].id);
  $('span', tour).textContent =
    n === 0 ? 'Ver os recursos em sequência' : seguinte < 0 ? 'Ver de novo desde o início' : `Continuar do recurso ${seguinte + 1}`;
}

/** Rola só a lista (nunca a página) até o item ficar visível. */
function rolarListaPara(el) {
  const lista = el?.closest('.feat-list');
  if (!lista || lista.scrollHeight <= lista.clientHeight) return;
  const li = el.closest('li');
  const topo = li.offsetTop;
  const fim = topo + li.offsetHeight;
  const behavior = reduzMovimento.matches ? 'auto' : 'smooth';
  if (topo < lista.scrollTop) lista.scrollTo({ top: topo - 8, behavior });
  else if (fim > lista.scrollTop + lista.clientHeight) lista.scrollTo({ top: fim - lista.clientHeight + 8, behavior });
}

/** No desktop a lista acompanha a altura da imagem e rola por dentro, para as duas ficarem lado a lado. */
function ajustarAlturaDaLista() {
  const palco = $('.stage', telas.maquina);
  const lista = $('.feat-list', telas.maquina);
  if (!palco || !lista) return;
  const ro = new ResizeObserver(() => {
    const lado = getComputedStyle(palco.closest('.explore-grid')).gridTemplateColumns.split(' ').length > 1;
    lista.style.setProperty('--list-max', lado ? `${palco.offsetHeight}px` : 'none');
  });
  ro.observe(palco);
}

let esfriarDicas;
let rolagemPendente;
/** Liga o número na imagem ao item da lista (e vice-versa) enquanto o mouse ou o foco está sobre um deles. */
function destacar(e) {
  const alvo = e.target.closest?.('[data-item]');
  const entrando = e.type === 'pointerover' || e.type === 'focusin';
  const palco = $('.stage', telas.maquina);
  if (palco && e.type === 'pointerover' && alvo?.classList.contains('pin')) {
    clearTimeout(esfriarDicas);
    palco.classList.add('tips-warm');
  }
  if (palco && e.type === 'pointerout' && alvo?.classList.contains('pin')) {
    clearTimeout(esfriarDicas);
    esfriarDicas = setTimeout(() => palco.classList.remove('tips-warm'), 400);
  }
  if (!alvo) return;
  const id = alvo.dataset.item;
  clearTimeout(rolagemPendente);
  if (entrando && alvo.classList.contains('pin')) {
    // Pequena espera para não sacudir a lista quando o mouse só atravessa a imagem.
    rolagemPendente = setTimeout(() => rolarListaPara($(`.feat[data-item="${CSS.escape(id)}"]`, telas.maquina)), 120);
  }
  for (const el of $$(`[data-item="${CSS.escape(id)}"]`, telas.maquina)) {
    if (el === alvo && alvo.classList.contains('pin')) continue; // o próprio marcador já reage ao hover
    el.classList.toggle('is-hot', entrando);
  }
}

// ---------------------------------------------------------------- visor

function prepararVisor() {
  $('.v-close', visor).addEventListener('click', () => visor.close());
  v.ant.addEventListener('click', () => navegar(-1));
  v.prox.addEventListener('click', () => navegar(1));
  // Clique no fundo escuro fecha, mas só se começou nele: arrastar uma seleção de texto até o fundo não fecha.
  let comecouNoFundo = false;
  visor.addEventListener('pointerdown', (e) => (comecouNoFundo = e.target === visor));
  visor.addEventListener('click', (e) => {
    if (e.target === visor && comecouNoFundo) visor.close();
  });
  prepararGestos();
  visor.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.target.closest('video, iframe, input, .v-tabs')) return; // setas do vídeo continuam avançando o vídeo
    e.preventDefault();
    navegar(e.key === 'ArrowLeft' ? -1 : 1, { animar: false }); // ação de teclado: sem animação
  });
  v.abas.addEventListener('click', (e) => {
    const aba = e.target.closest('[data-midia]');
    if (aba) {
      const alvo = Number(aba.dataset.midia);
      mostrarMidia(alvo, { direcao: Math.sign(alvo - aberto.midia) });
    }
  });
  visor.addEventListener('close', aoFecharVisor);
  // Pausa o vídeo se a pessoa trocar de aba do navegador.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) $('video', v.palco)?.pause();
  });
}

function abrirVisor({ maquina, itens, indice, rotulo }) {
  // nRecursos separa os recursos numerados dos materiais no contador ("Recurso 3 de 12").
  aberto = { maquina, itens, indice, midia: 0, nRecursos: maquina ? maquinas.get(maquina).features.length : null };
  v.eyebrow.textContent = rotulo;
  mostrarItem(indice, { animar: false });
  if (!visor.open) visor.showModal();
}

function posicao() {
  const { itens, indice, nRecursos } = aberto;
  if (nRecursos === null) return itens.length > 1 ? `${indice + 1} de ${itens.length}` : '';
  if (indice < nRecursos) return `Recurso ${indice + 1} de ${nRecursos}`;
  return `Material ${indice - nRecursos + 1} de ${itens.length - nRecursos}`;
}

function mostrarItem(indice, { animar = true, direcao = 0, midia = 0 } = {}) {
  const { itens, nRecursos } = aberto;
  aberto.indice = indice;
  const item = itens[indice];
  v.titulo.textContent = item.title;
  v.desc.textContent = item.desc ?? '';
  v.desc.hidden = !item.desc;
  // O mesmo número do marcador na imagem, para ligar o visor ao que a pessoa viu na página.
  const ehRecurso = nRecursos !== null && indice < nRecursos;
  v.num.hidden = !ehRecurso;
  v.num.textContent = ehRecurso ? String(indice + 1) : '';
  v.cont.textContent = posicao();
  if (aberto.maquina) marcarVisto(aberto.maquina, item.id);
  const anterior = itens[indice - 1];
  const proximo = itens[indice + 1];
  v.ant.disabled = !anterior;
  v.prox.disabled = !proximo;
  $('.v-nav-label span', v.ant).textContent = anterior?.title ?? '';
  $('.v-nav-label span', v.prox).textContent = proximo?.title ?? '';
  v.ant.setAttribute('aria-label', anterior ? `Anterior: ${anterior.title}` : 'Anterior');
  v.prox.setAttribute('aria-label', proximo ? `Próximo: ${proximo.title}` : 'Próximo');

  v.abas.hidden = item.media.length < 2;
  v.abas.innerHTML =
    item.media.length < 2
      ? ''
      : item.media
          .map(
            (m, i) => `<button class="v-tab" type="button" data-midia="${i}" aria-pressed="false">
              <span class="v-thumb">${miniatura(m)}</span><span>${esc(m.title)}</span></button>`,
          )
          .join('');
  mostrarMidia(midia === 'ultima' ? item.media.length - 1 : midia, { animar, direcao });
  preCarregar(itens[indice + 1]);
  preCarregar(itens[indice - 1]);
}

/** Baixa antes o pôster ou a imagem dos vizinhos: o "próximo" aparece sem tela vazia. */
function preCarregar(item) {
  const m = item?.media[0];
  const url = m?.type === 'video' ? m.poster : m?.type === 'image' ? (telaGrande.matches ? m.src : m.small) : null;
  if (url) new Image().src = url;
}

function miniatura(m) {
  if (m.type === 'video') return `<img src="${m.poster}" alt="" loading="lazy" decoding="async">${ICONE.video}`;
  if (m.type === 'image') return `<img src="${m.small}" alt="" loading="lazy" decoding="async">`;
  if (m.type === 'youtube') return `<img src="https://i.ytimg.com/vi/${m.id}/mqdefault.jpg" alt="" loading="lazy">${ICONE.video}`;
  return ICONE.pdf;
}

function navegar(passo, { animar = true, midia = 0 } = {}) {
  if (!aberto) return;
  const indice = aberto.indice + passo;
  if (indice < 0 || indice >= aberto.itens.length) return;
  if (aberto.maquina) {
    // Substitui a entrada do histórico: o "voltar" fecha o visor em vez de percorrer os itens.
    history.replaceState(history.state, '', caminho(aberto.maquina, aberto.itens[indice].id));
    atualizarTitulo();
  }
  mostrarItem(indice, { animar, direcao: passo, midia });
  v.status.textContent = `${posicao()}: ${aberto.itens[indice].title}`;
}

/** Próxima mídia do recurso; na última, passa para o próximo recurso. Usado no gesto de deslizar. */
function podeAvancar(passo) {
  if (!aberto) return false;
  const alvo = aberto.midia + passo;
  return (alvo >= 0 && alvo < aberto.itens[aberto.indice].media.length) || Boolean(aberto.itens[aberto.indice + passo]);
}
function avancar(passo) {
  const alvo = aberto.midia + passo;
  if (alvo >= 0 && alvo < aberto.itens[aberto.indice].media.length) mostrarMidia(alvo, { direcao: passo });
  else navegar(passo, { midia: passo < 0 ? 'ultima' : 0 });
}

function mostrarMidia(indice, { animar = true, direcao = 0 } = {}) {
  const midia = aberto.itens[aberto.indice].media[indice];
  aberto.midia = indice;
  for (const aba of $$('.v-tab', v.abas)) {
    const ativa = Number(aba.dataset.midia) === indice;
    aba.setAttribute('aria-pressed', String(ativa));
    if (ativa) aba.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  pararMidia();
  const no = montarMidia(midia);
  v.palco.classList.toggle('is-doc', midia.type === 'pdf');
  v.palco.classList.toggle('is-image', midia.type === 'image');
  if (animar && !reduzMovimento.matches) {
    // Entra pelo lado da navegação: "próximo" vem da direita, "anterior" da esquerda.
    no.style.setProperty('--de', `${direcao * 32}px`);
    no.classList.add('is-entering');
    requestAnimationFrame(() => requestAnimationFrame(() => no.classList.remove('is-entering')));
  }
  v.palco.replaceChildren(no);
  if (no.tagName === 'VIDEO') v.palco.append(indicadorDeCarga(no));
}

/** Indicador de carregamento do vídeo. Só aparece se a espera passar de 250 ms, para não piscar. */
function indicadorDeCarga(video) {
  const el = document.createElement('span');
  el.className = 'v-loading';
  el.setAttribute('aria-hidden', 'true');
  let espera;
  const mostrar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => el.classList.add('on'), 250);
  };
  const esconder = () => {
    clearTimeout(espera);
    el.classList.remove('on');
  };
  video.addEventListener('loadstart', mostrar);
  video.addEventListener('waiting', mostrar);
  for (const ev of ['canplay', 'playing', 'pause', 'error', 'emptied']) video.addEventListener(ev, esconder);
  return el;
}

function montarMidia(m) {
  if (m.type === 'video') {
    const video = document.createElement('video');
    video.className = 'v-media';
    Object.assign(video, { controls: true, playsInline: true, preload: 'metadata', poster: m.poster, autoplay: true });
    video.width = m.w;
    video.height = m.h;
    // Clipes curtos sem narração tocam mudos e em loop, como no material original.
    if (m.muted) Object.assign(video, { muted: true, loop: true });
    video.setAttribute('aria-label', m.title);
    video.addEventListener('error', () => {
      if (!video.isConnected) return;
      v.palco.replaceChildren(mensagem('Não foi possível carregar este vídeo. Verifique a sua conexão e tente novamente em alguns instantes.'));
    });
    video.src = m.src;
    return video;
  }
  if (m.type === 'image') {
    const img = document.createElement('img');
    img.className = 'v-media';
    Object.assign(img, { src: m.src, alt: m.title, width: m.w, height: m.h, decoding: 'async' });
    img.srcset = `${m.small} 800w, ${m.src} ${m.w}w`;
    img.sizes = '(max-width: 700px) 100vw, 1120px';
    return img;
  }
  if (m.type === 'youtube') {
    const f = document.createElement('iframe');
    f.className = 'v-media';
    f.src = `https://www.youtube-nocookie.com/embed/${m.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
    f.title = m.title;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    return f;
  }
  // PDF: no desktop mostra a prévia; no celular, os navegadores não exibem PDF embutido, então só os botões.
  const doc = document.createElement('div');
  doc.className = 'doc v-media';
  doc.innerHTML = `<div class="doc-bar">
      <div class="doc-info"><span class="mat-ico">${ICONE.pdf}</span><div><b>${esc(m.title)}</b><small>PDF · ${tamanho(m.size)}</small></div></div>
      <div class="doc-actions">
        <a class="btn-sm primary" href="${m.src}" target="_blank" rel="noopener">${ICONE.abrir}Abrir</a>
        <a class="btn-sm" href="${m.src}" download>${ICONE.baixar}Baixar</a>
      </div>
    </div>
    ${
      telaGrande.matches
        ? `<iframe src="${m.src}#view=FitH" title="${esc(m.title)}" loading="lazy"></iframe>`
        : '<p class="doc-mobile">Toque em Abrir para ler o catálogo completo no seu celular.</p>'
    }`;
  return doc;
}

function mensagem(texto) {
  const p = document.createElement('p');
  p.className = 'v-msg';
  p.setAttribute('role', 'alert');
  p.textContent = texto;
  return p;
}

/** Para o vídeo e cancela o download antes de trocar ou fechar, para não seguir consumindo dados. */
function pararMidia() {
  const video = $('video', v.palco);
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  v.palco.replaceChildren();
}

function fecharVisorPelaRota() {
  if (!visor.open) return;
  fechandoPelaRota = true;
  visor.close();
}

function aoFecharVisor() {
  // Espera a animação de saída antes de esvaziar o palco, mas para o som na hora.
  $('video', v.palco)?.pause();
  setTimeout(() => !visor.open && pararMidia(), 200);
  const deMaquina = aberto?.maquina;
  const ultimo = aberto?.itens[aberto.indice]?.id;
  aberto = null;
  v.status.textContent = '';
  const origem = origemDoVisor;
  origemDoVisor = null;
  if (deMaquina && ultimo) setTimeout(() => voltarAoItem(ultimo, origem), 0);
  if (fechandoPelaRota) {
    fechandoPelaRota = false;
    return;
  }
  const { maquina, item } = rotaDe(location.pathname);
  if (deMaquina && item) {
    if (history.state?.visor) history.back();
    else history.replaceState({}, '', caminho(maquina));
  }
  atualizarTitulo();
}

iniciar();

/**
 * Depois de fechar o visor, devolve a pessoa ao lugar de onde ela abriu: quem clicou no marcador
 * volta à imagem, quem clicou na lista volta à lista. Se ela navegou até outro recurso dentro do
 * visor, o destaque vai para o equivalente desse recurso no mesmo lugar. A página nunca rola:
 * só a lista ou a faixa da imagem se ajustam por dentro.
 */
function voltarAoItem(id, origem) {
  const sel = `[data-item="${CSS.escape(id)}"]`;
  const tipo = ['pin', 'feat', 'mat'].find((c) => origem?.classList.contains(c));
  const alvo = tipo ? $(`.${tipo}${sel}`, telas.maquina) : null;
  // Sem equivalente (abriu pelo botão do tour, ou chegou a um material saindo da imagem):
  // o foco volta ao próprio elemento que abriu, se ele ainda existe.
  const foco = alvo ?? (origem?.isConnected ? origem : null);
  if (!foco) return;
  foco.focus({ preventScroll: true });
  if (!alvo) return;

  if (tipo === 'feat') rolarListaPara(alvo);
  if (tipo === 'pin') {
    alvo.classList.add('is-hot');
    // No celular a imagem rola na horizontal: centraliza o marcador só se ele estiver fora da faixa.
    const faixa = alvo.closest('.stage-scroll');
    const rf = faixa.getBoundingClientRect();
    const rp = alvo.getBoundingClientRect();
    if (rp.left < rf.left || rp.right > rf.right) {
      faixa.scrollBy({ left: rp.left - rf.left - rf.width / 2, behavior: reduzMovimento.matches ? 'auto' : 'smooth' });
    }
  }
  setTimeout(() => {
    for (const el of $$(sel, telas.maquina)) if (!el.matches(':hover')) el.classList.remove('is-hot');
  }, 1500);
}

// ---------------------------------------------------------------- gestos no celular

/**
 * Deslizar a mídia para os lados troca de mídia (e de recurso, na última).
 * Puxar o topo do visor para baixo fecha. Os dois seguem o dedo, com atrito quando não há para onde ir,
 * e aceitam um movimento rápido mesmo que curto (velocidade acima de 0,11 px/ms).
 */
function prepararGestos() {
  const celular = matchMedia('(max-width: 700px)');
  let g = null;

  v.palco.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || g || !aberto) return;
    const midia = $('.v-media', v.palco);
    if (!midia || midia.tagName === 'IFRAME' || midia.classList.contains('doc')) return;
    // A barra de controles do vídeo fica embaixo: arrastar ali é para avançar o vídeo.
    if (midia.tagName === 'VIDEO' && e.clientY > midia.getBoundingClientRect().bottom - 64) return;
    g = { tipo: 'lado', id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), el: midia, eixo: null, d: 0 };
  });
  v.cabeca.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || g || !celular.matches || e.target.closest('button')) return;
    g = { tipo: 'fechar', id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), el: visor, eixo: null, d: 0 };
  });

  visor.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return; // ignora um segundo dedo
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.eixo) {
      if (Math.hypot(dx, dy) < 8) return;
      g.eixo = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if ((g.tipo === 'lado') !== (g.eixo === 'x')) return void (g = null);
      try {
        visor.setPointerCapture(e.pointerId); // o arraste continua mesmo se o dedo sair do elemento
      } catch {
        /* ponteiro já liberado pelo navegador: segue sem captura */
      }
      g.el.style.transition = 'none';
    }
    if (g.tipo === 'lado') {
      g.d = dx;
      const livre = podeAvancar(dx < 0 ? 1 : -1);
      g.el.style.transform = `translateX(${livre ? dx : dx * 0.2}px)`;
    } else {
      g.d = dy;
      g.el.style.transform = `translateY(${dy > 0 ? dy : dy * 0.15}px)`;
    }
  });

  const soltar = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const { tipo, el, eixo, d, t } = g;
    g = null;
    if (!eixo) return; // foi um toque, não um arraste
    const velocidade = Math.abs(d) / (performance.now() - t);
    const cancelado = e.type === 'pointercancel';
    const voltar = () => {
      el.style.transition = 'transform 200ms var(--ease-out)';
      el.style.transform = '';
    };
    if (tipo === 'lado') {
      const passo = d < 0 ? 1 : -1;
      const passou = Math.abs(d) > 64 || (velocidade > 0.11 && Math.abs(d) > 24);
      if (cancelado || !passou || !podeAvancar(passo)) return voltar();
      avancar(passo); // a mídia nova entra pelo lado certo; a antiga sai junto com o palco
    } else {
      const passou = d > 120 || (velocidade > 0.11 && d > 32);
      if (cancelado || !passou) return voltar();
      el.style.transition = 'transform 200ms var(--ease-out)';
      el.style.transform = 'translateY(100%)';
      setTimeout(() => {
        visor.close();
        setTimeout(() => {
          el.style.transition = '';
          el.style.transform = '';
        }, 200);
      }, 200);
    }
  };
  visor.addEventListener('pointerup', soltar);
  visor.addEventListener('pointercancel', soltar);
}
