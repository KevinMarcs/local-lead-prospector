@echo off
rem Abre o Local Lead Prospector no Windows (duplo clique).
rem Sem acento de proposito: o console do Windows embaralha.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale a versao 20 ou mais nova em https://nodejs.org e tente de novo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Primeira vez: instalando dependencias, isso demora um pouco...
  set "PUPPETEER_SKIP_DOWNLOAD=1"
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo Falhou a instalacao.
    pause
    exit /b 1
  )
)

set "ABRIR_NAVEGADOR=1"
node src\server.js
pause
