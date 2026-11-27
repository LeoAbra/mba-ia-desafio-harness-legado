#!/usr/bin/env bash
# Sobe o Balcão desta cópia (clone ou worktree): Postgres próprio, migrations, seed, API, worker e front.
# Pode rodar de novo sem derrubar. No fim informa API, front, banco e pasta de anexos desta cópia.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v node >/dev/null 2>&1 || { echo "[balcao] ERRO: Node.js 22+ não encontrado." >&2; exit 1; }
exec node scripts/harness/up.mjs "$@"
