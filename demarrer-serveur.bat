@echo off
title GESCOF - Serveur
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js n'est pas installe. Telechargez-le sur https://nodejs.org puis relancez. & pause & exit /b 1)
start "" http://localhost:8080
node server.js %*
pause
