#!/bin/sh
# Abre o Local Lead Prospector no macOS (duplo clique) ou no Linux (./iniciar.command).
# Na primeira vez no macOS: chmod +x iniciar.command e, se o sistema bloquear, clique com o
# botão direito > Abrir.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js não encontrado. Instale a versão 20 ou mais nova em https://nodejs.org e tente de novo."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Primeira vez: instalando dependências (demora um pouco)..."
  PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund || exit 1
fi

ABRIR_NAVEGADOR=1 exec node src/server.js
