// De onde veio cada frase do texto redigido.
//
// A redação (prompt redacao-v2) cita, ao fim de cada frase, os números dos
// fatos que a sustentam: "... às 09h26. [[1,4]]". O texto que vai para o papel
// e para o arquivo é o limpo (`valor`); o marcado e a lista de fatos ficam no
// candidato para a tela mostrar a origem de cada frase (Flávio, 07/10: "é
// importante, sempre, mostrar de ONDE estão vindo os dados para o usuário
// validar").
//
// ⚠ Função pura, sem DOM: tem teste.

export interface FatoCitado {
  n: number
  chave: string
  valor: string
  procedencia: 'mediu' | 'leu' | 'relatado' | string
  de: string
  registro?: string | null
  ocorrencia?: string | null
}

export interface Trecho { texto: string; fatos: number[] }

const MARCA = /\s*\[\[\s*([\d\s,]+?)\s*\]\]/g

/** O texto marcado em parágrafos, cada um em trechos (a frase e os fatos dela). */
export function trechos(marcado: string): Trecho[][] {
  return marcado.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const saida: Trecho[] = []
    let cursor = 0
    for (const m of p.matchAll(MARCA)) {
      const texto = p.slice(cursor, m.index)
      const fatos = [...new Set(m[1].split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0))]
      saida.push({ texto, fatos })
      cursor = m.index! + m[0].length
    }
    const resto = p.slice(cursor)
    if (resto.trim()) saida.push({ texto: resto, fatos: [] })
    return saida
  })
}

/** O texto sem as marcas, igual ao que vai para o arquivo. */
export const semMarcas = (marcado: string) =>
  trechos(marcado).map((p) => p.map((t) => t.texto).join('').replace(/\s{2,}/g, ' ').trim()).join('\n\n')

/** O fato como etiqueta curta: o que ele é e o valor. */
export function rotuloDoFato(f: { chave: string; valor: string }, curto = true): string {
  const k = f.chave.replace(/^ocorrencia_\d+_de_[\d/]+\./, '')
  const v = curto && f.valor.length > 52 ? f.valor.slice(0, 50) + '…' : f.valor
  const hora = /_das_(\d{2}h\d{2})/.exec(k)?.[1]
  if (k.startsWith('nota')) return `nota${hora ? ` ${hora}` : ''}: ${v}`
  if (k.startsWith('transcricao') || k.startsWith('audio')) return `áudio${hora ? ` ${hora}` : ''}: ${v}`
  if (k.startsWith('foto')) return `foto${hora ? ` ${hora}` : ''}: ${v}`
  if (k === 'ordem_de_fiscalizacao') return `Ordem ${v}`
  if (k === 'car_do_imovel') return `CAR …${v.slice(-6)}`
  if (k.startsWith('area_')) return `${v} ha`
  if (k === 'hora_do_primeiro_registro_no_local') return `chegada ${v}`
  if (k.startsWith('documento_lavrado')) return v
  return v
}

/** De qual ocorrência o fato é, quando o relatório cobre mais de uma. */
export const ocorrenciaDoFato = (f: { chave: string }) => /^ocorrencia_\d+_de_([\d/]+)\./.exec(f.chave)?.[1] ?? null

export const PROCEDENCIA: Record<string, string> = {
  mediu: 'medido pelo aparelho', leu: 'lido do papel pela IA', relatado: 'relatado em campo (nota ou áudio)',
}
