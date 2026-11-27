import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

// Seed idempotente: pode rodar quantas vezes for preciso no mesmo banco (a subida roda sempre).
// Usuários: upsert pelo e-mail, garantindo nome, papel e senha da seed.
// Chamados de exemplo: upsert por id fixo; se já existem, ficam como estão (com respostas e tudo).
// Gate G12: nada de .create()/.createMany() de nível de topo aqui.
const prisma = new PrismaClient()

async function seedUser(data: { name: string; email: string; password: string; role: 'admin' | 'agent' | 'customer' }) {
  const passwordHash = await bcrypt.hash(data.password, 10)
  const fields = { name: data.name, passwordHash, role: data.role }
  return prisma.user.upsert({
    where: { email: data.email },
    update: fields,
    create: { email: data.email, ...fields },
  })
}

const SEED_TICKET_IDS = {
  boleto: '5eed0000-0000-4000-8000-000000000001',
  perfil: '5eed0000-0000-4000-8000-000000000002',
  senha: '5eed0000-0000-4000-8000-000000000003',
}

async function main() {
  const admin = await seedUser({ name: 'Admin', email: 'admin@balcao.dev', password: 'Admin@123', role: 'admin' })
  const agent = await seedUser({ name: 'Ana Atendente', email: 'agente@balcao.dev', password: 'Agente@123', role: 'agent' })
  const customer = await seedUser({ name: 'Carlos Cliente', email: 'cliente@balcao.dev', password: 'Cliente@123', role: 'customer' })

  await prisma.ticket.upsert({
    where: { id: SEED_TICKET_IDS.boleto },
    update: {},
    create: {
      id: SEED_TICKET_IDS.boleto,
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
      customerId: customer.id,
    },
  })

  await prisma.ticket.upsert({
    where: { id: SEED_TICKET_IDS.perfil },
    update: {},
    create: {
      id: SEED_TICKET_IDS.perfil,
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    },
  })

  await prisma.ticket.upsert({
    where: { id: SEED_TICKET_IDS.senha },
    update: {},
    create: {
      id: SEED_TICKET_IDS.senha,
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
