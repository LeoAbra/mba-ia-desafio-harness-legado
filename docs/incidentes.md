# Registro de incidentes

Erros reais dos agentes usados neste trabalho (Claude Code, rodando no Windows com um laboratório Linux em Docker para simular a máquina do avaliador). Cada entrada traz o que aconteceu, a mudança no harness que impede a repetição e o commit dessa mudança. Confira com `git show --stat <hash>`.

Para registrar um incidente novo: o que aconteceu (com a mensagem de erro, se houver), por que o harness deixou passar, o que mudou no harness (gate, hook, script ou documento) e o hash do commit.

---

## 1. Arquivos com CRLF no Linux: todo o repositório "modificado"

- **O que aconteceu**: o agente copiou o working tree do Windows (`core.autocrlf=true`) para o laboratório Linux. No Linux, `git status` mostrou todos os arquivos versionados como modificados, só por fim de linha. Os scripts bash que o agente ia criar sairiam com `\r` e quebrariam no avaliador (`/usr/bin/env: 'bash\r': No such file or directory`).
- **Por que passou**: nada no repositório fixava o fim de linha; dependia da configuração do Git de quem fez o checkout.
- **Mudança no harness**: `.gitattributes` com `* text=auto eol=lf` (e `*.sh` e `.githooks/*` explícitos). Qualquer checkout, em qualquer sistema, sai com LF.
- **Commit**: `36fe7c4`

## 2. Scripts commitados sem bit de execução: "Permission denied" num clone novo

- **O que aconteceu**: para separar os commits, o agente rodou `git reset` e depois `git add -A` no Windows (`core.filemode=false`). Os modos `+x` que ele tinha marcado no índice se perderam e `scripts/up.sh`, `down.sh`, `gates.sh` e `.githooks/pre-commit` foram commitados como `100644`. No clone limpo do laboratório Linux, `./scripts/up.sh` respondeu `Permission denied`: o primeiro passo do avaliador teria falhado. O hook também não rodaria, porque o Git ignora hook sem permissão de execução.
- **Por que passou**: nenhum gate olhava o modo dos arquivos, e no Windows o problema não aparece.
- **Mudança no harness**: gate próprio **G14**, que confere o modo no índice do Git (`git ls-files -s`) de todo `scripts/*.sh` e `.githooks/*` e, num segundo commit, também a permissão dos arquivos novos ainda fora do índice. O gate diz o comando que corrige (`git update-index --chmod=+x <arquivo>`). Os modos foram corrigidos no mesmo commit.
- **Commits**: `4cc5bff` (G14 e modos corrigidos) e `2ebbe20` (G14 para arquivos novos e o exemplo `harness/violacoes/G14-script-sem-execucao`)

## 3. `npm` reescrevendo o lockfile e podando as ferramentas dos gates

- **O que aconteceu**: em duas situações, o agente instalou dependências com `npm install`/`npm uninstall` em vez de `npm ci`:
  - ao sincronizar o laboratório, um `package.json` da raiz sem as ferramentas sobrescreveu o que as tinha, e um `npm i` removeu eslint, knip e dependency-cruiser. Os gates passaram a responder "a ferramenta não rodou";
  - ao remover o `lodash` com o npm 11, o `api/package-lock.json` ganhou `"peer": true` em dezenas de pacotes que não tinham nada a ver com a mudança.
- **Por que passou**: o README e o `CLAUDE.md` antigos mandavam "sempre rodar `npm install`", que reescreve o lockfile conforme a versão do npm de quem roda.
- **Mudança no harness**: a subida (`scripts/harness/up.mjs`) instala sempre com `npm ci`, que respeita o lockfile como está e falha se ele não bater com o `package.json`. O `AGENTS.md` traz a regra: dependências são instaladas pela subida com `npm ci`; ao trocar um pacote, `npm install <pacote>` na pasta dele e conferir o diff do `package-lock.json`. Ferramenta de gate ausente aparece na lista de violações e nunca como aprovação.
- **Commits**: `37c22ee` (subida com `npm ci`) e `ffa7e69` (regra no `AGENTS.md`)

## 4. `@ts-expect-error` com descrição escondia erro de tipo

- **O que aconteceu**: o agente configurou o G2 com o `recommended` do typescript-eslint e testou se os comentários de supressão eram barrados. `// @ts-ignore` era barrado, mas `// @ts-expect-error: ok` passava no lint e **também apagava o erro do G1** na linha de baixo: um agente apressado conseguiria "corrigir" um erro de tipo sem que nenhum gate acusasse.
- **Por que passou**: a regra `@typescript-eslint/ban-ts-comment` do `recommended` aceita `@ts-expect-error` com descrição.
- **Mudança no harness**: `ban-ts-comment` com `ts-expect-error`, `ts-ignore` e `ts-nocheck` proibidos sem exceção. `noInlineConfig` já fazia o ESLint ignorar `eslint-disable` e acusar o comentário. Os quatro comentários de supressão agora viram uma linha G2.
- **Commit**: `17082e5`

## 5. Gate quebrando com stack trace em vez de listar a falha

- **O que aconteceu**: o agente rodou `./scripts/gates.sh` numa pasta sem `node_modules` (o checkout do Windows). O scanner AST importava o `typescript` no topo do arquivo, e o comando inteiro morreu com `Error: Cannot find module 'typescript'` e um stack trace. Não saiu lista nem linha com ID. Um erro interno com mensagem de várias linhas também quebrava a regra de "uma linha por violação".
- **Por que passou**: só o caminho feliz (dependências instaladas) tinha sido testado.
- **Mudança no harness**: o scanner carrega o TypeScript só quando roda. Erro interno de qualquer etapa vira uma única linha na lista (`G4 . — erro interno do gate: ... (rode ./scripts/up.sh para instalar as ferramentas)`), e o comando segue para as outras verificações e sai com código 1.
- **Commit**: `4cc5bff`
