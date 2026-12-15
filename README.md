# Cartografia de Afinidades

Rede interativa de artistas de arte e tecnologia em cinco módulos, ligados por afinidades técnicas, conceituais e estéticas.

- `index.html`: o site inteiro (sem etapa de build).
- `data/rede.json`: módulos, artistas e afinidades.
- `data/fontes-imagens.json`: páginas candidatas para a imagem de cada obra.
- `tools/imagens.py` e `.github/workflows/imagens.yml`: rotina que baixa as imagens para `img/` e gera `data/imagens-ok.json` e `data/imagens-relatorio.json`.

- `api/inscricoes.js`: função da Vercel que recebe as inscrições. Cada inscrição fica 3 meses no mapa; ao vencer, sai do mapa e fica guardada por mais 4 meses para a curadoria renovar em `/admin`. O mesmo computador pode inscrever vários artistas; o mesmo nome não entra duas vezes e há um teto de 100 inscrições por dia.
- `api/admin.js` e `admin.html`: área da curadoria em `/admin`, protegida pela senha da variável `ADMIN_SENHA`. Lista as inscrições no mapa e as vencidas, e permite renovar por mais 3 meses ou retirar.

## Ativar as inscrições

As inscrições precisam de um banco Upstash Redis ligado ao projeto na Vercel (aba Storage). A função lê as variáveis `KV_REST_API_URL` e `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`). Sem elas, o site funciona e o painel avisa que as inscrições ainda não estão abertas.
