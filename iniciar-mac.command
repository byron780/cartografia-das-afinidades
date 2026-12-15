#!/bin/bash
# Dois cliques: abre a Cartografia de Afinidades no navegador (janela comum).
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Instale o Node.js (versão LTS) em https://nodejs.org e tente de novo."; read -n 1 -s -r -p "Aperte qualquer tecla para fechar."; exit 1; fi
node servidor-local.js
