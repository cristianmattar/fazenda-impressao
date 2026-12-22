/**
 * Worker do site Fazenda de Impressão.
 *
 * Os arquivos estáticos de public/ são servidos direto pela Cloudflare. Este Worker só
 * roda nas rotas /api/*, /midia/*, /tecnologia/* (ver "run_worker_first" no wrangler.jsonc):
 * atende o envio dos formulários (grava no D1 e avisa por e-mail pela API do Resend), serve
 * as mídias pesadas da página de tecnologia a partir do R2 e monta as páginas de cada equipamento.
 * O cron reenvia os avisos que falharam e apaga os contatos que passaram do prazo de retenção.
 */

export interface Env {
  ASSETS: Fetcher;
  RESEND_API_KEY: string;
  FROM_EMAIL: string;
  FROM_NAME: string;
  TO_EMAIL: string;
  /** Vídeos e PDFs da página de tecnologia, servidos em /midia/*. */
  MIDIA: R2Bucket;
  /** Contatos recebidos pelos formulários (tabela "contatos", ver migrations/). */
  DB: D1Database;
  /** Só para testes locais. Em produção usa a API oficial do Resend. */
  RESEND_URL?: string;
}

const VERSAO_POLITICA = '08/12/2026';
const CONTATO_FALLBACK = 'israel.kenan@kornit.com';
const WHATSAPP = '(11) 93382-4455';
const RESEND_URL = 'https://api.resend.com/emails';
const TEMPO_MINIMO_MS = 3000;
const TAMANHO_MAXIMO_CAMPO = 500;
const TAMANHO_MAXIMO_CORPO = 16 * 1024;

const ERRO_SERVIDOR =
  'Não foi possível enviar agora por um problema no servidor. Tente novamente em alguns minutos, escreva para ' +
  CONTATO_FALLBACK +
  ' ou fale conosco pelo WhatsApp ' +
  WHATSAPP +
  '.';

type Campo = { rotulo: string; obrigatorio: boolean };
type Perfil = {
  assunto: string;
  campoNome: string;
  sucesso: string;
  campos: Record<string, Campo>;
};

const campo = (rotulo: string, obrigatorio = false): Campo => ({ rotulo, obrigatorio });

const PERFIS: Record<string, Perfil> = {
  marca: {
    assunto: 'Novo pedido de marca',
    campoNome: 'nome',
    sucesso:
      'Recebemos o seu pedido. Ele será encaminhado às fazendas da rede, e as propostas chegarão pelo e-mail ou WhatsApp informado.',
    campos: {
      nome: campo('Nome', true),
      email: campo('E-mail', true),
      whatsapp: campo('WhatsApp'),
      cidade: campo('Cidade e estado', true),
      peca: campo('O que quer produzir'),
      volume: campo('Quantidade estimada por pedido'),
      arte: campo('Arte pronta'),
      canal: campo('Onde vende'),
    },
  },
  fazenda: {
    assunto: 'Novo cadastro de fazenda',
    campoNome: 'empresa',
    sucesso:
      'Recebemos o cadastro da sua fazenda. Entraremos em contato pelo e-mail ou WhatsApp informado para conhecer os seus equipamentos.',
    campos: {
      empresa: campo('Fazenda ou empresa', true),
      cidade: campo('Cidade e estado', true),
      email: campo('E-mail', true),
      whatsapp: campo('WhatsApp', true),
      equip: campo('Equipamentos'),
      capacidade: campo('Capacidade mensal estimada'),
      nota: campo('Emite nota fiscal'),
    },
  },
  designer: {
    assunto: 'Nova inscrição na lista de espera de designers',
    campoNome: 'nome',
    sucesso: 'Você entrou na lista de espera. Avisaremos por e-mail quando o espaço para designers abrir.',
    campos: {
      nome: campo('Nome', true),
      email: campo('E-mail', true),
      portfolio: campo('Portfólio'),
    },
  },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'medium',
});

function responder(status: number, ok: boolean, mensagem: string, extra: HeadersInit = {}): Response {
  return Response.json(
    { ok, mensagem },
    {
      status,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...extra },
    },
  );
}

/** Junta os valores de um campo em uma linha de texto, sem quebras de linha. */
function texto(form: FormData, nome: string): string {
  return form
    .getAll(nome)
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.replace(/[\r\n\t]+/g, ' ').trim())
    .filter(Boolean)
    .join(', ');
}

async function contato(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== 'POST') {
    return responder(405, false, 'Este endereço aceita apenas o envio dos formulários do site.', { Allow: 'POST' });
  }

  const origem = request.headers.get('Origin');
  if (origem && new URL(origem).host !== new URL(request.url).host) {
    return responder(403, false, 'Envio não autorizado. Use o formulário do site.');
  }

  if (Number(request.headers.get('Content-Length') ?? 0) > TAMANHO_MAXIMO_CORPO) {
    return responder(413, false, 'O formulário enviado é maior que o permitido. Resuma os textos e envie novamente.');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return responder(400, false, 'Não foi possível ler o formulário. Recarregue a página e tente novamente.');
  }

  // Proteção contra robôs: campo invisível preenchido ou envio rápido demais.
  // Responde como sucesso para não dar pista ao robô, mas não envia nada.
  if (texto(form, 'site') !== '' || Number(texto(form, 't')) < TEMPO_MINIMO_MS) {
    return responder(200, true, 'Recebemos o seu envio. Obrigado.');
  }

  const perfilId = texto(form, 'perfil');
  const perfil = PERFIS[perfilId];
  if (!perfil) {
    return responder(400, false, 'Não foi possível identificar o formulário. Recarregue a página e tente novamente.');
  }

  const dados: Record<string, string> = {};
  for (const [nome, { rotulo, obrigatorio }] of Object.entries(perfil.campos)) {
    const valor = texto(form, nome);
    if (obrigatorio && valor === '') {
      return responder(422, false, `Preencha o campo "${rotulo}" para enviar o formulário.`);
    }
    if (valor.length > TAMANHO_MAXIMO_CAMPO) {
      return responder(
        422,
        false,
        `O campo "${rotulo}" passou do limite de ${TAMANHO_MAXIMO_CAMPO} caracteres. Resuma o texto e envie novamente.`,
      );
    }
    dados[nome] = valor;
  }

  if (!EMAIL_RE.test(dados.email)) {
    return responder(422, false, 'O e-mail informado não é válido. Confira o endereço e envie novamente.');
  }

  if (texto(form, 'consentimento') !== 'sim') {
    return responder(
      422,
      false,
      'Para enviar, é necessário marcar a autorização de uso dos dados prevista na Política de Privacidade.',
    );
  }

  dados.email = dados.email.toLowerCase();
  const registro: Contato = {
    id: crypto.randomUUID(),
    criado_em: new Date().toISOString(),
    perfil: perfilId,
    nome: dados[perfil.campoNome],
    email: dados.email,
    whatsapp: dados.whatsapp || null,
    dados: JSON.stringify(dados),
    consentimento_ip: request.headers.get('CF-Connecting-IP'),
    versao_politica: VERSAO_POLITICA,
    email_tentativas: 0,
  };

  // O banco é a fonte da verdade; o e-mail é só o aviso. Se uma das duas etapas falhar,
  // a outra garante que o contato não se perde. Os avisos que não saíram são reenviados pelo cron.
  let gravado = false;
  try {
    await env.DB.prepare(
      `INSERT INTO contatos (id, criado_em, perfil, nome, email, whatsapp, dados, consentimento_ip, versao_politica)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
    )
      .bind(
        registro.id,
        registro.criado_em,
        registro.perfil,
        registro.nome,
        registro.email,
        registro.whatsapp,
        registro.dados,
        registro.consentimento_ip,
        registro.versao_politica,
      )
      .run();
    gravado = true;
  } catch (erro) {
    console.error('[contato] falha ao gravar no banco', erro);
  }

  const envio = await enviarAviso(env, registro);
  if (gravado) ctx.waitUntil(registrarEnvio(env, registro.id, envio));
  else if (!envio.ok) console.error(`[contato] contato perdido: não foi gravado nem enviado (${registro.perfil})`);

  return gravado || envio.ok ? responder(200, true, perfil.sucesso) : responder(502, false, ERRO_SERVIDOR);
}

/** Uma linha da tabela "contatos" com o necessário para montar e reenviar o aviso. */
type Contato = {
  id: string;
  criado_em: string;
  perfil: string;
  nome: string;
  email: string;
  whatsapp: string | null;
  dados: string;
  consentimento_ip: string | null;
  versao_politica: string;
  email_tentativas: number;
};

type ResultadoEnvio = { ok: true; id: string | null } | { ok: false; erro: string };

/** Envia ao time o aviso de um contato pelo Resend. Nunca lança erro: devolve o resultado. */
async function enviarAviso(env: Env, c: Contato): Promise<ResultadoEnvio> {
  const perfil = PERFIS[c.perfil];
  if (!perfil) return { ok: false, erro: `perfil desconhecido: ${c.perfil}` };
  if (!env.RESEND_API_KEY || !env.FROM_EMAIL) {
    console.error('[contato] RESEND_API_KEY ou FROM_EMAIL não configurados');
    return { ok: false, erro: 'RESEND_API_KEY ou FROM_EMAIL não configurados' };
  }

  const dados = JSON.parse(c.dados) as Record<string, string>;
  const linhas = Object.entries(perfil.campos).map(
    ([nome, { rotulo }]) => `${rotulo}: ${dados[nome] || 'não informado'}`,
  );
  linhas.push(
    '',
    `Consentimento LGPD: aceito em ${dataHora.format(new Date(c.criado_em))} (horário de Brasília), IP ${c.consentimento_ip ?? 'desconhecido'}, Política de Privacidade de ${c.versao_politica}.`,
    `Enviado pelo formulário do site fazendadeimpressao.com.br. Registro ${c.id}.`,
  );

  try {
    const resposta = await fetch(env.RESEND_URL || RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        // Evita aviso duplicado quando o cron reenvia algo que o Resend já tinha aceitado (vale por 24 h).
        'Idempotency-Key': c.id,
      },
      body: JSON.stringify({
        from: `${env.FROM_NAME || 'Fazenda de Impressão'} <${env.FROM_EMAIL}>`,
        to: [env.TO_EMAIL || CONTATO_FALLBACK],
        reply_to: c.email,
        subject: `[Fazenda de Impressão] ${perfil.assunto}: ${c.nome}`,
        text: linhas.join('\n') + '\n',
        tags: [{ name: 'perfil', value: c.perfil }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!resposta.ok) {
      const erro = `Resend respondeu HTTP ${resposta.status}: ${(await resposta.text()).slice(0, 500)}`;
      console.error(`[contato] ${erro}`);
      return { ok: false, erro };
    }
    const { id } = await resposta.json<{ id?: string }>().catch(() => ({ id: undefined }));
    return { ok: true, id: id ?? null };
  } catch (erro) {
    console.error('[contato] falha ao chamar o Resend', erro);
    return { ok: false, erro: String(erro).slice(0, 500) };
  }
}

async function registrarEnvio(env: Env, id: string, r: ResultadoEnvio): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE contatos
          SET email_status = ?2, email_tentativas = email_tentativas + 1, email_id = ?3, email_erro = ?4
        WHERE id = ?1`,
    )
      .bind(id, r.ok ? 'enviado' : 'falhou', r.ok ? r.id : null, r.ok ? null : r.erro)
      .run();
  } catch (erro) {
    console.error(`[contato] falha ao registrar o envio do aviso ${id}`, erro);
  }
}

const MAX_TENTATIVAS = 8;
/** Espera antes de o cron pegar um contato, para não disputar com o envio feito na própria requisição. */
const ESPERA_REENVIO_MS = 5 * 60_000;
const ANOS_RETENCAO = 2;
/** Mesma expressão de "triggers.crons" no wrangler.jsonc: todo dia às 7h UTC (4h em Brasília). */
const CRON_RETENCAO = '0 7 * * *';

/** Cron: reenvia os avisos que não saíram. Desiste depois de MAX_TENTATIVAS (fica registrado no banco). */
async function reenviarPendentes(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, criado_em, perfil, nome, email, whatsapp, dados, consentimento_ip, versao_politica, email_tentativas
       FROM contatos
      WHERE email_status <> 'enviado' AND email_tentativas < ?1 AND criado_em < ?2
      ORDER BY criado_em
      LIMIT 20`,
  )
    .bind(MAX_TENTATIVAS, new Date(Date.now() - ESPERA_REENVIO_MS).toISOString())
    .all<Contato>();

  for (const c of results) {
    const r = await enviarAviso(env, c);
    await registrarEnvio(env, c.id, r);
    if (!r.ok && c.email_tentativas + 1 >= MAX_TENTATIVAS) {
      console.error(`[contato] aviso ${c.id} não enviado após ${MAX_TENTATIVAS} tentativas; consulte a tabela contatos`);
    }
  }
}

/** Cron: apaga os contatos com mais de ANOS_RETENCAO anos, prazo da seção 6 da Política de Privacidade. */
async function apagarContatosAntigos(env: Env): Promise<void> {
  const limite = new Date();
  limite.setUTCFullYear(limite.getUTCFullYear() - ANOS_RETENCAO);
  const r = await env.DB.prepare('DELETE FROM contatos WHERE criado_em < ?1').bind(limite.toISOString()).run();
  if (r.meta.changes) console.log(`[contato] ${r.meta.changes} contato(s) apagado(s) pelo prazo de retenção`);
}

const TIPOS_MIDIA: Record<string, string> = {
  mp4: 'video/mp4',
  pdf: 'application/pdf',
  webp: 'image/webp',
};
const CHAVE_MIDIA_RE = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9.-]*)+$/;

/**
 * Serve os vídeos e PDFs da página de tecnologia a partir do R2. Eles ficam fora de public/ porque
 * passam do limite de 25 MiB por arquivo dos static assets. Suporta Range (obrigatório
 * para o Safari tocar vídeo e para avançar o vídeo sem baixar tudo) e If-None-Match.
 * Os nomes levam um hash do arquivo de origem, então o cache pode ser imutável.
 */
async function midia(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  // /midia/v/arquivo.mp4 → chave "v/arquivo.mp4" no bucket.
  const chave = decodeURIComponent(new URL(request.url).pathname.slice('/midia/'.length));
  if (!CHAVE_MIDIA_RE.test(chave) || chave.includes('..')) {
    return new Response('Arquivo não encontrado.', { status: 404 });
  }

  const cache = caches.default;
  const emCache = await cache.match(request);
  if (emCache) return emCache;

  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });

  if (request.method === 'HEAD') {
    const info = await env.MIDIA.head(chave);
    if (!info) return new Response(null, { status: 404 });
    info.writeHttpMetadata(headers);
    headers.set('ETag', info.httpEtag);
    headers.set('Content-Length', String(info.size));
    if (!headers.has('Content-Type')) headers.set('Content-Type', TIPOS_MIDIA[chave.split('.').pop() ?? ''] ?? 'application/octet-stream');
    return new Response(null, { headers });
  }

  const pedeTrecho = request.headers.has('Range');
  const objeto = await env.MIDIA.get(chave, {
    onlyIf: request.headers,
    range: pedeTrecho ? request.headers : undefined,
  });
  if (!objeto) return new Response('Arquivo não encontrado.', { status: 404 });

  objeto.writeHttpMetadata(headers);
  headers.set('ETag', objeto.httpEtag);
  if (!headers.has('Content-Type')) headers.set('Content-Type', TIPOS_MIDIA[chave.split('.').pop() ?? ''] ?? 'application/octet-stream');

  // Sem corpo: a condição If-None-Match bateu.
  if (!('body' in objeto)) return new Response(null, { status: 304, headers });

  if (pedeTrecho && objeto.range) {
    const r = objeto.range as { offset?: number; length?: number; suffix?: number };
    const inicio = r.suffix !== undefined ? objeto.size - r.suffix : (r.offset ?? 0);
    const tamanho = r.suffix !== undefined ? r.suffix : (r.length ?? objeto.size - inicio);
    headers.set('Content-Range', `bytes ${inicio}-${inicio + tamanho - 1}/${objeto.size}`);
    headers.set('Content-Length', String(tamanho));
    return new Response(objeto.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(objeto.size));
  const resposta = new Response(objeto.body, { headers });
  // O cache da borda guarda o arquivo inteiro e passa a responder os próximos Range sozinho.
  ctx.waitUntil(cache.put(request, resposta.clone()));
  return resposta;
}

type ItemEquipamento = { id: string; title: string };
type Maquina = {
  id: string;
  name: string;
  tagline: string;
  category: string;
  summary: string;
  overview: ItemEquipamento[];
  features: ItemEquipamento[];
};

const SITE_URL = 'https://fazendadeimpressao.com.br';
/** Página dos equipamentos. Sempre com a barra no fim. */
const BASE_TECNOLOGIA = '/tecnologia/';
const CABECALHOS_SEGURANCA: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
};

/** Mesmo ícone de play de public/tecnologia/tecnologia.js. */
const ICONE_PLAY =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';

const ESCAPE_HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPE_HTML[c]);

let maquinasEmCache: Promise<Maquina[]> | null = null;
function lerMaquinas(request: Request, env: Env): Promise<Maquina[]> {
  maquinasEmCache ??= env.ASSETS.fetch(new URL('/tecnologia/tecnologia.json', request.url))
    .then((r) => {
      if (!r.ok) throw new Error(`tecnologia.json respondeu HTTP ${r.status}`);
      return r.json<{ machines: Maquina[] }>();
    })
    .then((c) => c.machines)
    .catch((erro) => {
      maquinasEmCache = null;
      throw erro;
    });
  return maquinasEmCache;
}

async function paginaNaoEncontrada(request: Request, env: Env): Promise<Response> {
  const r = await env.ASSETS.fetch(new URL('/404', request.url));
  return new Response(r.body, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...CABECALHOS_SEGURANCA },
  });
}

/**
 * /tecnologia/<equipamento>[/<item>]: serve o mesmo HTML da visão geral, mas com título,
 * descrição, canonical e o cabeçalho da página do equipamento já preenchidos. Assim cada
 * equipamento tem URL própria indexável e a página não pisca a visão geral antes do script.
 */
async function tecnologia(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const partes = url.pathname.slice(BASE_TECNOLOGIA.length).split('/').filter(Boolean);
  // A própria visão geral e os arquivos (css, js, json, imagens) seguem como estáticos.
  if (partes.length === 0 || /\.[a-z0-9]+$/i.test(url.pathname)) return env.ASSETS.fetch(request);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (url.pathname.endsWith('/')) {
    return Response.redirect(`${url.origin}${BASE_TECNOLOGIA}${partes.join('/')}${url.search}`, 301);
  }

  const [idMaquina, idItem, ...sobra] = partes;
  let maquinas: Maquina[];
  try {
    maquinas = await lerMaquinas(request, env);
  } catch (erro) {
    console.error('[tecnologia] falha ao ler tecnologia.json', erro);
    return env.ASSETS.fetch(new URL(BASE_TECNOLOGIA, request.url));
  }
  const m = maquinas.find((x) => x.id === idMaquina);
  const item = m && idItem ? [...m.overview, ...m.features].find((x) => x.id === idItem) : undefined;
  if (!m || (idItem && !item) || sobra.length) return paginaNaoEncontrada(request, env);

  const base = await env.ASSETS.fetch(new URL(BASE_TECNOLOGIA, request.url));
  if (!base.ok) return base;

  const titulo = [item?.title, m.name, 'Tecnologia', 'Fazenda de Impressão'].filter(Boolean).join(' | ');
  const descricao = item
    ? `${item.title} da ${m.name}: veja este recurso em vídeo e imagens na página de tecnologia da Fazenda de Impressão.`
    : `${m.summary} Veja ${m.features.length} recursos em vídeo, imagens e catálogos técnicos.`;
  // Os itens apontam para a página do equipamento: o conteúdo indexável é o mesmo.
  const canonical = `${SITE_URL}${BASE_TECNOLOGIA}${m.id}`;
  const video = m.overview.find((o) => o.id === 'video-do-produto');

  const cabecalho = `
  <div class="wrap m-top">
    <nav class="crumbs" aria-label="Você está em"><a href="${BASE_TECNOLOGIA}">Tecnologia</a><span aria-hidden="true">/</span><span aria-current="page">${escHtml(m.name)}</span></nav>
    <nav class="switch" aria-label="Equipamentos">${maquinas
      .map((x) => `<a href="${BASE_TECNOLOGIA}${x.id}"${x.id === m.id ? ' aria-current="page"' : ''}>${escHtml(x.name)}</a>`)
      .join('')}</nav>
  </div>
  <header class="wrap m-head">
    <div><p class="eyebrow">${escHtml(m.category)}</p><h1 tabindex="-1">${escHtml(m.name)}</h1><p class="m-tag">${escHtml(m.tagline)}</p></div>
    <div class="m-side">
      <p class="m-summary">${escHtml(m.summary)}</p>
      ${video ? `<a class="play-link" href="${BASE_TECNOLOGIA}${m.id}/${video.id}"><span class="mat-ico">${ICONE_PLAY}</span>Assistir ao vídeo do produto</a>` : ''}
    </div>
  </header>
  <div class="wrap ssr-only">
    <h2 class="sec-title">Materiais e recursos</h2>
    <ul class="ssr-list">${[...m.overview, ...m.features]
      .map((i) => `<li><a href="${BASE_TECNOLOGIA}${m.id}/${i.id}">${escHtml(i.title)}</a></li>`)
      .join('')}</ul>
  </div>`;

  const pagina = new HTMLRewriter()
    .on('title', { element: (e) => void e.setInnerContent(titulo) })
    .on('meta[name="description"]', { element: (e) => void e.setAttribute('content', descricao) })
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute('content', titulo) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute('content', descricao) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute('content', canonical) })
    .on('link[rel="canonical"]', { element: (e) => void e.setAttribute('href', canonical) })
    .on('#inicio', { element: (e) => void e.setAttribute('hidden', '') })
    .on('#maquina', {
      element: (e) => {
        e.removeAttribute('hidden');
        e.setInnerContent(cabecalho, { html: true });
      },
    })
    .transform(base);

  const headers = new Headers(pagina.headers);
  headers.delete('ETag');
  headers.delete('Content-Length');
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  for (const [k, v] of Object.entries(CABECALHOS_SEGURANCA)) headers.set(k, v);
  return new Response(request.method === 'HEAD' ? null : pagina.body, { status: 200, headers });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/midia/')) return midia(request, env, ctx);
    if (pathname.startsWith(BASE_TECNOLOGIA)) return tecnologia(request, env);
    if (pathname === '/api/contato') return contato(request, env, ctx);
    if (pathname.startsWith('/api/')) return responder(404, false, 'Endereço não encontrado.');
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env): Promise<void> {
    if (controller.cron === CRON_RETENCAO) await apagarContatosAntigos(env);
    else await reenviarPendentes(env);
  },
} satisfies ExportedHandler<Env>;
