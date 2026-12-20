// Montar o .docx final a partir do modelo da secretaria.
//
// O arquivo que sai é o MESMO arquivo que a secretaria subiu: timbre,
// cabeçalho, estilos, margens e numeração continuam os dela. Mudam só as
// partes que o plano (`plano.ts`) diz que são do caso: a data e o número, o
// valor dos rótulos do cabeçalho, o corpo das seções, as figuras de campo e o
// bloco de assinaturas.
//
// ⚠ Sem DOMParser, pelo mesmo motivo de `docx.ts`: ele não existe no Node, e
// isto precisa de teste automatizado. A varredura aqui é de ELEMENTO, não de
// texto: um parágrafo pode conter outro (caixa de texto ancorada leva `w:p`
// dentro), e por isso o corte respeita aninhamento.

import { planejar, type ChaveProsa, type MapaDeSecoes, type ParInfo, type Plano } from './plano.ts'
import { figuraPadrao } from './converter.ts'

export interface Elemento { tipo: 'p' | 'tbl' | 'outro'; xml: string }

/** Acha onde termina o elemento `nome` que abre em `ini`, contando aninhados. */
function fimDoElemento(xml: string, ini: number, nome: string): number {
  const re = new RegExp(`<${nome}(?=[\\s>/])[^>]*?(/?)>|</${nome}>`, 'g')
  re.lastIndex = ini
  let prof = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('</')) { prof--; if (prof === 0) return m.index + m[0].length }
    else if (m[1] === '/') { if (prof === 0) return m.index + m[0].length }
    else prof++
  }
  return xml.length
}

/** O corpo do documento em elementos de PRIMEIRO nível, na ordem. */
export function corpoTopo(xml: string): { antes: string; elementos: Elemento[]; depois: string } {
  const abre = xml.indexOf('<w:body>')
  const fecha = xml.lastIndexOf('</w:body>')
  const ini = abre + '<w:body>'.length
  const elementos: Elemento[] = []
  let i = ini
  while (i < fecha) {
    const lt = xml.indexOf('<', i)
    if (lt < 0 || lt >= fecha) break
    const nome = /^<([\w:]+)/.exec(xml.slice(lt, lt + 40))?.[1] ?? ''
    const fim = fimDoElemento(xml, lt, nome)
    const pedaco = xml.slice(lt, fim)
    elementos.push({ tipo: nome === 'w:p' ? 'p' : nome === 'w:tbl' ? 'tbl' : 'outro', xml: pedaco })
    i = fim
  }
  return { antes: xml.slice(0, ini), elementos, depois: xml.slice(fecha) }
}

const RE_T = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
const desescapar = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
export const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const textoDoPar = (xml: string) => desescapar([...xml.matchAll(RE_T)].map((m) => m[1]).join(''))
/** Imagem de verdade: `pic:pic` (DrawingML) ou `v:imagedata` (VML antigo).
 *  Caixa de texto também é `w:drawing`, e por isso não serve para contar. */
export const imagensDoPar = (xml: string) => (xml.match(/<pic:pic[\s>]/g) ?? []).length + (xml.match(/<v:imagedata[\s/]/g) ?? []).length

/** Os parágrafos de primeiro nível no formato que o plano entende. */
export function paragrafosDoXml(xml: string): { pars: ParInfo[]; indices: number[] } {
  const { elementos } = corpoTopo(xml)
  const pars: ParInfo[] = [], indices: number[] = []
  let tabela = false
  elementos.forEach((e, i) => {
    if (e.tipo === 'tbl') { tabela = true; return }
    if (e.tipo !== 'p') return
    pars.push({ texto: textoDoPar(e.xml), imagens: imagensDoPar(e.xml), ...(tabela ? { aposTabela: true } : {}) })
    indices.push(i)
    tabela = false
  })
  return { pars, indices }
}

export const planoDoXml = (xml: string, mapa?: MapaDeSecoes | null): Plano => planejar(paragrafosDoXml(xml).pars, mapa)
export type { ChaveProsa }

// ------------------------------------------------------------- montagem --

export interface FotoNoPapel { relId: string; largura: number; altura: number; legenda: string }
export interface DecisaoLacuna { acao: 'texto' | 'branco' | 'tirar' | 'manter'; texto?: string }

export interface Conteudo {
  /** "05 de outubro de 2026". */
  data: string | null
  /** O número do relatório, sem o ano. Nulo: sai linha em branco. */
  numero: string | null
  /** Valor de cada rótulo do cabeçalho, pela chave do plano. */
  rotulos: Record<string, string | null>
  prosa: Partial<Record<ChaveProsa, string | null>>
  /** O que fazer com cada seção de escritório, pelo índice dela no plano. */
  gabinete: Record<number, DecisaoLacuna | undefined>
  /** As fotos da seção de campo, na ordem em que entram no papel. */
  fotos: FotoNoPapel[]
  /** Imagem que a pessoa subiu para uma figura de escritório, pelo índice da
   *  figura no plano. Sem entrada, a figura sai do papel. */
  figurasGabinete: Record<number, FotoNoPapel | undefined>
  equipe: { nome: string; matricula: string | null }[]
  /** Texto fixo do modelo editado direto no papel. Chave `p:<parágrafo>` (no
   *  plano) ou `t:<tabela>:<parágrafo dentro dela>`; texto vazio tira o
   *  parágrafo (na tabela, esvazia a célula). */
  edicoes?: Record<string, string>
}

const LINHA = '______________________________'
const RE_RUN = /<w:r(?=[\s>])[\s\S]*?<\/w:r>/g
const pPrDe = (p: string) => /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? ''
const rPrDe = (r: string) => /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(r)?.[0] ?? ''
const runsDe = (p: string) => p.match(RE_RUN) ?? []
// ⚠ Parágrafo clonado leva o mesmo w14:paraId do original, e o Word acusa
// conteúdo ilegível com identificador repetido. O atributo é opcional.
const semIds = (x: string) => x.replace(/\s+w14:(paraId|textId)="[^"]*"/g, '')
const run = (rPr: string, t: string) => `<w:r>${rPr}<w:t xml:space="preserve">${escapar(t)}</w:t></w:r>`

/** Um parágrafo novo com o recuo, o alinhamento e a fonte do modelo. */
function parNovo(modelo: string, texto: string): string {
  const abre = semIds(/^<w:p(?=[\s>])[^>]*>/.exec(modelo)?.[0] ?? '<w:p>')
  const primeiroComTexto = runsDe(modelo).find((r) => /<w:t[\s>]/.test(r)) ?? ''
  return `${abre}${pPrDe(modelo)}${run(rPrDe(primeiroComTexto), texto)}</w:p>`
}

/** Troca o texto do parágrafo inteiro, mantendo a formatação do 1º trecho. */
function reescrever(par: string, texto: string): string { return parNovo(par, texto) }

/** "Rótulo: valor": o rótulo e a formatação dele ficam; o valor é trocado. */
function trocarValor(par: string, valor: string): string {
  const runs = runsDe(par)
  let acum = '', corte = -1
  for (let i = 0; i < runs.length; i++) {
    acum += textoDoPar(runs[i])
    if (acum.includes(':')) { corte = i; break }
  }
  if (corte < 0) return reescrever(par, valor)
  const rotulo = runs[corte]
  const texto = textoDoPar(rotulo)
  const ate = texto.indexOf(':') + 1
  const rotuloCortado = rotulo.replace(/(<w:t(?:\s[^>]*)?>)[\s\S]*?(<\/w:t>)/, `$1${escapar(texto.slice(0, ate))}$2`)
  const rPrValor = rPrDe(runs[corte + 1] ?? '').replace(/<w:b\/>|<w:bCs\/>/g, '')
  const abre = semIds(/^<w:p(?=[\s>])[^>]*>/.exec(par)?.[0] ?? '<w:p>')
  return `${abre}${pPrDe(par)}${runs.slice(0, corte).join('')}${rotuloCortado}${run(rPrValor, ' ' + valor)}</w:p>`
}

/** Uma figura nova a partir da figura do modelo: mesma largura, altura pela
 *  proporção da foto. ⚠ Proporção nunca se força: foto esticada é prova
 *  adulterada. Se a foto em pé passar da altura do modelo, as duas medidas
 *  encolhem juntas. */
function figuraNova(modelo: string, f: FotoNoPapel, id: number): string {
  const cx0 = +(/<wp:extent cx="(\d+)" cy="(\d+)"/.exec(modelo)?.[1] ?? 4800000)
  const cy0 = +(/<wp:extent cx="(\d+)" cy="(\d+)"/.exec(modelo)?.[2] ?? 3600000)
  let cx = cx0, cy = Math.round(cx0 * f.altura / f.largura)
  const teto = Math.round(cy0 * 1.35)
  if (cy > teto) { cx = Math.round(cx * teto / cy); cy = teto }
  return semIds(modelo)
    .replace(/r:embed="[^"]*"/, `r:embed="${f.relId}"`)
    .replace(/<wp:extent cx="\d+" cy="\d+"/, `<wp:extent cx="${cx}" cy="${cy}"`)
    .replace(/<a:ext cx="\d+" cy="\d+"/, `<a:ext cx="${cx}" cy="${cy}"`)
    .replace(/(<wp:docPr\s+id=")\d+("\s+name=")[^"]*/, `$1${id}$2Foto ${id}`)
    .replace(/(<pic:cNvPr\s+id=")\d+("\s+name=")[^"]*/, `$1${id}$2Foto ${id}`)
}

/** Legenda nova no formato da legenda do modelo: o rótulo "Figura N:" com a
 *  formatação do rótulo dele, a descrição com a da descrição dele. */
function legendaNova(modelo: string | null, corpo: string, n: number, texto: string): string {
  if (!modelo) return parNovo(corpo, `Figura ${n}: ${texto}.`)
  const runs = runsDe(modelo).filter((r) => /<w:t[\s>]/.test(r))
  const iRot = Math.max(0, runs.findIndex((r) => /figura|foto|imagem|mapa/i.test(textoDoPar(r))))
  const desc = runs.slice(iRot + 1).sort((a, b) => textoDoPar(b).length - textoDoPar(a).length)[0] ?? runs[iRot] ?? ''
  const abre = semIds(/^<w:p(?=[\s>])[^>]*>/.exec(modelo)?.[0] ?? '<w:p>')
  return `${abre}${pPrDe(modelo)}${run(rPrDe(runs[iRot] ?? ''), `Figura ${n}:`)}${run(rPrDe(desc), ' ' + texto)}${run(rPrDe(desc).replace(/<w:i\/>|<w:iCs\/>/g, ''), '.')}</w:p>`
}

/** `w:keepNext` no lugar que o esquema exige: logo depois do `w:pStyle`. */
export function comKeepNext(par: string): string {
  if (/<w:keepNext\/>/.test(par)) return par
  if (!/<w:pPr>/.test(par)) return par.replace(/^(<w:p(?=[\s>])[^>]*>)/, '$1<w:pPr><w:keepNext/></w:pPr>')
  return /<w:pStyle [^>]*\/>/.test(par) ? par.replace(/(<w:pStyle [^>]*\/>)/, '$1<w:keepNext/>') : par.replace('<w:pPr>', '<w:pPr><w:keepNext/>')
}

const paragrafos = (texto: string) => texto.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean)

export function montarDocumento(xml: string, plano: Plano, c: Conteudo): string {
  const { antes, elementos, depois } = corpoTopo(xml)
  const { indices } = paragrafosDoXml(xml)
  const P = (k: number) => elementos[indices[k]].xml
  const papel = plano.papeis

  // De qual parágrafo cada elemento faz parte. Tabela anda com o parágrafo
  // SEGUINTE: ela é estrutura do papel e a seção termina nela (`aposTabela`
  // no plano), então não pode sumir junto com o corpo da seção anterior. O
  // resto (marcadores e afins) anda com o anterior, como sempre.
  const parDoEl: number[] = []
  let ultimo = -1
  elementos.forEach((el, e) => {
    const k = indices.indexOf(e)
    if (k >= 0) ultimo = k
    if (el.tipo === 'tbl') { const prox = indices.findIndex((x) => x > e); parDoEl.push(prox >= 0 ? prox : ultimo); return }
    parDoEl.push(ultimo)
  })
  const ed = c.edicoes ?? {}
  let nTabela = -1
  const tabelaEditada = (xml: string, t: number) => {
    let j = -1
    return xml.replace(/<w:p\/>|<w:p(?=[\s>])[\s\S]*?<\/w:p>/g, (par) => { j++; const v = ed[`t:${t}:${j}`]; return v === undefined ? par : reescrever(par, v) })
  }

  // modelos de parágrafo, tirados do próprio papel
  const corpos = plano.papeis.map((p, k) => (p === 'corpo' && textoDoPar(P(k)).trim().length > 40 ? k : -1)).filter((k) => k >= 0)
  const modeloCorpo = (s: { de: number; ate: number }) => P(corpos.find((k) => k >= s.de && k < s.ate) ?? corpos[0] ?? 0)
  const figsCampo = plano.figuras.filter((f) => f.campo)
  const molde = figsCampo.find((f) => f.imagens === 1) ?? plano.figuras.find((f) => f.imagens === 1) ?? plano.figuras[0]
  // Papel sem figura nenhuma (relatório só de texto) ainda recebe as fotos.
  const modeloFig = molde ? P(molde.par) : figuraPadrao()
  const modeloLeg = (() => { const f = [...figsCampo, ...plano.figuras].find((x) => x.legenda != null); return f ? P(f.legenda!) : null })()
  let proximoId = Math.max(1000, ...[...xml.matchAll(/<wp:docPr\s+id="(\d+)"/g)].map((m) => +m[1])) + 1
  let nFig = 0
  const figura = (f: FotoNoPapel, corpo: string) => {
    nFig++
    return figuraNova(modeloFig, f, proximoId++) + legendaNova(modeloLeg, corpo, nFig, f.legenda)
  }

  const saida: string[] = []
  const pulados = new Set<number>()
  for (const s of plano.secoes) {
    if (!s.chave && !s.gabinete) continue
    // "manter o texto do modelo": a seção de escritório fica como estava
    if (s.gabinete && c.gabinete[plano.secoes.indexOf(s)]?.acao === 'manter') continue
    for (let k = s.de; k < s.ate; k++) pulados.add(k)
    if (s.gabinete && c.gabinete[plano.secoes.indexOf(s)]?.acao === 'tirar') pulados.add(s.par)
  }
  for (const r of plano.rotulos) r.continuacao.forEach((k) => pulados.add(k))
  if (plano.assinatura) for (let k = plano.assinatura.de; k < plano.assinatura.ate; k++) pulados.add(k)
  // Parágrafo VAZIO depois das assinaturas é espaço do leiaute antigo: com
  // equipe menor, ele empurrava uma página só com o timbre (medido em 05/10).
  if (plano.assinatura) for (let k = plano.assinatura.ate; k < papel.length; k++) if (papel[k] === 'vazio') pulados.add(k)

  elementos.forEach((el, e) => {
    const k = parDoEl[e]
    if (el.tipo === 'tbl') nTabela++
    if (el.tipo === 'outro' && el.xml.startsWith('<w:sectPr')) { saida.push(el.xml); return }
    const ehPar = indices[k] === e
    // tabela antes de um título de seção tirado continua: é estrutura do papel
    if (k >= 0 && pulados.has(k) && !(ehPar && papel[k] === 'secao') && !(el.tipo === 'tbl' && papel[k] === 'secao')) {
      // o conteúdo novo entra no lugar do primeiro parágrafo do corpo
      const s = plano.secoes.find((x) => x.de === k)
      if (ehPar && s) saida.push(...corpoNovo(s))
      if (ehPar && plano.assinatura?.de === k) saida.push(...assinaturas())
      return
    }
    if (ehPar && pulados.has(k) && papel[k] === 'secao') return // seção de escritório tirada
    if (!ehPar) { saida.push(el.tipo === 'tbl' ? tabelaEditada(el.xml, nTabela) : el.xml); return }
    if (k === plano.data) { const t = textoDoPar(el.xml); saida.push(reescrever(el.xml, t.replace(/\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4}/i, c.data ?? '____ de __________ de ____'))); return }
    if (k === plano.titulo) {
      const t = textoDoPar(el.xml)
      saida.push(reescrever(el.xml, t.replace(/(N[º°o]\.?\s*)\d+(\s*\/\s*)(\d{4})/i, (_, a, b, ano) => `${a}${c.numero ?? '____'}${b}${c.data ? c.data.slice(-4) : ano}`)))
      return
    }
    const rot = plano.rotulos.find((r) => r.par === k)
    if (rot) { saida.push(trocarValor(el.xml, c.rotulos[rot.chave] ?? LINHA)); return }
    const editado = ed[`p:${k}`]
    if (editado !== undefined) { if (editado.trim()) saida.push(reescrever(el.xml, editado)); return }
    saida.push(el.xml)
  })

  function corpoNovo(s: Plano['secoes'][number]): string[] {
    const corpo = modeloCorpo(s)
    const out: string[] = []
    if (s.chave) {
      const texto = c.prosa[s.chave]
      out.push(...(texto ? paragrafos(texto).map((t) => parNovo(corpo, t)) : [parNovo(corpo, LINHA)]))
      if (s.chave === 'constatacoes') for (const f of c.fotos) out.push(figura(f, corpo))
      return out
    }
    const i = plano.secoes.indexOf(s)
    const d = c.gabinete[i]
    if (d?.acao === 'tirar') return out
    out.push(...(d?.acao === 'texto' && d.texto ? paragrafos(d.texto).map((t) => parNovo(corpo, t)) : [parNovo(corpo, LINHA)]))
    plano.figuras.forEach((f, j) => { const img = c.figurasGabinete[j]; if (f.secao === i && img) out.push(figura(img, corpo)) })
    return out
  }

  function assinaturas(): string[] {
    const a = plano.assinatura!
    const linhas: number[] = []
    for (let k = a.de; k < a.ate; k++) if (papel[k] === 'assinatura') linhas.push(k)
    const grupo = linhas.slice(0, a.grupo)
    const entre: string[] = []
    if (linhas.length > a.grupo) for (let k = grupo.at(-1)! + 1; k < linhas[a.grupo]; k++) entre.push(semIds(P(k)))
    const equipe = c.equipe.length ? c.equipe : [{ nome: LINHA, matricula: null }]
    // As linhas de uma pessoa ficam na mesma página: sem isto a matrícula
    // escorregava sozinha para uma página nova (medido em 05/10).
    return equipe.flatMap((m, i) => [
      ...(i > 0 ? entre : []),
      ...grupo.map((k, j) => {
        const x = j === 0 ? reescrever(P(k), m.nome)
          : j === grupo.length - 1 ? reescrever(P(k), `Mat. ${m.matricula ?? '______'}`)
          : semIds(P(k))
        return j < grupo.length - 1 ? comKeepNext(x) : x
      }),
    ])
  }

  return antes + saida.join('') + depois
}

/** Acrescenta as relações das fotos novas e garante o tipo de arquivo. */
export function registrarImagens(rels: string, tipos: string, novas: { relId: string; alvo: string }[]) {
  const linhas = novas.map((n) =>
    `<Relationship Id="${n.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${n.alvo}"/>`).join('')
  let t = tipos
  for (const ext of new Set(novas.map((n) => n.alvo.split('.').pop()!.toLowerCase()))) {
    if (!new RegExp(`Extension="${ext}"`, 'i').test(t)) {
      t = t.replace('<Default ', `<Default Extension="${ext}" ContentType="image/${ext === 'jpg' ? 'jpeg' : ext}"/><Default `)
    }
  }
  return { rels: rels.replace('</Relationships>', linhas + '</Relationships>'), tipos: t }
}

/**
 * As imagens que o documento deixou de usar.
 *
 * ⚠ ISTO É PROTEÇÃO DE DADO, NÃO FAXINA. O modelo é um relatório real de outro
 * caso: tirar a figura do XML deixa a foto do imóvel antigo DENTRO do arquivo,
 * em `word/media`, para quem abrir o .docx como zip. Medido em 05/10 no modelo
 * de Paragominas: 6,8 MB de fotos de outro processo viajando no relatório
 * novo. Sai a relação e sai o arquivo, a menos que outra parte (cabeçalho,
 * rodapé) ainda aponte para ele: o timbre mora no cabeçalho.
 */
export function imagensOrfas(documentXml: string, rels: string): { rels: string; alvos: string[] } {
  const usados = new Set([...documentXml.matchAll(/r:(?:embed|id|link)="([^"]+)"/g)].map((m) => m[1]))
  const alvos: string[] = []
  const novo = rels.replace(/<Relationship\s[^>]*\/>/g, (r) => {
    if (!/relationships\/image"/.test(r)) return r
    const id = /Id="([^"]+)"/.exec(r)?.[1] ?? ''
    if (usados.has(id)) return r
    const alvo = /Target="([^"]+)"/.exec(r)?.[1]
    if (alvo) alvos.push(alvo)
    return ''
  })
  return { rels: novo, alvos }
}
