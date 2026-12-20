// O papel resolvido, em itens prontos para desenhar.
//
// `expandir` junta a descrição do modelo (`tipos.ts`) com o que entra em cada
// slot (`resolver.ts`) e devolve uma lista plana de itens: parágrafo com seus
// trechos já com texto e formato finais, tabela, foto, figura, forma. A tela
// e o .docx desenham ESTA lista, item a item, e por isso dizem o mesmo texto
// na mesma ordem: nenhum dos dois decide conteúdo.
//
// ⚠ Função pura, sem DOM: tem teste (`modelos.test.ts` compara o texto daqui
// com o texto do .docx gerado).

import { condicaoVale, type Resolvido, type FotoEntrada, type Origem } from './resolver.ts'
import type {
  Bloco, BlocoDeCelula, BlocoDeMargem, Bordas, Celula, Estilo, FormatoParagrafo, FormatoTexto, Forma, Legenda,
  Modelo, Tabela, Traco, Trecho, Alinhamento, Tab,
} from './tipos.ts'

export interface Run extends FormatoTexto {
  texto: string
  /** O slot de onde o texto veio (nulo em texto fixo do papel). */
  slot?: string
  lacuna?: boolean
  /** De onde veio o valor do slot (visão de origem da tela; o .docx ignora).
   *  Só é preciso em `lista.campo`, cujo valor não está em `r[slot]`. */
  origem?: Origem
  de?: string
  link?: string
  tab?: boolean
  br?: boolean
  /** Campo de página: o número desta página, o total, ou a página de uma seção (índice). */
  campo?: 'pagina' | 'paginas' | 'pagina_de'
  alvo?: string
  /** Texto fixo do papel: o id do trecho (`idDoTexto`), para editar na tela. */
  fixo?: string
  /** O texto fixo foi reescrito na revisão. */
  editado?: boolean
}

/** Formato de parágrafo com tudo resolvido (nenhum opcional numérico). */
export interface FormatoP {
  alinhar: Alinhamento
  esquerda: number; direita: number; primeira: number; deslocamento: number
  antes: number; depois: number
  entrelinha: number; entrelinhaExata?: number
  tabs: Tab[]
  manterComProximo: boolean
  fundo?: string
  bordas?: Bordas
}

/** A caixa de bordas (bloco `caixa`) a que o item pertence. */
export interface Grupo { id: number; bordas: Bordas; afastamento: number
  /** Em cima e embaixo, quando difere das laterais (padrão: `afastamento`). */
  afastamentoV?: number }

export interface ItemP {
  k: 'p'
  fmt: FormatoP
  /** Formato da marca de parágrafo: é ele que dá a altura da linha vazia. */
  base: FormatoTexto & { fonte: string; tam: number }
  runs: Run[]
  /** O slot de prosa de onde o parágrafo veio. */
  slot?: string
  /** Título de seção: entra no índice e recebe marcador no .docx. */
  secao?: { id: string; numero?: string; titulo: string; nivel: number; indice: boolean }
  /** Largura da caixa do número da seção (até a tabulação), em pt. */
  numeroAte?: number
  quebraAntes?: boolean
  /** Parágrafo vazio (só a marca). */
  vazio?: boolean
  grupo?: Grupo
}
export interface ItemImagem {
  k: 'imagem'
  src: string; largura: number; altura: number; alt: string
  alinhar: Alinhamento
  flutuante?: { x: number; y: number; atras?: boolean; opacidade?: number }
  quebraAntes?: boolean
  grupo?: Grupo
}
export interface ItemForma extends Omit<Forma, 'tipo' | 'paragrafos'> {
  k: 'forma'
  paragrafos: ItemP[]
}
export interface CelulaX {
  span: number; largura: number
  mesclarV?: 'inicio' | 'continua'
  fundo?: string; bordas?: Bordas; valign: 'topo' | 'centro' | 'base'
  hachura?: Celula['hachura']
  itens: (ItemP | ItemImagem)[]
}
export interface ItemTabela {
  k: 'tabela'
  colunas: number[]
  largura: number
  /** Onde a borda esquerda da tabela fica, a partir da margem esquerda. */
  x: number
  alinhar: 'esquerda' | 'centro' | 'direita'
  recuo: number
  bordas?: Bordas
  margemCelula: { esquerda: number; direita: number; topo: number; base: number }
  linhas: { altura?: number; exata?: boolean; celulas: CelulaX[] }[]
  quebraAntes?: boolean
  /** Tabela que o modelo não declarou: as assinaturas em colunas. */
  derivada?: 'assinaturas'
  /** Não se parte entre páginas. */
  inteira?: boolean
}
/** Uma linha da grade de fotos (uma foto por linha quando a grade tem uma coluna). */
export interface FotoX {
  foto: FotoEntrada
  largura: number; altura: number
  /** Só com ajuste 'cobrir': quanto cortar de cada lado, em fração da imagem. */
  recorte?: { esquerda: number; topo: number; direita: number; base: number }
  legenda?: ItemP
}
export interface ItemFotos {
  k: 'fotos'
  slot: string
  colunas: number
  caixa: { largura: number; altura: number }
  espacoH: number
  espacoV: number
  alinhar: 'esquerda' | 'centro'
  /** Primeira linha da grade? (sem espaço antes) */
  primeira: boolean
  fotos: FotoX[]
  grade?: Bordas
  alturaLinha?: number
  /** Com `grade`: onde a borda esquerda da grade fica, a partir da margem
   *  esquerda. Centrada e mais larga que a área útil (Altamira), é negativo:
   *  a grade avança igual sobre as duas margens, como no Word. */
  x?: number
  bordaFoto?: Traco
  quebraAntes?: boolean
  grupo?: Grupo
}
/** Lugar de imagem que ainda não chegou: caixa tracejada do tamanho certo. */
export interface ItemCaixa {
  k: 'caixa'
  slot: string
  largura: number; altura: number
  texto: string
  alinhar: Alinhamento
  antes: number
  quebraAntes?: boolean
  grupo?: Grupo
}
export interface ItemFigura {
  k: 'figura'
  slot: string
  foto: FotoEntrada
  largura: number; altura: number
  alinhar: Alinhamento
  antes: number
  quebraAntes?: boolean
  grupo?: Grupo
}
export interface ItemQuebra { k: 'quebra' }

export type Item = ItemP | ItemImagem | ItemTabela | ItemFotos | ItemCaixa | ItemFigura | ItemForma | ItemQuebra

// ------------------------------------------------------------- formatos --

const PADRAO_P: FormatoP = {
  alinhar: 'esquerda', esquerda: 0, direita: 0, primeira: 0, deslocamento: 0, antes: 0, depois: 0,
  entrelinha: 1, tabs: [], manterComProximo: false,
}

function aplicar(alvo: FormatoP, f: FormatoParagrafo | undefined): FormatoP {
  if (!f) return alvo
  const r = { ...alvo }
  if (f.alinhar) r.alinhar = f.alinhar
  if (f.recuo) {
    if (f.recuo.esquerda != null) r.esquerda = f.recuo.esquerda
    if (f.recuo.direita != null) r.direita = f.recuo.direita
    if (f.recuo.primeira != null) { r.primeira = f.recuo.primeira; r.deslocamento = 0 }
    if (f.recuo.deslocamento != null) { r.deslocamento = f.recuo.deslocamento; r.primeira = 0 }
  }
  if (f.antes != null) r.antes = f.antes
  if (f.depois != null) r.depois = f.depois
  if (f.entrelinha != null) { r.entrelinha = f.entrelinha; r.entrelinhaExata = undefined }
  if (f.entrelinhaExata != null) r.entrelinhaExata = f.entrelinhaExata
  if (f.tabs) r.tabs = f.tabs
  if (f.manterComProximo != null) r.manterComProximo = f.manterComProximo
  if (f.fundo != null) r.fundo = f.fundo
  if (f.bordas != null) r.bordas = f.bordas
  return r
}

/** Padrão do modelo, depois o estilo da tabela (se em célula), depois o
 *  estilo nomeado do bloco, depois o que o bloco declara. */
function formatoDe(m: Modelo, b: Estilo & { estilo?: string }, estiloTabela?: string): { fmt: FormatoP; base: ItemP['base'] } {
  if (b.estilo && !m.estilos[b.estilo]) throw new Error(`estilo desconhecido no modelo ${m.id}: ${b.estilo}`)
  const camadas: (Estilo | undefined)[] = [m.estilos.padrao, estiloTabela ? m.estilos[estiloTabela] : undefined, b.estilo ? m.estilos[b.estilo] : undefined, b]
  let fmt = { ...PADRAO_P }
  let texto: FormatoTexto = {}
  for (const c of camadas) {
    if (!c) continue
    fmt = aplicar(fmt, c)
    if (c.texto) texto = { ...texto, ...semIndefinidos(c.texto) }
  }
  return { fmt, base: { ...texto, fonte: texto.fonte ?? m.estilos.padrao.texto.fonte, tam: texto.tam ?? m.estilos.padrao.texto.tam } }
}

const semIndefinidos = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/** Só as chaves de formato de texto (o trecho traz também `t`, `slot`...). */
function limparFmt(x: FormatoTexto): FormatoTexto {
  const { fonte, tam, b, i, u, cor, fundo, caixaAlta } = x
  return { fonte, tam, b, i, u, cor, fundo, caixaAlta }
}

// -------------------------------------------------------------- expandir --

export interface Contexto {
  m: Modelo
  r: Record<string, Resolvido>
  estiloTabela?: string
  larguraUtil: number
  /** Dentro de `repetir`: o item da lista que os trechos `lista.campo` citam. */
  item?: { slot: string; valores: Record<string, Resolvido> }
  grupo?: Grupo
  proximoGrupo: { n: number }
  /** Quantas vezes cada texto fixo já apareceu nesta passada (o id do trecho). */
  vistos: Map<string, number>
}

/** Id estável de um trecho de texto fixo: o hash do texto do modelo mais a
 *  ordem em que ele aparece. Não muda quando o caso muda, e o cabeçalho
 *  repetido em toda página edita junto. Todo texto do papel é editável
 *  (Flávio, 15/10); a edição mora em `manual[id]` e vira `r[id]`. */
export function idDoTexto(c: Pick<Contexto, 'vistos'>, t: string): string {
  let h = 5381
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0
  const k = h.toString(36)
  const n = c.vistos.get(k) ?? 0
  c.vistos.set(k, n + 1)
  return `t-${k}-${n}`
}

/** O valor de um slot, inclusive `lista.campo` dentro de `repetir`. */
function valorDe(c: Contexto, id: string): Resolvido {
  const ponto = id.indexOf('.')
  if (ponto > 0) {
    const lista = id.slice(0, ponto), campo = id.slice(ponto + 1)
    if (c.item?.slot !== lista) throw new Error(`"${id}" fora de repetir('${lista}') no modelo ${c.m.id}`)
    const v = c.item.valores[campo]
    if (!v) throw new Error(`campo desconhecido na lista ${lista} do modelo ${c.m.id}: ${campo}`)
    return v
  }
  const v = c.r[id]
  if (!v) throw new Error(`slot desconhecido no modelo ${c.m.id}: ${id}`)
  return v
}

/** Valor de romano maiúsculo ("XX" = 20), ou NaN. */
function romano(x: string): number {
  if (!/^[IVXLCDM]+$/.test(x)) return NaN
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  let n = 0
  for (let i = 0; i < x.length; i++) n += v[x[i]] < (v[x[i + 1]] ?? 0) ? -v[x[i]] : v[x[i]]
  return n
}

/** Os itens de uma lista na ordem dos campos dados: número e romano em
 *  ordem numérica, o resto em ordem alfabética; item com lacuna fica onde
 *  estava, depois dos ordenáveis. */
export function ordenarItens(itens: Record<string, Resolvido>[], campos: string[] | undefined): Record<string, Resolvido>[] {
  if (!campos?.length) return itens
  const chave = (x: Record<string, Resolvido>, k: string) => {
    const v = x[k]
    if (!v || v.vazio) return Infinity
    const t = v.texto.trim()
    return /^\d+(\.\d+)?$/.test(t.replace(/\./g, '')) ? Number(t.replace(/\./g, '')) : Number.isFinite(romano(t.toUpperCase())) ? romano(t.toUpperCase()) : t
  }
  return itens.map((x, i) => ({ x, i })).sort((a, b) => {
    for (const k of campos) {
      const va = chave(a.x, k), vb = chave(b.x, k)
      if (va === vb) continue
      if (typeof va === 'number' && typeof vb === 'number') return va - vb
      return String(va).localeCompare(String(vb), 'pt-BR')
    }
    return a.i - b.i
  }).map((y) => y.x)
}

function runsDe(c: Contexto, ts: Trecho[], base: FormatoTexto): Run[] {
  const saida: Run[] = []
  for (const t of ts) {
    if ('tab' in t) { saida.push({ ...base, texto: '', tab: true }); continue }
    if ('quebraLinha' in t) { saida.push({ ...base, texto: '', br: true }); continue }
    if ('se' in t) {
      if (condicaoVale(t.se, c.r)) saida.push(...runsDe(c, t.trechos, base))
      continue
    }
    if ('lista' in t) {
      // A lista repetida dentro da linha, com o separador entre os itens.
      const itens = ordenarItens(valorDe(c, t.lista).itens ?? [{}], t.ordenar)
      itens.forEach((valores, i) => {
        if (i > 0) saida.push({ ...base, texto: i === itens.length - 1 ? (t.ultimo ?? t.separador) : t.separador })
        saida.push(...runsDe({ ...c, item: { slot: t.lista, valores } }, t.trechos, base))
      })
      continue
    }
    const f = { ...base, ...semIndefinidos(limparFmt(t as FormatoTexto)) }
    if ('t' in t) {
      if (!t.t.trim()) { saida.push({ ...f, texto: t.t, link: t.link }); continue }
      const id = idDoTexto(c, t.t)
      const ed = c.r[id]
      saida.push({ ...f, texto: ed ? ed.texto : t.t, link: t.link, fixo: id, editado: !!ed })
      continue
    }
    if ('campo' in t) { saida.push({ ...f, texto: '', campo: t.campo }); continue }
    const v = valorDe(c, t.slot)
    if (v.pedacos && !v.vazio) {
      // Negrito parcial dentro do valor: o pedaço diz se liga ou desliga o
      // negrito; o que ele não diz fica com o formato do lugar.
      for (const x of v.pedacos) {
        if (x.quebra) saida.push({ ...f, texto: '', br: true, slot: t.slot })
        if (x.texto) saida.push({ ...f, ...(x.b != null ? { b: x.b } : {}), ...(x.i != null ? { i: x.i } : {}), texto: x.texto, slot: t.slot, lacuna: !!x.lacuna, origem: v.origem, de: v.de })
      }
      continue
    }
    if (v.tipo === 'prosa' && !v.vazio) { saida.push(...marcasDaProsa(v.texto, f, t.slot)); continue }
    saida.push({ ...f, texto: v.texto, slot: t.slot, lacuna: v.vazio, origem: v.origem, de: v.de })
  }
  return saida
}

/** O texto redigido com as marcas de destaque do papel: **negrito** e
 *  *itálico* (a área e o imóvel em negrito no item 7 de Paragominas, a
 *  citação de despacho em itálico). Sem marca, um trecho só. O que a
 *  redação deixa entre colchetes simples ("[encaminhamento]") é o dado que o
 *  aplicativo não tem: sai como lacuna, destacada como as do quadro. */
export function marcasDaProsa(texto: string, f: FormatoTexto, slot: string): Run[] {
  const runs: Run[] = []
  const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|(\[[^[\]\n]+\])/g
  let de = 0
  for (let m = re.exec(texto); m; m = re.exec(texto)) {
    if (m.index > de) runs.push({ ...f, texto: texto.slice(de, m.index), slot })
    runs.push(m[1] != null ? { ...f, b: true, texto: m[1], slot } : m[2] != null ? { ...f, i: true, texto: m[2], slot } : { ...f, texto: m[3], slot, lacuna: true })
    de = m.index + m[0].length
  }
  if (de < texto.length || !runs.length) runs.push({ ...f, texto: texto.slice(de), slot })
  return runs
}

function paragrafo(c: Contexto, b: Extract<Bloco, { tipo: 'paragrafo' | 'titulo' | 'data_local' }>): ItemP {
  const { fmt, base } = formatoDe(c.m, b, c.estiloTabela)
  const runs = runsDe(c, b.trechos, base)
  return { k: 'p', fmt, base, runs, vazio: runs.every((x) => !x.texto && !x.tab && !x.campo), grupo: c.grupo }
}

function vazio(c: Contexto, b: Extract<Bloco, { tipo: 'vazio' }>): ItemP {
  const { fmt, base } = formatoDe(c.m, b, c.estiloTabela)
  return { k: 'p', fmt, base, runs: [], vazio: true, grupo: c.grupo }
}

function secao(c: Contexto, b: Extract<Bloco, { tipo: 'secao' }>): ItemP {
  const { fmt, base } = formatoDe(c.m, b, c.estiloTabela)
  const runs: Run[] = []
  // A caixa do número vai do começo da primeira linha até onde o título
  // começa: com deslocamento (lista do Word), até o recuo esquerdo; com
  // tabulação, até `ate`.
  const inicio = fmt.deslocamento ? -fmt.deslocamento : fmt.primeira
  const ate = b.ate ?? (fmt.deslocamento ? 0 : undefined)
  if (b.numero) {
    runs.push({ ...base, texto: b.numero })
    if (ate != null) runs.push({ ...base, texto: '', tab: true })
    else runs.push({ ...base, texto: ' ' })
  }
  runs.push({ ...base, texto: b.titulo })
  if (b.trechosDepois) runs.push(...runsDe(c, b.trechosDepois, base))
  const tabs = ate != null && !fmt.deslocamento ? [...fmt.tabs, { pos: fmt.esquerda + ate, tipo: 'esquerda' as const }] : fmt.tabs
  return {
    k: 'p', fmt: { ...fmt, tabs, manterComProximo: b.manterComProximo ?? true },
    base, runs, numeroAte: b.numero && ate != null ? ate - inicio : undefined, grupo: c.grupo,
    secao: { id: b.id, numero: b.numero, titulo: b.titulo, nivel: b.nivel, indice: !b.foraDoIndice },
  }
}

function prosa(c: Contexto, b: Extract<Bloco, { tipo: 'prosa' }>): ItemP[] {
  const { fmt, base } = formatoDe(c.m, b, c.estiloTabela)
  const v = valorDe(c, b.slot)
  const ps = v.paragrafos ?? [v.texto]
  return ps.map((p) => ({ k: 'p' as const, fmt, base, slot: b.slot,
    runs: v.vazio ? [{ ...base, texto: p, slot: b.slot, lacuna: true }] : marcasDaProsa(p, base, b.slot), grupo: c.grupo }))
}

function imagem(c: Contexto, b: Extract<Bloco, { tipo: 'imagem' }>): ItemImagem {
  return { k: 'imagem', src: b.src, largura: b.largura, altura: b.altura, alt: b.alt, alinhar: b.alinhar ?? 'esquerda', flutuante: b.flutuante, grupo: b.flutuante ? undefined : c.grupo }
}

function forma(c: Contexto, b: Forma): ItemForma {
  const { tipo: _t, paragrafos, ...resto } = b
  void _t
  return { k: 'forma', ...resto, paragrafos: (paragrafos ?? []).map((p) => paragrafo({ ...c, grupo: undefined }, p)) }
}

function legenda(c: Contexto, l: Legenda, n: number, texto: string, slot: string, lacunaTexto: boolean): ItemP {
  const { fmt, base } = formatoDe(c.m, { ...(l.formato ?? {}), estilo: l.estilo }, c.estiloTabela)
  const num = `${l.prefixo} ${String(n).padStart(l.digitos, '0')}${l.separador.trimEnd()}`
  const sep = l.separador.length - l.separador.trimEnd().length
  const runs: Run[] = [{ ...base, ...semIndefinidos(l.numero ?? {}), texto: num }]
  // A descrição da foto que já termina em ponto não ganha outro.
  const fim = lacunaTexto || /[.!?]$/.test(texto) ? '' : (l.final ?? '')
  runs.push({ ...base, texto: ' '.repeat(sep) + texto + fim, slot, lacuna: lacunaTexto })
  return { k: 'p', fmt, base, runs, grupo: c.grupo }
}

/** Largura da grade de fotos com bordas: cada coluna é a caixa da foto mais
 *  a margem de 5,4 pt de cada lado da célula (a do Word), e os vãos. */
export const MARGEM_DA_GRADE = 5.4
export const larguraDaGrade = (b: { colunas: number; largura: number; espacoH?: number }) =>
  b.colunas * (b.largura + 2 * MARGEM_DA_GRADE) + (b.espacoH ?? 0) * (b.colunas - 1)

/** A maior medida que cabe na caixa sem deformar a foto. */
export function caber(px: { largura: number; altura: number }, caixa: { largura: number; altura: number }) {
  const r = Math.min(caixa.largura / (px.largura || 1), caixa.altura / (px.altura || 1))
  return { largura: Math.round(px.largura * r * 100) / 100, altura: Math.round(px.altura * r * 100) / 100 }
}

/** Enche a caixa e corta o que sobra, sem deformar: quanto cortar de cada lado. */
export function cobrir(px: { largura: number; altura: number }, caixa: { largura: number; altura: number }) {
  const rf = (px.largura || 1) / (px.altura || 1), rc = caixa.largura / caixa.altura
  const corte = rf > rc ? { lado: (1 - rc / rf) / 2, cima: 0 } : { lado: 0, cima: (1 - rf / rc) / 2 }
  return { largura: caixa.largura, altura: caixa.altura, recorte: { esquerda: corte.lado, direita: corte.lado, topo: corte.cima, base: corte.cima } }
}

function tabela(c: Contexto, t: Tabela): ItemTabela {
  const largura = t.colunas.reduce((a, b) => a + b, 0)
  const alinhar = t.alinhar ?? 'esquerda'
  const recuo = t.recuo ?? 0
  const x = alinhar === 'centro' ? (c.larguraUtil - largura) / 2 : alinhar === 'direita' ? c.larguraUtil - largura : recuo
  const sub: Contexto = { ...c, estiloTabela: t.estilo ?? c.estiloTabela, grupo: undefined }
  const linhas: ItemTabela['linhas'] = []
  for (const l of t.linhas) {
    // Linha que repete: uma vez por item do slot de lista.
    const itens: (Contexto['item'])[] = l.repetir
      ? (valorDe(c, l.repetir).itens ?? [{}]).map((valores) => ({ slot: l.repetir!, valores }))
      : [c.item]
    for (const item of itens) {
      let col = 0
      linhas.push({
        altura: l.altura, exata: l.exata,
        celulas: l.celulas.map((ce) => {
          const span = ce.span ?? 1
          const larg = t.colunas.slice(col, col + span).reduce((a, b) => a + b, 0)
          col += span
          const subc = { ...sub, larguraUtil: larg, item }
          const xs = ce.blocos.flatMap((b) => celulaItem(subc, b))
          return { span, largura: larg, mesclarV: ce.mesclarV, fundo: ce.fundo, bordas: ce.bordas, valign: ce.valign ?? 'topo',
            hachura: ce.hachura, itens: xs.length ? xs : [vazio(subc, { tipo: 'vazio' })] }
        }),
      })
    }
  }
  return {
    k: 'tabela', colunas: t.colunas, largura, x, alinhar, recuo, bordas: t.bordas, inteira: t.inteira,
    margemCelula: { topo: 0, base: 0, ...(t.margemCelula ?? { esquerda: 5.4, direita: 5.4 }) }, linhas,
  }
}

/** O bloco fica fora do papel quando a condição dele não vale. */
const foraDoPapel = (c: Contexto, b: Bloco | BlocoDeCelula) => 'condicao' in b && !!b.condicao && !condicaoVale(b.condicao, c.r)

function celulaItem(c: Contexto, b: BlocoDeCelula): (ItemP | ItemImagem)[] {
  if (foraDoPapel(c, b)) return []
  switch (b.tipo) {
    case 'paragrafo': case 'titulo': case 'data_local': return [paragrafo(c, b)]
    case 'vazio': return [vazio(c, b)]
    case 'secao': return [secao(c, b)]
    case 'prosa': return prosa(c, b)
    case 'imagem': return [imagem(c, b)]
  }
}

const ehPaisagem = (f: FotoEntrada) => f.largura >= f.altura

function expandirBlocosCru(c: Contexto, blocos: Bloco[], todos: Bloco[]): Item[] {
  const itens: Item[] = []
  for (const b of blocos) {
    if (foraDoPapel(c, b)) continue
    switch (b.tipo) {
      case 'paragrafo': case 'titulo': case 'data_local': itens.push(paragrafo(c, b)); break
      case 'vazio': itens.push(vazio(c, b)); break
      case 'secao': itens.push(secao(c, b)); break
      case 'prosa': itens.push(...prosa(c, b)); break
      case 'imagem': itens.push(imagem(c, b)); break
      case 'forma': itens.push(forma(c, b)); break
      case 'tabela': itens.push(tabela(c, b)); break
      case 'quebra': itens.push({ k: 'quebra' }); break
      case 'caixa': {
        const grupo: Grupo = { id: ++c.proximoGrupo.n, bordas: b.bordas, afastamento: b.afastamento, afastamentoV: b.afastamentoV }
        itens.push(...expandirBlocosCru({ ...c, grupo }, b.blocos, todos))
        break
      }
      case 'repetir': {
        const v = valorDe(c, b.slot)
        ordenarItens(v.itens ?? [{}], b.ordenar).forEach((valores, k) =>
          itens.push(...expandirBlocosCru({ ...c, item: { slot: b.slot, valores } }, k === 0 && b.primeiro ? b.primeiro : b.blocos, todos)))
        break
      }
      case 'fotos': {
        const v = valorDe(c, b.slot)
        const fs = (v.fotos ?? []).filter((f) => !b.orientacao || (b.orientacao === 'paisagem') === ehPaisagem(f))
        const espacoH = b.espacoH ?? 0
        if (v.vazio || !fs.length) {
          // Sem foto nesta grade: se outra grade do mesmo slot tem, esta some;
          // se o slot está vazio, a primeira grade mostra a lacuna.
          const primeiraDoSlot = todos.find((x) => x.tipo === 'fotos' && x.slot === b.slot) === b
          if (v.vazio && primeiraDoSlot) {
            itens.push({ k: 'caixa', slot: b.slot, largura: Math.min(c.larguraUtil, b.largura * b.colunas + espacoH * (b.colunas - 1)), altura: b.altura,
              texto: v.texto, alinhar: 'centro', antes: 0, grupo: c.grupo })
          }
          break
        }
        const n0 = b.numeroInicial ?? 1
        for (let i = 0; i < fs.length; i += b.colunas) {
          const linha = fs.slice(i, i + b.colunas).map((foto, j): FotoX => {
            const t = foto.legenda?.trim() || b.legenda?.padrao
            const medida = b.ajuste === 'cobrir' ? cobrir(foto, b) : caber(foto, b)
            return { foto, ...medida, legenda: b.legenda ? legenda(c, b.legenda, n0 + i + j, t || '[legenda da foto]', b.slot, !t) : undefined }
          })
          itens.push({ k: 'fotos', slot: b.slot, colunas: b.colunas, caixa: { largura: b.largura, altura: b.altura },
            espacoH, espacoV: b.espacoV ?? 0, alinhar: b.alinhar ?? 'centro', primeira: i === 0, fotos: linha,
            grade: b.grade, alturaLinha: b.alturaLinha, bordaFoto: b.bordaFoto, grupo: c.grupo,
            x: b.grade ? ((b.alinhar ?? 'centro') === 'centro' ? (c.larguraUtil - larguraDaGrade(b)) / 2 : 0) : undefined })
        }
        break
      }
      case 'figura': {
        const v = valorDe(c, b.slot)
        const antes = b.espacoAntes ?? 0
        const lv = b.legendaSlot ? valorDe(c, b.legendaSlot) : undefined
        const leg = b.legenda && legenda(c, b.legenda, b.numero ?? 1, b.legendaFixa ?? lv?.texto ?? '', b.legendaSlot ?? b.slot, !!lv?.vazio)
        // Legenda em cima (Paragominas): fica com a imagem na mesma página.
        if (leg && b.legendaAcima) itens.push({ ...leg, fmt: { ...leg.fmt, manterComProximo: true } })
        if (v?.figura) {
          const t = caber(v.figura, b)
          itens.push({ k: 'figura', slot: b.slot, foto: v.figura, ...t, alinhar: 'centro', antes, grupo: c.grupo })
        } else {
          itens.push({ k: 'caixa', slot: b.slot, largura: b.largura, altura: b.altura, texto: v.texto, alinhar: 'centro', antes, grupo: c.grupo })
        }
        if (leg && !b.legendaAcima) itens.push(leg)
        break
      }
      case 'assinaturas': {
        const fmtBloco = { ...(b.formato ?? {}), estilo: b.estilo }
        const porItem = b.itens.map((it) => [
          ...b.espacoAntes.map((v) => vazio(c, v)),
          paragrafo(c, { ...fmtBloco, tipo: 'paragrafo', trechos: [{ t: it.linha }] }),
          ...it.rotulos.map((ts) => paragrafo(c, { ...fmtBloco, tipo: 'paragrafo', trechos: ts })),
        ])
        if (b.colunas <= 1) {
          porItem.forEach((ps, i) => {
            itens.push(...ps)
            if (i < porItem.length - 1) itens.push(...(b.entre ?? []).map((v) => vazio(c, v)))
          })
        } else {
          const larg = c.larguraUtil / b.colunas
          const nada = { estilo: 'nenhuma' as const, espessura: 0 }
          const linhas = []
          for (let i = 0; i < porItem.length; i += b.colunas) {
            linhas.push({ celulas: Array.from({ length: b.colunas }, () => 0).map((_, j) => ({ span: 1, largura: larg, valign: 'base' as const, itens: porItem[i + j] ?? [vazio(c, { tipo: 'vazio' })] })) })
          }
          itens.push({ k: 'tabela', colunas: Array(b.colunas).fill(larg), largura: c.larguraUtil, x: 0, alinhar: 'esquerda', recuo: 0, derivada: 'assinaturas',
            bordas: { topo: nada, base: nada, esquerda: nada, direita: nada, dentroH: nada, dentroV: nada },
            margemCelula: { esquerda: 0, direita: 0, topo: 0, base: 0 }, linhas })
        }
        break
      }
      case 'indice': {
        const secoes = todos.flatMap(function achar(x: Bloco | BlocoDeCelula): Extract<Bloco, { tipo: 'secao' }>[] {
          if (x.tipo === 'secao') return [x]
          if (x.tipo === 'tabela') return x.linhas.flatMap((l) => l.celulas.flatMap((ce) => ce.blocos.flatMap(achar)))
          if (x.tipo === 'caixa') return x.blocos.flatMap(achar)
          return []
        }).filter((s) => !s.foraDoIndice && s.nivel <= b.niveis)
        for (const s of secoes) {
          const { fmt, base } = formatoDe(c.m, { ...(b.formato ?? {}), estilo: b.estilo }, c.estiloTabela)
          itens.push({ k: 'p', fmt: { ...fmt, tabs: [{ pos: b.tab, tipo: 'direita', guia: 'pontos' }] }, base,
            runs: [{ ...base, texto: [s.numero, s.titulo].filter(Boolean).join(' ') }, { ...base, texto: '', tab: true }, { ...base, texto: '', campo: 'pagina_de', alvo: s.id }] })
        }
        break
      }
    }
  }
  return itens
}

export function expandirBlocos(c: Omit<Contexto, 'proximoGrupo' | 'vistos'>, blocos: Bloco[]): Item[] {
  const itens = expandirBlocosCru({ ...c, proximoGrupo: { n: 0 }, vistos: new Map() }, blocos, blocos)
  // A quebra de página vira "começa em página nova" no item seguinte: no
  // Word, um parágrafo só com a quebra deixa uma linha vazia no topo da
  // página seguinte, e o LibreOffice não; assim os dois concordam com a tela.
  const saida: Item[] = []
  let quebrar = false
  for (const it of itens) {
    if (it.k === 'quebra') { quebrar = true; continue }
    saida.push(quebrar && it.k !== 'forma' ? { ...it, quebraAntes: true } : it)
    if (it.k !== 'forma') quebrar = false
  }
  return saida
}

export function larguraUtil(m: Modelo) {
  return m.pagina.largura - m.pagina.margens.esquerda - m.pagina.margens.direita
}

export function expandir(m: Modelo, r: Record<string, Resolvido>): Item[] {
  return expandirBlocos({ m, r, larguraUtil: larguraUtil(m) }, m.corpo)
}

export function expandirMargem(m: Modelo, r: Record<string, Resolvido>, blocos: BlocoDeMargem[]): Item[] {
  return expandirBlocos({ m, r, larguraUtil: larguraUtil(m) }, blocos)
}

/** O texto de um parágrafo, como sai no papel (tabulação vira \t). */
export const textoDoP = (x: ItemP) =>
  x.runs.map((r) => r.tab ? '\t' : r.br ? '\n' : r.campo ? '#' : r.texto).join('')

/** O texto do papel, parágrafo a parágrafo, na ordem: é a régua de
 *  concordância entre a tela e o arquivo. Tabela entra célula a célula. */
export function textoPlano(itens: Item[]): string[] {
  const linhas: string[] = []
  for (const it of itens) {
    if (it.k === 'p') linhas.push(textoDoP(it))
    else if (it.k === 'tabela') for (const l of it.linhas) for (const ce of l.celulas) for (const x of ce.itens) { if (x.k === 'p') linhas.push(textoDoP(x)) }
    else if (it.k === 'fotos') for (const f of it.fotos) { if (f.legenda) linhas.push(textoDoP(f.legenda)) }
    else if (it.k === 'caixa') linhas.push(it.texto)
    else if (it.k === 'forma') for (const p of it.paragrafos) linhas.push(textoDoP(p))
  }
  return linhas
}
