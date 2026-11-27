import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env'
import { AppError } from '../../domain/errors'
import { CurrentUser, Role } from '../../domain/ticket'

// Usuário autenticado de cada requisição, preenchido por requireAuth.
const usuarios = new WeakMap<Request, CurrentUser>()

export function signToken(user: { id: string; role: string }) {
  return jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: '8h' })
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
  }
  try {
    const payload = jwt.verify(header.slice(7), env.JWT_SECRET)
    if (typeof payload === 'string') throw new Error('payload inesperado')
    usuarios.set(req, { id: String(payload.sub), role: payload.role as Role })
    next()
  } catch {
    return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = usuarios.get(req)
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}

// Só chame depois de requireAuth.
export function currentUser(req: Request): CurrentUser {
  const user = usuarios.get(req)
  if (!user) throw new AppError(401, 'unauthorized', 'Token ausente')
  return user
}
