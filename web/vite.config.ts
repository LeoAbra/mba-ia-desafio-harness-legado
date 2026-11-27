import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Porta e host vêm do ambiente para que cada cópia (worktree) tenha o seu front.
// scripts/up.sh passa WEB_PORT; sem ele, fica a porta de sempre (5173).
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT) || 5173,
    strictPort: true,
    host: process.env.WEB_HOST || undefined,
  },
})
