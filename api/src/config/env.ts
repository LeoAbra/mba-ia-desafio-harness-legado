import { z } from 'zod'

// Único lugar da API que lê process.env (gate G5) e que guarda endereços e portas padrão (gate G11).
// Variável vazia no .env conta como ausente, igual ao `process.env.X || padrão` de antes.
const vazioComoAusente = (valor: unknown) => (valor === '' ? undefined : valor)
const texto = (padrao: string) => z.preprocess(vazioComoAusente, z.string().default(padrao))
const inteiro = (padrao: number) => z.preprocess(vazioComoAusente, z.coerce.number().int().positive().default(padrao))

const schema = z.object({
  // Sem DATABASE_URL a API e o worker não conectam; os testes unitários não precisam dela.
  DATABASE_URL: texto(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: inteiro(4000),
  JWT_SECRET: texto('dev-secret'),
  AI_MODE: texto('fake'),
  OPENAI_API_KEY: texto(''),
  UPLOAD_DIR: texto('/tmp/balcao/uploads'),
  TRIAGE_INTERVAL_MS: inteiro(2000),
  CORS_ORIGIN: texto('http://localhost:5173'),
})

export const env = schema.parse(process.env)
