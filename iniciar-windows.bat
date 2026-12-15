@echo off
rem Dois cliques: abre a Cartografia de Afinidades no navegador (janela comum).
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js ^(versao LTS^) em https://nodejs.org e tente de novo. & pause & exit /b 1)
node servidor-local.js
pause
