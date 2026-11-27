// ESLint do Balcão (gate G2). Roda sobre api/ e web/ inteiros: nenhum arquivo de api/src ou web/src fica de fora.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**'] },
  {
    files: ['api/**/*.{ts,mts,cts,js,mjs,cjs}', 'web/**/*.{ts,tsx,mts,js,jsx,mjs,cjs}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    linterOptions: {
      // Comentário de supressão não esconde violação: o próprio comentário vira erro.
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Nenhum comentário de supressão do TypeScript, nem com descrição (o padrão aceitaria @ts-expect-error descrito).
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true, 'ts-check': false }],
      // Só parâmetros com "_" escapam (ex.: o 4º argumento obrigatório do error handler do Express).
      '@typescript-eslint/no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'all' }],
    },
  },
)
