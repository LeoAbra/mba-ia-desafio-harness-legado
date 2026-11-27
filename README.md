# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma (Postgres) e o worker de triagem, que roda num processo separado.
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API (o contrato HTTP).
- `kit-gates/`: kit que testa os gates plantando violações.
- `scripts/`, `harness/`, `.githooks/`: o harness (subida por cópia, gates, hook e exemplos de violação).

Agentes de código: leiam o [AGENTS.md](AGENTS.md).

## Como rodar

### Pré-requisitos

- Linux ou macOS (no Windows, use o WSL)
- Node.js 22 ou superior (LTS)
- Docker com `docker compose` v2
- Git

Nada mais: as dependências são instaladas pela subida e o Postgres roda em container.

### Subir

```bash
./scripts/up.sh
```

A partir de um clone limpo, esse comando:

1. ativa o hook de pre-commit (`git config core.hooksPath .githooks`);
2. instala as dependências da raiz (ferramentas dos gates), de `api/` e de `web/` com `npm ci`, que respeita os `package-lock.json` como estão;
3. escolhe portas livres para a API (a partir de 4000), o front (a partir de 5173) e o Postgres (a partir de 5432), preferindo as que a cópia já usava;
4. gera `api/.env` (a partir do `api/.env.example`) e `web/.env.local` com os endereços desta cópia;
5. sobe um Postgres só desta cópia (`docker compose -p balcao-<cópia>`), aplica as migrations e roda a seed;
6. põe a API, o worker e o front no ar em segundo plano e espera eles responderem.

No fim ele informa o que esta cópia usa:

```
Balcão no ar — cópia copia-a-84c074
  API      http://localhost:4000   (saúde: http://localhost:4000/api/health)
  Front    http://localhost:5173
  Banco    balcao_copia_a_84c074 em postgresql://balcao:balcao@localhost:5432/balcao_copia_a_84c074  (container do projeto compose balcao-copia-a-84c074)
  Anexos   /caminho/da/copia-a/.harness/uploads
  Worker   pid 5846, IA em modo fake
  Logs     .harness/logs/{api,worker,web}.log   pids em .harness/pids/
  Contas   admin@balcao.dev / Admin@123 · agente@balcao.dev / Agente@123 · cliente@balcao.dev / Cliente@123
  Derrubar ./scripts/down.sh
```

Rodar a subida de novo, sem derrubar antes, funciona. O que está no ar continua no ar, as migrations e a seed rodam de novo sem duplicar nada, e o resumo sai igual.

Cada clone ou worktree é uma cópia independente. Por exemplo:

```bash
git worktree add ../copia-b
cd ../copia-b && ./scripts/up.sh   # outras portas, outro banco, outra pasta de anexos, outro worker
```

### Derrubar

```bash
./scripts/down.sh            # para API, worker, front e o Postgres desta cópia; os dados ficam no volume
./scripts/down.sh --limpar   # também apaga o banco, os anexos e os logs desta cópia
```

Só os processos e o container que a subida desta cópia iniciou são derrubados. As outras cópias continuam no ar.

### Gates

```bash
./scripts/gates.sh                 # todas as regras (G1 a G14)
./scripts/gates.sh --only G1,G2    # só algumas
```

O comando roda todas as verificações, sem parar na primeira falha, e termina com uma linha por violação: o ID da regra, o arquivo e o motivo. Sai com código 1 se qualquer regra falhar.

```
Violações (2):
G6 api/src/services/apoio/req-tipo.ts — importa 'express' (linha 1)
G10 api/src/services/apoio/req-tipo.ts — arquivo sem uso
```

Para dependência sem uso, a linha traz o nome dela: `G10 api/package.json left-pad — dependência sem uso`. A saída bruta de cada ferramenta fica em `.harness/gates/`.

O hook de pre-commit (`.githooks/pre-commit`) roda `./scripts/gates.sh --only G1,G2` (tipos e lint) e bloqueia o commit se falhar. Ele fica ativo depois da primeira subida.

### Testes

- Unitários (sem banco): `cd api && npm test`.
- Caixa-preta, com a cópia no ar: `cd blackbox && npm ci && API_URL=<API da cópia> npm test`.
- Integração: usam o banco `balcao_test` no Postgres da cópia. A subida já grava `DATABASE_URL_TEST` em `api/.env`. Na primeira vez, crie e migre o banco a partir da raiz, trocando `<cópia>` pelo id que a subida mostra:

```bash
docker compose -p balcao-<cópia> exec db psql -U balcao -d postgres -c "CREATE DATABASE balcao_test"
cd api && DATABASE_URL=$(grep '^DATABASE_URL_TEST=' .env | cut -d= -f2-) npx prisma migrate deploy && npm run test:integration
```

### Problemas comuns

- **A subida falhou**: a mensagem diz o passo. Os logs dos processos ficam em `.harness/logs/`. Corrija a causa e rode `./scripts/up.sh` de novo.
- **"Docker não está respondendo"**: inicie o Docker.
- **Porta ocupada**: não precisa matar nada. A subida pega a próxima porta livre e o resumo mostra qual.
- **Chamado parado em "Em triagem"**: veja `.harness/logs/worker.log`. `./scripts/up.sh` sobe de novo o que tiver caído.
- **Commit bloqueado pelo hook**: a lista acima da mensagem mostra o arquivo e a regra. Corrija e commite de novo.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A IA roda em modo fake por padrão (`AI_MODE=fake`): classifica por palavras-chave e não precisa de chave. O modo `openai` continua compilando (`AI_MODE=openai` e `OPENAI_API_KEY` no `api/.env`), mas nada no harness depende dele.

## Gates

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` com o `tsconfig.json` e o TypeScript de cada projeto |
| G2 | Lint sem erro nem warning em `api/` e `web/`: variável/import/parâmetro sem uso, `any` explícito e comentários de supressão | ESLint 10 + typescript-eslint (`eslint.config.mjs`), `--max-warnings 0`, `noInlineConfig` e `ban-ts-comment` sem exceção |
| G3 | Testes unitários da API (`api/src/**/*.test.ts`) passam | Vitest com relatório JSON (o arquivo que falha, inclusive quando nem carrega) |
| G4 | Nada em `api/src/http/` importa `@prisma/client` nem `api/src/repositories/` | scanner AST próprio (`scripts/gates/scan.mjs`, compilador do TypeScript) |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | scanner AST: `.env`, `['env']`, `const { env } = process`, `import { env } from 'node:process'`, `globalThis.process.env` |
| G6 | Nada em `api/src/services/` importa `express`, `multer` ou `api/src/http/`, inclusive só de tipo | scanner AST |
| G7 | O pacote `openai` só é importado em `api/src/integrations/` | scanner AST (inclui subcaminhos como `openai/resources`) |
| G8 | Nada em `web/` importa arquivos de `api/`, inclusive só de tipo | scanner AST |
| G9 | Nenhum import circular em `api/src/` nem em `web/src/` | dependency-cruiser (`.dependency-cruiser.cjs`) com `tsPreCompilationDeps: true` |
| G10 | Nenhum arquivo, export (inclusive de tipo) ou dependência sem uso em `api/` e `web/` | knip (`api/knip.json`, `web/knip.json`) |
| G11 | Endereço fixo (`localhost`, `127.0.0.1`, `/tmp/`, portas 4000/5173/5432) só em `api/src/config/` e `web/src/config/` | scanner AST |
| G12 | A seed (`api/prisma/`) não usa `.create()`/`.createMany()` de nível de topo: só `upsert` | scanner AST |
| G13 | `new PrismaClient` só em `api/src/repositories/prisma.ts` | scanner AST |
| G14 | `scripts/*.sh` e `.githooks/*` com bit de execução (no índice do Git e nos arquivos novos) | `git ls-files -s` |

O scanner AST lê cada arquivo com o compilador do TypeScript e enxerga todas as formas de importar: `import`, `import type`, `export ... from`, `import x = require()`, `require()`, `import()` dinâmico, `import('x').Tipo` em posição de tipo e `/// <reference path>`. Import só de tipo conta igual ao de valor (G6, G8). Ferramenta que não roda vira violação na lista, nunca aprovação silenciosa.

### Regras próprias

| ID | Motivação |
|---|---|
| G11 | O Balcão achava que era a única cópia: CORS fixo em `http://localhost:5173`, front chamando `http://localhost:4000` em três lugares e anexos em `/tmp/balcao/uploads`. Na segunda worktree, o front de uma falava com a API da outra e os anexos se misturavam. Endereço só pode vir da configuração. |
| G12 | A seed usava `create` e quebrava na segunda subida (`Unique constraint failed on the fields: (email)`); o `CLAUDE.md` antigo mandava "nunca rodar a seed duas vezes". Como a subida roda a seed sempre, ela precisa ser idempotente. |
| G13 | O worker criava o próprio `PrismaClient` lendo `process.env.DATABASE_URL` por conta própria, longe da configuração validada. Um cliente só, num lugar só, garante que API e worker falam com o mesmo banco da cópia. |
| G14 | Um commit feito do Windows gravou os scripts sem bit de execução e `./scripts/up.sh` dava "Permission denied" no Linux (incidente 2). Script que não executa é subida que não sobe. |

Cada regra própria tem um exemplo de violação versionado em `harness/violacoes/`, no formato do `kit-gates/`, fora de `api/src` e `web/src`. Para aplicar os exemplos (um de cada vez, conferindo ID e arquivo e desfazendo no fim), com `git status` limpo e depois da subida:

```bash
./scripts/regras-proprias.sh        # G11 a G14
./scripts/regras-proprias.sh G12    # só um
```

Para aplicar um exemplo à mão: copie o arquivo `.modelo` para o caminho indicado dentro de `arquivos/`, sem o sufixo (ex.: `harness/violacoes/G12-seed-com-create/arquivos/api/prisma/seed-demo.ts.modelo` vira `api/prisma/seed-demo.ts`), rode `./scripts/gates.sh` e apague o arquivo.

Para testar as invariantes G1 a G10 com o kit do repositório base:

```bash
bash kit-gates/verificar.sh . "./scripts/gates.sh"
```

## Decisões

### Como as cópias foram isoladas

- **Identidade da cópia**: nome da pasta + 6 caracteres do hash do caminho absoluto (ex.: `copia-a-84c074`). Clone ou worktree em outra pasta é outra cópia. Não depende de branch, então duas pastas na mesma branch também não colidem.
- **Banco**: um container Postgres por cópia (projeto compose `balcao-<cópia>`, volume próprio) com banco `balcao_<cópia>`. O `docker-compose.yml` lê `PG_PORT` e `PG_DB`; sem elas, fica como antes (5432 e `balcao`).
- **Portas**: a subida testa se cada porta está livre (bind e conexão, em IPv4 e IPv6) e pega a primeira livre a partir de 4000, 5173 e 5432. Prefere a porta que a cópia já usava; o que está no ar mantém a porta.
- **Endereços nos dois lados**: o CORS da API vem de `CORS_ORIGIN` (era fixo em `localhost:5173`), a porta do Vite vem de `WEB_PORT` e o front lê a URL da API de `VITE_API_URL` num único arquivo (`web/src/config/env.ts`; antes eram três lugares com `localhost:4000`). A subida grava tudo isso em `api/.env` e `web/.env.local`.
- **Anexos**: `UPLOAD_DIR` aponta para `.harness/uploads` dentro da própria cópia (antes, `/tmp/balcao/uploads` para todas).
- **Processos**: API, worker e front sobem desacoplados, cada um líder do próprio grupo de processos, com pid em `.harness/pids/`. A derrubada mata só esses grupos (confere que o pid ainda é o processo esperado) e o container do próprio projeto compose. Nada de `kill -9` por porta.
- **Seed idempotente**: usuários com `upsert` por e-mail (garantindo senha e papel da seed); chamados de exemplo com `upsert` por id fixo.

### Como as violações que já existiam foram corrigidas

Os gates foram escritos primeiro. Na primeira rodada acusaram cerca de 100 violações; o código foi corrigido guiado pela saída deles, com a caixa-preta (51 testes) passando ao fim:

- **G4**: as rotas viraram fábricas (`ticketRoutes(services)`) que recebem serviços prontos. `main.ts` é o composition root da API e `jobs/triage-worker.ts` o do worker. Health e estatísticas ganharam serviços (`HealthService`, `StatsService`) e o repositório ganhou `countBy`. O `/me` passou para `AuthService.me`.
- **G6**: os serviços lançam `AppError` (`domain/errors.ts`) em vez do `HttpError` da camada http. O `AttachmentService` recebe o usuário e o arquivo (`UploadedFile`) em vez do `Request` do Express. O usuário autenticado fica num `WeakMap` do middleware (`currentUser(req)`), sem `any`.
- **G5**: toda variável de ambiente é lida e validada em `api/src/config/env.ts` (com os mesmos padrões de antes) e `web/src/config/env.ts`.
- **G7**: a rota de sugestão chamava a OpenAI direto, com um segundo texto de prompt. Agora usa `SuggestionService`, que recebe `suggestReply` de `integrations/ai-client.ts` (fica o prompt único de lá; o texto fake é o mesmo).
- **G8**: o front importava tipos de `api/src/domain/ticket`. Agora tem os próprios em `web/src/api/tickets.ts`.
- **G9**: `ticket-service` ↔ `notification-service` era um ciclo. `formatTicketRef` foi para o `notification-service`, o único que o usa.
- **G10**: removidos `utils/legacy-sla.ts`, `calculateSlaDeadline`, `formatCurrency`, exports que só eram usados no próprio arquivo e as dependências `lodash` (API) e `axios` (front, que o `CLAUDE.md` antigo mandava usar e ninguém usava).
- **G2**: os `any` viraram tipos (`ReplyWithAuthor`, `TicketDetails`, `Prisma.TicketWhereInput`) e os `catch (err: any)` viraram `unknown`. Isso inclui os testes, que estão em `api/src` e também passam pelo lint.
- **G12/G13**: seed com `upsert` e worker usando o `PrismaClient` único de `repositories/prisma.ts`.

Nenhuma rota, corpo, status ou código de erro mudou. A suíte caixa-preta do repositório base passa (51/51) contra duas cópias rodando ao mesmo tempo.

### O que mudou na documentação para agentes

- O `CLAUDE.md` antigo mentia. Mandava rodar `npm run migrate` (não existe), criar rotas em `api/src/controllers/` (não existe) e colocar testes em `api/tests/` (os unitários ficam em `api/src/**/*.test.ts`). Também mandava usar `any`, usar axios, nunca rodar a seed duas vezes, `kill -9` em porta ocupada, `docker compose down -v` quando a seed falhasse e nunca mudar as portas 4000/5173/5432 (o que impede duas cópias). Ele foi substituído por um ponteiro para o `AGENTS.md`.
- O `AGENTS.md` (menos de 60 linhas) é um índice. Traz como subir, derrubar e rodar os gates, as contas, as regras de camada com o ID do gate que as protege e onde está o detalhe. Toda regra que ele cita é verificada por um gate, então não depende de o agente lembrar.
- Este README passou a ser para humanos. O detalhe que muda (ferramenta de cada gate, decisões, incidentes) fica aqui e em `docs/`, e o `AGENTS.md` só aponta.
- Depois de trocar o arquivo de instruções, abra uma sessão nova do agente: a sessão aberta e os subagentes dela continuam com a versão antiga.

## Registro de incidentes

[docs/incidentes.md](docs/incidentes.md): erros reais de agentes durante este trabalho, cada um com a mudança no harness que impede a repetição e o commit dela.
