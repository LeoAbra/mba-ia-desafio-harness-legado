// Único lugar do front que lê import.meta.env (gate G5) e guarda endereço padrão (gate G11).
// A subida (scripts/up.sh) escreve VITE_API_URL em web/.env.local com a API da própria cópia.
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
