#!/bin/bash
# Abre a Cartografia em tela cheia para a galeria: ./galeria-linux.sh  (Esc duas vezes fecha)
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Instale o Node.js 18 ou mais novo (https://nodejs.org)."; exit 1; }
GALERIA=1 node servidor-local.js
