import { TicketStatsRepository } from '../repositories/ticket-repository'

export class StatsService {
  constructor(private tickets: TicketStatsRepository) {}

  async summary() {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      this.tickets.countBy('status'),
      this.tickets.countBy('category'),
      this.tickets.countBy('priority'),
    ])
    return {
      byStatus: fill({ open: 0, in_progress: 0, resolved: 0 }, statusRows),
      byCategory: fill({ billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }, categoryRows),
      byPriority: fill({ low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }, priorityRows),
    }
  }
}

// Chave nula (chamado ainda não triado) conta como "untriaged", como antes.
function fill(zeros: Record<string, number>, rows: Awaited<ReturnType<TicketStatsRepository['countBy']>>) {
  const result: Record<string, number> = { ...zeros }
  for (const row of rows) result[row.key || 'untriaged'] = row.count
  return result
}
