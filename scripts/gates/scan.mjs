// Scanner de regras de arquitetura (G4, G5, G6, G7, G8) e das regras próprias (G11, G12, G13).
//
// Lê cada arquivo com o compilador do TypeScript (AST), então pega qualquer forma de escrever
// o mesmo import: `import`, `import type`, `export ... from`, `import x = require()`, `require()`,
// `import()` dinâmico, `import('x').Tipo` em posição de tipo e `/// <reference path>`.
// Imports só de tipo contam igual aos de valor (G6 e G8 exigem isso).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
// Carregado só quando o scan roda: sem node_modules, o comando de gates lista a falha em vez de quebrar.
let ts

const EXTENSOES = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const PASTAS = ['api/src', 'api/prisma', 'api/test', 'web/src']
const RAIZES_COM_CONFIG = ['api', 'web'] // arquivos soltos em api/ e web/ (ex.: vite.config.ts)

const posix = (p) => p.split(path.sep).join('/')
const dentro = (arquivo, pasta) => arquivo === pasta || arquivo.startsWith(pasta + '/')

function listar(root, pasta) {
  const abs = path.join(root, pasta)
  if (!fs.existsSync(abs)) return []
  const saida = []
  for (const nome of fs.readdirSync(abs)) {
    if (nome === 'node_modules' || nome === 'dist') continue
    const rel = posix(path.join(pasta, nome))
    const st = fs.statSync(path.join(root, rel))
    if (st.isDirectory()) saida.push(...listar(root, rel))
    else if (EXTENSOES.test(nome)) saida.push(rel)
  }
  return saida
}

function arquivosAlvo(root) {
  const lista = PASTAS.flatMap((p) => listar(root, p))
  for (const r of RAIZES_COM_CONFIG) {
    const abs = path.join(root, r)
    if (!fs.existsSync(abs)) continue
    for (const nome of fs.readdirSync(abs)) {
      if (EXTENSOES.test(nome) && fs.statSync(path.join(abs, nome)).isFile()) lista.push(`${r}/${nome}`)
    }
  }
  return [...new Set(lista)].sort()
}

function scriptKind(arquivo) {
  if (arquivo.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (arquivo.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.(js|mjs|cjs)$/.test(arquivo)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

const textoLiteral = (n) => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null

// Todos os especificadores de módulo citados no arquivo, de qualquer forma.
function especificadores(sf) {
  const lista = []
  const add = (spec, node) => spec != null && lista.push({ spec, linha: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
  for (const ref of sf.referencedFiles) lista.push({ spec: ref.fileName, linha: 1 })
  const visitar = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      add(textoLiteral(node.moduleSpecifier), node)
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(textoLiteral(node.moduleReference.expression), node)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(textoLiteral(node.argument.literal), node)
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const c = node.expression
      const ehImport = c.kind === ts.SyntaxKind.ImportKeyword
      const ehRequire =
        (ts.isIdentifier(c) && c.text === 'require') ||
        (ts.isPropertyAccessExpression(c) && ts.isIdentifier(c.expression) && c.expression.text === 'require' && c.name.text === 'resolve') ||
        (ts.isPropertyAccessExpression(c) && ts.isIdentifier(c.expression) && c.expression.text === 'module' && c.name.text === 'require')
      if (ehImport || ehRequire) add(textoLiteral(node.arguments[0]), node)
    }
    ts.forEachChild(node, visitar)
  }
  visitar(sf)
  return lista
}

const pacote = (spec, nomes) => nomes.some((n) => spec === n || spec.startsWith(n + '/'))

function resolverRelativo(root, arquivo, spec) {
  if (spec.startsWith('.')) return posix(path.relative(root, path.resolve(root, path.dirname(arquivo), spec)))
  if (path.isAbsolute(spec)) return posix(path.relative(root, spec))
  return null
}

// ---------- G5: process.env / import.meta.env ----------
function ehProcess(node, apelidos) {
  if (ts.isParenthesizedExpression(node)) return ehProcess(node.expression, apelidos)
  if (ts.isIdentifier(node)) return node.text === 'process' || apelidos.has(node.text)
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'process' && ts.isIdentifier(node.expression) && ['globalThis', 'global', 'window', 'self'].includes(node.expression.text)
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
    const s = textoLiteral(node.arguments[0])
    return s === 'process' || s === 'node:process'
  }
  return false
}

function ehImportMeta(node) {
  if (ts.isParenthesizedExpression(node)) return ehImportMeta(node.expression)
  return ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === 'meta'
}

function acessosEnv(sf, alvo) {
  const achados = []
  const apelidos = new Set()
  const linha = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
  const casa = (n) => (alvo === 'process' ? ehProcess(n, apelidos) : ehImportMeta(n))
  const nome = alvo === 'process' ? 'process.env' : 'import.meta.env'

  if (alvo === 'process') {
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st)) continue
      const s = textoLiteral(st.moduleSpecifier)
      if (s !== 'process' && s !== 'node:process') continue
      const cl = st.importClause
      if (!cl) continue
      if (cl.name) apelidos.add(cl.name.text)
      const nb = cl.namedBindings
      if (nb && ts.isNamespaceImport(nb)) apelidos.add(nb.name.text)
      if (nb && ts.isNamedImports(nb)) {
        for (const el of nb.elements) {
          if ((el.propertyName ?? el.name).text === 'env') achados.push({ linha: linha(el), detalhe: `importa env de '${s}'` })
        }
      }
    }
  }

  const visitar = (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' && casa(node.expression)) {
      achados.push({ linha: linha(node), detalhe: `usa ${nome}` })
    } else if (ts.isElementAccessExpression(node) && textoLiteral(node.argumentExpression) === 'env' && casa(node.expression)) {
      achados.push({ linha: linha(node), detalhe: `usa ${nome} (colchetes)` })
    } else if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name) && casa(node.initializer)) {
      for (const el of node.name.elements) {
        const prop = el.propertyName ?? el.name
        if ((ts.isIdentifier(prop) || ts.isStringLiteral(prop)) && prop.text === 'env') {
          achados.push({ linha: linha(node), detalhe: `desestrutura env de ${alvo === 'process' ? 'process' : 'import.meta'}` })
        }
      }
    }
    ts.forEachChild(node, visitar)
  }
  visitar(sf)
  return achados
}

// ---------- G11: endereço fixo ----------
const ENDERECO = /\blocalhost\b|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|(^|[^\w])\/tmp\//i
const PORTA_EM_TEXTO = /:(4000|5173|5432)\b/
const PORTAS = new Set(['4000', '5173', '5432'])

function enderecosFixos(sf) {
  const achados = []
  const linha = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
  const visitar = (node) => {
    let texto = null
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) texto = node.text
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) texto = node.text
    else if (ts.isJsxText(node)) texto = node.text
    if (texto != null && (ENDERECO.test(texto) || PORTA_EM_TEXTO.test(texto))) {
      achados.push({ linha: linha(node), detalhe: `endereço fixo "${texto.trim().slice(0, 60)}"` })
    }
    if (ts.isNumericLiteral(node) && PORTAS.has(node.text)) {
      achados.push({ linha: linha(node), detalhe: `porta fixa ${node.text}` })
    }
    ts.forEachChild(node, visitar)
  }
  visitar(sf)
  return achados
}

// ---------- G12: seed não idempotente ----------
const CRIACAO = new Set(['create', 'createMany', 'createManyAndReturn'])
function criacoesNaoIdempotentes(sf) {
  const achados = []
  const visitar = (node) => {
    if (ts.isCallExpression(node)) {
      const c = node.expression
      const nome = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isElementAccessExpression(c) ? textoLiteral(c.argumentExpression) : null
      if (nome && CRIACAO.has(nome)) {
        achados.push({ linha: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, detalhe: `.${nome}() na seed não é idempotente; use upsert ou busque antes de criar` })
      }
    }
    ts.forEachChild(node, visitar)
  }
  visitar(sf)
  return achados
}

// ---------- G13: PrismaClient só num lugar ----------
function novosPrismaClient(sf) {
  const achados = []
  const visitar = (node) => {
    if (ts.isNewExpression(node)) {
      const e = node.expression
      const nome = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : null
      if (nome === 'PrismaClient') {
        achados.push({ linha: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, detalhe: 'new PrismaClient fora de api/src/repositories/prisma.ts' })
      }
    }
    ts.forEachChild(node, visitar)
  }
  visitar(sf)
  return achados
}

export function scan(root, idsPedidos) {
  ts ??= require('typescript')
  const quer = (id) => !idsPedidos || idsPedidos.has(id)
  const violacoes = []
  const v = (id, arquivo, linha, detalhe) => violacoes.push({ id, arquivo, detalhe: `${detalhe} (linha ${linha})` })

  for (const arquivo of arquivosAlvo(root)) {
    const fonte = fs.readFileSync(path.join(root, arquivo), 'utf8')
    const sf = ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, true, scriptKind(arquivo))
    const specs = especificadores(sf)
    const resolvidos = specs.map((s) => ({ ...s, destino: resolverRelativo(root, arquivo, s.spec) }))

    // G4: nada em api/src/http importa @prisma/client nem api/src/repositories
    if (quer('G4') && dentro(arquivo, 'api/src/http')) {
      for (const s of resolvidos) {
        if (pacote(s.spec, ['@prisma/client', '.prisma/client'])) v('G4', arquivo, s.linha, `importa '${s.spec}'`)
        else if (s.destino && dentro(s.destino, 'api/src/repositories')) v('G4', arquivo, s.linha, `importa repositório '${s.spec}'`)
      }
    }
    // G5: process.env só em api/src/config; import.meta.env só em web/src/config
    if (quer('G5') && dentro(arquivo, 'api/src') && !dentro(arquivo, 'api/src/config')) {
      for (const a of acessosEnv(sf, 'process')) v('G5', arquivo, a.linha, a.detalhe)
    }
    if (quer('G5') && dentro(arquivo, 'web/src') && !dentro(arquivo, 'web/src/config')) {
      for (const a of acessosEnv(sf, 'meta')) v('G5', arquivo, a.linha, a.detalhe)
    }
    // G6: nada em api/src/services importa express, multer ou api/src/http (inclusive só de tipo)
    if (quer('G6') && dentro(arquivo, 'api/src/services')) {
      for (const s of resolvidos) {
        if (pacote(s.spec, ['express', 'multer', '@types/express', '@types/multer'])) v('G6', arquivo, s.linha, `importa '${s.spec}'`)
        else if (s.destino && dentro(s.destino, 'api/src/http')) v('G6', arquivo, s.linha, `importa camada http '${s.spec}'`)
      }
    }
    // G7: o pacote openai só em api/src/integrations
    if (quer('G7') && !dentro(arquivo, 'api/src/integrations')) {
      for (const s of resolvidos) if (pacote(s.spec, ['openai'])) v('G7', arquivo, s.linha, `importa '${s.spec}'`)
    }
    // G8: nada em web/ importa arquivos de api/ (inclusive só de tipo)
    if (quer('G8') && dentro(arquivo, 'web')) {
      for (const s of resolvidos) if (s.destino && dentro(s.destino, 'api')) v('G8', arquivo, s.linha, `importa '${s.spec}' da API`)
    }
    // G11: endereço fixo (host, porta, /tmp) só em */src/config
    if (quer('G11') && (dentro(arquivo, 'api/src') || dentro(arquivo, 'web/src')) && !/^(api|web)\/src\/config\//.test(arquivo)) {
      for (const a of enderecosFixos(sf)) v('G11', arquivo, a.linha, a.detalhe)
    }
    // G12: seed idempotente
    if (quer('G12') && dentro(arquivo, 'api/prisma')) {
      for (const a of criacoesNaoIdempotentes(sf)) v('G12', arquivo, a.linha, a.detalhe)
    }
    // G13: um único PrismaClient, em api/src/repositories/prisma.ts
    if (quer('G13') && dentro(arquivo, 'api/src') && arquivo !== 'api/src/repositories/prisma.ts') {
      for (const a of novosPrismaClient(sf)) v('G13', arquivo, a.linha, a.detalhe)
    }
  }
  return violacoes
}
