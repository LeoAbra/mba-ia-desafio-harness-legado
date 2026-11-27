import { DatabasePing } from '../repositories/health-repository'

export class HealthService {
  constructor(private database: DatabasePing) {}

  // Lança se o banco não responder.
  async check() {
    await this.database.ping()
  }
}
