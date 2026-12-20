import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // A integração Supabase-Vercel escreve as variáveis da branch de preview com
  // prefixo NEXT_PUBLIC_, que é a convenção do Next. O Vite só expõe ao bundle o
  // que começa com VITE_, então sem esta linha o Preview de um PR subiria sem
  // saber a que banco falar. Ver a leitura com precedência em src/supabase.ts.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
})
