import { prisma } from './prisma'

export interface DatabasePing {
  ping(): Promise<void>
}

class PrismaDatabasePing implements DatabasePing {
  async ping() {
    await prisma.$queryRaw`SELECT 1`
  }
}

export const databasePing = new PrismaDatabasePing()
