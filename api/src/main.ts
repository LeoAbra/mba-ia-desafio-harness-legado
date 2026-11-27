// Composition root da API: o único lugar que liga repositórios, integrações e serviços.
import { env } from './config/env'
import { createApp } from './http/app'
import { ticketRepository } from './repositories/ticket-repository'
import { replyRepository } from './repositories/reply-repository'
import { attachmentRepository } from './repositories/attachment-repository'
import { userRepository } from './repositories/user-repository'
import { databasePing } from './repositories/health-repository'
import { suggestReply } from './integrations/ai-client'
import { AuthService } from './services/auth-service'
import { TicketService } from './services/ticket-service'
import { AttachmentService } from './services/attachment-service'
import { StatsService } from './services/stats-service'
import { HealthService } from './services/health-service'
import { SuggestionService } from './services/suggestion-service'

const tickets = new TicketService(ticketRepository, replyRepository)

const app = createApp(
  {
    health: new HealthService(databasePing),
    auth: new AuthService(userRepository),
    tickets,
    attachments: new AttachmentService(attachmentRepository, tickets, env.UPLOAD_DIR),
    suggestions: new SuggestionService(tickets, userRepository, suggestReply),
    stats: new StatsService(ticketRepository),
  },
  { corsOrigin: env.CORS_ORIGIN },
)

app.listen(env.PORT, () => {
  console.log(`API rodando na porta ${env.PORT} (CORS liberado para ${env.CORS_ORIGIN})`)
})
