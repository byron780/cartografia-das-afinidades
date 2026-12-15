// Servidor local da Cartografia de Afinidades: roda o site inteiro no seu computador, sem internet.
//
//   node servidor-local.js          (ou dê dois cliques no arquivo "iniciar" do seu sistema)
//
// Precisa do Node.js 18 ou mais novo (https://nodejs.org). Não instala nada e não usa pacotes externos.
// Serve as páginas e as imagens desta pasta e faz as inscrições funcionarem: os mesmos arquivos
// da pasta api/ que rodam na Vercel rodam aqui, com um banco simples guardado em
// dados-locais/banco.json no lugar do Upstash Redis.
//
// Opções: PORTA=4000 node servidor-local.js     escolhe a porta (padrão 3000)
//         SEM_NAVEGADOR=1 node servidor-local.js  não abre o navegador sozinho
//         GALERIA=1 node servidor-local.js        modo galeria: abre o Chrome ou o Edge em tela cheia,
//                                                sem barras; Esc duas vezes fecha a instalação
//
// Links sem internet: depois de rodar o preparar-offline (que salva as páginas em links-offline/),
// o site mostra a página salva dentro dele, com o botão "Voltar para o mapa".
// Vídeos próprios: coloque em videos/ um arquivo com o nome do artista, como videos/cildo-meireles.mp4

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const GALERIA = !!process.env.GALERIA;

const RAIZ = __dirname;
const PASTA_DADOS = path.join(RAIZ, 'dados-locais');
const ARQ_BANCO = path.join(PASTA_DADOS, 'banco.json');
const ORIGEM_BANCO = 'http://banco-local.invalid';

// ---------- banco local: imita os comandos do Redis que as funções usam ----------
let banco = { kv: {}, z: {}, h: {} };
try { banco = { kv: {}, z: {}, h: {}, ...JSON.parse(fs.readFileSync(ARQ_BANCO, 'utf8')) }; } catch (e) { /* primeiro uso */ }
let gravarT = null;
const gravar = () => {
  clearTimeout(gravarT);
  gravarT = setTimeout(() => {
    fs.mkdirSync(PASTA_DADOS, { recursive: true });
    fs.writeFileSync(ARQ_BANCO + '.tmp', JSON.stringify(banco));
    fs.renameSync(ARQ_BANCO + '.tmp', ARQ_BANCO);
  }, 150);
};
const vivo = k => { const r = banco.kv[k]; if (!r) return null; if (r.exp && r.exp <= Date.now()) { delete banco.kv[k]; gravar(); return null; } return r; };

function comando(c) {
  const [op, ...a] = c.map(String);
  switch (op.toUpperCase()) {
    case 'GET': { const r = vivo(a[0]); return r ? r.v : null; }
    case 'MGET': return a.map(k => { const r = vivo(k); return r ? r.v : null; });
    case 'SET': {
      let exp = 0; const px = a.indexOf('PX'); if (px > 0) exp = Date.now() + Number(a[px + 1]);
      if (a.includes('NX') && vivo(a[0])) return null;
      banco.kv[a[0]] = { v: a[1], exp }; gravar(); return 'OK';
    }
    case 'DEL': { let n = 0; for (const k of a) if (banco.kv[k]) { delete banco.kv[k]; n++; } gravar(); return n; }
    case 'EXISTS': return a.filter(k => vivo(k)).length;
    case 'INCR': { const r = vivo(a[0]); const v = (r ? Number(r.v) || 0 : 0) + 1; banco.kv[a[0]] = { v: String(v), exp: r ? r.exp : 0 }; gravar(); return v; }
    case 'EXPIRE': { const r = vivo(a[0]); if (!r) return 0; r.exp = Date.now() + Number(a[1]) * 1000; gravar(); return 1; }
    case 'ZADD': { const z = banco.z[a[0]] || (banco.z[a[0]] = {}); for (let i = 1; i + 1 < a.length; i += 2) z[a[i + 1]] = Number(a[i]); gravar(); return 1; }
    case 'ZRANGE': return Object.entries(banco.z[a[0]] || {}).sort((p, q) => p[1] - q[1]).map(x => x[0]);
    case 'ZREM': { const z = banco.z[a[0]] || {}; let n = 0; for (const m of a.slice(1)) if (m in z) { delete z[m]; n++; } gravar(); return n; }
    case 'HSET': { const h = banco.h[a[0]] || (banco.h[a[0]] = {}); for (let i = 1; i + 1 < a.length; i += 2) h[a[i]] = a[i + 1]; gravar(); return 1; }
    case 'HVALS': return Object.values(banco.h[a[0]] || {});
    case 'HDEL': { const h = banco.h[a[0]] || {}; let n = 0; for (const f of a.slice(1)) if (f in h) { delete h[f]; n++; } gravar(); return n; }
    default: throw new Error('comando não suportado: ' + op);
  }
}

// As funções da pasta api/ falam com o Redis por fetch; aqui o fetch para o banco local é atendido na hora.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, op = {}) => {
  const u = String(url);
  if (!u.startsWith(ORIGEM_BANCO)) return fetchOriginal(url, op);
  const corpo = JSON.parse(op.body || 'null');
  let saida;
  if (u.endsWith('/pipeline')) saida = corpo.map(c => { try { return { result: comando(c) }; } catch (e) { return { error: e.message }; } });
  else { try { saida = { result: comando(corpo) }; } catch (e) { saida = { error: e.message }; } }
  return { json: async () => saida };
};
process.env.KV_REST_API_URL = ORIGEM_BANCO;
process.env.KV_REST_API_TOKEN = 'local';

if (!globalThis.fetch || !fetchOriginal) {
  console.error('Este servidor precisa do Node.js 18 ou mais novo. Baixe em https://nodejs.org');
  process.exit(1);
}

// ---------- links e vídeos sem internet ----------
const EXT_VIDEO = /\.(mp4|webm|m4v|mov)$/i;
function offline(req, res) {
  let links = {};
  try {
    const j = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'links-offline.json'), 'utf8')).links || {};
    for (const [u, v] of Object.entries(j)) if (v && v.arquivo && fs.existsSync(path.join(RAIZ, v.arquivo))) links[u] = v;
  } catch (e) { /* ainda não preparado */ }
  const videos = {};
  try { for (const f of fs.readdirSync(path.join(RAIZ, 'videos'))) if (EXT_VIDEO.test(f)) videos[f.replace(EXT_VIDEO, '').toLowerCase()] = 'videos/' + f; } catch (e) { /* sem pasta */ }
  res.status(200).json({ local: true, galeria: GALERIA, links, videos });
}

let navegador = null;
function encerrar(req, res) {
  if (!GALERIA || req.method !== 'POST') return res.status(404).json({ erro: 'nao' });
  res.status(200).json({ ok: true });
  setTimeout(() => { try { if (navegador) navegador.kill(); } catch (e) { /* já fechou */ } process.exit(0); }, 300);
}

const ROTAS = {
  '/api/inscricoes': require('./api/inscricoes.js'),
  '/api/imagem': require('./api/imagem.js'),
  '/api/offline': offline,
  '/api/encerrar': encerrar,
};

// ---------- arquivos do site ----------
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
};
const BLOQUEADOS = /^(dados-locais|api|tools|node_modules|\.git|\.github)(\/|$)|(^|\/)\./;

function arquivo(req, res, caminho) {
  let rel = decodeURIComponent(caminho).replace(/^\/+/, '');
  if (!rel) rel = 'index.html';
  const abs = path.normalize(path.join(RAIZ, rel));
  if (!abs.startsWith(RAIZ + path.sep) || BLOQUEADOS.test(rel.replace(/\\/g, '/'))) { res.writeHead(404); return res.end(); }
  fs.stat(abs, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    const tipo = TIPOS[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    const faixa = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (faixa && (faixa[1] || faixa[2])) {   // vídeos: permite avançar e voltar
      let ini = faixa[1] ? +faixa[1] : st.size - +faixa[2], fim = faixa[1] && faixa[2] ? +faixa[2] : st.size - 1;
      ini = Math.max(0, ini); fim = Math.min(fim, st.size - 1);
      if (ini > fim) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': tipo, 'Content-Range': `bytes ${ini}-${fim}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': fim - ini + 1 });
      return fs.createReadStream(abs, { start: ini, end: fim }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(abs).pipe(res);
  });
}

function funcao(rota, req, res, url) {
  let bruto = '', tamanho = 0;
  req.on('data', d => { tamanho += d.length; if (tamanho > 4.5 * 1048576) { req.destroy(); return; } bruto += d; });
  req.on('end', () => {
    let body = {};
    try { body = bruto ? JSON.parse(bruto) : {}; } catch (e) { body = bruto; }
    const resp = {
      setHeader: (k, v) => res.setHeader(k, v),
      status(s) { res.statusCode = s; return this; },
      json(o) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return this; },
      end(b) { res.end(b); return this; },
    };
    Promise.resolve(rota({ method: req.method, body, query: Object.fromEntries(url.searchParams), headers: req.headers, socket: req.socket }, resp))
      .catch(e => { console.error(e); if (!res.headersSent) { res.statusCode = 500; res.end(); } });
  });
}

const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const rota = ROTAS[url.pathname];
  if (rota) return funcao(rota, req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  arquivo(req, res, url.pathname);
});

let porta = Number(process.env.PORTA) || 3000;
servidor.on('error', e => {
  if (e.code === 'EADDRINUSE' && porta < 3020) { porta++; servidor.listen(porta, '127.0.0.1'); return; }
  console.error('Não foi possível iniciar o servidor:', e.message); process.exit(1);
});
servidor.on('listening', () => {
  const end = `http://localhost:${porta}`;
  console.log('\nCartografia de Afinidades rodando em ' + end);
  console.log('As inscrições ficam guardadas em dados-locais/banco.json.');
  console.log('Para encerrar, feche esta janela ou aperte Ctrl+C.\n');
  if (GALERIA) return abrirGaleria(end + '/?galeria=1');
  if (!process.env.SEM_NAVEGADOR) abrirPadrao(end);
});

function abrirPadrao(end) {
  const cmd = process.platform === 'darwin' ? `open "${end}"` : process.platform === 'win32' ? `start "" "${end}"` : `xdg-open "${end}"`;
  exec(cmd, () => {});
}

// Modo galeria: Chrome, Edge, Chromium ou Brave em tela cheia, sem barras, com um perfil só da instalação.
function acharNavegador() {
  const env = process.env, cands = [];
  if (env.NAVEGADOR) cands.push(env.NAVEGADOR);
  if (process.platform === 'win32') {
    for (const base of [env['PROGRAMFILES'], env['PROGRAMFILES(X86)'], env['LOCALAPPDATA']].filter(Boolean)) {
      cands.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
    }
  } else if (process.platform === 'darwin') {
    cands.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
  } else {
    for (const d of (env.PATH || '').split(':')) for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) cands.push(path.join(d, n));
  }
  return cands.find(c => { try { return fs.statSync(c).isFile(); } catch (e) { return false; } });
}

function abrirGaleria(url) {
  const exe = acharNavegador();
  if (!exe) {
    console.log('Não encontrei o Google Chrome nem o Microsoft Edge. Abrindo no navegador padrão; aperte F11 para tela cheia.');
    return abrirPadrao(url);
  }
  const perfil = path.join(PASTA_DADOS, 'navegador-galeria');
  fs.mkdirSync(perfil, { recursive: true });
  navegador = spawn(exe, [
    '--kiosk', '--start-fullscreen', '--app=' + url, '--user-data-dir=' + perfil,
    '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI',
    '--disable-session-crashed-bubble', '--hide-crash-restore-bubble', '--noerrdialogs', '--disable-infobars',
    '--overscroll-history-navigation=0', '--autoplay-policy=no-user-gesture-required', '--password-store=basic',
  ], { stdio: 'ignore' });
  navegador.on('exit', () => { console.log('Navegador fechado. Encerrando.'); process.exit(0); });
  console.log('Modo galeria: aperte Esc duas vezes para fechar a instalação.');
}

servidor.listen(porta, '127.0.0.1');
