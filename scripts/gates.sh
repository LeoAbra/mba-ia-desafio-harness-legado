#!/usr/bin/env bash
# Comando único de gates (G1 a G14). Roda tudo, lista uma violação por linha e sai != 0 se algo falhar.
# Uso: ./scripts/gates.sh            todas as regras
#      ./scripts/gates.sh --only G1,G2   só algumas (é o que o hook de pre-commit usa)
set -u
cd "$(dirname "$0")/.." || exit 2
exec node scripts/gates/run.mjs "$@"
