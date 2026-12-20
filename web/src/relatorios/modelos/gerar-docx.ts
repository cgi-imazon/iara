// O .docx do modelo fixo, escrito à mão (JSZip + XML), a partir da MESMA
// lista de itens que a tela desenha (`leiaute.ts`).
//
// Cabeçalho e rodapé são partes de verdade do Word (header1/footer1), as
// tabelas têm grade e larguras fixas, as fontes e os espaços vão explícitos em
// cada parágrafo (nada depende de estilo do Word que a tela não conheça) e as
// imagens vão embutidas.
//
// ⚠ Função sem DOM: roda no Node e tem teste (`modelos.test.ts`). Quem chama
// diz como carregar as imagens fixas do modelo (`carregar`): no navegador é
// um fetch de `/modelos/...`; no teste, a leitura de `web/public`.

import JSZip from 'jszip'
import type { Bordas, FormatoTexto, Modelo, Traco } from './tipos.ts'
import type { Resolvido } from './resolver.ts'
import {
  expandir, expandirMargem, type CelulaX, type FotoX, type Grupo, type Item, type ItemCaixa, type ItemFigura, type ItemForma,
  type ItemFotos, type ItemImagem, type ItemP, type ItemTabela, type Run,
} from './leiaute.ts'

export interface OpcoesDocx {
  /** Os bytes de uma imagem fixa do modelo, pelo caminho em `web/public`. */
  carregar: (src: string) => Promise<Uint8Array>
  /** Página de cada seção, como a tela calculou: vai como valor inicial do
   *  número no índice (o Word recalcula ao atualizar campos). */
  paginasDasSecoes?: Record<string, number>
  titulo?: string
}

const tw = (pt: number) => Math.round(pt * 20)
const emu = (pt: number) => Math.round(pt * 12700)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const JC = { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'both' } as const

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
  + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
  + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
  + 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'

const REL = {
  imagem: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  link: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  estilos: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  ajustes: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
  cabecalho: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  rodape: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
}

/** Formato da imagem pelos primeiros bytes. */
export function formatoDaImagem(b: Uint8Array): 'png' | 'jpeg' | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg'
  return null
}

/** Largura e altura em pixels, lidas do cabeçalho do PNG ou do JPEG. */
export function dimensoesDaImagem(b: Uint8Array): { largura: number; altura: number } | null {
  const f = formatoDaImagem(b)
  if (f === 'png') return { largura: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, altura: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 }
  if (f === 'jpeg') {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue }
      const m = b[i + 1]
      const len = b[i + 2] << 8 | b[i + 3]
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { altura: b[i + 5] << 8 | b[i + 6], largura: b[i + 7] << 8 | b[i + 8] }
      }
      i += 2 + len
    }
  }
  return null
}

// --------------------------------------------------------------- partes --

interface Parte {
  rels: { id: string; tipo: string; alvo: string; externo?: boolean }[]
  rel: (tipo: string, alvo: string, externo?: boolean) => string
}
function novaParte(): Parte {
  const rels: Parte['rels'] = []
  return {
    rels,
    rel(tipo, alvo, externo) {
      const ja = rels.find((r) => r.tipo === tipo && r.alvo === alvo)
      if (ja) return ja.id
      const id = `rId${rels.length + 1}`
      rels.push({ id, tipo, alvo, externo })
      return id
    },
  }
}
const relsXml = (p: Parte) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + p.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.tipo}" Target="${esc(r.alvo)}"${r.externo ? ' TargetMode="External"' : ''}/>`).join('')
  + '</Relationships>'

interface Escritor {
  parte: Parte
  midia: (chave: string, bytes: Uint8Array) => string
  proximoId: () => number
  imagens: Map<string, Uint8Array>
  paginas: Record<string, number>
  marcadores: Map<string, number>
}

// -------------------------------------------------------------- formatos --

function traco(nome: string, t: Traco | undefined, espaco = 0): string {
  if (!t) return ''
  if (t.estilo === 'nenhuma' || t.espessura <= 0) return `<w:${nome} w:val="nil"/>`
  const val = t.estilo === 'dupla' ? 'double' : t.estilo === 'tracejada' ? 'dashed' : 'single'
  return `<w:${nome} w:val="${val}" w:sz="${Math.max(2, Math.round(t.espessura * 8))}" w:space="${Math.round(espaco)}" w:color="${t.cor ?? '000000'}"/>`
}

function bordasXml(b: Bordas | undefined, dentro: boolean, espaco = 0, espacoV = espaco): string {
  if (!b) return ''
  return traco('top', b.topo, espacoV) + traco('left', b.esquerda, espaco) + traco('bottom', b.base, espacoV) + traco('right', b.direita, espaco)
    + (dentro ? traco('insideH', b.dentroH) + traco('insideV', b.dentroV) : '')
}

/** Borda de parágrafo: a do próprio parágrafo, ou a da caixa a que ele
 *  pertence. Parágrafos seguidos com a mesma borda e os mesmos recuos, o
 *  Word junta numa caixa só, que atravessa a página. */
function pBdr(fmtBordas: Bordas | undefined, grupo: Grupo | undefined): string {
  if (grupo) return `<w:pBdr>${bordasXml(grupo.bordas, false, grupo.afastamento, grupo.afastamentoV ?? grupo.afastamento)}</w:pBdr>`
  return fmtBordas ? `<w:pBdr>${bordasXml(fmtBordas, false)}</w:pBdr>` : ''
}

function rPr(f: FormatoTexto & { lacuna?: boolean }): string {
  const fonte = f.fonte ? `<w:rFonts w:ascii="${esc(f.fonte)}" w:hAnsi="${esc(f.fonte)}" w:cs="${esc(f.fonte)}"/>` : ''
  const sz = f.tam ? `<w:sz w:val="${Math.round(f.tam * 2)}"/><w:szCs w:val="${Math.round(f.tam * 2)}"/>` : ''
  return '<w:rPr>' + fonte + (f.b ? '<w:b/><w:bCs/>' : '') + (f.i ? '<w:i/><w:iCs/>' : '') + (f.caixaAlta ? '<w:caps/>' : '')
    + (f.cor ? `<w:color w:val="${f.cor}"/>` : '') + sz + (f.lacuna ? '<w:highlight w:val="yellow"/>' : '')
    + (f.u ? '<w:u w:val="single"/>' : '') + (f.fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${f.fundo}"/>` : '') + '</w:rPr>'
}

function pPr(x: ItemP, extra: { quebraAntes?: boolean; manter?: boolean } = {}): string {
  const f = x.fmt
  const linha = f.entrelinhaExata != null ? `w:line="${tw(f.entrelinhaExata)}" w:lineRule="exact"` : `w:line="${Math.round(240 * f.entrelinha)}" w:lineRule="auto"`
  const ind = `<w:ind w:left="${tw(f.esquerda)}" w:right="${tw(f.direita)}" ${f.deslocamento ? `w:hanging="${tw(f.deslocamento)}"` : `w:firstLine="${tw(f.primeira)}"`}/>`
  const tabs = f.tabs.length ? `<w:tabs>${f.tabs.map((t) => `<w:tab w:val="${t.tipo === 'direita' ? 'right' : t.tipo === 'centro' ? 'center' : 'left'}"${t.guia === 'pontos' ? ' w:leader="dot"' : ''} w:pos="${tw(t.pos)}"/>`).join('')}</w:tabs>` : ''
  return '<w:pPr>' + (f.manterComProximo || extra.manter ? '<w:keepNext/>' : '') + (extra.quebraAntes ? '<w:pageBreakBefore/>' : '')
    + '<w:widowControl/>' + pBdr(f.bordas, x.grupo)
    + (f.fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${f.fundo}"/>` : '') + tabs
    + `<w:spacing w:before="${tw(f.antes)}" w:after="${tw(f.depois)}" ${linha}/>` + ind + `<w:jc w:val="${JC[f.alinhar]}"/>`
    + rPr(x.base) + '</w:pPr>'
}

/** pPr de parágrafo que só carrega imagem. */
const pPrImagem = (o: { antes?: number; alinhar: string; quebra?: boolean; manter?: boolean; grupo?: Grupo }) =>
  `<w:pPr>${o.manter ? '<w:keepNext/>' : ''}${o.quebra ? '<w:pageBreakBefore/>' : ''}${pBdr(undefined, o.grupo)}<w:spacing w:before="${tw(o.antes ?? 0)}" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="${o.alinhar}"/></w:pPr>`

function runXml(r: Run, e: Escritor): string {
  const pr = rPr(r)
  if (r.tab) return `<w:r>${pr}<w:tab/></w:r>`
  if (r.br) return `<w:r>${pr}<w:br/></w:r>`
  // Página e total como campo COMPLEXO (fldChar): no `fldSimple` o LibreOffice
  // ignora o formato do trecho e desenha o número na fonte do Normal (o
  // "Página 1 de 3" de 7 pt de Paragominas saía com o número em 12 pt).
  if (r.campo === 'pagina' || r.campo === 'paginas') {
    const fc = (t: string) => `<w:r>${pr}<w:fldChar w:fldCharType="${t}"/></w:r>`
    return fc('begin') + `<w:r>${pr}<w:instrText xml:space="preserve"> ${r.campo === 'pagina' ? 'PAGE' : 'NUMPAGES'} </w:instrText></w:r>`
      + fc('separate') + `<w:r>${pr}<w:t>1</w:t></w:r>` + fc('end')
  }
  if (r.campo === 'pagina_de') {
    const n = r.alvo ? e.paginas[r.alvo] : undefined
    return `<w:fldSimple w:instr=" PAGEREF _secao_${esc(r.alvo ?? '')} \\h "><w:r>${pr}<w:t>${n ?? ''}</w:t></w:r></w:fldSimple>`
  }
  if (!r.texto) return ''
  const corpo = `<w:r>${pr}<w:t xml:space="preserve">${esc(r.texto)}</w:t></w:r>`
  if (r.link) return `<w:hyperlink r:id="${e.parte.rel(REL.link, r.link, true)}" w:history="1">${corpo}</w:hyperlink>`
  return corpo
}

function paragrafoXml(x: ItemP, e: Escritor, extra: { quebraAntes?: boolean; manter?: boolean; antes?: string } = {}): string {
  let marcaIni = '', marcaFim = ''
  if (x.secao) {
    const id = e.marcadores.size + 1
    e.marcadores.set(x.secao.id, id)
    marcaIni = `<w:bookmarkStart w:id="${id}" w:name="_secao_${esc(x.secao.id)}"/>`
    marcaFim = `<w:bookmarkEnd w:id="${id}"/>`
  }
  return `<w:p>${pPr(x, { quebraAntes: extra.quebraAntes ?? x.quebraAntes, manter: extra.manter })}${extra.antes ?? ''}${marcaIni}${x.runs.map((r) => runXml(r, e)).join('')}${marcaFim}</w:p>`
}

// --------------------------------------------------------------- imagens --

type Recorte = FotoX['recorte']

function grafico(relId: string, id: number, cx: number, cy: number, opacidade?: number, recorte?: Recorte): string {
  const alfa = opacidade != null && opacidade < 1 ? `<a:alphaModFix amt="${Math.round(opacidade * 100000)}"/>` : ''
  const pc = (v: number) => Math.round(v * 100000)
  const src = recorte ? `<a:srcRect l="${pc(recorte.esquerda)}" t="${pc(recorte.topo)}" r="${pc(recorte.direita)}" b="${pc(recorte.base)}"/>` : ''
  return '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
    + `<pic:nvPicPr><pic:cNvPr id="${id}" name="Imagem ${id}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${relId}">${alfa}</a:blip>${src}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic>'
}

function inline(relId: string, id: number, larg: number, alt: number, recorte?: Recorte): string {
  const cx = emu(larg), cy = emu(alt)
  return `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
    + `<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Imagem ${id}"/>`
    + '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
    + grafico(relId, id, cx, cy, undefined, recorte) + '</wp:inline></w:drawing></w:r>'
}

const ancoraAbre = (id: number, x: number, y: number, cx: number, cy: number, atras: boolean, nome: string) =>
  `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="${atras ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">`
  + '<wp:simplePos x="0" y="0"/>'
  + `<wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH>`
  + `<wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>`
  + `<wp:docPr id="${id}" name="${esc(nome)}" descr="${esc(nome)}"/><wp:cNvGraphicFramePr/>`

function ancorada(relId: string, id: number, im: ItemImagem): string {
  const fl = im.flutuante!
  const cx = emu(im.largura), cy = emu(im.altura)
  return `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing>${ancoraAbre(id, fl.x, fl.y, cx, cy, !!fl.atras, im.alt)}`
    + grafico(relId, id, cx, cy, fl.opacidade) + '</wp:anchor></w:drawing></w:r>'
}

/** Forma (retângulo, cantos arredondados, faixas, degradê, texto dentro),
 *  ancorada na página, como `wps:wsp` do Word 2010+. */
function formaXml(f: ItemForma, e: Escritor): string {
  const id = e.proximoId()
  const cx = emu(f.largura), cy = emu(f.altura)
  const geo = f.raio ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round(f.raio / Math.min(f.largura, f.altura) * 100000))}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
  const cor = (c: string) => `<a:srgbClr val="${c}"/>`
  let fundo = '<a:noFill/>'
  if (typeof f.fundo === 'string') fundo = `<a:solidFill>${cor(f.fundo)}</a:solidFill>`
  else if (f.fundo && 'faixas' in f.fundo) {
    let antes = 0
    const gs = f.fundo.faixas.flatMap((x) => { const r = [`<a:gs pos="${Math.round(antes * 100000)}">${cor(x.cor)}</a:gs>`, `<a:gs pos="${Math.round(x.ate * 100000)}">${cor(x.cor)}</a:gs>`]; antes = x.ate; return r })
    fundo = `<a:gradFill rotWithShape="1"><a:gsLst>${gs.join('')}</a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>`
  } else if (f.fundo && 'degrade' in f.fundo) {
    fundo = `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0">${cor(f.fundo.degrade[0])}</a:gs><a:gs pos="100000">${cor(f.fundo.degrade[1])}</a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>`
  }
  const ln = f.traco && f.traco.estilo !== 'nenhuma' && f.traco.espessura > 0
    ? `<a:ln w="${emu(f.traco.espessura)}"><a:solidFill>${cor(f.traco.cor ?? '000000')}</a:solidFill>${f.traco.estilo === 'tracejada' ? '<a:prstDash val="dash"/>' : ''}</a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const m = emu(f.margem ?? 0)
  const texto = f.paragrafos.length ? `<wps:txbx><w:txbxContent>${f.paragrafos.map((p) => paragrafoXml(p, e)).join('')}</w:txbxContent></wps:txbx>` : ''
  const ancora = f.valign === 'centro' ? 'ctr' : f.valign === 'base' ? 'b' : 't'
  const desenho = `<w:drawing>${ancoraAbre(id, f.x, f.y, cx, cy, !!f.atras, `Forma ${id}`)}`
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp>'
    + `<wps:cNvSpPr${texto ? ' txBox="1"' : ''}/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>${geo}${fundo}${ln}</wps:spPr>`
    + texto + `<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="${m}" tIns="${m}" rIns="${m}" bIns="${m}" anchor="${ancora}" anchorCtr="0"><a:noAutofit/></wps:bodyPr>`
    + '</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>'
  return `<w:r><w:rPr><w:noProof/></w:rPr><mc:AlternateContent><mc:Choice Requires="wps">${desenho}</mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`
}

async function relDaImagem(e: Escritor, chave: string, bytes: Uint8Array | undefined): Promise<string> {
  if (!bytes) throw new Error(`imagem sem bytes: ${chave}`)
  const nome = e.midia(chave, bytes)
  return e.parte.rel(REL.imagem, `media/${nome}`)
}

// -------------------------------------------------------------- tabelas --

const HACHURA = { diagonal: 'diagStripe', diagonalInversa: 'reverseDiagStripe', cruzada: 'diagCross' } as const

function celulaPara(c: Omit<CelulaX, 'itens'>, conteudo: string): string {
  const v = c.mesclarV === 'inicio' ? '<w:vMerge w:val="restart"/>' : c.mesclarV === 'continua' ? '<w:vMerge/>' : ''
  const va = c.valign === 'centro' ? '<w:vAlign w:val="center"/>' : c.valign === 'base' ? '<w:vAlign w:val="bottom"/>' : ''
  const shd = c.hachura ? `<w:shd w:val="${HACHURA[c.hachura.tipo]}" w:color="${c.hachura.cor}" w:fill="${c.fundo ?? 'FFFFFF'}"/>`
    : c.fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fundo}"/>` : ''
  return `<w:tc><w:tcPr><w:tcW w:w="${tw(c.largura)}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}${v}`
    + (c.bordas ? `<w:tcBorders>${bordasXml(c.bordas, false)}</w:tcBorders>` : '') + shd + va + `</w:tcPr>${conteudo}</w:tc>`
}

function tabelaAbre(it: Pick<ItemTabela, 'alinhar' | 'recuo' | 'margemCelula' | 'largura' | 'bordas' | 'colunas'>): string {
  const jc = it.alinhar === 'centro' ? '<w:jc w:val="center"/>' : it.alinhar === 'direita' ? '<w:jc w:val="right"/>' : ''
  const ind = it.alinhar === 'esquerda' && it.recuo ? `<w:tblInd w:w="${tw(it.recuo)}" w:type="dxa"/>` : ''
  const m = it.margemCelula
  return `<w:tbl><w:tblPr><w:tblW w:w="${tw(it.largura)}" w:type="dxa"/>${jc}${ind}`
    + (it.bordas ? `<w:tblBorders>${bordasXml(it.bordas, true)}</w:tblBorders>` : '')
    + '<w:tblLayout w:type="fixed"/>'
    + `<w:tblCellMar><w:top w:w="${tw(m.topo)}" w:type="dxa"/><w:left w:w="${tw(m.esquerda)}" w:type="dxa"/><w:bottom w:w="${tw(m.base)}" w:type="dxa"/><w:right w:w="${tw(m.direita)}" w:type="dxa"/></w:tblCellMar>`
    + '<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>'
    + `<w:tblGrid>${it.colunas.map((c) => `<w:gridCol w:w="${tw(c)}"/>`).join('')}</w:tblGrid>`
}

const altura = (l: { altura?: number; exata?: boolean }) =>
  l.altura ? `<w:trHeight w:val="${tw(l.altura)}" w:hRule="${l.exata ? 'exact' : 'atLeast'}"/>` : ''

async function tabelaXml(it: ItemTabela, e: Escritor): Promise<string> {
  let s = tabelaAbre(it)
  for (const [n, l] of it.linhas.entries()) {
    // Tabela inteira: "manter com o próximo" em toda linha menos a última.
    const manter = !!it.inteira && n < it.linhas.length - 1
    s += `<w:tr><w:trPr><w:cantSplit/>${altura(l)}${it.alinhar === 'centro' ? '<w:jc w:val="center"/>' : ''}</w:trPr>`
    for (const c of l.celulas) {
      let dentro = ''
      for (const x of c.itens) dentro += x.k === 'p' ? paragrafoXml(x, e, { manter }) : await imagemXml(x, e)
      s += celulaPara(c, dentro || '<w:p/>')
    }
    s += '</w:tr>'
  }
  return s + '</w:tbl>'
}

async function imagemXml(im: ItemImagem, e: Escritor): Promise<string> {
  const id = e.proximoId()
  const rel = await relDaImagem(e, im.src, e.imagens.get(im.src))
  if (im.flutuante) return ancorada(rel, id, im)
  return `<w:p>${pPrImagem({ alinhar: JC[im.alinhar], quebra: im.quebraAntes, grupo: im.grupo })}${inline(rel, id, im.largura, im.altura)}</w:p>`
}

/** Uma linha da grade de fotos. Uma coluna sem grade: foto e legenda em
 *  parágrafos (como no papel de Tailândia). Várias, ou com grade: tabela, com
 *  colunas de vão entre as fotos quando há espaço entre elas. */
async function fotosXml(it: ItemFotos, e: Escritor): Promise<string> {
  const antes = it.primeira ? 0 : it.espacoV
  const fotoP = async (f: FotoX, o: { antes: number; quebra?: boolean; grupo?: Grupo }) => {
    const rel = await relDaImagem(e, `foto:${f.foto.id}`, f.foto.bytes)
    return `<w:p>${pPrImagem({ antes: o.antes, alinhar: 'center', quebra: o.quebra, manter: !!f.legenda, grupo: o.grupo })}${inline(rel, e.proximoId(), f.largura, f.altura, f.recorte)}</w:p>`
  }
  if (it.colunas === 1 && !it.grade) {
    let s = ''
    for (const f of it.fotos) s += (await fotoP(f, { antes, quebra: it.quebraAntes, grupo: it.grupo })) + (f.legenda ? paragrafoXml({ ...f.legenda, grupo: it.grupo }, e) : '')
    return s
  }
  const colunas: number[] = []
  for (let i = 0; i < it.colunas; i++) { colunas.push(it.caixa.largura); if (i < it.colunas - 1 && it.espacoH > 0) colunas.push(it.espacoH) }
  const nada: Traco = { estilo: 'nenhuma', espessura: 0 }
  const bordas = it.grade ?? { topo: nada, base: nada, esquerda: nada, direita: nada, dentroH: nada, dentroV: nada }
  const largura = colunas.reduce((a, b) => a + b, 0)
  const margem = it.grade ? 5.4 : 0
  const cab = tabelaAbre({ colunas: colunas.map((c, i) => (i % 2 === 0 || it.espacoH === 0) ? c + 2 * margem : c), largura: largura + it.colunas * 2 * margem,
    alinhar: it.x != null ? 'esquerda' : it.alinhar, recuo: it.x ?? 0, bordas, margemCelula: { esquerda: margem, direita: margem, topo: 0, base: 0 } })
  const espaco = antes ? espacador(antes, it.quebraAntes) : (it.quebraAntes ? espacador(0, true) : '')
  let s = espaco + cab + `<w:tr><w:trPr><w:cantSplit/>${it.alturaLinha ? `<w:trHeight w:val="${tw(it.alturaLinha)}" w:hRule="exact"/>` : ''}</w:trPr>`
  for (let i = 0; i < it.colunas; i++) {
    const f = it.fotos[i]
    const cel = { span: 1, largura: it.caixa.largura + 2 * margem, valign: 'topo' as const }
    s += celulaPara(cel, f ? (await fotoP(f, { antes: 0 })) + (f.legenda ? paragrafoXml(f.legenda, e) : '') : '<w:p/>')
    if (i < it.colunas - 1 && it.espacoH > 0) s += celulaPara({ ...cel, largura: it.espacoH }, '<w:p/>')
  }
  return s + '</w:tr></w:tbl>'
}

/** Espaço antes de um bloco que não é parágrafo (tabela): um parágrafo vazio
 *  de altura exata. */
const espacador = (pt: number, quebra?: boolean) => pt > 0 || quebra
  ? `<w:p><w:pPr>${quebra ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${Math.max(tw(pt), 20)}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`
  : ''

const TRACO_LACUNA: Traco = { estilo: 'tracejada', espessura: 0.75, cor: '9A7B1F' }

function caixaXml(it: ItemCaixa, e: Escritor): string {
  const p: ItemP = { k: 'p', fmt: { alinhar: 'centro', esquerda: 0, direita: 0, primeira: 0, deslocamento: 0, antes: 0, depois: 0, entrelinha: 1, tabs: [], manterComProximo: true },
    base: { fonte: 'Arial', tam: 10 }, runs: [{ fonte: 'Arial', tam: 10, texto: it.texto, slot: it.slot, lacuna: true }] }
  // Dentro de uma caixa de bordas (Paragominas), tabela partiria a caixa: a
  // lacuna vira parágrafo da mesma altura.
  if (it.grupo) {
    const meio = Math.max(0, (it.altura - 11.5) / 2)
    return paragrafoXml({ ...p, grupo: it.grupo, fmt: { ...p.fmt, antes: it.antes + meio, depois: meio } }, e, { quebraAntes: it.quebraAntes })
  }
  const t = { colunas: [it.largura], largura: it.largura, alinhar: 'centro' as const, recuo: 0,
    bordas: { topo: TRACO_LACUNA, base: TRACO_LACUNA, esquerda: TRACO_LACUNA, direita: TRACO_LACUNA },
    margemCelula: { esquerda: 5.4, direita: 5.4, topo: 0, base: 0 } }
  return espacador(it.antes, it.quebraAntes) + tabelaAbre(t)
    + `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(it.altura)}" w:hRule="exact"/><w:jc w:val="center"/></w:trPr>`
    + celulaPara({ span: 1, largura: it.largura, valign: 'centro' }, paragrafoXml(p, e)) + '</w:tr></w:tbl>'
}

async function figuraXml(it: ItemFigura, e: Escritor): Promise<string> {
  const rel = await relDaImagem(e, `figura:${it.foto.id}`, it.foto.bytes)
  return `<w:p>${pPrImagem({ antes: it.antes, alinhar: JC[it.alinhar], quebra: it.quebraAntes, manter: true, grupo: it.grupo })}${inline(rel, e.proximoId(), it.largura, it.altura)}</w:p>`
}

/** Os itens de uma parte (corpo, cabeçalho, rodapé), em XML. Imagens
 *  flutuantes e formas entram no parágrafo seguinte (no Word, âncora mora em
 *  parágrafo). */
async function itensXml(itens: Item[], e: Escritor): Promise<string> {
  let s = ''
  let flutuantes = ''
  for (const it of itens) {
    if (it.k === 'imagem' && it.flutuante) { flutuantes += await imagemXml(it, e); continue }
    if (it.k === 'forma') { flutuantes += formaXml(it, e); continue }
    if (it.k === 'p') { s += paragrafoXml(it, e, { antes: flutuantes }); flutuantes = ''; continue }
    if (flutuantes) {
      s += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${flutuantes}</w:p>`
      flutuantes = ''
    }
    switch (it.k) {
      case 'imagem': s += await imagemXml(it, e); break
      case 'tabela': s += espacador(0, it.quebraAntes) + await tabelaXml(it, e); break
      case 'fotos': s += await fotosXml(it, e); break
      case 'caixa': s += caixaXml(it, e); break
      case 'figura': s += await figuraXml(it, e); break
      case 'quebra': break
    }
  }
  if (flutuantes) s += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${flutuantes}</w:p>`
  return s
}

// ---------------------------------------------------------------- gerar --

/** Todas as imagens fixas que os itens pedem (logos, brasão). */
function imagensFixas(itens: Item[]): string[] {
  const xs: string[] = []
  for (const it of itens) {
    if (it.k === 'imagem') xs.push(it.src)
    if (it.k === 'tabela') for (const l of it.linhas) for (const c of l.celulas) for (const x of c.itens) if (x.k === 'imagem') xs.push(x.src)
  }
  return xs
}

export async function gerarDocx(m: Modelo, r: Record<string, Resolvido>, o: OpcoesDocx): Promise<Uint8Array> {
  const corpo = expandir(m, r)
  const cab = expandirMargem(m, r, m.cabecalho)
  if (m.marcaDagua) {
    const md = m.marcaDagua
    cab.unshift({ k: 'imagem', src: md.src, largura: md.largura, altura: md.altura, alt: md.alt, alinhar: 'centro',
      flutuante: { x: md.flutuante?.x ?? (m.pagina.largura - md.largura) / 2, y: md.flutuante?.y ?? (m.pagina.altura - md.altura) / 2, atras: true, opacidade: md.flutuante?.opacidade ?? 0.15 } })
  }
  const rod = expandirMargem(m, r, m.rodape)

  const zip = new JSZip()
  const imagens = new Map<string, Uint8Array>()
  for (const src of new Set([...imagensFixas(corpo), ...imagensFixas(cab), ...imagensFixas(rod)])) imagens.set(src, await o.carregar(src))
  const nomes = new Map<string, string>()
  let docPr = 0
  const marcadores = new Map<string, number>()
  const escritor = (parte: Parte): Escritor => ({
    parte, imagens, marcadores, paginas: o.paginasDasSecoes ?? {},
    proximoId: () => ++docPr,
    midia(chave, bytes) {
      let nome = nomes.get(chave)
      if (!nome) {
        const ext = formatoDaImagem(bytes)
        if (!ext) throw new Error(`imagem em formato que o Word não recebe aqui: ${chave}`)
        nome = `imagem${nomes.size + 1}.${ext}`
        nomes.set(chave, nome)
        zip.file(`word/media/${nome}`, bytes)
      }
      return nome
    },
  })

  const pDoc = novaParte(), pCab = novaParte(), pRod = novaParte()
  pDoc.rel(REL.estilos, 'styles.xml')
  pDoc.rel(REL.ajustes, 'settings.xml')
  const relCab = pDoc.rel(REL.cabecalho, 'header1.xml')
  const relRod = pDoc.rel(REL.rodape, 'footer1.xml')

  const xmlCorpo = await itensXml(corpo, escritor(pDoc))
  const xmlCab = await itensXml(cab, escritor(pCab))
  const xmlRod = await itensXml(rod, escritor(pRod))
  // O corpo não pode terminar em tabela: o Word exige um parágrafo antes do sectPr.
  const fecho = corpo.at(-1)?.k === 'p' || corpo.at(-1)?.k === 'fotos' || corpo.at(-1)?.k === 'figura' ? '' : '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'

  const pg = m.pagina
  // Moldura da página: w:space em pt a partir da borda da folha (offsetFrom page).
  const borda = pg.borda ? `<w:pgBorders w:offsetFrom="page">${bordasXml(pg.borda, false, pg.borda.distancia)}</w:pgBorders>` : ''
  const sect = `<w:sectPr><w:headerReference w:type="default" r:id="${relCab}"/><w:footerReference w:type="default" r:id="${relRod}"/>`
    + `<w:pgSz w:w="${tw(pg.largura)}" w:h="${tw(pg.altura)}"/>`
    + `<w:pgMar w:top="${tw(pg.margens.topo)}" w:right="${tw(pg.margens.direita)}" w:bottom="${tw(pg.margens.base)}" w:left="${tw(pg.margens.esquerda)}" w:header="${tw(pg.cabecalho)}" w:footer="${tw(pg.rodape)}" w:gutter="0"/>`
    + borda + '<w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>'

  const cabecalhoXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  zip.file('word/document.xml', `${cabecalhoXml}<w:document ${NS}><w:body>${xmlCorpo}${fecho}${sect}</w:body></w:document>`)
  zip.file('word/header1.xml', `${cabecalhoXml}<w:hdr ${NS}>${xmlCab || '<w:p/>'}</w:hdr>`)
  zip.file('word/footer1.xml', `${cabecalhoXml}<w:ftr ${NS}>${xmlRod || '<w:p/>'}</w:ftr>`)
  zip.file('word/_rels/document.xml.rels', relsXml(pDoc))
  zip.file('word/_rels/header1.xml.rels', relsXml(pCab))
  zip.file('word/_rels/footer1.xml.rels', relsXml(pRod))

  const padrao = m.estilos.padrao.texto
  zip.file('word/styles.xml', `${cabecalhoXml}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`
    + `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${esc(padrao.fonte)}" w:eastAsia="${esc(padrao.fonte)}" w:hAnsi="${esc(padrao.fonte)}" w:cs="${esc(padrao.fonte)}"/>`
    + `<w:sz w:val="${padrao.tam * 2}"/><w:szCs w:val="${padrao.tam * 2}"/><w:lang w:val="pt-BR" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>`
    + '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
    + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0000FF"/><w:u w:val="single"/></w:rPr></w:style>'
    + '</w:styles>')
  const temIndice = corpo.some((x) => x.k === 'p' && x.runs.some((r) => r.campo === 'pagina_de'))
  zip.file('word/settings.xml', `${cabecalhoXml}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`
    + '<w:zoom w:percent="100"/><w:defaultTabStop w:val="708"/><w:hyphenationZone w:val="425"/><w:characterSpacingControl w:val="doNotCompress"/>'
    + (temIndice ? '<w:updateFields w:val="true"/>' : '')
    + '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>'
    + '<w:themeFontLang w:val="pt-BR"/></w:settings>')

  const agora = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  zip.file('docProps/core.xml', `${cabecalhoXml}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
    + `<dc:title>${esc(o.titulo ?? m.nome)}</dc:title><dc:creator>Iara</dc:creator>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${agora}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${agora}</dcterms:modified></cp:coreProperties>`)
  zip.file('docProps/app.xml', `${cabecalhoXml}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Iara (modelo ${esc(m.id)} v${m.versao})</Application></Properties>`)
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
    + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>')
  const W = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
    + `<Override PartName="/word/document.xml" ContentType="${W}.document.main+xml"/>`
    + `<Override PartName="/word/styles.xml" ContentType="${W}.styles+xml"/>`
    + `<Override PartName="/word/settings.xml" ContentType="${W}.settings+xml"/>`
    + `<Override PartName="/word/header1.xml" ContentType="${W}.header+xml"/>`
    + `<Override PartName="/word/footer1.xml" ContentType="${W}.footer+xml"/>`
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>')

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
