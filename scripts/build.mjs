#!/usr/bin/env node
/**
 * Monta o site em dist/, que é a pasta servida pela Cloudflare (assets.directory).
 *
 *   public/          arquivos estáticos (imagens, fontes, css, js, json): copiados como estão
 *   src/paginas/     páginas HTML com marcadores de componente e variáveis: renderizadas
 *   src/componentes/ cabeçalho, rodapé, <head> comum, WhatsApp
 *   src/compartilhado/seguranca.json  cabeçalhos de segurança (também usados pelo Worker)
 *
 * Marcadores nas páginas:
 *   <!-- componente: nome {"prop":"valor"} -->   insere o componente (JSON opcional)
 *   {{site.contato.email}}                       valor de src/compartilhado/site.json
 *
 * Qualquer componente desconhecido, JSON inválido ou variável sem valor interrompe o build.
 * Roda sozinho no `wrangler dev` e no `wrangler deploy` (ver "build" no wrangler.jsonc).
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as componentes from '../src/componentes/componentes.mjs';
import site from '../src/compartilhado/site.json' with { type: 'json' };
import seguranca from '../src/compartilhado/seguranca.json' with { type: 'json' };

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(RAIZ, 'public');
const PAGINAS = join(RAIZ, 'src', 'paginas');
const DIST = join(RAIZ, 'dist');

const MARCADOR = /<!--\s*componente:\s*([a-z][a-z0-9-]*)\s*(\{[\s\S]*?\})?\s*-->/gi;
const VARIAVEL = /\{\{\s*([a-zA-Z][\w.]*)\s*\}\}/g;

const hashes = new Map();
/** Caminho público com ?v=<hash do conteúdo>: muda quando o arquivo muda, então o cache pode ser imutável. */
function asset(caminho) {
  if (!hashes.has(caminho)) {
    const conteudo = readFileSync(join(PUBLIC, caminho));
    hashes.set(caminho, createHash('sha256').update(conteudo).digest('hex').slice(0, 10));
  }
  return `${caminho}?v=${hashes.get(caminho)}`;
}

/** index.html → "/", tecnologia/index.html → "/tecnologia/", privacidade.html → "/privacidade". */
function rotaDe(arquivo) {
  const rel = relative(PAGINAS, arquivo).split(sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel.replace(/\.html$/, '')}`;
}

function valor(chave, arquivo) {
  const v = chave.split('.').reduce((o, k) => (o == null ? undefined : o[k]), { site });
  if (v == null || typeof v === 'object') throw new Error(`${arquivo}: variável {{${chave}}} sem valor`);
  return String(v);
}

function renderizar(arquivo) {
  const ctx = { rota: rotaDe(arquivo), asset };
  const nomeRel = relative(RAIZ, arquivo);
  let html = readFileSync(arquivo, 'utf8').replace(MARCADOR, (_, nome, json) => {
    const fn = componentes[nome];
    if (typeof fn !== 'function') throw new Error(`${nomeRel}: componente "${nome}" não existe`);
    let props = {};
    if (json) {
      try {
        props = JSON.parse(json);
      } catch (e) {
        throw new Error(`${nomeRel}: propriedades inválidas no componente "${nome}": ${e.message}`);
      }
    }
    return fn(props, ctx);
  });
  html = html.replace(VARIAVEL, (_, chave) => valor(chave, nomeRel));
  if (html.includes('{{') || /<!--\s*componente:/i.test(html)) throw new Error(`${nomeRel}: marcador não resolvido`);
  return html;
}

function paginas(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return paginas(p);
    return e.name.endsWith('.html') ? [p] : [];
  });
}

const inicio = performance.now();
rmSync(DIST, { recursive: true, force: true });
cpSync(PUBLIC, DIST, { recursive: true });

const lista = paginas(PAGINAS);
for (const arquivo of lista) {
  const destino = join(DIST, relative(PAGINAS, arquivo));
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, renderizar(arquivo));
}

// _headers: segurança (mesma fonte do Worker) + regras de cache de public/_headers.
const blocoSeguranca = ['/*', ...Object.entries(seguranca).map(([k, v]) => `  ${k}: ${v}`)].join('\n');
writeFileSync(join(DIST, '_headers'), `${blocoSeguranca}\n\n${readFileSync(join(PUBLIC, '_headers'), 'utf8')}`);

console.log(`build: ${lista.length} páginas em dist/ (${Math.round(performance.now() - inicio)} ms)`);
