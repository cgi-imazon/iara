import { createClient } from '@supabase/supabase-js'

// VITE_ vem primeiro de propósito: em Production e no desenvolvimento local é o
// que existe, e uma variável NEXT_PUBLIC_ esquecida no projeto nunca deve
// sequestrar a produção. O NEXT_PUBLIC_ é o que a integração Supabase-Vercel
// injeta no Preview de cada PR, apontando para a branch efêmera daquele PR.
// A chave anônima aparece com dois nomes conforme a idade do projeto Supabase.
const ambiente = import.meta.env
const url = ambiente.VITE_SUPABASE_URL || ambiente.NEXT_PUBLIC_SUPABASE_URL
const chave =
  ambiente.VITE_SUPABASE_ANON_KEY ||
  ambiente.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  ambiente.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

if (!url || !chave) {
  throw new Error(
    'Faltam a URL e a chave anônima do Supabase. No local, VITE_SUPABASE_URL e ' +
      'VITE_SUPABASE_ANON_KEY em web/.env.local; no Preview, quem injeta as ' +
      'NEXT_PUBLIC_* é a integração Supabase-Vercel.',
  )
}

export const supabase = createClient(url, chave)
