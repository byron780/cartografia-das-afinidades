# Cartografia de Afinidades

Rede interativa de artistas de arte e tecnologia em cinco módulos, ligados por afinidades técnicas, conceituais e estéticas.

- `index.html`: o site inteiro (sem etapa de build).
- `data/rede.json`: módulos, artistas e afinidades.
- `data/fontes-imagens.json`: páginas candidatas para a imagem de cada obra.
- `tools/imagens.py` e `.github/workflows/imagens.yml`: rotina que baixa as imagens para `img/` e gera `data/imagens-ok.json` e `data/imagens-relatorio.json`.

As inscrições de novos artistas acontecem no site da Claude; o botão + leva até lá.
