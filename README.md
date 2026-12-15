# Cartografia de Afinidades

Rede interativa de artistas de arte e tecnologia em cinco módulos, ligados por afinidades técnicas, conceituais e estéticas.

- `index.html`: o site inteiro (sem etapa de build).
- `data/rede.json`: módulos, artistas e afinidades.
- `data/fontes-imagens.json`: páginas candidatas para a imagem de cada obra.
- `tools/imagens.py` e `.github/workflows/imagens.yml`: rotina que baixa as imagens para `img/` e gera `data/imagens-ok.json` e `data/imagens-relatorio.json`.

- `api/imagem.js`: serve a imagem da obra enviada na inscrição. O navegador reduz e comprime a imagem para JPEG de até 300 KB antes de enviar; ela fica guardada enquanto a inscrição está no mapa.
- `api/inscricoes.js`: função da Vercel que recebe as inscrições. Cada inscrição fica 3 meses no mapa e sai sozinha, sem renovação; um resumo de cada artista inscrito fica guardado de forma permanente e aparece na aba Índice do site, para análise futura. O mesmo computador pode inscrever vários artistas; o mesmo nome não entra duas vezes e há um teto de 100 inscrições por dia.

## Ativar as inscrições

As inscrições precisam de um banco Upstash Redis ligado ao projeto na Vercel (aba Storage). A função lê as variáveis `KV_REST_API_URL` e `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`). Sem elas, o site funciona e o painel avisa que as inscrições ainda não estão abertas.

## Rodar no computador e na galeria, sem internet

Veja o `LEIA-ME.txt`. Em resumo:

- `servidor-local.js` roda o site inteiro no computador (Node.js 18+), com as inscrições guardadas em `dados-locais/banco.json`.
- `preparar-offline-*` (uma vez, com internet) instala o Playwright e roda `tools/salvar-links.js`, que salva uma captura de cada link externo em `links-offline/` e a lista em `data/links-offline.json`. No computador, os links abrem dentro do site com o botão "Voltar para o mapa".
- Vídeos próprios em `videos/<id-do-artista>.mp4` tocam no lugar do link do vídeo.
- `galeria-*` abre o Chrome ou o Edge em tela cheia (modo quiosque); Esc duas vezes fecha a instalação.
- A fonte Instrument Sans fica em `fonts/`, também no site publicado.
