#!/usr/bin/env node
// Comando único de gates do Balcão.
//
// Roda TODAS as verificações (não para na primeira falha) e termina com a lista de violações,
// uma por linha: "<ID> <arquivo> — <detalhe>". Para dependência sem uso: "G10 api/package.json <nome>".
// Sai com código 1 se qualquer regra falhar ou se uma ferramenta não rodar.
//
// Uso: node scripts/gates/run.mjs [--only G1,G2]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scan } from './scan.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const LOGS = path.join(ROOT, '.harness', 'gates')
fs.mkdirSync(LOGS, { recursive: true })

const args = process.argv.slice(2)
const iOnly = args.indexOf('--only')
const SOMENTE = iOnly >= 0 ? new Set(args[iOnly + 1].split(',').map((s) => s.trim().toUpperCase())) : null
const quer = (...ids) => !SOMENTE || ids.some((id) => SOMENTE.has(id))

const posix = (p) => p.split(path.sep).join('/')
const rel = (abs) => posix(path.relative(ROOT, path.resolve(ROOT, abs)))

const violacoes = []
const falhasDeFerramenta = []
const add = (id, arquivo, detalhe) => violacoes.push({ id, arquivo, detalhe })

function rodar(nomeLog, bin, argumentos, cwd = ROOT, env = {}) {
  if (!fs.existsSync(bin)) {
    return { status: 127, stdout: '', stderr: `não encontrado: ${rel(bin)} (rode ./scripts/up.sh ou npm ci)` }
  }
  const r = spawnSync(process.execPath, [bin, ...argumentos], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env },
  })
  fs.writeFileSync(path.join(LOGS, `${nomeLog}.log`), `$ ${rel(bin)} ${argumentos.join(' ')}\n\n${r.stdout ?? ''}\n${r.stderr ?? ''}`)
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

function ferramentaFalhou(id, alvo, nomeLog, motivo) {
  falhasDeFerramenta.push(nomeLog)
  add(id, alvo, `a ferramenta não rodou: ${motivo.split('\n').find((l) => l.trim()) ?? 'erro'} (log .harness/gates/${nomeLog}.log)`)
}

function etapa(titulo, fn) {
  const antes = violacoes.length
  const t0 = Date.now()
  process.stdout.write(`• ${titulo} ... `)
  try {
    fn()
  } catch (err) {
    const primeiraLinha = String(err?.message ?? err).split(/\r?\n/)[0]
    add(titulo.split(' ')[0], '.', `erro interno do gate: ${primeiraLinha} (rode ./scripts/up.sh para instalar as ferramentas)`)
  }
  const n = violacoes.length - antes
  console.log(`${n === 0 ? 'ok' : `${n} violação(ões)`} (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
}

const mod = (pkgDir, ...p) => path.join(ROOT, pkgDir, 'node_modules', ...p)

// ---------- G1: tipos ----------
function g1(projeto) {
  const nome = `G1-tsc-${projeto}`
  const r = rodar(nome, mod(projeto, 'typescript', 'bin', 'tsc'), ['--noEmit', '--pretty', 'false', '-p', `${projeto}/tsconfig.json`])
  if (r.status === 0) return
  const linhas = (r.stdout + r.stderr).split('\n')
  let achou = 0
  for (const l of linhas) {
    const m = l.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
    if (m) {
      add('G1', rel(m[1]), `${m[4]} linha ${m[2]}: ${m[5]}`)
      achou++
      continue
    }
    const g = l.match(/^error (TS\d+): (.*)$/)
    if (g) {
      add('G1', `${projeto}/tsconfig.json`, `${g[1]}: ${g[2]}`)
      achou++
    }
  }
  if (!achou) ferramentaFalhou('G1', projeto, nome, r.stderr || r.stdout)
}

// ---------- G2: lint ----------
function g2() {
  const nome = 'G2-eslint'
  const r = rodar(nome, mod('.', 'eslint', 'bin', 'eslint.js'), ['api', 'web', '--format', 'json', '--max-warnings', '0'])
  let resultado
  try {
    resultado = JSON.parse(r.stdout)
  } catch {
    return ferramentaFalhou('G2', 'api web', nome, r.stderr || r.stdout)
  }
  for (const f of resultado) {
    for (const m of f.messages) {
      add('G2', rel(f.filePath), `${m.ruleId ?? (m.fatal ? 'erro de parse' : 'comentário de supressão')} linha ${m.line ?? '?'}: ${m.message}`)
    }
  }
}

// ---------- G3: testes unitários da API ----------
function g3() {
  const nome = 'G3-vitest'
  const saida = path.join(LOGS, 'G3-vitest.json')
  fs.rmSync(saida, { force: true })
  const r = rodar(nome, mod('api', 'vitest', 'vitest.mjs'), ['run', '--reporter=json', `--outputFile=${saida}`], path.join(ROOT, 'api'))
  let resultado
  try {
    resultado = JSON.parse(fs.readFileSync(saida, 'utf8'))
  } catch {
    return ferramentaFalhou('G3', 'api/src', nome, r.stderr || r.stdout)
  }
  for (const arq of resultado.testResults ?? []) {
    if (arq.status === 'passed') continue
    const falhos = (arq.assertionResults ?? []).filter((a) => a.status === 'failed').map((a) => a.title)
    add('G3', rel(arq.name), falhos.length ? `teste falhou: ${falhos.join('; ')}` : `arquivo de teste falhou: ${(arq.message ?? '').split('\n')[0]}`)
  }
  if (r.status !== 0 && !violacoes.some((v) => v.id === 'G3')) ferramentaFalhou('G3', 'api/src', nome, r.stderr || r.stdout)
}

// ---------- G9: imports circulares ----------
function g9(projeto) {
  const nome = `G9-depcruise-${projeto}`
  const r = rodar(nome, mod('.', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs'), [
    '--config', '.dependency-cruiser.cjs',
    '--ts-config', `${projeto}/tsconfig.json`,
    '--output-type', 'json',
    `${projeto}/src`,
  ])
  let resultado
  try {
    resultado = JSON.parse(r.stdout)
  } catch {
    return ferramentaFalhou('G9', `${projeto}/src`, nome, r.stderr || r.stdout)
  }
  for (const v of resultado.summary?.violations ?? []) {
    if (!String(v.rule?.name).startsWith('G9')) continue
    const ciclo = (v.cycle ?? []).map((c) => (typeof c === 'string' ? c : c.name))
    const caminho = [v.from, ...ciclo].join(' -> ')
    for (const arq of new Set([v.from, ...ciclo])) add('G9', posix(arq), `import circular: ${caminho}`)
  }
}

// ---------- G10: código morto (knip) ----------
const TIPOS_KNIP = {
  files: 'arquivo sem uso',
  dependencies: 'dependência sem uso',
  devDependencies: 'devDependency sem uso',
  optionalPeerDependencies: 'peerDependency opcional sem uso',
  unlisted: 'dependência usada mas não declarada',
  binaries: 'binário usado mas não declarado',
  unresolved: 'import não resolvido',
  exports: 'export sem uso',
  nsExports: 'export sem uso (namespace)',
  types: 'tipo exportado sem uso',
  nsTypes: 'tipo exportado sem uso (namespace)',
  enumMembers: 'membro de enum sem uso',
  duplicates: 'export duplicado',
  catalog: 'entrada de catálogo sem uso',
}
const DEPS = new Set(['dependencies', 'devDependencies', 'optionalPeerDependencies'])

function g10(projeto) {
  const nome = `G10-knip-${projeto}`
  const r = rodar(nome, mod('.', 'knip', 'bin', 'knip.js'), ['--directory', projeto, '--reporter', 'json', '--no-progress', '--no-config-hints'])
  let resultado
  try {
    resultado = JSON.parse(r.stdout)
  } catch {
    return ferramentaFalhou('G10', projeto, nome, r.stderr || r.stdout)
  }
  const arquivoDe = (f) => posix(path.join(projeto, f))
  for (const f of resultado.files ?? []) add('G10', arquivoDe(f), TIPOS_KNIP.files)
  for (const issue of resultado.issues ?? []) {
    const arq = arquivoDe(issue.file)
    for (const [tipo, rotulo] of Object.entries(TIPOS_KNIP)) {
      const itens = issue[tipo]
      if (tipo === 'files') {
        if (itens === true || (Array.isArray(itens) && itens.length)) add('G10', arq, rotulo)
        continue
      }
      const lista = Array.isArray(itens) ? itens : itens && typeof itens === 'object' ? Object.values(itens) : []
      for (const item of lista) {
        const nomeItem = item.name ?? item.symbol ?? (Array.isArray(item) ? item.map((x) => x.name).join(', ') : String(item))
        add('G10', arq, DEPS.has(tipo) ? `${nomeItem} — ${rotulo}` : `${rotulo}: ${nomeItem}`)
      }
    }
  }
  if (r.status !== 0 && !violacoes.some((v) => v.id === 'G10' && dentroDe(v.arquivo, projeto))) {
    ferramentaFalhou('G10', projeto, nome, r.stderr || r.stdout)
  }
}
const dentroDe = (arq, pasta) => arq === pasta || arq.startsWith(pasta + '/')

// ---------- G14: scripts e hooks executáveis no Git ----------
// Commitado do Windows (core.filemode=false), um script novo entra como 100644 e
// `./scripts/up.sh` vira "Permission denied" no Linux/macOS do avaliador.
function g14() {
  const r = spawnSync('git', ['ls-files', '-s', '--', 'scripts', '.githooks'], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) return // fora de um repositório git: nada a conferir
  for (const linha of r.stdout.split('\n')) {
    const m = linha.match(/^(\d{6}) \S+ \d\t(.+)$/)
    if (!m) continue
    const [, modo, arquivo] = m
    const deveSerExecutavel = arquivo.startsWith('.githooks/') || arquivo.endsWith('.sh')
    if (deveSerExecutavel && modo !== '100755') {
      add('G14', arquivo, `sem bit de execução no Git (modo ${modo}); rode: git update-index --chmod=+x ${arquivo}`)
    }
  }
  // Arquivos novos, ainda fora do índice: confere a permissão no disco.
  const novos = spawnSync('git', ['ls-files', '-o', '--exclude-standard', '--', 'scripts', '.githooks'], { cwd: ROOT, encoding: 'utf8' })
  for (const arquivo of novos.stdout.split('\n').filter(Boolean)) {
    const deveSerExecutavel = arquivo.startsWith('.githooks/') || arquivo.endsWith('.sh')
    if (deveSerExecutavel && (fs.statSync(path.join(ROOT, arquivo)).mode & 0o100) === 0) {
      add('G14', arquivo, `arquivo novo sem permissão de execução; rode: chmod +x ${arquivo}`)
    }
  }
}

// ---------- execução ----------
console.log(`Gates do Balcão${SOMENTE ? ` (só ${[...SOMENTE].join(', ')})` : ''} — raiz ${ROOT}`)
if (quer('G1')) etapa('G1 tipos (tsc) em api/ e web/', () => { g1('api'); g1('web') })
if (quer('G2')) etapa('G2 lint (eslint) em api/ e web/', g2)
if (quer('G3')) etapa('G3 testes unitários da API (vitest)', g3)
const idsScan = ['G4', 'G5', 'G6', 'G7', 'G8', 'G11', 'G12', 'G13'].filter((id) => quer(id))
if (idsScan.length) {
  etapa(`${idsScan.join(' ')} camadas, env e regras próprias (AST)`, () => {
    for (const v of scan(ROOT, new Set(idsScan))) add(v.id, v.arquivo, v.detalhe)
  })
}
if (quer('G9')) etapa('G9 imports circulares (dependency-cruiser)', () => { g9('api'); g9('web') })
if (quer('G10')) etapa('G10 código morto (knip) em api/ e web/', () => { g10('api'); g10('web') })
if (quer('G14')) etapa('G14 scripts e hooks executáveis no Git', g14)

const ordem = (id) => Number(id.slice(1))
const vistas = new Set()
const unicas = violacoes
  .filter((v) => {
    const k = `${v.id} ${v.arquivo} ${v.detalhe}`
    if (vistas.has(k)) return false
    vistas.add(k)
    return true
  })
  .sort((a, b) => ordem(a.id) - ordem(b.id) || a.arquivo.localeCompare(b.arquivo))

console.log('')
if (unicas.length === 0) {
  console.log('Gates: OK — nenhuma violação.')
  process.exit(0)
}
console.log(`Violações (${unicas.length}):`)
for (const v of unicas) console.log(`${v.id} ${v.arquivo} — ${v.detalhe}`)
console.log('')
console.log(`Gates: FALHOU. Logs das ferramentas em .harness/gates/.${falhasDeFerramenta.length ? ` Ferramentas que não rodaram: ${falhasDeFerramenta.join(', ')}.` : ''}`)
process.exit(1)
