#!/bin/bash
# Dois cliques: abre a Cartografia em tela cheia para a galeria. Esc duas vezes fecha.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Instale o Node.js (versão LTS) em https://nodejs.org e tente de novo."; read -n 1 -s -r -p "Aperte qualquer tecla para fechar."; exit 1; fi
GALERIA=1 node servidor-local.js
osascript -e 'tell application "Terminal" to close (every window whose name contains "galeria-mac")' >/dev/null 2>&1 &
