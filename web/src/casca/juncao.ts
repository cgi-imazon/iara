// Lógica pura da junção de ocorrências, separada da tela para ter teste.
import type { CampoDoCabecalho, ParSugerido } from '../dados'

export const CAMPOS_DO_CABECALHO: CampoDoCabecalho[] = ['tipo', 'car', 'area', 'nota']

export type GrupoSugerido = { ids: string[]; motivos: string[]; distanciaM: number | null }

// Pares viram grupos: A+B e B+C são o mesmo grupo A, B, C. Só entram pares em
// que as duas estão na lista (o recorte de período e fiscal manda).
export function agruparSugestoes(pares: ParSugerido[], naLista: Set<string>): GrupoSugerido[] {
  const pai = new Map<string, string>()
  const raiz = (x: string): string => {
    let r = x
    while (pai.get(r) !== r) r = pai.get(r)!
    pai.set(x, r)
    return r
  }
  const validos = pares.filter((p) => naLista.has(p.a) && naLista.has(p.b))
  for (const p of validos) {
    for (const x of [p.a, p.b]) if (!pai.has(x)) pai.set(x, x)
    const ra = raiz(p.a)
    const rb = raiz(p.b)
    if (ra !== rb) pai.set(rb, ra)
  }
  const grupos = new Map<string, GrupoSugerido>()
  for (const p of validos) {
    const r = raiz(p.a)
    const g = grupos.get(r) ?? { ids: [], motivos: [], distanciaM: null }
    for (const x of [p.a, p.b]) if (!g.ids.includes(x)) g.ids.push(x)
    for (const m of p.motivos) if (!g.motivos.includes(m)) g.motivos.push(m)
    if (p.distancia_m != null && (g.distanciaM == null || p.distancia_m > g.distanciaM)) {
      g.distanciaM = p.distancia_m
    }
    grupos.set(r, g)
  }
  return [...grupos.values()]
}

// De onde vem cada campo: da principal, se ela tem valor; senão da primeira
// que tem. É o mesmo padrão do simulador.
export const NOTA_TODAS = 'todas'

export function escolhasIniciais(
  ids: string[],
  principal: string,
  valor: (campo: CampoDoCabecalho, id: string) => string | null,
): Partial<Record<CampoDoCabecalho, string>> {
  const saida: Partial<Record<CampoDoCabecalho, string>> = {}
  for (const chave of CAMPOS_DO_CABECALHO) {
    const comValor = ids.filter((id) => valor(chave, id) != null)
    // notas diferentes ficam todas, cada uma como nota separada na ordem em
    // que foi escrita: escolher uma perdia o texto da outra (a área, ao
    // contrário, é estimativa e se escolhe)
    if (chave === 'nota' && new Set(comValor.map((id) => valor(chave, id))).size > 1) {
      saida.nota = NOTA_TODAS
      continue
    }
    const escolhido = comValor.includes(principal) ? principal : comValor[0]
    if (escolhido) saida[chave] = escolhido
  }
  return saida
}

