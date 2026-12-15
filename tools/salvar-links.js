// Salva os links externos da Cartografia para uso sem internet.
//
// Roda UMA vez, com internet, no computador da galeria (pelo arquivo preparar-offline do seu sistema).
// Para cada link do site (fontes, redes, vídeos, críticas, páginas de imagens e créditos) abre a página
// num navegador invisível, espera carregar e guarda uma captura da página inteira em links-offline/.
// O resultado vai para data/links-offline.json, que o site usa para mostrar a página salva
// com o botão "Voltar para o mapa".
//
// Vídeos do YouTube e do Vimeo não são baixados: a captura mostra a página do vídeo. Para ter o vídeo
// tocando sem internet, coloque o arquivo em videos/ com o nome do artista (veja o LEIA-ME).
//
// Opções:  node tools/salvar-links.js --refazer      captura de novo tudo, inclusive o que já foi salvo
//          node tools/salvar-links.js --so-falhas    tenta de novo só os links que falharam

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RAIZ = path.join(__dirname, '..');
const PASTA = path.join(RAIZ, 'links-offline');
const SAIDA = path.join(RAIZ, 'data', 'links-offline.json');
const ALTURA_MAX = 9000;      // px: páginas muito longas são cortadas aqui
const QUALIDADE = 72;          // JPEG
const SIMULTANEOS = 3;
const ESPERA = 2500;           // ms depois de carregar, para imagens e fontes chegarem

const args = new Set(process.argv.slice(2));

function coletar() {
  const r = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'rede.json'), 'utf8'));
  const U = new Map();
  const add = (u, t) => { if (typeof u === 'string' && /^https?:\/\//i.test(u) && !U.has(u)) U.set(u, t || ''); };
  for (const a of r.artistas) {
    for (const f of a.fontes || []) add(f.u, f.t);
    for (const f of a.redes || []) add(f.u, a.nome + ': ' + f.t);
    if (a.video) add(a.video.u, a.video.t);
    if (a.img) add(a.img.pagina, a.nome + ': imagens da obra');
    if (a.critica) for (const l of a.critica.links || []) add(l.u, l.t);
  }
  try {
    const ok = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'imagens-ok.json'), 'utf8'));
    for (const v of Object.values(ok)) add(v.fonte, 'Imagem da obra');
  } catch (e) { /* sem lista de imagens */ }
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  for (const m of html.matchAll(/href="(https?:\/\/[^"]+)"/g)) add(m[1], '');
  return [...U.entries()].map(([u, t]) => ({ u, t }));
}

const nomeArq = u => crypto.createHash('sha1').update(u).digest('hex').slice(0, 16) + '.jpg';

async function main() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch (e) {
    console.error('Falta o Playwright. Rode primeiro o arquivo preparar-offline do seu sistema (ele instala tudo).');
    process.exit(1);
  }
  fs.mkdirSync(PASTA, { recursive: true });
  let antigo = {};
  try { antigo = JSON.parse(fs.readFileSync(SAIDA, 'utf8')).links || {}; } catch (e) { /* primeira vez */ }

  const todos = coletar();
  const fila = todos.filter(({ u }) => {
    const a = antigo[u];
    if (args.has('--refazer')) return true;
    if (args.has('--so-falhas')) return !a || !a.arquivo;
    return !a || !a.arquivo || !fs.existsSync(path.join(RAIZ, a.arquivo));
  });
  console.log(`${todos.length} links no site; ${fila.length} para salvar agora.\n`);

  const navegador = await chromium.launch();
  const contexto = await navegador.newContext({
    viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'pt-BR',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  });
  const links = { ...antigo };
  let feitos = 0, falhas = 0;

  async function salvar({ u, t }) {
    const p = await contexto.newPage();
    try {
      await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 40000 });
      try { await p.waitForLoadState('networkidle', { timeout: 8000 }); } catch (e) { /* páginas que nunca param */ }
      await p.waitForTimeout(ESPERA);
      // desce a página aos poucos para carregar imagens preguiçosas, e volta ao topo
      await p.evaluate(async lim => {
        for (let y = 0; y < Math.min(document.body.scrollHeight, lim); y += 800) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); }
        window.scrollTo(0, 0);
      }, ALTURA_MAX).catch(() => {});
      await p.waitForTimeout(600);
      const altura = await p.evaluate(() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)).catch(() => 900);
      const h = Math.max(600, Math.min(altura || 900, ALTURA_MAX));
      const arquivo = 'links-offline/' + nomeArq(u);
      await p.screenshot({ path: path.join(RAIZ, arquivo), type: 'jpeg', quality: QUALIDADE, fullPage: true, clip: { x: 0, y: 0, width: 1280, height: h } });
      const titulo = (await p.title().catch(() => '')) || t;
      links[u] = { arquivo, titulo: String(titulo).slice(0, 200), w: 1280, h, salvo: new Date().toISOString().slice(0, 10), cortada: altura > ALTURA_MAX };
      feitos++;
      console.log(`ok     ${u}`);
    } catch (e) {
      falhas++;
      links[u] = { ...(antigo[u] || {}), erro: String(e.message || e).split('\n')[0].slice(0, 200) };
      console.log(`falhou ${u}  (${links[u].erro})`);
    } finally {
      await p.close().catch(() => {});
    }
  }

  const fila2 = fila.slice();
  await Promise.all(Array.from({ length: SIMULTANEOS }, async () => { while (fila2.length) await salvar(fila2.shift()); }));
  await navegador.close();

  // só guarda links que ainda existem no site
  const vivos = new Set(todos.map(x => x.u));
  for (const u of Object.keys(links)) if (!vivos.has(u)) delete links[u];
  fs.writeFileSync(SAIDA, JSON.stringify({ gerado: new Date().toISOString(), links }, null, 1));
  const total = Object.values(links).filter(x => x.arquivo).length;
  console.log(`\nPronto: ${feitos} salvos agora, ${falhas} falharam, ${total} de ${todos.length} links disponíveis sem internet.`);
  if (falhas) console.log('Para tentar de novo só os que falharam:  node tools/salvar-links.js --so-falhas');
}

main().catch(e => { console.error(e); process.exit(1); });
