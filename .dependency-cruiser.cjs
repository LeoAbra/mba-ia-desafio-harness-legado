/**
 * dependency-cruiser do Balcão: gate G9 (nenhum import circular em api/src nem em web/src).
 * Rodado por scripts/gates/run.mjs, uma vez por projeto, com o tsconfig de cada um.
 *
 * tsPreCompilationDeps: true faz o cruiser enxergar também `import type` (que o TypeScript apaga
 * na compilação). Sem isso, um ciclo feito só de tipos passaria batido.
 */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'G9-import-circular',
      severity: 'error',
      comment: 'G9: nenhum import circular em api/src nem em web/src (inclusive imports só de tipo).',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    moduleSystems: ['es6', 'cjs', 'tsd', 'amd'],
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'],
    },
  },
}
