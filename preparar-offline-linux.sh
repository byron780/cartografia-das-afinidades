#!/bin/bash
# Rode UMA vez, com internet: salva as páginas dos links para uso sem internet.
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Instale o Node.js 18 ou mais novo (https://nodejs.org)."; exit 1; }
npm install --no-audit --no-fund && npx playwright install chromium && node tools/salvar-links.js
