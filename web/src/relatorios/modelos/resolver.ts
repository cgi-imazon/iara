// Decide, UMA vez, o que entra em cada lugar (slot) do papel.
//
// A tela (`Papel.tsx`) e o arquivo (`gerar-docx.ts`) leem o resultado daqui, e
// é isso que garante que os dois digam a mesma coisa. A ordem de precedência:
//
//   1. o que a pessoa escreveu ou escolheu no slot (`manual`), sempre;
//   2. o que o tipo do slot manda: dado do aplicativo formatado como o papel
//      escreve (campo_app), texto padrão (fixo), texto redigido (prosa), fotos;
//   3. nada: LACUNA, que aparece destacada na tela e no arquivo com o mesmo
//      texto ("[Recurso hídrico]"), para ninguém imprimir sem ver.
//
// ⚠ Função pura, sem DOM: tem teste.

import type { FatoCitado } from '../fontes.ts'
import { formatarPedacos, type Pedaco, type ValorApp } from './formatos.ts'
import type { DadosDoApp } from './dados.ts'
import type { CampoDeLista, Condicao, Modelo, Slot, TipoSlot } from './tipos.ts'

/** Uma foto pronta para o papel. `bytes` só é preciso para gerar o .docx;
 *  a tela usa `src`. Largura e altura em pixels, para a proporção. */
export interface FotoEntrada {
  id: string
  src: string
  bytes?: Uint8Array
  largura: number
  altura: number
  legenda?: string | null
  de: string
  ocorrencia?: string | null
}

export interface ProsaEntrada {
  /** O texto limpo, parágrafos separados por linha em branco. */
  texto: string
  /** O texto com as marcas de fonte por frase ("[[1,4]]"), ver fontes.ts. */
  marcado?: string | null
  fatos?: FatoCitado[]
  aprovado?: boolean
}

export interface Entrada {
  app: DadosDoApp
  prosa?: Record<string, ProsaEntrada>
  /** O que a pessoa escreveu ou escolheu no slot: escritório, fixo editado,
   *  dado do aplicativo corrigido à mão. Ganha de tudo. */
  manual?: Record<string, string>
  fotos?: Record<string, FotoEntrada[]>
  /** Figura única (mapa, análise de satélite), por slot. */
  figuras?: Record<string, FotoEntrada>
  /** Slot de lista: um registro por item, campo a campo (as infrações da multa). */
  listas?: Record<string, Record<string, string>[]>
}

export type Origem = 'aplicativo' | 'ia' | 'escritorio' | 'padrao' | 'manual' | 'lacuna'

export interface Resolvido {
  slot: string
  tipo: TipoSlot
  vazio: boolean
  /** O que se imprime no lugar: o valor, ou o texto da lacuna. */
  texto: string
  /** Prosa: um item por parágrafo. */
  paragrafos?: string[]
  /** O mesmo `texto` em pedaços com formato próprio (nome em negrito e cargo
   *  regular; "[cargo]" como lacuna), quando o formatador os dá. */
  pedacos?: Pedaco[]
  fotos?: FotoEntrada[]
  figura?: FotoEntrada
  origem: Origem
  /** De onde veio, em português, para a tela mostrar ao lado do dado. */
  de: string
  marcado?: string | null
  fatos?: FatoCitado[]
  /** Prosa da IA: a pessoa leu e conferiu (Flávio, 14/10: todo texto da IA
   *  fica marcado e precisa de validação antes de sair). */
  conferido?: boolean
  /** Slot de lista: cada item com seus campos resolvidos. Lista vazia vem
   *  com um item só, todo em lacuna, para o papel mostrar a forma. */
  itens?: Record<string, Resolvido>[]
}

export const textoDaLacuna = (s: Slot) => `[${s.rotulo}]`

/** O valor formatado: o texto, e os pedaços quando o formato tem negrito
 *  parcial ou lacuna dentro do valor. */
function formatado(nome: string | undefined, v: ValorApp): { texto: string; pedacos?: Pedaco[] } | null {
  const ps = formatarPedacos(nome, v)
  if (!ps) return null
  const texto = ps.map((x) => x.texto).join('')
  return ps.length > 1 || ps.some((x) => x.b || x.lacuna) ? { texto, pedacos: ps } : { texto }
}

/** Campo de catálogo: o texto verbatim pela chave dos outros campos do item. */
function doCatalogo(c: NonNullable<CampoDeLista['catalogo']>, item: Record<string, string>): { texto?: string; falta: string } {
  const partes = c.chave.map((k) => item[k]?.trim())
  const falta = (c.falta ?? '').replace(/\{(\w+)\}/g, (_, k: string) => item[k]?.trim() || k)
  if (partes.some((x) => !x)) return { falta }
  return { texto: c.textos[partes.join('-')], falta }
}

export function resolverSlot(id: string, s: Slot, e: Entrada): Resolvido {
  const base = { slot: id, tipo: s.tipo }
  if (s.lista) {
    const linhas = e.listas?.[id] ?? []
    const campo = (k: string, item: Record<string, string>): Resolvido => {
      const c = s.lista![k]
      const v = item[k]
      if (v == null && c.catalogo) {
        const cat = doCatalogo(c.catalogo, item)
        if (cat.texto) return { slot: `${id}.${k}`, tipo: s.tipo, vazio: false, texto: cat.texto, origem: 'padrao', de: 'catálogo do modelo, verbatim' }
        if (cat.falta && c.catalogo.chave.every((x) => item[x]?.trim())) {
          return { slot: `${id}.${k}`, tipo: s.tipo, vazio: true, texto: `[${cat.falta}]`, origem: 'lacuna', de: 'fora do catálogo do modelo: a preencher pelo escritório' }
        }
      }
      if (v == null && c.calculado) {
        const fontes = c.calculado.campos.map((x) => campo(x, item))
        const f = fontes.every((x) => !x.vazio && x.texto.trim()) ? formatado(c.calculado.formato, fontes.map((x) => x.texto)) : null
        if (f) return { slot: `${id}.${k}`, tipo: s.tipo, vazio: false, texto: f.texto, origem: 'escritorio', de: `calculado: ${c.calculado.de}` }
      }
      if (v == null) return { slot: `${id}.${k}`, tipo: s.tipo, vazio: true, texto: `[${c.rotulo}]`, origem: 'lacuna', de: 'a preencher pelo escritório' }
      const f = c.formato ? formatado(c.formato, v) : null
      return { slot: `${id}.${k}`, tipo: s.tipo, vazio: false, texto: f?.texto ?? v, pedacos: f?.pedacos, origem: 'manual', de: 'escrito na revisão' }
    }
    const itens = (linhas.length ? linhas : [{}]).map((l) => Object.fromEntries(Object.keys(s.lista!).map((k) => [k, campo(k, l as Record<string, string>)])))
    return { ...base, vazio: !linhas.length, texto: linhas.length ? '' : textoDaLacuna(s), itens, origem: linhas.length ? 'manual' : 'lacuna',
      de: linhas.length ? 'escrito na revisão' : 'a preencher pelo escritório' }
  }
  const lacuna: Resolvido = { ...base, vazio: true, texto: textoDaLacuna(s), origem: 'lacuna',
    de: s.tipo === 'escritorio' ? 'a preencher pelo escritório' : s.tipo === 'prosa' ? 'a redigir' : s.tipo === 'fotos' ? 'sem fotos' : 'o aplicativo não tem este dado' }

  const manual = e.manual?.[id]
  // Texto vazio GRAVADO é escolha: "deixar em branco". Ausência é lacuna.
  if (manual != null && manual.trim() === '') return { ...base, vazio: false, texto: '', paragrafos: s.tipo === 'prosa' ? [] : undefined, origem: 'manual', de: 'deixado em branco na revisão' }
  if (manual != null) {
    const f = s.formato && s.tipo !== 'campo_app' ? formatado(s.formato, manual) : null
    return { ...base, vazio: false, texto: f?.texto ?? manual, pedacos: f?.pedacos, paragrafos: s.tipo === 'prosa' ? paragrafosDe(manual) : undefined,
      origem: 'manual', de: 'escrito na revisão' }
  }

  const emBranco: Resolvido = { ...base, vazio: false, texto: '', origem: 'padrao', de: 'em branco, como no papel original' }
  switch (s.tipo) {
    case 'campo_app': {
      const d = s.fonte ? e.app[s.fonte] : undefined
      const v = d ? formatado(s.formato, d.valor) : null
      return v ? { ...base, vazio: false, ...v, origem: 'aplicativo', de: `aplicativo: ${d!.de}` } : s.emBranco ? emBranco : lacuna
    }
    case 'fixo':
      return s.padrao ? { ...base, vazio: false, ...(s.formato ? formatado(s.formato, s.padrao) ?? { texto: s.padrao } : { texto: s.padrao }), origem: 'padrao', de: 'texto padrão do modelo' } : s.emBranco ? emBranco : lacuna
    case 'prosa': {
      const p = e.prosa?.[id]
      const ps = p ? paragrafosDe(p.texto) : []
      return ps.length ? { ...base, vazio: false, texto: ps.join('\n\n'), paragrafos: ps, origem: 'ia',
        de: p!.aprovado ? 'redigido pela IA a partir dos fatos, aprovado na revisão' : 'redigido pela IA a partir dos fatos: falta aprovar', marcado: p!.marcado, fatos: p!.fatos, conferido: !!p!.aprovado } : { ...lacuna, paragrafos: [lacuna.texto] }
    }
    case 'fotos': {
      const fs = e.fotos?.[id] ?? []
      return fs.length ? { ...base, vazio: false, texto: '', fotos: fs, origem: 'aplicativo', de: 'fotos das ocorrências' } : lacuna
    }
    case 'escritorio': {
      const f = e.figuras?.[id]
      return f ? { ...base, vazio: false, texto: '', figura: f, origem: 'escritorio', de: f.de } : s.emBranco ? emBranco : lacuna
    }
  }
}

export function resolver(m: Modelo, e: Entrada): Record<string, Resolvido> {
  const r: Record<string, Resolvido> = Object.fromEntries(Object.entries(m.slots).map(([id, s]) => [id, resolverSlot(id, s, e)]))
  // Slot calculado de uma lista (o TOTAL da multa): só quando a pessoa não
  // escreveu nele e todo item tem o campo.
  for (const [id, s] of Object.entries(m.slots)) {
    const c = s.calculado
    if (!c || !r[id].vazio) continue
    const l = r[c.lista]
    if (!l?.itens || l.vazio) continue
    const vs = l.itens.map((it) => it[c.campo])
    if (vs.some((x) => !x || x.vazio || !x.texto.trim())) continue
    const f = formatado(c.formato, vs.map((x) => x.texto))
    if (f) r[id] = { slot: id, tipo: s.tipo, vazio: false, texto: f.texto, origem: 'escritorio', de: `calculado: ${c.de}` }
  }
  // Slot condicional: sem a condição, sai vazio e sem lacuna (não se aplica).
  for (const [id, s] of Object.entries(m.slots)) {
    if (s.condicao && !condicaoVale(s.condicao, r)) {
      r[id] = { slot: id, tipo: s.tipo, vazio: false, texto: '', paragrafos: s.tipo === 'prosa' ? [] : undefined, origem: 'padrao',
        de: `não se aplica a este caso (${s.condicao.slot}: ${s.condicao.quando === 'em_branco' ? 'preenchido' : 'em branco'})` }
    }
  }
  // Texto fixo do papel reescrito na revisão (`idDoTexto` em leiaute.ts).
  for (const [id, t] of Object.entries(e.manual ?? {})) {
    if (id.startsWith('t-') && !r[id]) r[id] = { slot: id, tipo: 'fixo', vazio: false, texto: t, origem: 'manual', de: 'texto do modelo, editado na revisão' }
  }
  return r
}

/** A condição de um bloco ou slot, sobre o valor JÁ resolvido do slot que
 *  ela cita. Lacuna conta como texto: o papel ainda mostra a forma. */
export function condicaoVale(c: Condicao, r: Record<string, Resolvido>): boolean {
  const v = r[c.slot]
  if (!v) throw new Error(`condição cita slot desconhecido: ${c.slot}`)
  const temValor = !v.vazio && (!!v.texto.trim() || !!v.fotos?.length || !!v.figura)
  if (c.quando === 'tem_valor') return temValor
  const temTexto = v.vazio || temValor
  return c.quando === 'tem_texto' ? temTexto : !temTexto
}

const paragrafosDe = (t: string) => t.split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)

/** As lacunas que sobram, na ordem do papel: é a lista do que falta. */
export const lacunas = (m: Modelo, r: Record<string, Resolvido>) =>
  Object.keys(m.slots).filter((id) => r[id]?.vazio || r[id]?.pedacos?.some((x) => x.lacuna)
    || r[id]?.itens?.some((it) => Object.values(it).some((c) => c.vazio))).map((id) => ({ id, slot: m.slots[id] }))
