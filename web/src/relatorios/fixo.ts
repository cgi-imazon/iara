// O relatório num modelo fixo (`modelos/`), lido do que está gravado.
//
// A Bancada guarda tudo em `relatorio_campo` (sem migração nova): a prosa da
// IA na chave do próprio slot, como a `redigir` grava; o que a pessoa escreve
// em `slot:<id>`, a lista do escritório em `lista:<id>` e a figura em
// `figura:<id>`. Este arquivo converte essas linhas na `Entrada` do resolver
// e diz o que ainda trava a exportação.
//
// Regra do Flávio (14/10): todo texto gerado por IA fica marcado na tela e só
// sai no .docx depois que a pessoa o confere.
//
// ⚠ Função pura, sem DOM nem banco: tem teste.

import type { Campo } from './tipos.ts'
import type { DadosDoApp, Entrada, FotoEntrada, Modelo, Resolvido } from './modelos/index.ts'
import type { ProsaEntrada } from './modelos/resolver.ts'

export const chaveSlot = (id: string) => `slot:${id}`
export const chaveLista = (id: string) => `lista:${id}`
export const chaveFigura = (id: string) => `figura:${id}`

/** Os slots que são imagem do escritório (o mapa, a análise de satélite):
 *  os que algum bloco `figura` cita, em qualquer profundidade do corpo. */
export function slotsDeFigura(m: Modelo): Set<string> {
  const s = new Set<string>()
  const andar = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(andar); return }
    if (!x || typeof x !== 'object') return
    const o = x as Record<string, unknown>
    if (o.tipo === 'figura' && typeof o.slot === 'string') s.add(o.slot)
    for (const v of Object.values(o)) if (v && typeof v === 'object') andar(v)
  }
  andar(m.corpo)
  return s
}

/** A prosa que a IA redigiu para o slot, com a edição da pessoa por cima.
 *  Texto escrito à mão SEM redação da IA não é prosa da IA: é manual. */
export function prosaDoCampo(c: Campo | undefined): ProsaEntrada | null {
  const k = c?.candidatos.filter((x) => x.procedencia === 'redigiu').at(-1)
  if (!c || !k) return null
  const editado = c.valor_manual != null
  return { texto: editado ? c.valor_manual! : k.valor, marcado: editado ? null : k.marcado ?? null, fatos: k.fatos, aprovado: c.aprovado }
}

/** A `Entrada` do resolver a partir das linhas gravadas do relatório. */
export function entradaDosCampos(m: Modelo, campos: Campo[], app: DadosDoApp,
  fotos: FotoEntrada[], figuras: Record<string, FotoEntrada> = {}): Entrada {
  const por = new Map(campos.map((c) => [c.chave, c]))
  const prosa: Record<string, ProsaEntrada> = {}
  const manual: Record<string, string> = {}
  const listas: Record<string, Record<string, string>[]> = {}
  const fotosPorSlot: Record<string, FotoEntrada[]> = {}
  for (const [id, s] of Object.entries(m.slots)) {
    const escrito = por.get(chaveSlot(id))?.valor_manual
    if (s.tipo === 'prosa') {
      const p = prosaDoCampo(por.get(id))
      if (p) prosa[id] = p
      else if (por.get(id)?.valor_manual != null) manual[id] = por.get(id)!.valor_manual!
      continue
    }
    if (s.tipo === 'fotos') { if (fotos.length) fotosPorSlot[id] = fotos; continue }
    if (s.lista) {
      try {
        const v = por.get(chaveLista(id))?.valor_manual
        const l = v ? JSON.parse(v) as Record<string, string>[] : []
        if (Array.isArray(l) && l.length) listas[id] = l.map((it) => Object.fromEntries(Object.entries(it).filter(([, x]) => typeof x === 'string' && x.trim() !== '')))
      } catch { /* JSON estragado: a lista fica em lacuna, e a pessoa refaz */ }
      continue
    }
    if (escrito != null) manual[id] = escrito
  }
  for (const c of campos) if (c.chave.startsWith(chaveSlot('t-')) && c.valor_manual != null) manual[c.chave.slice(chaveSlot('').length)] = c.valor_manual
  return { app, prosa, manual, listas, fotos: fotosPorSlot, figuras }
}

/** A prosa da IA que ainda não foi conferida: trava a exportação. Prosa de
 *  slot que não se aplica (condição) ou em branco não conta. */
export function iaParaConferir(m: Modelo, r: Record<string, Resolvido>): string[] {
  return Object.keys(m.slots).filter((id) => {
    const v = r[id]
    return v?.origem === 'ia' && !v.vazio && !!v.texto.trim() && !v.conferido
  })
}

/** As seções que a IA redige neste modelo, na ordem do papel. */
export const slotsDeProsa = (m: Modelo) => Object.entries(m.slots).filter(([, s]) => s.tipo === 'prosa' && !!s.guia).map(([id]) => id)
