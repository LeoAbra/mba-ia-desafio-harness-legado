#!/usr/bin/env bash
# Derruba tudo que ./scripts/up.sh desta cópia iniciou, sem tocar nas outras cópias.
# Uso: ./scripts/down.sh            mantém os dados do banco
#      ./scripts/down.sh --limpar   apaga também o banco, os anexos e os logs desta cópia
set -euo pipefail
cd "$(dirname "$0")/.."
exec node scripts/harness/down.mjs "$@"
