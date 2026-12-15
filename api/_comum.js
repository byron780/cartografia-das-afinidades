// Partes comuns das funções de inscrição (arquivos com _ não viram rota na Vercel).
const crypto = require('crypto');

// Upstash Redis ligado pela aba Storage da Vercel. Aceita as variáveis REST
// (KV_REST_API_URL / KV_REST_API_TOKEN ou UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
// e, se só existir a URL de conexão (REDIS_URL / KV_URL, rediss://default:SENHA@host:porta),
// deriva dela o endereço REST do Upstash.
function conexao() {
  let url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  let tok = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  if (!url || !tok) {
    const bruta = process.env.REDIS_URL || process.env.KV_URL || '';
    try {
      const u = new URL(bruta);
      if (/upstash\.io$/i.test(u.hostname) && u.password) { url = 'https://' + u.hostname; tok = decodeURIComponent(u.password); }
    } catch (e) { /* sem URL válida */ }
  }
  return { url, tok };
}
const { url: URL_, tok: TOKEN } = conexao();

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

const DIA = 864e5;
const PRAZO = 90 * DIA;         // tempo no mapa
const ESPERA = 120 * DIA;       // depois de vencer, o registro fica guardado para a curadoria renovar
const TETO_DIA = 100;           // inscrições por dia na rede toda
const SAL = process.env.INSCRICAO_SAL || 'cartografia-de-afinidades';
const hash = s => crypto.createHash('sha256').update(SAL + '|' + s).digest('hex');
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const fala = (res, st, corpo) => { res.setHeader('Cache-Control', 'no-store'); res.status(st).json(corpo); };
const corpo = req => (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));

// Todos os registros guardados (no mapa e vencidos à espera), já lidos.
async function todos() {
  const agora = Date.now();
  const ids = await redis(['ZRANGE', 'inscs', '0', '-1']);
  if (!ids || !ids.length) return [];
  const vals = await redis(['MGET', ...ids.map(i => 'insc:' + i)]);
  const out = [], sumidos = [];
  ids.forEach((id, k) => {
    const v = vals && vals[k];
    if (!v) { sumidos.push(id); return; }
    try { out.push({ id, ...JSON.parse(v) }); } catch (e) { sumidos.push(id); }
  });
  if (sumidos.length) await redis(['ZREM', 'inscs', ...sumidos]);
  return out.map(x => ({ ...x, ativa: x.expira > agora }));
}

module.exports = { redis, configurado: !!(URL_ && TOKEN), DIA, PRAZO, ESPERA, TETO_DIA, hash, norm, fala, corpo, todos };
