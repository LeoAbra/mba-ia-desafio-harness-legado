// Entrada do worker de triagem (processo separado da API). Composition root do worker.
import { env } from '../config/env'
import { ticketRepository } from '../repositories/ticket-repository'
import { classifyTicket } from '../integrations/ai-client'
import { TriageService } from '../services/triage-service'

const triage = new TriageService(ticketRepository, classifyTicket)
const interval = env.TRIAGE_INTERVAL_MS

async function loop() {
  try {
    await triage.runOnce()
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, interval)
}

console.log(`worker de triagem rodando a cada ${interval}ms`)
loop()
