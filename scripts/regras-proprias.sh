#!/usr/bin/env bash
# Aplica, uma de cada vez, os exemplos de violação das regras próprias (harness/violacoes/G11..G14),
# roda os gates, confere que cada uma aparece com o ID e o arquivo certos e desfaz tudo.
# Reaproveita o verificador do kit-gates (mesmas exigências: git status limpo e dependências instaladas).
# Uso: ./scripts/regras-proprias.sh          todas
#      ./scripts/regras-proprias.sh G12      só uma regra
set -euo pipefail
cd "$(dirname "$0")/.."
KIT=$(mktemp -d "${TMPDIR:-/tmp}/regras-proprias.XXXXXX")
trap 'rm -rf "$KIT"' EXIT
cp kit-gates/verificar.sh "$KIT/verificar.sh"
cp -R harness/violacoes "$KIT/violacoes"
bash "$KIT/verificar.sh" . "./scripts/gates.sh" "$@"
