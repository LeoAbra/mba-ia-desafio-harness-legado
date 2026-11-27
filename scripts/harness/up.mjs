// Sobe o Balcão inteiro desta cópia: Postgres próprio, migrations, seed, API, worker e front.
// Pode rodar de novo sem derrubar: reaproveita o que está no ar e não duplica a seed.
import fs from 'node:fs'
import path from 'node:path'
import {
  PIDS_DIR,
  PORTAS_BASE,
  ROOT,
  STATE_DIR,
  UPLOADS_DIR,
  copia,
  escolherPorta,
  escreverEnv,
  esperarHttp,
  executar,
  falhar,
  iniciarDesacoplado,
  lerEnv,
  lerEstado,
  log,
  pararProcesso,
  pidVivo,
  salvarEstado,
  tentar,
} from './lib.mjs'

const PROCESSOS = {
  api: { marcador: 'src/main.ts' },
  worker: { marcador: 'src/jobs/triage-worker.ts' },
  web: { marcador: 'vite' },
}

const { id, projetoCompose, banco } = copia()
const estado = lerEstado()
const NPM = 'npm'
const bin = (pasta, nome) => path.join(ROOT, pasta, 'node_modules', '.bin', nome)

log(`subindo a cópia ${id} (${ROOT})`)

// 1. Pré-requisitos
const [maior] = process.versions.node.split('.').map(Number)
if (maior < 22) falhar(`Node ${process.versions.node} encontrado; o Balcão precisa do Node 22 ou superior.`)
if (!tentar('docker', ['info']).ok) falhar('Docker não está respondendo. Inicie o Docker e rode de novo.')
if (!tentar('docker', ['compose', 'version']).ok) falhar('`docker compose` não encontrado (precisa do plugin compose v2).')

// 2. Hook do Git: aponta o repositório (e todas as worktrees) para .githooks/
if (tentar('git', ['rev-parse', '--git-dir']).ok) {
  executar('git', ['config', 'core.hooksPath', '.githooks'], { quieto: true })
  log('hook de pre-commit ativo (.githooks/pre-commit roda os gates G1 e G2)')
}

// 3. Dependências: npm ci respeita os package-lock.json como estão (npm install reescreve metadados).
for (const pasta of ['.', 'api', 'web']) {
  const lock = path.join(ROOT, pasta, 'package-lock.json')
  const instalado = path.join(ROOT, pasta, 'node_modules', '.package-lock.json')
  const precisa = !fs.existsSync(instalado) || fs.statSync(lock).mtimeMs > fs.statSync(instalado).mtimeMs
  if (precisa) {
    log(`instalando dependências em ${pasta === '.' ? 'raiz (ferramentas de gates)' : pasta + '/'} com npm ci ...`)
    executar(NPM, ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: path.join(ROOT, pasta) })
  }
}

// 4. Portas: o que está no ar mantém a porta; o resto ganha uma porta livre (de preferência a de antes).
const vivos = Object.fromEntries(Object.entries(PROCESSOS).map(([n, p]) => [n, pidVivo(n, p.marcador)]))
const reservadas = new Set()
const portaPg = await (async () => {
  const r = tentar('docker', ['compose', '-p', projetoCompose, 'port', 'db', '5432'])
  const atual = r.ok ? Number(r.saida.trim().split(':').pop()) : null
  if (atual) return atual
  return escolherPorta(PORTAS_BASE.pg, estado.portas?.pg, reservadas)
})()
reservadas.add(portaPg)
const tudoNoAr = vivos.api && vivos.worker && vivos.web && estado.portas?.pg === portaPg
const portaApi = tudoNoAr ? estado.portas.api : await escolherPorta(PORTAS_BASE.api, estado.portas?.api, reservadas)
reservadas.add(portaApi)
const portaWeb = tudoNoAr ? estado.portas.web : await escolherPorta(PORTAS_BASE.web, estado.portas?.web, reservadas)

const urlApi = `http://localhost:${portaApi}`
const urlWeb = `http://localhost:${portaWeb}`
const urlBanco = `postgresql://balcao:balcao@localhost:${portaPg}/${banco}`

// 5. Configuração desta cópia: api/.env e web/.env.local (preserva o que não é da cópia, ex.: AI_MODE)
fs.mkdirSync(UPLOADS_DIR, { recursive: true })
const envApi = lerEnv(path.join(ROOT, 'api', '.env.example'))
for (const [k, v] of lerEnv(path.join(ROOT, 'api', '.env'))) envApi.set(k, v)
envApi.set('DATABASE_URL', urlBanco)
envApi.set('DATABASE_URL_TEST', `postgresql://balcao:balcao@localhost:${portaPg}/balcao_test`)
envApi.set('PORT', String(portaApi))
envApi.set('UPLOAD_DIR', UPLOADS_DIR)
envApi.set('CORS_ORIGIN', urlWeb)
escreverEnv(path.join(ROOT, 'api', '.env'), envApi, `gerado por scripts/up.sh para a cópia ${id}; não versionar`)
escreverEnv(path.join(ROOT, 'web', '.env.local'), new Map([['VITE_API_URL', urlApi]]), `gerado por scripts/up.sh para a cópia ${id}; não versionar`)

// 6. Postgres desta cópia (um container por cópia, com volume próprio)
log(`Postgres da cópia: projeto compose ${projetoCompose}, porta ${portaPg}, banco ${banco}`)
executar('docker', ['compose', '-p', projetoCompose, 'up', '-d', '--wait', 'db'], {
  env: { PG_PORT: String(portaPg), PG_DB: banco },
  quieto: true,
})

// 7. Prisma client, migrations e seed (a seed é idempotente: upsert)
const envBanco = { DATABASE_URL: urlBanco }
executar(bin('api', 'prisma'), ['generate'], { cwd: path.join(ROOT, 'api'), quieto: true })
executar(bin('api', 'prisma'), ['migrate', 'deploy'], { cwd: path.join(ROOT, 'api'), env: envBanco, quieto: true })
log('migrations aplicadas')
const seed = executar(bin('api', 'tsx'), ['--env-file=.env', 'prisma/seed.ts'], { cwd: path.join(ROOT, 'api'), quieto: true })
log(seed.trim().split('\n').pop())

// 8. Processos: se tudo já está no ar com a mesma configuração, não mexe; senão reinicia os três.
//    API e worker rodam com tsx watch: editar o código recarrega sozinho, sem precisar subir de novo.
if (tudoNoAr && estado.portas.api === portaApi && estado.portas.web === portaWeb) {
  log('API, worker e front já estavam no ar; nada reiniciado')
} else {
  for (const [nome, p] of Object.entries(PROCESSOS)) await pararProcesso(nome, p.marcador)
  iniciarDesacoplado('api', bin('api', 'tsx'), ['watch', '--env-file=.env', 'src/main.ts'], { cwd: path.join(ROOT, 'api'), env: {} })
  iniciarDesacoplado('worker', bin('api', 'tsx'), ['watch', '--env-file=.env', 'src/jobs/triage-worker.ts'], { cwd: path.join(ROOT, 'api'), env: {} })
  iniciarDesacoplado('web', bin('web', 'vite'), ['--port', String(portaWeb), '--strictPort'], {
    cwd: path.join(ROOT, 'web'),
    env: { WEB_PORT: String(portaWeb) },
  })
}
salvarEstado({ id, projetoCompose, banco, portas: { api: portaApi, web: portaWeb, pg: portaPg } })

await esperarHttp(`${urlApi}/api/health`, 60, 'api')
await esperarHttp(urlWeb, 60, 'web')
if (!pidVivo('worker', PROCESSOS.worker.marcador)) falhar('o worker de triagem caiu. Veja .harness/logs/worker.log')

const rel = (p) => path.relative(ROOT, p)
console.log(`
Balcão no ar — cópia ${id}
  API      ${urlApi}   (saúde: ${urlApi}/api/health)
  Front    ${urlWeb}
  Banco    ${banco} em ${urlBanco}  (container do projeto compose ${projetoCompose})
  Anexos   ${UPLOADS_DIR}
  Worker   pid ${pidVivo('worker', PROCESSOS.worker.marcador)}, IA em modo ${envApi.get('AI_MODE') || 'fake'}
  Logs     ${rel(path.join(STATE_DIR, 'logs'))}/{api,worker,web}.log   pids em ${rel(PIDS_DIR)}/
  Contas   admin@balcao.dev / Admin@123 · agente@balcao.dev / Agente@123 · cliente@balcao.dev / Cliente@123
  Derrubar ./scripts/down.sh
`)
