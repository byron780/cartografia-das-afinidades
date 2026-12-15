// Serve a imagem enviada por um artista na inscrição (GET /api/imagem?id=n-...).
// A imagem fica guardada só enquanto a inscrição está no mapa (3 meses).
const { redis, configurado } = require('./_comum');

module.exports = async (req, res) => {
  const id = String((req.query && req.query.id) || '');
  if (!configurado || !/^n-[a-z0-9-]{1,90}$/.test(id)) { res.status(404).end(); return; }
  try {
    const b64 = await redis(['GET', 'img:' + id]);
    if (!b64) { res.setHeader('Cache-Control', 'no-store'); res.status(404).end(); return; }
    const buf = Buffer.from(b64, 'base64');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).end(buf);
  } catch (e) {
    res.status(500).end();
  }
};
