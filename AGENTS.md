# AGENTS.md — Balcão

Central de chamados: API (Express + Prisma + Postgres), worker de triagem (processo separado) e front (React + Vite).
Este arquivo é o índice. O detalhe está nos links do fim; leia só o que a tarefa pedir.

## Ambiente (cada clone ou worktree é uma cópia isolada)
- Subir tudo: `./scripts/up.sh`. Faz `npm ci`, sobe um Postgres só desta cópia, migra, roda a seed e põe API, worker e front no ar. No fim imprime API, front, banco e pasta de anexos desta cópia. Pode rodar de novo sem derrubar.
- Derrubar esta cópia: `./scripts/down.sh` (`./scripts/down.sh --limpar` apaga também banco, anexos e logs dela). Outras worktrees não são afetadas.
- Portas mudam por cópia: pegue os endereços na saída do `up.sh` ou em `.harness/estado.json`. Não fixe porta nem suba API/worker/front à mão; não mate processo por porta.
- Logs: `.harness/logs/api.log`, `worker.log`, `web.log`. API e worker recarregam sozinhos ao editar o código.
- Dependências: o `up.sh` instala com `npm ci`. Ao trocar um pacote, `npm install <pacote>` na pasta dele e confira o diff do `package-lock.json`.
- IA em modo fake (`AI_MODE=fake`), sem chave. `[falha-ia]` no título força a falha da triagem.

## Contas da seed
| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates (rode antes de dizer que terminou)
- Todos: `./scripts/gates.sh`. Lista uma violação por linha (`<ID> <arquivo> — <detalhe>`) e sai com código 1 se algo falhar.
- Só alguns: `./scripts/gates.sh --only G1,G2` (é o que o hook de pre-commit roda). Nunca use `git commit --no-verify`.
- Corrija a causa. Supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`) e excluir arquivo da verificação são proibidos.
- Testes unitários da API: `cd api && npm test` (ficam em `api/src/**/*.test.ts`, ao lado do código, sem banco).
- Contrato HTTP: `cd blackbox && npm ci && API_URL=<API desta cópia> npm test`, trocando `<API desta cópia>` pela linha "API" do `up.sh` (ex.: `http://localhost:4001`).
- Testar os próprios gates (exigem `git status` limpo): `bash kit-gates/verificar.sh . "./scripts/gates.sh"` e `./scripts/regras-proprias.sh`.

## Regras de camada (api/src)
- Fluxo: `http/` → `services/` → `repositories/` → Prisma. Só `main.ts` (API) e `jobs/triage-worker.ts` (worker) montam repositórios e serviços.
- `http/` não importa `repositories/` nem `@prisma/client` (G4). Rotas são fábricas que recebem serviços.
- `services/` não importa `express`, `multer` nem `http/`, nem com `import type` (G6). Erro de regra é `AppError` (`domain/errors.ts`).
- `process.env` só em `api/src/config/` e `import.meta.env` só em `web/src/config/` (G5). Endereço ou porta fixos, idem (G11).
- `openai` só em `api/src/integrations/` (G7). `new PrismaClient` só em `api/src/repositories/prisma.ts` (G13).
- `web/` não importa nada de `api/` (G8): os tipos do front ficam em `web/src/api/`.
- Sem import circular (G9) e sem arquivo, export ou dependência sem uso (G10).
- Seed (`api/prisma/seed.ts`) roda a cada subida: só `upsert` (G12). Script em `scripts/` e hook precisam de `chmod +x` (G14).
- A API HTTP é contrato: rotas, corpos, status e códigos de erro não mudam. Nada de feature nova.
- Não renomeie nem mova: `api/src/main.ts`, `api/src/config/`, `domain/`, `http/`, `services/`, `repositories/`, `integrations/`, `api/src/jobs/triage-worker.ts`, `web/src/main.tsx`.

## Onde está o detalhe
- `README.md`: como rodar, a ferramenta de cada gate e as decisões do harness.
- `docs/incidentes.md`: erros de agentes e a mudança no harness que impede a repetição. Registre os novos.
- `kit-gates/README.md` e `harness/violacoes/`: como as violações são plantadas e os exemplos das regras G11 a G14.
- `.harness/gates/*.log`: saída bruta de cada ferramenta na última rodada dos gates.
- `scripts/gates/run.mjs` e `scripts/gates/scan.mjs`: implementação dos gates; `scripts/harness/`: subida e derrubada.
