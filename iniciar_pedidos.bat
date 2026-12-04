@echo off
title Pedidos Internos - Servidor WhatsApp
cd /d "%~dp0"
echo Iniciando Pedidos Internos en http://localhost:8765 ...
start "" "http://localhost:8765"
node server.js
pause
