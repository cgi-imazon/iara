// Origens da web que podem chamar as funções de borda (CORS).
//
// Defina o segredo ORIGENS_PERMITIDAS nas funções com o endereço da sua web,
// separado por vírgula quando houver mais de um:
//   supabase secrets set ORIGENS_PERMITIDAS=https://iara.suaprefeitura.gov.br
// O primeiro da lista é o devolvido a uma origem desconhecida.
// Sem o segredo, só o servidor local de desenvolvimento (Vite) é aceito.

const PADRAO = ['http://localhost:5173']

function lerSegredo(): string[] {
  const bruto = Deno.env.get('ORIGENS_PERMITIDAS') ?? ''
  return bruto.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
}

const doSegredo = lerSegredo()
const LISTA = doSegredo.length > 0 ? doSegredo : PADRAO

export const ORIGENS: ReadonlySet<string> = new Set(LISTA)
export const ORIGEM_PRINCIPAL = LISTA[0] ?? 'null'

export function origemPermitida(req: Request): string {
  const origem = req.headers.get('Origin') ?? ''
  return ORIGENS.has(origem) ? origem : ORIGEM_PRINCIPAL
}
