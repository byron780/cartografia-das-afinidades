// Inscrições da Cartografia de Afinidades (função da Vercel).
// GET    lista as inscrições que estão no mapa e o histórico de quem já se lançou na rede
// POST   aceita também a imagem da obra, comprimida pelo navegador (ver imagem() abaixo)
// POST   cria uma inscrição: fica 3 meses no mapa e depois sai sozinha, sem renovação
// DELETE retira a inscrição (?id=...; cabeçalho X-Token com o código recebido ao se inscrever)
//
// Histórico: cada inscrição deixa um resumo permanente (nome, módulos, obra, origem, datas)
// no hash "historico", para análise futura. Quem sai da rede por conta própria sai também do histórico.
//
// Contra repetição: o mesmo nome não entra duas vezes enquanto está no mapa, um campo
// invisível barra robôs e há um teto de 100 inscrições por dia na rede toda.
// Um mesmo computador ou conexão pode inscrever mais de um artista.

const crypto = require('crypto');
const REDE = require('../data/rede.json');
const { redis, configurado, PRAZO, TETO_DIA, hash, norm, fala, corpo, todos } = require('./_comum');

const NMODS = REDE.modulos.length;
const BASE_IDS = new Set(REDE.artistas.map(a => a.id));
const BASE_NOMES = new Set(REDE.artistas.map(a => norm(a.nome)));
const TIPOS = new Set(['tecnica', 'conceitual', 'estetica']);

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

async function lista() {
  return (await todos()).filter(x => x.ativa).map(x => ({ a: x.a, conns: x.conns, criado: x.criado, expira: x.expira }));
}

async function historico() {
  const vals = await redis(['HVALS', 'historico']);
  const out = [];
  for (const v of vals || []) { try { out.push(JSON.parse(v)); } catch (e) { /* ignora */ } }
  return out.sort((p, q) => q.criado - p.criado);
}

// Imagem da obra: chega já comprimida pelo navegador (JPEG de até 300 KB). Fica guardada
// enquanto a inscrição está no mapa e é servida por /api/imagem.
const IMG_MAX = 320 * 1024;
function imagem(x) {
  if (!x || typeof x !== 'object' || typeof x.b64 !== 'string') return null;
  if (x.b64.length > Math.ceil(IMG_MAX / 3) * 4 + 8 || !/^[A-Za-z0-9+/]+=*$/.test(x.b64)) return null;
  const buf = Buffer.from(x.b64, 'base64');
  if (buf.length < 100 || buf.length > IMG_MAX || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  const w = Math.round(+x.w), h = Math.round(+x.h);
  if (!(w >= 1 && w <= 4000 && h >= 1 && h <= 4000)) return null;
  return { b64: x.b64, w, h };
}

const resumo = (a, criado, expira) => ({ id: a.id, nome: a.nome, mod: a.mod, tipo: a.tipo, obra: a.obra, ano: a.ano, origem: a.origem, criado, expira });

module.exports = async (req, res) => {
  if (!configurado) return fala(res, 503, { erro: 'nao-configurado', mensagem: 'As inscrições ainda não estão abertas.' });
  try {
    if (req.method === 'GET') { const [itens, hist] = await Promise.all([lista(), historico()]); return fala(res, 200, { itens, historico: hist }); }

    if (req.method === 'POST') {
      const body = corpo(req);
      if (body.site) return fala(res, 400, { erro: 'invalido', mensagem: 'Não foi possível concluir a inscrição.' });
      const a = limpa(body.a);
      if (!a) return fala(res, 400, { erro: 'invalido', mensagem: 'Revise os campos: nome e módulo são obrigatórios.' });
      const n = norm(a.nome);
      if (BASE_NOMES.has(n)) return fala(res, 409, { erro: 'nome', mensagem: 'Este nome já está na cartografia.' });
      const hoje = new Date().toISOString().slice(0, 10);
      const [jaNome, conta] = await redis(['GET', 'nome:' + n], ['GET', 'teto:' + hoje]);
      if (jaNome) return fala(res, 409, { erro: 'nome', mensagem: 'Este nome já está na rede.' });
      if (+conta >= TETO_DIA) return fala(res, 429, { erro: 'teto', mensagem: 'A rede recebeu muitas inscrições hoje. Tente novamente amanhã.' });

      let id = a.id, k = 2;
      while (BASE_IDS.has(id) || (await redis(['EXISTS', 'insc:' + id]))) id = a.id + '-' + k++;
      a.id = id;
      const im = body.imagem ? imagem(body.imagem) : null;
      if (body.imagem && !im) return fala(res, 400, { erro: 'imagem', mensagem: 'A imagem não pôde ser aceita. Tente outra, em JPG ou PNG.' });
      if (im) a.img = { src: '/api/imagem?id=' + id, w: im.w, h: im.h };
      const conns = (Array.isArray(body.conns) ? body.conns : []).map(c => limpaC({ ...c, a: id }, id)).filter(Boolean).slice(0, 8);
      const token = crypto.randomBytes(24).toString('hex');
      const criado = Date.now(), expira = criado + PRAZO;
      const reg = JSON.stringify({ a, conns, criado, expira, nome: n, tok: hash('tok|' + token) });
      const ok = await redis(['SET', 'nome:' + n, id, 'PX', String(PRAZO), 'NX']);
      if (ok !== 'OK') return fala(res, 409, { erro: 'nome', mensagem: 'Este nome já está na rede.' });
      await redis(['SET', 'insc:' + id, reg, 'PX', String(PRAZO)], ['ZADD', 'inscs', String(expira), id], ['HSET', 'historico', id, JSON.stringify(resumo(a, criado, expira))],
        ...(im ? [['SET', 'img:' + id, im.b64, 'PX', String(PRAZO)]] : []),
        ['INCR', 'teto:' + hoje], ['EXPIRE', 'teto:' + hoje, String(2 * 86400)]);
      return fala(res, 201, { id, token, expira, img: a.img || null });
    }

    if (req.method === 'DELETE') {
      const id = String((req.query && req.query.id) || '');
      const tok = String(req.headers['x-token'] || '');
      if (!/^n-[a-z0-9-]{1,90}$/.test(id) || !tok) return fala(res, 400, { erro: 'invalido' });
      const v = await redis(['GET', 'insc:' + id]);
      if (!v) return fala(res, 404, { erro: 'nao-encontrada' });
      const x = JSON.parse(v);
      if (x.tok !== hash('tok|' + tok)) return fala(res, 403, { erro: 'token' });
      const nomeDono = await redis(['GET', 'nome:' + x.nome]);
      await redis(['DEL', 'insc:' + id], ['DEL', 'img:' + id], ['ZREM', 'inscs', id], ['HDEL', 'historico', id], ...(nomeDono === id ? [['DEL', 'nome:' + x.nome]] : []));
      return fala(res, 200, { ok: true });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return fala(res, 405, { erro: 'metodo' });
  } catch (e) {
    return fala(res, 500, { erro: 'servidor', mensagem: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
};
