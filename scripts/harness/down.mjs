// Derruba tudo que a subida DESTA cópia iniciou: API, worker, front e o container Postgres dela.
// Outras cópias (outras worktrees) não são tocadas: cada uma tem pids e projeto compose próprios.
// --limpar também apaga o volume do banco e a pasta .harness/ (anexos, logs, estado) desta cópia.
import fs from 'node:fs'
import { STATE_DIR, copia, executar, log, pararProcesso, tentar } from './lib.mjs'

const limpar = process.argv.includes('--limpar')
const { id, projetoCompose } = copia()
log(`derrubando a cópia ${id}`)

for (const [nome, marcador] of [['web', 'vite'], ['worker', 'src/jobs/triage-worker.ts'], ['api', 'src/main.ts']]) {
  log(`${nome}: ${(await pararProcesso(nome, marcador)) ? 'parado' : 'não estava rodando'}`)
}

if (tentar('docker', ['info']).ok) {
  executar('docker', ['compose', '-p', projetoCompose, 'down', ...(limpar ? ['-v'] : [])], { quieto: true })
  log(`Postgres (projeto compose ${projetoCompose}) parado${limpar ? ' e volume apagado' : '; os dados ficam no volume'}`)
} else {
  log('Docker não respondeu; o container do banco não foi tocado')
}

if (limpar) {
  fs.rmSync(STATE_DIR, { recursive: true, force: true })
  log('.harness/ apagada (anexos, logs e estado desta cópia)')
}
log('pronto')
