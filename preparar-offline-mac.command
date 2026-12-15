#!/bin/bash
# Rode UMA vez, com internet: salva as páginas dos links para uso sem internet.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Instale o Node.js (versão LTS) em https://nodejs.org e tente de novo."; read -n 1 -s -r -p "Aperte qualquer tecla para fechar."; exit 1; fi
echo "Instalando o navegador invisível que salva as páginas (só na primeira vez)..."
npm install --no-audit --no-fund && npx playwright install chromium && node tools/salvar-links.js
read -n 1 -s -r -p "Aperte qualquer tecla para fechar."
