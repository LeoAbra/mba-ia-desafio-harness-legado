import express from 'express'
import cors from 'cors'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { ticketRoutes } from './routes/tickets'
import { attachmentRoutes } from './routes/attachments'
import { statsRoutes } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import type { AuthService } from '../services/auth-service'
import type { TicketService } from '../services/ticket-service'
import type { AttachmentService } from '../services/attachment-service'
import type { StatsService } from '../services/stats-service'
import type { HealthService } from '../services/health-service'
import type { SuggestionService } from '../services/suggestion-service'

type Services = {
  health: HealthService
  auth: AuthService
  tickets: TicketService
  attachments: AttachmentService
  suggestions: SuggestionService
  stats: StatsService
}

// A camada http só recebe serviços prontos: quem monta repositórios e serviços é o main.ts.
export function createApp(services: Services, options: { corsOrigin: string }) {
  const app = express()

  app.use(cors({ origin: options.corsOrigin }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services.health))
  app.use('/api/auth', authRoutes(services.auth))
  app.use('/api/tickets', ticketRoutes(services))
  app.use('/api/attachments', attachmentRoutes(services.attachments))
  app.use('/api/stats', statsRoutes(services.stats))

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
