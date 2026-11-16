/**
 * Worker do site Fazenda de Impressão.
 *
 * Os arquivos estáticos de public/ são servidos direto pela Cloudflare. Este Worker só
 * roda nas rotas /api/* (ver "run_worker_first" no wrangler.jsonc) e hoje atende o envio
 * dos formulários, que segue por e-mail pela API do Resend.
 */

export interface Env {
  ASSETS: Fetcher;
  RESEND_API_KEY: string;
  FROM_EMAIL: string;
  FROM_NAME: string;
  TO_EMAIL: string;
  /** Só para testes locais. Em produção usa a API oficial do Resend. */
  RESEND_URL?: string;
}

const VERSAO_POLITICA = '16/11/2026';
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

async function contato(request: Request, env: Env): Promise<Response> {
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

  if (!env.RESEND_API_KEY || !env.FROM_EMAIL) {
    console.error('[contato] RESEND_API_KEY ou FROM_EMAIL não configurados');
    return responder(500, false, ERRO_SERVIDOR);
  }

  const linhas = Object.entries(perfil.campos).map(
    ([nome, { rotulo }]) => `${rotulo}: ${dados[nome] || 'não informado'}`,
  );
  const ip = request.headers.get('CF-Connecting-IP') ?? 'desconhecido';
  linhas.push(
    '',
    `Consentimento LGPD: aceito em ${dataHora.format(new Date())} (horário de Brasília), IP ${ip}, Política de Privacidade de ${VERSAO_POLITICA}.`,
    'Enviado pelo formulário do site fazendadeimpressao.com.br.',
  );

  const nome = dados[perfil.campoNome];
  try {
    const resposta = await fetch(env.RESEND_URL || RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${env.FROM_NAME || 'Fazenda de Impressão'} <${env.FROM_EMAIL}>`,
        to: [env.TO_EMAIL || CONTATO_FALLBACK],
        reply_to: dados.email,
        subject: `[Fazenda de Impressão] ${perfil.assunto}: ${nome}`,
        text: linhas.join('\n') + '\n',
        tags: [{ name: 'perfil', value: perfilId }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!resposta.ok) {
      console.error(`[contato] Resend respondeu HTTP ${resposta.status}: ${await resposta.text()}`);
      return responder(502, false, ERRO_SERVIDOR);
    }
  } catch (erro) {
    console.error('[contato] falha ao chamar o Resend', erro);
    return responder(502, false, ERRO_SERVIDOR);
  }

  return responder(200, true, perfil.sucesso);
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/contato') return contato(request, env);
    if (pathname.startsWith('/api/')) return responder(404, false, 'Endereço não encontrado.');
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
