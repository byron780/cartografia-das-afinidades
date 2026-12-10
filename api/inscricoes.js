// Inscrições da Cartografia de Afinidades (função da Vercel).
// GET    lista as inscrições ativas
// POST   cria uma inscrição: fica 90 dias e sai sozinha
// DELETE retira a inscrição (?id=...; cabeçalho X-Token com o código recebido ao se inscrever)
//
// Contra repetição: um endereço de IP mantém uma inscrição ativa por vez, o mesmo nome
// não entra duas vezes, e há um teto diário de inscrições na rede toda.
// O IP nunca é guardado em claro: só uma impressão (hash) com sal.
//
// Armazenamento: Upstash Redis, ligado ao projeto pela aba Storage da Vercel
// (variáveis KV_REST_API_URL e KV_REST_API_TOKEN, ou UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN).

const crypto = require('crypto');
const REDE = require('../data/rede.json');

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SAL = process.env.INSCRICAO_SAL || 'cartografia-de-afinidades';
const DIA = 864e5;
const PRAZO = 90 * DIA;
const TETO_DIA = 40;
const NMODS = REDE.modulos.length;
const BASE_IDS = new Set(REDE.artistas.map(a => a.id));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const BASE_NOMES = new Set(REDE.artistas.map(a => norm(a.nome)));
const TIPOS = new Set(['tecnica', 'conceitual', 'estetica']);
const hash = s => crypto.createHash('sha256').update(SAL + '|' + s).digest('hex');

async function redis(...cmds) {
  const pipe = cmds.length > 1;
  const r = await fetch(URL_ + (pipe ? '/pipeline' : ''), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(pipe ? cmds : cmds[0]),
  });
  const j = await r.json();
  if (pipe) return j.map(x => { if (x.error) throw new Error(x.error); return x.result; });
  if (j.error) throw new Error(j.error);
  return j.result;
}

function limpa(a) {
  if (!a || typeof a !== 'object') return null;
  const S = (x, l = 600) => String(x ?? '').trim().slice(0, l);
  const H = u => (/^https:\/\/[^\s<>"']+$/i.test(String(u || '')) ? S(u, 500) : '');
  const L = (x, l) => (Array.isArray(x) ? x.map(y => S(y, l)).filter(Boolean).slice(0, 30) : []);
  const id = S(a.id, 90);
  if (!/^n-[a-z0-9-]{1,80}$/.test(id)) return null;
  const mod = [...new Set((Array.isArray(a.mod) ? a.mod : []).map(Number).filter(m => m >= 1 && m <= NMODS))].sort();
  const nome = S(a.nome, 120);
  if (!mod.length || !nome) return null;
  const cr = a.critica && S(a.critica.texto)
    ? { texto: S(a.critica.texto, 1600), autor: S(a.critica.autor, 200), titulo: '', veiculo: S(a.critica.veiculo, 300), data: '', links: [] }
    : null;
  return {
    id, nome, mod, tipo: S(a.tipo, 20) || 'artista', origem: S(a.origem, 80), obra: S(a.obra, 200), ano: S(a.ano, 30),
    ctx: S(a.ctx, 2400), critica: cr, prob: S(a.prob, 1600), q: L(a.q, 60), tec: L(a.tec, 80), premios: L(a.premios, 200),
    fontes: (Array.isArray(a.fontes) ? a.fontes : []).map(f => ({ t: S(f && f.t, 200) || 'Fonte', u: H(f && f.u) })).filter(f => f.u).slice(0, 20),
    redes: (Array.isArray(a.redes) ? a.redes : []).map(r => ({ t: S(r && r.t, 80) || 'Link', u: H(r && r.u) })).filter(r => r.u).slice(0, 6),
    ref: [],
    video: H(a.video && a.video.u) ? { u: H(a.video.u), t: S(a.video.t, 200) } : undefined,
    img: H(a.img && a.img.pagina) ? { pagina: H(a.img.pagina) } : undefined,
  };
}

function limpaC(c, id) {
  if (!c || typeof c !== 'object' || c.a !== id) return null;
  const b = String(c.b || '');
  if (!BASE_IDS.has(b) && !/^n-[a-z0-9-]{1,80}$/.test(b)) return null;
  return { a: id, b, tipo: TIPOS.has(c.tipo) ? c.tipo : 'conceitual', j: String(c.j || '').slice(0, 600), origem: 'sugerida' };
}

function ipDe(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return String(req.headers['x-real-ip'] || xf || (req.socket && req.socket.remoteAddress) || '');
}

async function lista() {
  const agora = Date.now();
  await redis(['ZREMRANGEBYSCORE', 'inscs', '-inf', String(agora)]);
  const ids = await redis(['ZRANGE', 'inscs', '0', '-1']);
  if (!ids || !ids.length) return [];
  const vals = await redis(['MGET', ...ids.map(i => 'insc:' + i)]);
  const out = [];
  for (const v of vals || []) {
    if (!v) continue;
    try {
      const x = JSON.parse(v);
      if (x.expira > agora) out.push({ a: x.a, conns: x.conns, criado: x.criado, expira: x.expira });
    } catch (e) { /* registro ilegível: ignora */ }
  }
  return out;
}

const fala = (res, st, corpo) => { res.setHeader('Cache-Control', 'no-store'); res.status(st).json(corpo); };

module.exports = async (req, res) => {
  if (!URL_ || !TOKEN) return fala(res, 503, { erro: 'nao-configurado', mensagem: 'As inscrições ainda não estão abertas.' });
  try {
    if (req.method === 'GET') return fala(res, 200, { itens: await lista() });

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      if (body.site) return fala(res, 400, { erro: 'invalido', mensagem: 'Não foi possível concluir a inscrição.' });
      const a = limpa(body.a);
      if (!a) return fala(res, 400, { erro: 'invalido', mensagem: 'Revise os campos: nome e módulo são obrigatórios.' });
      const n = norm(a.nome);
      if (BASE_NOMES.has(n)) return fala(res, 409, { erro: 'nome', mensagem: 'Este nome já está na cartografia.' });
      const ipH = hash('ip|' + ipDe(req));
      const hoje = new Date().toISOString().slice(0, 10);
      const [jaIp, jaNome, conta] = await redis(['GET', 'ip:' + ipH], ['GET', 'nome:' + n], ['GET', 'teto:' + hoje]);
      if (jaIp) return fala(res, 409, { erro: 'ip', mensagem: 'Já existe uma inscrição ativa feita desta conexão. Cada pessoa mantém uma inscrição por vez.' });
      if (jaNome) return fala(res, 409, { erro: 'nome', mensagem: 'Este nome já está na rede.' });
      if (+conta >= TETO_DIA) return fala(res, 429, { erro: 'teto', mensagem: 'A rede recebeu muitas inscrições hoje. Tente novamente amanhã.' });

      let id = a.id, k = 2;
      while (BASE_IDS.has(id) || (await redis(['EXISTS', 'insc:' + id]))) id = a.id + '-' + k++;
      a.id = id;
      const conns = (Array.isArray(body.conns) ? body.conns : []).map(c => limpaC({ ...c, a: id }, id)).filter(Boolean).slice(0, 8);
      const token = crypto.randomBytes(24).toString('hex');
      const criado = Date.now(), expira = criado + PRAZO, px = String(PRAZO);
      const reg = JSON.stringify({ a, conns, criado, expira, ipH, nome: n, tok: hash('tok|' + token) });
      const ok = await redis(['SET', 'ip:' + ipH, id, 'PX', px, 'NX']);
      if (ok !== 'OK') return fala(res, 409, { erro: 'ip', mensagem: 'Já existe uma inscrição ativa feita desta conexão.' });
      await redis(['SET', 'insc:' + id, reg, 'PX', px], ['SET', 'nome:' + n, id, 'PX', px], ['ZADD', 'inscs', String(expira), id], ['INCR', 'teto:' + hoje], ['EXPIRE', 'teto:' + hoje, String(2 * 86400)]);
      return fala(res, 201, { id, token, expira });
    }

    if (req.method === 'DELETE') {
      const id = String((req.query && req.query.id) || '');
      const tok = String(req.headers['x-token'] || '');
      if (!/^n-[a-z0-9-]{1,90}$/.test(id) || !tok) return fala(res, 400, { erro: 'invalido' });
      const v = await redis(['GET', 'insc:' + id]);
      if (!v) return fala(res, 404, { erro: 'nao-encontrada' });
      const x = JSON.parse(v);
      if (x.tok !== hash('tok|' + tok)) return fala(res, 403, { erro: 'token' });
      await redis(['DEL', 'insc:' + id], ['DEL', 'ip:' + x.ipH], ['DEL', 'nome:' + x.nome], ['ZREM', 'inscs', id]);
      return fala(res, 200, { ok: true });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return fala(res, 405, { erro: 'metodo' });
  } catch (e) {
    return fala(res, 500, { erro: 'servidor', mensagem: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
};
