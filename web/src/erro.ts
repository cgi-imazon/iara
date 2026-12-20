// Texto de um erro para a tela. O supabase-js lança o PostgrestError como
// objeto simples, não como Error: `String(e)` virava "[object Object]" no
// Início de Altamira (19/10/2026), escondendo um estouro de tempo do banco.
export function mensagemDeErro(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message) return e.message
  return String(e)
}
