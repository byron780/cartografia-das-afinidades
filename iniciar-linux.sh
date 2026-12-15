#!/bin/bash
# Abre a Cartografia de Afinidades no navegador: ./iniciar-linux.sh
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Instale o Node.js 18 ou mais novo (https://nodejs.org)."; exit 1; }
node servidor-local.js
