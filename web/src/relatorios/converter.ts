// PDF e foto viram Word, e daí em diante o caminho é um só.
//
// O plano (`plano.ts`), a revisão no papel (`PapelReal.tsx`) e a exportação
// (`montar.ts`) entendem .docx. Em vez de três caminhos para três formatos, o
// modelo que chega em PDF ou foto é lido UMA vez pela IA (`relatorio-ia`, ação
// `modelo`), em blocos na ordem de leitura com a formatação de cada trecho, e
// este módulo monta com eles um .docx de verdade. O modelo é guardado já como
// Word: a secretaria vê, revisa e exporta igual a quem subiu Word (Flávio,
// 05/10: "doc, pdf e imagem DA MESMA FORMA").
//
// As imagens do papel (brasão, fotos, mapas) não passam pela IA: ela devolve
// só a caixa de cada uma, e quem recorta é o navegador, do próprio arquivo.
//
// ⚠ Função pura sobre os blocos e os bytes já recortados, sem DOM: roda no
// Node e tem teste que confere que o plano reconhece o que sai daqui.

import JSZip from 'jszip'

export interface BlocoDoPapel {
  tipo: 'texto' | 'imagem' | 'tabela' | 'vazio' | 'quebra'
  partes?: { t: string; b?: boolean; i?: boolean; u?: boolean }[]
  alinhar?: 'esquerda' | 'centro' | 'direita' | 'justificado'
  tamanho?: number
  recuo?: boolean
  pagina?: number
  caixa?: [number, number, number, number]
  o_que?: string
  linhas?: string[][]
}
export interface PapelLido { fonte?: string; tamanho?: number; blocos: BlocoDoPapel[] }
export interface ImagemRecortada { bytes: Uint8Array; ext: 'png' | 'jpeg'; largura: number; altura: number }

// A4 com margens de 3 cm à esquerda e em cima e 2 cm nas outras: 16 cm de texto.
const EMU_MM = 36000
const TEXTO_MM = 160
const PAGINA_MM = 210

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const JC = { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'both' } as const

function rPr(p: { b?: boolean; i?: boolean; u?: boolean }, tamanho?: number) {
  const meio = (tamanho ? Math.round(tamanho * 2) : 0)
  const x = `${p.b ? '<w:b/><w:bCs/>' : ''}${p.i ? '<w:i/><w:iCs/>' : ''}${p.u ? '<w:u w:val="single"/>' : ''}${meio ? `<w:sz w:val="${meio}"/><w:szCs w:val="${meio}"/>` : ''}`
  return x ? `<w:rPr>${x}</w:rPr>` : ''
}

function paragrafo(b: BlocoDoPapel, base: number): string {
  const jc = b.alinhar ? `<w:jc w:val="${JC[b.alinhar] ?? 'left'}"/>` : ''
  const ind = b.recuo ? '<w:ind w:firstLine="709"/>' : ''
  const tam = b.tamanho && Math.abs(b.tamanho - base) >= 0.5 ? b.tamanho : undefined
  const runs = (b.partes ?? []).filter((p) => p.t)
    .map((p) => `<w:r>${rPr(p, tam)}<w:t xml:space="preserve">${esc(p.t)}</w:t></w:r>`).join('')
  return `<w:p><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/>${ind}${jc}</w:pPr>${runs}</w:p>`
}

function desenho(relId: string, id: number, cx: number, cy: number): string {
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
    + `<wp:docPr id="${id}" name="Imagem ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
    + `<pic:nvPicPr><pic:cNvPr id="${id}" name="Imagem ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
}

function tabela(b: BlocoDoPapel): string {
  const linhas = b.linhas ?? []
  const cols = Math.max(1, ...linhas.map((l) => l.length))
  const larg = Math.floor((TEXTO_MM * 56.7) / cols)
  const borda = (n: string) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(borda).join('')}</w:tblBorders></w:tblPr>`
    + `<w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${larg}"/>`).join('')}</w:tblGrid>`
    + linhas.map((l) => `<w:tr>${Array.from({ length: cols }, (_, j) =>
      `<w:tc><w:tcPr><w:tcW w:w="${larg}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t xml:space="preserve">${esc(l[j] ?? '')}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')
    + '</w:tbl><w:p/>'
}

/** Imagens seguidas na mesma faixa da mesma página são UMA figura (duas fotos
 *  lado a lado), como no papel. O plano conta as imagens do parágrafo. */
function agruparImagens(blocos: BlocoDoPapel[]): (BlocoDoPapel | { tipo: 'figura'; itens: number[] })[] {
  const saida: (BlocoDoPapel | { tipo: 'figura'; itens: number[] })[] = []
  blocos.forEach((b, i) => {
    if (b.tipo !== 'imagem') { saida.push(b); return }
    const ult = saida.at(-1)
    if (ult && ult.tipo === 'figura') {
      const a = blocos[ult.itens[0]]
      const ya = a.caixa ?? [0, 0, 0, 0], yb = b.caixa ?? [0, 0, 0, 0]
      const sobrepoe = Math.min(ya[3], yb[3]) - Math.max(ya[1], yb[1]) > 0.3 * Math.min(ya[3] - ya[1], yb[3] - yb[1])
      if (a.pagina === b.pagina && sobrepoe) { ult.itens.push(i); return }
    }
    saida.push({ tipo: 'figura', itens: [i] })
  })
  return saida
}

const DOC_ABRE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
  + ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>'
const SECT = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>'

/** O document.xml e as imagens que ele usa, sem empacotar. */
export function documentoDoPapel(papel: PapelLido, imagens: (ImagemRecortada | null)[]) {
  const base = papel.tamanho ?? 12
  const midias: { relId: string; alvo: string; bytes: Uint8Array }[] = []
  let id = 1
  const corpo = agruparImagens(papel.blocos).map((b) => {
    if (b.tipo === 'figura') {
      const usadas = b.itens.map((i) => ({ i, img: imagens[i] })).filter((x) => x.img)
      if (!usadas.length) return ''
      // A largura de cada imagem é a que ela ocupava na página, com teto na
      // largura do texto dividida entre as que dividem a faixa.
      const runs = usadas.map(({ i, img }) => {
        const c = papel.blocos[i].caixa ?? [0, 0, 0.6, 0]
        const mm = Math.min(Math.max(20, (c[2] - c[0]) * PAGINA_MM), TEXTO_MM / usadas.length - 2)
        const cx = Math.round(mm * EMU_MM), cy = Math.round(cx * img!.altura / img!.largura)
        const relId = `rIdPapel${midias.length + 1}`
        midias.push({ relId, alvo: `media/papel-${midias.length + 1}.${img!.ext}`, bytes: img!.bytes })
        return desenho(relId, id++, cx, cy)
      })
      return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${runs.join('<w:r><w:t xml:space="preserve">  </w:t></w:r>')}</w:p>`
    }
    if (b.tipo === 'texto') return paragrafo(b, base)
    if (b.tipo === 'tabela') return tabela(b)
    if (b.tipo === 'quebra') return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
    if (b.tipo === 'vazio') return '<w:p/>'
    return ''
  }).join('')
  return { xml: DOC_ABRE + corpo + SECT + '</w:body></w:document>', midias }
}

/** Molde de figura para papel que não tem nenhuma: as fotos de campo
 *  precisam de um parágrafo com imagem para copiar a forma. */
export const figuraPadrao = () => `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${desenho('rIdMolde', 1, 4800000, 3600000)}</w:p>`

/** O .docx inteiro, pronto para guardar como modelo. */
export async function docxDoPapel(papel: PapelLido, imagens: (ImagemRecortada | null)[]): Promise<Uint8Array> {
  const { xml, midias } = documentoDoPapel(papel, imagens)
  const fonte = esc(papel.fonte ?? 'Times New Roman')
  const meio = Math.round((papel.tamanho ?? 12) * 2)
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + '</Types>')
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>')
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rIdEstilos" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + midias.map((m) => `<Relationship Id="${m.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.alvo}"/>`).join('')
    + '</Relationships>')
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${fonte}" w:hAnsi="${fonte}" w:cs="${fonte}" w:eastAsia="${fonte}"/><w:sz w:val="${meio}"/><w:szCs w:val="${meio}"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="${fonte}" w:hAnsi="${fonte}" w:cs="${fonte}"/><w:sz w:val="${meio}"/><w:szCs w:val="${meio}"/></w:rPr></w:style>`
    + '</w:styles>')
  zip.file('word/document.xml', xml)
  for (const m of midias) zip.file(`word/${m.alvo}`, m.bytes)
  return zip.generateAsync({ type: 'uint8array' })
}
