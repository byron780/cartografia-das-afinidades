@echo off
rem Dois cliques: abre a Cartografia em tela cheia para a galeria. Esc duas vezes fecha.
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js ^(versao LTS^) em https://nodejs.org e tente de novo. & pause & exit /b 1)
set GALERIA=1
start "Cartografia (galeria)" /min node servidor-local.js
exit
