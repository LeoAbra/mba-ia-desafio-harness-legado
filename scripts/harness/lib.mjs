// Funções comuns de scripts/up.sh e scripts/down.sh.
// Cada cópia do repositório (clone ou worktree) é identificada pela pasta onde está:
// pasta diferente => id diferente => portas, banco, container, anexos e processos diferentes.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'))
export const STATE_DIR = path.join(ROOT, '.harness')
export const PIDS_DIR = path.join(STATE_DIR, 'pids')
export const LOGS_DIR = path.join(STATE_DIR, 'logs')
export const UPLOADS_DIR = path.join(STATE_DIR, 'uploads')
const STATE_FILE = path.join(STATE_DIR, 'estado.json')

export const PORTAS_BASE = { api: 4000, web: 5173, pg: 5432 }

export function copia() {
  const nome = path.basename(ROOT).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'balcao'
  const hash = crypto.createHash('sha1').update(ROOT).digest('hex').slice(0, 6)
  const id = `${nome}-${hash}`
  return {
    id,
    projetoCompose: `balcao-${id}`,
    banco: `balcao_${id.replace(/-/g, '_')}`,
  }
}

export const log = (msg) => console.log(`[balcao] ${msg}`)
export function falhar(msg) {
  console.error(`[balcao] ERRO: ${msg}`)
  process.exit(1)
}

export function lerEstado() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

export function salvarEstado(estado) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(estado, null, 2) + '\n')
}

// Roda um comando e para tudo se ele falhar. `quieto` guarda a saída e só mostra em caso de erro.
export function executar(cmd, args, { cwd = ROOT, env = {}, quieto = false } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: quieto ? 'pipe' : 'inherit',
  })
  if (r.error) falhar(`não consegui rodar ${cmd}: ${r.error.message}`)
  if (r.status !== 0) {
    if (quieto) process.stderr.write(`${r.stdout ?? ''}${r.stderr ?? ''}`)
    falhar(`${cmd} ${args.join(' ')} saiu com código ${r.status} (em ${path.relative(ROOT, cwd) || '.'})`)
  }
  return r.stdout ?? ''
}

export function tentar(cmd, args, { cwd = ROOT, env = {} } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' })
  return { ok: !r.error && r.status === 0, saida: `${r.stdout ?? ''}${r.stderr ?? ''}` }
}

// ---------- portas ----------
function escutaLivre(porta, host) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', (err) => resolve(err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT'))
    srv.listen({ port: porta, host, exclusive: true }, () => srv.close(() => resolve(true)))
  })
}

function alguemAtende(porta, host) {
  return new Promise((resolve) => {
    const s = net.connect({ port: porta, host })
    const fim = (r) => {
      s.destroy()
      resolve(r)
    }
    s.setTimeout(300, () => fim(false))
    s.once('connect', () => fim(true))
    s.once('error', () => fim(false))
  })
}

export async function portaLivre(porta) {
  for (const host of ['0.0.0.0', '::']) if (!(await escutaLivre(porta, host))) return false
  for (const host of ['127.0.0.1', '::1']) if (await alguemAtende(porta, host)) return false
  return true
}

export async function escolherPorta(base, preferida, reservadas) {
  if (preferida && !reservadas.has(preferida) && (await portaLivre(preferida))) return preferida
  for (let p = base; p < base + 200; p++) {
    if (!reservadas.has(p) && (await portaLivre(p))) return p
  }
  falhar(`nenhuma porta livre entre ${base} e ${base + 199}`)
}

// ---------- processos ----------
const arquivoPid = (nome) => path.join(PIDS_DIR, `${nome}.pid`)

export function pidVivo(nome, marcador) {
  let pid
  try {
    pid = Number(fs.readFileSync(arquivoPid(nome), 'utf8').trim())
  } catch {
    return null
  }
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
  } catch {
    return null
  }
  // Confere que o pid ainda é o nosso processo (o sistema reaproveita números de pid).
  const cmd = tentar('ps', ['-p', String(pid), '-o', 'command=']).saida
  return cmd.includes(marcador) ? pid : null
}

export function iniciarDesacoplado(nome, cmd, args, { cwd, env }) {
  fs.mkdirSync(PIDS_DIR, { recursive: true })
  fs.mkdirSync(LOGS_DIR, { recursive: true })
  const logPath = path.join(LOGS_DIR, `${nome}.log`)
  const fd = fs.openSync(logPath, 'a')
  fs.writeSync(fd, `\n===== ${new Date().toISOString()} ${cmd} ${args.join(' ')}\n`)
  // detached: o processo vira líder do próprio grupo; o down mata o grupo inteiro (tsx/vite e filhos).
  const filho = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', fd, fd] })
  fs.writeFileSync(arquivoPid(nome), `${filho.pid}\n`)
  filho.unref()
  fs.closeSync(fd)
  return filho.pid
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

export async function pararProcesso(nome, marcador) {
  const pid = pidVivo(nome, marcador)
  fs.rmSync(arquivoPid(nome), { force: true })
  if (!pid) return false
  const sinal = (s) => {
    try {
      process.kill(-pid, s) // grupo inteiro
    } catch {
      try {
        process.kill(pid, s)
      } catch {
        // já saiu
      }
    }
  }
  sinal('SIGTERM')
  for (let i = 0; i < 50; i++) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await esperar(100)
  }
  sinal('SIGKILL')
  return true
}

export async function esperarHttp(url, segundos, nomeLog) {
  for (let i = 0; i < segundos * 2; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) })
      if (r.ok) return
    } catch {
      // ainda subindo
    }
    await esperar(500)
  }
  const logPath = path.join(LOGS_DIR, `${nomeLog}.log`)
  const fim = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').split('\n').slice(-25).join('\n') : ''
  falhar(`${url} não respondeu em ${segundos}s. Final de .harness/logs/${nomeLog}.log:\n${fim}`)
}

// ---------- arquivos .env ----------
export function lerEnv(arquivo) {
  const mapa = new Map()
  if (!fs.existsSync(arquivo)) return mapa
  for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)
    if (m) mapa.set(m[1], m[2])
  }
  return mapa
}

export function escreverEnv(arquivo, mapa, cabecalho) {
  const linhas = [`# ${cabecalho}`, ...[...mapa].map(([k, v]) => `${k}=${v}`)]
  fs.writeFileSync(arquivo, linhas.join('\n') + '\n')
}
