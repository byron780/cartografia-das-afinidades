@echo off
rem Rode UMA vez, com internet: salva as paginas dos links para uso sem internet.
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js ^(versao LTS^) em https://nodejs.org e tente de novo. & pause & exit /b 1)
echo Instalando o navegador invisivel que salva as paginas (so na primeira vez)...
call npm install --no-audit --no-fund
call npx playwright install chromium
node tools\salvar-links.js
pause
