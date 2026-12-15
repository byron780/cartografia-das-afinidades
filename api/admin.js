// Área da curadoria (função da Vercel): ver todas as inscrições e renovar ou retirar.
// Acesso por senha, definida na variável de ambiente ADMIN_SENHA do projeto na Vercel.
// A senha vai no cabeçalho X-Admin. Depois de 10 tentativas erradas em uma hora,
// a mesma conexão fica bloqueada até a hora seguinte.
//
// GET                         lista as inscrições no mapa e as vencidas que aguardam renovação
// POST {acao:'renovar', id}   mais 3 meses no mapa, contados do fim do prazo atual (ou de hoje, se já venceu)
// POST {acao:'remover', id}   retira a inscrição de vez

const crypto = require('crypto');
const { redis, configurado, PRAZO, ESPERA, hash, fala, corpo, todos } = require('./_comum');

const SENHA = process.env.ADMIN_SENHA || '';
const igual = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
const ipDe = req => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '');

async function autoriza(req) {
  const chave = 'adminfalha:' + hash('ip|' + ipDe(req));
  const falhas = +(await redis(['GET', chave])) || 0;
  if (falhas >= 10) return { st: 429, erro: 'bloqueado', mensagem: 'Muitas tentativas. Tente de novo daqui a uma hora.' };
  const dada = String(req.headers['x-admin'] || '');
  if (dada && igual(dada, SENHA)) return null;
  await redis(['INCR', chave], ['EXPIRE', chave, '3600']);
  return { st: 401, erro: 'senha', mensagem: 'Senha incorreta.' };
}

const resumo = x => ({
  id: x.id, nome: x.a && x.a.nome, mod: x.a && x.a.mod, obra: x.a && x.a.obra, origem: x.a && x.a.origem,
  criado: x.criado, expira: x.expira, ativa: x.ativa, renov: x.renov || 0, apagaEm: x.expira + ESPERA,
});

module.exports = async (req, res) => {
  if (!configurado) return fala(res, 503, { erro: 'nao-configurado', mensagem: 'O banco de inscrições ainda não está ligado ao projeto.' });
  if (SENHA.length < 8) return fala(res, 503, { erro: 'sem-senha', mensagem: 'Defina a variável ADMIN_SENHA (8 caracteres ou mais) no projeto da Vercel e publique de novo.' });
  try {
    const neg = await autoriza(req);
    if (neg) return fala(res, neg.st, { erro: neg.erro, mensagem: neg.mensagem });

    if (req.method === 'GET') {
      const itens = (await todos()).map(resumo).sort((p, q) => p.expira - q.expira);
      return fala(res, 200, { itens, agora: Date.now() });
    }

    if (req.method === 'POST') {
      const b = corpo(req), id = String(b.id || '');
      if (!/^n-[a-z0-9-]{1,90}$/.test(id)) return fala(res, 400, { erro: 'invalido' });
      const v = await redis(['GET', 'insc:' + id]);
      if (!v) return fala(res, 404, { erro: 'nao-encontrada', mensagem: 'Esta inscrição não existe mais.' });
      const x = JSON.parse(v), agora = Date.now();

      if (b.acao === 'renovar') {
        const dono = await redis(['GET', 'nome:' + x.nome]);
        if (dono && dono !== id) return fala(res, 409, { erro: 'nome', mensagem: 'Outro artista com este nome entrou na rede depois. Retire uma das inscrições antes de renovar.' });
        x.expira = Math.max(agora, x.expira) + PRAZO;
        x.renov = (x.renov || 0) + 1;
        const resta = x.expira - agora;
        await redis(['SET', 'insc:' + id, JSON.stringify(x), 'PX', String(resta + ESPERA)], ['ZADD', 'inscs', String(x.expira), id],
          ['SET', 'nome:' + x.nome, id, 'PX', String(resta)]);
        return fala(res, 200, { ok: true, item: resumo({ ...x, id, ativa: true }) });
      }

      if (b.acao === 'remover') {
        const dono = await redis(['GET', 'nome:' + x.nome]);
        await redis(['DEL', 'insc:' + id], ['ZREM', 'inscs', id], ...(dono === id ? [['DEL', 'nome:' + x.nome]] : []));
        return fala(res, 200, { ok: true });
      }
      return fala(res, 400, { erro: 'acao' });
    }

    res.setHeader('Allow', 'GET, POST');
    return fala(res, 405, { erro: 'metodo' });
  } catch (e) {
    return fala(res, 500, { erro: 'servidor', mensagem: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
};
