// O papel do modelo fixo, desenhado na tela em páginas A4, fiel ao Word.
//
// É o que a secretaria revisa. Desenha a MESMA lista de itens que vira .docx
// (`leiaute.ts`), com as mesmas medidas (pt no CSS), e pagina medindo o que o
// navegador desenhou: parágrafo que não cabe se parte por linha (no máximo
// uma viúva e uma órfã de duas linhas, como o Word), tabela se parte entre
// linhas, título fica com o que vem depois, e a quebra declarada no modelo
// começa página nova. Lacuna aparece destacada e clicável, no lugar e no
// tamanho de texto do papel, sem empurrar o leiaute.
//
// ⚠ A paginação da tela é a do navegador, não a do Word: as quebras
// DECLARADAS são as mesmas; as automáticas podem cair uma linha antes ou
// depois, conforme a fonte instalada (Arial no Windows, Liberation Sans no
// Linux, que têm as mesmas larguras).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './papel.css'
import { ALTURA_DE_LINHA, PILHA_DE_FONTES, type Bordas, type Modelo, type Traco } from './tipos.ts'
import type { Resolvido } from './resolver.ts'
import {
  expandir, expandirMargem, larguraUtil, type CelulaX, type Grupo, type Item, type ItemCaixa, type ItemFigura, type ItemForma,
  type ItemFotos, type ItemImagem, type ItemP, type ItemTabela, type Run,
} from './leiaute.ts'

export interface PropsPapel {
  modelo: Modelo
  resolvido: Record<string, Resolvido>
  aoClicarSlot?: (slot: string) => void
  /** Visão de origem: pinta cada dado com a cor de onde ele veio
   *  (aplicativo, IA, padrão do modelo, escrito na revisão, lacuna do
   *  escritório). Só cor, fundo e contorno: não muda medida nem paginação, e
   *  o .docx não sabe dela. Cada slot leva `data-tipo` e `data-origem`
   *  sempre; a cor só aparece com esta opção. */
  mostrarOrigem?: boolean
  /** Texto da IA sempre em lilás, mesmo sem a visão de origem (a Bancada:
   *  todo texto gerado por IA fica à vista e pede conferência). */
  marcarIA?: boolean
  /** 1 = tamanho real (A4 a 96 ppp). */
  escala?: number
  /** Depois de paginar: quantas páginas e em qual página cada seção caiu
   *  (vai para o índice do .docx). */
  aoPaginar?: (p: { paginas: number; secoes: Record<string, number> }) => void
  /** Prefixo dos arquivos fixos do modelo (logos). Padrão: a raiz do site. */
  base?: string
}

const PX_PT = 0.75
const fontes = (f: string) => PILHA_DE_FONTES[f] ?? `"${f}", serif`

/** Largura do espaço de cada fonte, em em. O Word (2013+) e o LibreOffice
 *  ENCOLHEM os espaços até 20% para caber mais uma palavra na linha
 *  justificada; o CSS não. Para as linhas quebrarem no mesmo lugar, o
 *  parágrafo justificado sai com o espaço 20% menor e a justificação estica
 *  de volta. (Medido em 08/10: sem isto, a primeira linha do Histórico
 *  quebrava uma palavra antes do .docx.) */
const ESPACO: Record<string, number> = { Arial: 0.278, 'Times New Roman': 0.25, Calibri: 0.226, Cambria: 0.22, 'Arial Narrow': 0.228 }
const ENCOLHE = 0.2
const cor = (c?: string) => (c ? `#${c}` : undefined)

/** Altura da linha do parágrafo, em pt: múltiplo da linha simples da maior
 *  fonte do parágrafo, ou a exata. */
export function alturaDaLinha(x: ItemP): number {
  if (x.fmt.entrelinhaExata != null) return x.fmt.entrelinhaExata
  let maior = x.base.tam * (ALTURA_DE_LINHA[x.base.fonte] ?? 1.15)
  for (const r of x.runs) {
    const tam = r.tam ?? x.base.tam, f = r.fonte ?? x.base.fonte
    if (r.texto || r.tab) maior = Math.max(maior, tam * (ALTURA_DE_LINHA[f] ?? 1.15))
  }
  return x.fmt.entrelinha * maior
}

const tracoCss = (t?: Traco) => !t || t.estilo === 'nenhuma' || t.espessura <= 0 ? 'none'
  : `${t.estilo === 'dupla' ? Math.max(t.espessura, 2.25) : t.espessura}pt ${t.estilo === 'dupla' ? 'double' : t.estilo === 'tracejada' ? 'dashed' : 'solid'} ${cor(t.cor) ?? '#000'}`
const espessura = (t?: Traco) => !t || t.estilo === 'nenhuma' ? 0 : t.espessura

// ------------------------------------------------------------- contexto --

interface Ctx {
  aoClicarSlot?: (slot: string) => void
  resolvido: Record<string, Resolvido>
  pagina: number
  paginas: number
  secoes: Record<string, number>
  base: string
}

// --------------------------------------------------------------- trechos --

/** O tipo do slot, a origem resolvida e de onde veio, de um trecho de slot.
 *  `lista.campo` traz a própria origem no trecho (o valor não está em
 *  `resolvido`); pedaço em lacuna dentro de um valor do app é lacuna. */
function origemDe(r: Run, ctx: Ctx) {
  const v = ctx.resolvido[r.slot!.split('.')[0]]
  return { tipo: v?.tipo, origem: r.lacuna ? 'lacuna' : r.origem ?? v?.origem, de: r.de ?? v?.de }
}

function RunV({ r, x, ctx }: { r: Run; x: ItemP; ctx: Ctx }) {
  const st: CSSProperties = {}
  if (r.fonte && r.fonte !== x.base.fonte) st.fontFamily = fontes(r.fonte)
  if (r.tam && r.tam !== x.base.tam) st.fontSize = `${r.tam}pt`
  // Comparar com a marca do parágrafo: trecho sem negrito num título em
  // negrito precisa DESLIGAR o negrito (no Word o trecho não herda a marca).
  if (!!r.b !== !!x.base.b) st.fontWeight = r.b ? 700 : 400
  if (!!r.i !== !!x.base.i) st.fontStyle = r.i ? 'italic' : 'normal'
  if (r.u) st.textDecoration = 'underline'
  if (r.cor) st.color = cor(r.cor)
  if (r.fundo) st.background = cor(r.fundo)
  if (r.caixaAlta) st.textTransform = 'uppercase'
  if (r.tab) return <span className="mf-tab" style={st} />
  if (r.br) return <br />
  if (r.campo) {
    const v = r.campo === 'pagina' ? ctx.pagina : r.campo === 'paginas' ? ctx.paginas : (r.alvo ? ctx.secoes[r.alvo] : undefined)
    return <span style={st}>{v ?? ''}</span>
  }
  if (r.slot && r.lacuna) {
    const abrir = () => ctx.aoClicarSlot?.(r.slot!.split('.')[0])
    const o = origemDe(r, ctx)
    // Lacuna DENTRO de um valor preenchido ("[cargo]" na equipe, "[nome do
    // imóvel]" na prosa) é o escritório que completa: sai amarela, não na cor
    // da origem do slot.
    const v = ctx.resolvido[r.slot.split('.')[0]]
    const interna = !!v && !v.vazio
    return (
      <span className="mf-lacuna" style={st} role="button" tabIndex={0} data-slot={r.slot} data-tipo={interna ? 'escritorio' : o.tipo} data-origem="lacuna"
        title={interna ? 'A completar pelo escritório: clique para preencher' : `${o.de ?? 'Lacuna'}: clique para preencher`}
        onClick={abrir} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir() } }}>{r.texto}</span>
    )
  }
  if (r.slot) {
    const o = origemDe(r, ctx)
    // Texto da IA diz se já foi conferido: sem conferência ele chama atenção.
    const conferido = o.origem === 'ia' ? String(!!ctx.resolvido[r.slot.split('.')[0]]?.conferido) : undefined
    return <span className="mf-slot" style={st} data-slot={r.slot} data-tipo={o.tipo} data-origem={o.origem} data-conferido={conferido} title={o.de}
      onClick={ctx.aoClicarSlot ? () => ctx.aoClicarSlot!(r.slot!.split('.')[0]) : undefined}>{r.texto}</span>
  }
  if (r.fixo && ctx.aoClicarSlot) {
    return <span className="mf-fixo" style={st} data-slot={r.fixo} data-tipo="fixo" data-origem={r.editado ? 'manual' : 'padrao'}
      title={r.editado ? 'Texto do modelo, editado: clique para mudar' : 'Clique para editar'} onClick={() => ctx.aoClicarSlot!(r.fixo!)}>{r.texto}</span>
  }
  return Object.keys(st).length ? <span style={st}>{r.texto}</span> : <>{r.texto}</>
}

/** Pedaço do parágrafo entre dois deslocamentos de texto. */
function fatiar(runs: Run[], de: number, ate: number): Run[] {
  let pos = 0
  const out: Run[] = []
  for (const r of runs) {
    const len = r.tab || r.br || r.campo ? 0 : r.texto.length
    if (len === 0) { if (pos >= de && pos < ate) out.push(r); continue }
    const a = Math.max(de, pos), b = Math.min(ate, pos + len)
    if (a < b) out.push({ ...r, texto: r.texto.slice(a - pos, b - pos) })
    pos += len
  }
  return out
}

const tamanhoDoTexto = (runs: Run[]) => runs.reduce((a, r) => a + (r.tab || r.br || r.campo ? 0 : r.texto.length), 0)

interface Fatia { de: number; ate: number; continua: boolean; segue: boolean; semAntes?: boolean }

function ParagrafoV({ x, ctx, fatia, semBorda }: { x: ItemP; ctx: Ctx; fatia?: Fatia; semBorda?: boolean }) {
  const f = x.fmt
  const lh = alturaDaLinha(x)
  const st: CSSProperties = {
    marginLeft: `${f.esquerda}pt`, marginRight: `${f.direita}pt`,
    paddingTop: `${fatia?.continua || fatia?.semAntes ? 0 : f.antes}pt`, paddingBottom: `${fatia?.segue ? 0 : f.depois}pt`,
    textIndent: fatia?.continua ? 0 : `${f.deslocamento ? -f.deslocamento : f.primeira}pt`,
    lineHeight: `${lh}pt`, textAlign: f.alinhar === 'centro' ? 'center' : f.alinhar === 'direita' ? 'right' : f.alinhar === 'justificado' ? 'justify' : 'left',
    fontFamily: fontes(x.base.fonte), fontSize: `${x.base.tam}pt`,
    fontWeight: x.base.b ? 700 : 400, fontStyle: x.base.i ? 'italic' : 'normal', color: cor(x.base.cor) ?? '#000',
    textTransform: x.base.caixaAlta ? 'uppercase' : undefined,
  }
  if (fatia?.segue && f.alinhar === 'justificado') st.textAlignLast = 'justify'
  if (f.alinhar === 'justificado') st.wordSpacing = `${-ENCOLHE * (ESPACO[x.base.fonte] ?? 0.25)}em`
  if (f.fundo) st.background = cor(f.fundo)
  if (f.bordas && !semBorda) {
    st.borderTop = tracoCss(f.bordas.topo); st.borderBottom = tracoCss(f.bordas.base)
    st.borderLeft = tracoCss(f.bordas.esquerda); st.borderRight = tracoCss(f.bordas.direita)
  }
  const runs = fatia ? fatiar(x.runs, fatia.de, fatia.ate) : x.runs
  let filhos: ReactNode
  if (x.vazio || runs.length === 0) filhos = '​'
  else if (x.numeroAte != null && runs[1]?.tab) {
    filhos = <>
      <span className="mf-num" style={{ width: `${x.numeroAte}pt` }}><RunV r={runs[0]} x={x} ctx={ctx} /></span>
      {runs.slice(2).map((r, i) => <RunV key={i} r={r} x={x} ctx={ctx} />)}
    </>
  } else filhos = runs.map((r, i) => <RunV key={i} r={r} x={x} ctx={ctx} />)
  const tabs = f.tabs.length || runs.some((r) => r.tab) ? JSON.stringify({ t: f.tabs, e: f.esquerda, d: f.deslocamento }) : undefined
  return <div className="mf-p" style={st} data-tabs={tabs} data-slot={x.slot}>{filhos}</div>
}

/** Ajusta a largura de cada tabulação ao ponto de parada do papel (o CSS não
 *  tem tabulação). Roda depois de desenhar, na medição e nas páginas. */
function acertarTabs(raiz: HTMLElement) {
  for (const p of raiz.querySelectorAll<HTMLElement>('.mf-p[data-tabs]')) {
    const { t: paradas, e: esquerda, d: desl } = JSON.parse(p.dataset.tabs!) as { t: { pos: number; tipo?: string; guia?: string }[]; e: number; d: number }
    const caixa = p.getBoundingClientRect()
    const escala = caixa.width / (p.offsetWidth || 1) || 1
    const tabs = [...p.querySelectorAll<HTMLElement>('.mf-tab')]
    for (const tab of tabs) tab.style.width = '0px'
    for (let k = 0; k < tabs.length; k++) {
      const tab = tabs[k]
      const x = (tab.getBoundingClientRect().left - caixa.left) / escala * PX_PT
      const rel = paradas.map((s) => ({ ...s, pos: s.pos - esquerda })).sort((a, b) => a.pos - b.pos)
      if (desl) rel.push({ pos: 0 })
      let alvo = rel.filter((s) => s.pos > x + 0.5).sort((a, b) => a.pos - b.pos)[0]
      if (!alvo) {
        // Paradas padrão a cada 1,25 cm a partir da margem.
        const n = Math.floor((x + esquerda) / 35.4) + 1
        alvo = { pos: n * 35.4 - esquerda }
      }
      let largura = alvo.pos - x
      if (alvo.tipo === 'direita' || alvo.tipo === 'centro') {
        const r = document.createRange()
        r.setStartAfter(tab)
        if (tabs[k + 1]) r.setEndBefore(tabs[k + 1]); else r.setEnd(p, p.childNodes.length)
        const w = r.getBoundingClientRect().width / escala * PX_PT
        largura -= alvo.tipo === 'direita' ? w : w / 2
      }
      tab.style.width = `${Math.max(0, largura)}pt`
      tab.classList.toggle('mf-pontos', alvo.guia === 'pontos')
    }
  }
}

// --------------------------------------------------------------- tabelas --

function TabelaV({ t, ctx, de = 0, ate }: { t: ItemTabela; ctx: Ctx; de?: number; ate?: number }) {
  const ncol = t.colunas.length
  const linhas = t.linhas
  // Grade de cada célula e quantas linhas a mescla vertical ocupa.
  const pos = linhas.map((l) => { let g = 0; return l.celulas.map((c) => { const p = g; g += c.span; return p }) })
  const rowSpan = (r: number, g: number) => {
    let n = 1
    for (let k = r + 1; k < linhas.length; k++) {
      const j = pos[k].indexOf(g)
      if (j >= 0 && linhas[k].celulas[j].mesclarV === 'continua') n++
      else break
    }
    return n
  }
  const T: Bordas = t.bordas ?? {}
  const fim = ate ?? linhas.length
  return (
    <table className="mf-tabela" style={{ marginLeft: `${t.x}pt`, width: `${t.largura}pt` }}>
      <colgroup>{t.colunas.map((c, i) => <col key={i} style={{ width: `${c}pt` }} />)}</colgroup>
      <tbody>
        {linhas.slice(de, fim).map((l, rr) => {
          const r = de + rr
          return (
            <tr key={r} style={{ height: l.altura ? `${l.altura}pt` : undefined }}>
              {l.celulas.map((c, j) => {
                if (c.mesclarV === 'continua' && r > de) return null
                const g = pos[r][j]
                const span = c.mesclarV === 'inicio' ? Math.min(rowSpan(r, g), fim - r) : 1
                const ultima = r + span - 1 === linhas.length - 1
                return <CelulaV key={j} c={c} t={t} ctx={ctx} rowSpan={span} exata={l.exata ? l.altura : undefined}
                  // Borda declarada na própria célula (a amostra vazada da legenda de
                  // Ulianópolis) sai inteira, mesmo no meio da tabela.
                  baseVisivel={r + span === fim || !!c.bordas?.base} direitaVisivel={g + c.span === ncol || !!c.bordas?.direita} bordas={{
                  topo: c.bordas?.topo ?? (r === 0 ? T.topo : T.dentroH), base: c.bordas?.base ?? (ultima ? T.base : T.dentroH),
                  esquerda: c.bordas?.esquerda ?? (g === 0 ? T.esquerda : T.dentroV), direita: c.bordas?.direita ?? (g + c.span === ncol ? T.direita : T.dentroV),
                }} />
              })}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

const HACHURA = { diagonal: '45deg', diagonalInversa: '-45deg', cruzada: '45deg' }

/** Borda de célula. O fio simples sai como sombra interna, que não ocupa
 *  lugar e não arredonda para 1 pixel (com borda de CSS, cada linha da
 *  tabela crescia 0,3 pt e o quadro de Tailândia descia 6 px). O espaço que
 *  o Word dá ao fio (a espessura, em cima de cada linha) entra no padding.
 *  Cada célula desenha só o fio de cima e o da esquerda; o da direita e o de
 *  baixo, só na última coluna e na última linha: senão o fio dobra. */
function bordasDeCelula(b: Bordas, direita: boolean, base: boolean): { st: CSSProperties; topo: number; fundo: number } {
  const simples = (x?: Traco) => !x || x.estilo === 'simples' || x.estilo === 'nenhuma' || x.espessura <= 0
  if (![b.topo, b.base, b.esquerda, b.direita].every(simples)) {
    return { st: { borderTop: tracoCss(b.topo), borderBottom: tracoCss(b.base), borderLeft: tracoCss(b.esquerda), borderRight: tracoCss(b.direita) }, topo: 0, fundo: 0 }
  }
  const sombra: string[] = []
  const w = (x?: Traco) => espessura(x)
  const c = (x?: Traco) => cor(x?.cor) ?? '#000'
  if (w(b.topo)) sombra.push(`inset 0 ${w(b.topo)}pt 0 0 ${c(b.topo)}`)
  if (w(b.esquerda)) sombra.push(`inset ${w(b.esquerda)}pt 0 0 0 ${c(b.esquerda)}`)
  if (direita && w(b.direita)) sombra.push(`inset -${w(b.direita)}pt 0 0 0 ${c(b.direita)}`)
  if (base && w(b.base)) sombra.push(`inset 0 -${w(b.base)}pt 0 0 ${c(b.base)}`)
  return { st: { boxShadow: sombra.join(', ') || undefined }, topo: w(b.topo), fundo: base ? w(b.base) : 0 }
}

function CelulaV({ c, t, ctx, rowSpan, bordas, exata, baseVisivel, direitaVisivel }: {
  c: CelulaX; t: ItemTabela; ctx: Ctx; rowSpan: number; bordas: Bordas; exata?: number; baseVisivel: boolean; direitaVisivel: boolean
}) {
  const m = t.margemCelula
  const bd = bordasDeCelula(bordas, direitaVisivel, baseVisivel)
  const st: CSSProperties = {
    padding: `${m.topo + bd.topo}pt ${m.direita}pt ${m.base + bd.fundo}pt ${m.esquerda}pt`,
    verticalAlign: c.valign === 'centro' ? 'middle' : c.valign === 'base' ? 'bottom' : 'top',
    ...bd.st,
    background: c.hachura
      ? `repeating-linear-gradient(${HACHURA[c.hachura.tipo]}, ${cor(c.hachura.cor)} 0 1.2px, transparent 1.2px 5px)${c.hachura.tipo === 'cruzada' ? `, repeating-linear-gradient(-45deg, ${cor(c.hachura.cor)} 0 1.2px, transparent 1.2px 5px)` : ''}, ${cor(c.fundo) ?? '#fff'}`
      : cor(c.fundo),
  }
  const dentro = c.itens.map((x, i) => x.k === 'p' ? <ParagrafoV key={i} x={x} ctx={ctx} /> : <ImagemV key={i} x={x} ctx={ctx} />)
  return (
    <td colSpan={c.span > 1 ? c.span : undefined} rowSpan={rowSpan > 1 ? rowSpan : undefined} style={st}>
      {exata ? <div className="mf-exata" style={{ maxHeight: `${exata}pt` }}>{dentro}</div> : dentro}
    </td>
  )
}

// --------------------------------------------------------------- imagens --

const srcDe = (ctx: Ctx, src: string) => /^(https?:|data:|blob:|\/)/.test(src) ? src : `${ctx.base}${src}`
const JUSTIFICA = { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'left' } as const

function ImagemV({ x, ctx }: { x: ItemImagem; ctx: Ctx }) {
  return (
    <div style={{ textAlign: JUSTIFICA[x.alinhar], lineHeight: 0 }}>
      <img className="mf-img" alt={x.alt} src={srcDe(ctx, x.src)} style={{ width: `${x.largura}pt`, height: `${x.altura}pt`, display: 'inline-block' }} />
    </div>
  )
}

function FotosV({ x, ctx }: { x: ItemFotos; ctx: Ctx }) {
  const antes = x.primeira ? 0 : x.espacoV
  const img = (f: ItemFotos['fotos'][number]) => (
    <img className="mf-img" alt={f.foto.legenda ?? ''} src={f.foto.src} title={f.foto.de} data-slot={x.slot} data-tipo="fotos" data-origem={ctx.resolvido[x.slot]?.origem}
      style={{ width: `${f.largura}pt`, height: `${f.altura}pt`, objectFit: f.recorte ? 'cover' : 'fill', margin: '0 auto',
        border: x.bordaFoto ? tracoCss(x.bordaFoto) : undefined }} />
  )
  if (x.colunas === 1 && !x.grade) {
    return <div style={{ paddingTop: `${antes}pt` }}>{x.fotos.map((f, i) => (
      <div key={i}>{img(f)}{f.legenda && <ParagrafoV x={f.legenda} ctx={ctx} />}</div>
    ))}</div>
  }
  if (x.grade) {
    const larg = x.caixa.largura + 10.8
    const t: ItemTabela = { k: 'tabela', colunas: Array(x.colunas).fill(larg), largura: larg * x.colunas, x: 0, alinhar: x.alinhar, recuo: 0, bordas: x.grade,
      margemCelula: { esquerda: 5.4, direita: 5.4, topo: 0, base: 0 }, linhas: [] }
    return (
      <div style={{ paddingTop: `${antes}pt` }}>
        <table className="mf-tabela" style={{ width: `${t.largura}pt`, marginLeft: x.x != null ? `${x.x}pt` : x.alinhar === 'centro' ? 'auto' : 0, marginRight: x.x == null && x.alinhar === 'centro' ? 'auto' : undefined }}>
          <tbody><tr style={{ height: x.alturaLinha ? `${x.alturaLinha}pt` : undefined }}>
            {Array.from({ length: x.colunas }, (_, i) => x.fotos[i]).map((f, i) => (
              <td key={i} style={{ width: `${larg}pt`, padding: '0 5.4pt', border: tracoCss(x.grade!.dentroV ?? x.grade!.esquerda), verticalAlign: 'top' }}>
                {f && <>{img(f)}{f.legenda && <ParagrafoV x={f.legenda} ctx={ctx} />}</>}
              </td>
            ))}
          </tr></tbody>
        </table>
      </div>
    )
  }
  return (
    <div className="mf-fotos-grade" style={{ paddingTop: `${antes}pt`, gridTemplateColumns: `repeat(${x.colunas}, ${x.caixa.largura}pt)`,
      columnGap: `${x.espacoH}pt`, justifyContent: x.alinhar === 'esquerda' ? 'start' : 'center' }}>
      {x.fotos.map((f, i) => <div key={i}>{img(f)}{f.legenda && <ParagrafoV x={f.legenda} ctx={ctx} />}</div>)}
    </div>
  )
}

function CaixaV({ x, ctx }: { x: ItemCaixa; ctx: Ctx }) {
  const abrir = () => ctx.aoClicarSlot?.(x.slot)
  const v = ctx.resolvido[x.slot]
  return (
    <div style={{ paddingTop: `${x.antes}pt` }}>
      <div className="mf-caixa-lacuna" data-tipo={v?.tipo} style={{ width: `${x.largura}pt`, height: `${x.altura}pt` }} role="button" tabIndex={0} onClick={abrir}
        title={`${v?.de ?? 'Lacuna'}: clique para preencher`} onKeyDown={(e) => { if (e.key === 'Enter') abrir() }}>
        <span className="mf-lacuna" data-slot={x.slot} data-tipo={v?.tipo} data-origem="lacuna" style={{ fontFamily: fontes('Arial'), fontSize: '10pt', lineHeight: '11.5pt' }}>{x.texto}</span>
      </div>
    </div>
  )
}

function FiguraV({ x, ctx }: { x: ItemFigura; ctx: Ctx }) {
  const v = ctx.resolvido[x.slot]
  return (
    <div style={{ paddingTop: `${x.antes}pt`, textAlign: JUSTIFICA[x.alinhar], lineHeight: 0 }}>
      <img className="mf-img" alt="" src={x.foto.src} title={x.foto.de} data-slot={x.slot} data-tipo={v?.tipo} data-origem={v?.origem} style={{ width: `${x.largura}pt`, height: `${x.altura}pt`, display: 'inline-block' }} />
    </div>
  )
}

function FormaV({ x, ctx }: { x: ItemForma; ctx: Ctx }) {
  let fundo: string | undefined
  if (typeof x.fundo === 'string') fundo = cor(x.fundo)
  else if (x.fundo && 'faixas' in x.fundo) {
    let antes = 0
    fundo = `linear-gradient(90deg, ${x.fundo.faixas.map((f) => { const s = `${cor(f.cor)} ${antes * 100}% ${f.ate * 100}%`; antes = f.ate; return s }).join(', ')})`
  } else if (x.fundo && 'degrade' in x.fundo) fundo = `linear-gradient(90deg, ${cor(x.fundo.degrade[0])}, ${cor(x.fundo.degrade[1])})`
  return (
    <div className={`mf-forma${x.atras ? ' mf-atras' : ''}`} style={{
      left: `${x.x}pt`, top: `${x.y}pt`, width: `${x.largura}pt`, height: `${x.altura}pt`, borderRadius: x.raio ? `${x.raio}pt` : undefined,
      border: x.traco ? tracoCss(x.traco) : undefined, background: fundo, padding: `${x.margem ?? 0}pt`,
      justifyContent: x.valign === 'centro' ? 'center' : x.valign === 'base' ? 'flex-end' : 'flex-start',
    }}>
      {x.paragrafos.map((p, i) => <ParagrafoV key={i} x={p} ctx={ctx} />)}
    </div>
  )
}

function ItemV({ it, ctx, fatia, linhas, topo }: { it: Item; ctx: Ctx; fatia?: Fatia; linhas?: [number, number]; topo?: boolean }) {
  switch (it.k) {
    case 'p': return <ParagrafoV x={it} ctx={ctx} fatia={fatia ?? (topo ? { de: 0, ate: Infinity, continua: false, segue: false, semAntes: true } : undefined)} semBorda={!!it.grupo} />
    case 'tabela': return <TabelaV t={it} ctx={ctx} de={linhas?.[0]} ate={linhas?.[1]} />
    case 'imagem': return <ImagemV x={it} ctx={ctx} />
    case 'fotos': return <FotosV x={topo ? { ...it, primeira: true } : it} ctx={ctx} />
    case 'caixa': return <CaixaV x={topo ? { ...it, antes: 0 } : it} ctx={ctx} />
    case 'figura': return <FiguraV x={topo ? { ...it, antes: 0 } : it} ctx={ctx} />
    default: return null
  }
}

// ------------------------------------------------------------- paginação --

/** `topo`: primeira peça de página aberta por quebra AUTOMÁTICA. O Word e o
 *  LibreOffice jogam fora o espaço antes dela; a tela também. */
interface Peca { i: number; fatia?: Fatia; linhas?: [number, number]; topo?: boolean }
/** `itens` é a lista com que a paginação foi feita: o desenho usa ESTA, e
 *  não a do render atual, porque entre a troca dos dados e a nova paginação
 *  (useLayoutEffect, antes de pintar) os índices das peças são da lista
 *  antiga. Sem isso, o papel quebrava quando um texto da IA mudava de
 *  tamanho na Bancada (14/10). */
interface Leiaute { paginas: Peca[][]; topo: number; secoes: Record<string, number>; itens: Item[] }

/** Onde começa cada linha do parágrafo, em deslocamento de texto. */
function inicioDasLinhas(el: HTMLElement, lhPx: number): number[] {
  const inicios = [0]
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const r = document.createRange()
  let off = 0, topoLinha: number | null = null, anterior = ' '
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent ?? ''
    for (let k = 0; k < t.length; k++) {
      const ch = t[k]
      if (ch !== ' ' && (anterior === ' ' || anterior === '-' || k === 0)) {
        r.setStart(n, k); r.setEnd(n, k + 1)
        const q = r.getClientRects()[0]
        if (q) {
          if (topoLinha == null) topoLinha = q.top
          else if (q.top > topoLinha + lhPx * 0.5) { inicios.push(off + k); topoLinha = q.top }
        }
      }
      anterior = ch
    }
    off += t.length
  }
  return inicios
}

const divisivel = (x: ItemP) => !x.vazio && !x.runs.some((r) => r.tab || r.campo || r.br)

function paginar(itens: Item[], medidor: HTMLElement, disponivel: number): Leiaute['paginas'] {
  const alt: number[] = [], linhasP: (number[] | null)[] = [], linhasT: (number[] | null)[] = []
  const eles = new Map<number, HTMLElement>()
  for (const el of medidor.querySelectorAll<HTMLElement>(':scope > [data-i]')) eles.set(Number(el.dataset.i), el)
  itens.forEach((it, i) => {
    const el = eles.get(i)
    alt[i] = el ? el.getBoundingClientRect().height * PX_PT : 0
    linhasP[i] = null; linhasT[i] = null
    if (el && it.k === 'p' && divisivel(it)) {
      const p = el.querySelector<HTMLElement>('.mf-p')
      if (p) linhasP[i] = inicioDasLinhas(p, alturaDaLinha(it) / PX_PT)
    }
    if (el && it.k === 'tabela') linhasT[i] = [...el.querySelectorAll('tbody > tr')].map((tr) => tr.getBoundingClientRect().height * PX_PT)
  })

  const paginas: Peca[][] = [[]]
  let y = 0
  let auto = false
  const nova = (automatica = true) => { paginas.push([]); y = 0; auto = automatica }
  const vaziaAinda = () => !paginas.at(-1)!.some((p) => !flutua(itens[p.i]))
  const antesDe = (it: Item) => it.k === 'p' ? it.fmt.antes : it.k === 'fotos' ? (it.primeira ? 0 : it.espacoV) : it.k === 'caixa' || it.k === 'figura' ? it.antes : 0
  const colocar = (p: Peca, h: number) => {
    if (auto && vaziaAinda()) { p.topo = true; h -= antesDe(itens[p.i]) }
    paginas.at(-1)!.push(p); y += h
  }
  const borda = (g?: Grupo) => g ? (g.afastamentoV ?? g.afastamento) + Math.max(espessura(g.bordas.topo), espessura(g.bordas.base)) : 0
  const flutua = (it: Item) => it.k === 'forma' || (it.k === 'imagem' && !!it.flutuante)
  const minimo = (j: number): number => {
    const it = itens[j]
    if (!it) return 0
    if (it.k === 'p' && linhasP[j] && linhasP[j]!.length >= 2) return it.fmt.antes + 2 * alturaDaLinha(it)
    return alt[j]
  }

  for (let i = 0; i < itens.length; i++) {
    const it = itens[i]
    if (flutua(it)) { paginas.at(-1)!.push({ i }); continue }
    if ('quebraAntes' in it && it.quebraAntes && paginas.at(-1)!.some((p) => !flutua(itens[p.i]))) nova(false)
    const g = 'grupo' in it ? it.grupo : undefined
    const anteriorMesmoGrupo = i > 0 && paginas.at(-1)!.length > 0 && 'grupo' in itens[i - 1] && (itens[i - 1] as { grupo?: Grupo }).grupo?.id === g?.id && !!g
    const proximoMesmoGrupo = !!g && 'grupo' in (itens[i + 1] ?? {}) && (itens[i + 1] as { grupo?: Grupo }).grupo?.id === g.id
    const extra = (g && !anteriorMesmoGrupo ? borda(g) : 0) + (g && !proximoMesmoGrupo ? borda(g) : 0)
    const h = alt[i] + extra
    const manter = (it.k === 'p' && it.fmt.manterComProximo) || it.k === 'figura' || (it.k === 'caixa' && itens[i + 1]?.k === 'p')
    if (manter && y > 0 && y + h + minimo(i + 1) > disponivel) nova()
    const noTopo = auto && vaziaAinda() ? antesDe(it) : 0
    if (y + h - noTopo <= disponivel + 0.5) { colocar({ i }, h); continue }

    const ls = it.k === 'p' ? linhasP[i] : null
    if (it.k === 'p' && ls && ls.length >= 4) {
      const lh = alturaDaLinha(it)
      const n = ls.length
      let k = Math.floor((disponivel - y - it.fmt.antes - (g && !anteriorMesmoGrupo ? borda(g) : 0)) / lh)
      if (n - k < 2) k = n - 2
      if (k >= 2) {
        const total = tamanhoDoTexto(it.runs)
        paginas.at(-1)!.push({ i, fatia: { de: 0, ate: ls[k], continua: false, segue: true } })
        nova()
        paginas.at(-1)!.push({ i, fatia: { de: ls[k], ate: total, continua: true, segue: false } })
        y = (n - k) * lh + it.fmt.depois + (g && !proximoMesmoGrupo ? borda(g) : 0)
        continue
      }
    }
    const lt = it.k === 'tabela' ? linhasT[i] : null
    if (lt && lt.length > 1 && it.k === 'tabela' && !it.inteira && !it.linhas.some((l) => l.celulas.some((c) => c.mesclarV))) {
      let de = 0
      while (de < lt.length) {
        let ate = de, soma = 0
        while (ate < lt.length && y + soma + lt[ate] <= disponivel + 0.5) { soma += lt[ate]; ate++ }
        if (ate === de) {
          if (y > 0) { nova(); continue }
          ate = de + 1; soma = lt[de]
        }
        paginas.at(-1)!.push({ i, linhas: [de, ate] })
        y += soma
        de = ate
        if (de < lt.length) nova()
      }
      continue
    }
    if (y > 0) nova()
    colocar({ i }, h)
  }
  return paginas
}

// ------------------------------------------------------------------ papel --

export default function Papel({ modelo: m, resolvido, aoClicarSlot, mostrarOrigem, marcarIA, escala = 1, aoPaginar, base }: PropsPapel) {
  const itens = useMemo(() => expandir(m, resolvido), [m, resolvido])
  const cab = useMemo(() => expandirMargem(m, resolvido, m.cabecalho), [m, resolvido])
  const rod = useMemo(() => expandirMargem(m, resolvido, m.rodape), [m, resolvido])
  const medidor = useRef<HTMLDivElement>(null)
  const medCab = useRef<HTMLDivElement>(null)
  const medRod = useRef<HTMLDivElement>(null)
  const paginasRef = useRef<HTMLDivElement>(null)
  const [leiaute, setLeiaute] = useState<Leiaute | null>(null)
  const [fontesProntas, setFontesProntas] = useState(0)
  const pg = m.pagina
  const larg = larguraUtil(m)
  const ctxBase = { aoClicarSlot, resolvido, base: base ?? import.meta.env.BASE_URL ?? '/' }

  useEffect(() => {
    let vivo = true
    document.fonts?.ready.then(() => { if (vivo) setFontesProntas((n) => n + 1) })
    return () => { vivo = false }
  }, [])

  useLayoutEffect(() => {
    if (!medidor.current || !medCab.current || !medRod.current) return
    acertarTabs(medidor.current)
    const hCab = medCab.current.getBoundingClientRect().height * PX_PT
    const hRod = medRod.current.getBoundingClientRect().height * PX_PT
    const topo = Math.max(pg.margens.topo, pg.cabecalho + hCab)
    const limite = Math.min(pg.altura - pg.margens.base, pg.altura - pg.rodape - hRod)
    const paginas = paginar(itens, medidor.current, limite - topo)
    const secoes: Record<string, number> = {}
    paginas.forEach((ps, n) => ps.forEach((p) => {
      const it = itens[p.i]
      if (it.k === 'p' && it.secao && !(it.secao.id in secoes)) secoes[it.secao.id] = n + 1
      if (it.k === 'tabela') for (const l of it.linhas) for (const c of l.celulas) for (const x of c.itens) if (x.k === 'p' && x.secao && !(x.secao.id in secoes)) secoes[x.secao.id] = n + 1
    }))
    setLeiaute({ paginas, topo, secoes, itens })
  }, [itens, cab, rod, fontesProntas, pg])

  useEffect(() => {
    if (leiaute) aoPaginar?.({ paginas: leiaute.paginas.length, secoes: leiaute.secoes })
  }, [leiaute, aoPaginar])

  useLayoutEffect(() => { if (paginasRef.current) acertarTabs(paginasRef.current) })

  const ctxMedida: Ctx = { ...ctxBase, pagina: 1, paginas: 1, secoes: {} }
  const naMargem = (xs: Item[], ctx: Ctx) => xs.filter((x) => !(x.k === 'forma' || (x.k === 'imagem' && x.flutuante))).map((x, i) => <ItemV key={i} it={x} ctx={ctx} />)
  const flutuantes = (xs: Item[], ctx: Ctx) => xs.map((x, i) => {
    if (x.k === 'forma') return <FormaV key={`f${i}`} x={x} ctx={ctx} />
    if (x.k === 'imagem' && x.flutuante) {
      return <img key={`f${i}`} className={`mf-flutuante${x.flutuante.atras ? ' mf-atras' : ''}`} alt={x.alt} src={srcDe(ctx, x.src)}
        style={{ left: `${x.flutuante.x}pt`, top: `${x.flutuante.y}pt`, width: `${x.largura}pt`, height: `${x.altura}pt`, opacity: x.flutuante.opacidade }} />
    }
    return null
  })

  return (
    <div className={`mf-raiz${mostrarOrigem ? ' mf-com-origem' : ''}${marcarIA ? ' mf-marca-ia' : ''}`}>
      {/* Medição: tudo desenhado uma vez, na largura do texto, sem escala. */}
      <div className="mf-medidor" aria-hidden="true" style={{ width: `${larg}pt` }}>
        <div ref={medidor} style={{ width: `${larg}pt` }}>
          {itens.map((it, i) => it.k === 'forma' || (it.k === 'imagem' && it.flutuante) ? null : <div key={i} data-i={i}><ItemV it={it} ctx={ctxMedida} /></div>)}
        </div>
        <div ref={medCab} style={{ width: `${larg}pt`, display: 'flow-root' }}>{naMargem(cab, ctxMedida)}</div>
        <div ref={medRod} style={{ width: `${larg}pt`, display: 'flow-root' }}>{naMargem(rod, ctxMedida)}</div>
      </div>

      <div ref={paginasRef} className="mf-paginas" style={{ zoom: escala }}>
        {leiaute?.paginas.map((pecas, n) => {
          const ctx: Ctx = { ...ctxBase, pagina: n + 1, paginas: leiaute.paginas.length, secoes: leiaute.secoes }
          return (
            <div key={n} className="mf-pagina" data-pagina={n + 1} style={{ width: `${pg.largura}pt`, height: `${pg.altura}pt` }}>
              {m.marcaDagua && (
                <img className="mf-flutuante mf-atras" alt="" src={srcDe(ctx, m.marcaDagua.src)} style={{
                  left: `${m.marcaDagua.flutuante?.x ?? (pg.largura - m.marcaDagua.largura) / 2}pt`, top: `${m.marcaDagua.flutuante?.y ?? (pg.altura - m.marcaDagua.altura) / 2}pt`,
                  width: `${m.marcaDagua.largura}pt`, height: `${m.marcaDagua.altura}pt`, opacity: m.marcaDagua.flutuante?.opacidade ?? 0.15 }} />
              )}
              {pg.borda && (
                <div className="mf-moldura" style={{ left: `${pg.borda.distancia}pt`, top: `${pg.borda.distancia}pt`, right: `${pg.borda.distancia}pt`, bottom: `${pg.borda.distancia}pt`,
                  borderTop: tracoCss(pg.borda.topo), borderBottom: tracoCss(pg.borda.base), borderLeft: tracoCss(pg.borda.esquerda), borderRight: tracoCss(pg.borda.direita) }} />
              )}
              {flutuantes(cab, ctx)}
              {flutuantes(rod, ctx)}
              {flutuantes(pecas.map((p) => leiaute.itens[p.i]), ctx)}
              <div className="mf-cabecalho" style={{ top: `${pg.cabecalho}pt`, left: `${pg.margens.esquerda}pt`, width: `${larg}pt` }}>{naMargem(cab, ctx)}</div>
              <div className="mf-corpo" style={{ top: `${leiaute.topo}pt`, left: `${pg.margens.esquerda}pt`, width: `${larg}pt` }}>
                {agrupar(pecas, leiaute.itens).map((bloco, k) => bloco.grupo
                  ? <GrupoV key={k} g={bloco.grupo} topo={bloco.abre} base={bloco.fecha}>{bloco.pecas.map((p) => <ItemV key={`${p.i}-${p.fatia?.de ?? 0}`} it={leiaute.itens[p.i]} ctx={ctx} fatia={p.fatia} linhas={p.linhas} topo={p.topo} />)}</GrupoV>
                  : bloco.pecas.map((p) => <ItemV key={`${p.i}-${p.fatia?.de ?? 0}-${p.linhas?.[0] ?? 0}`} it={leiaute.itens[p.i]} ctx={ctx} fatia={p.fatia} linhas={p.linhas} topo={p.topo} />))}
              </div>
              <div className="mf-rodape" style={{ bottom: `${pg.rodape}pt`, left: `${pg.margens.esquerda}pt`, width: `${larg}pt` }}>{naMargem(rod, ctx)}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Peças seguidas da mesma caixa de bordas viram um bloco só na página. */
function agrupar(pecas: Peca[], itens: Item[]) {
  const blocos: { grupo?: Grupo; abre: boolean; fecha: boolean; pecas: Peca[] }[] = []
  for (const p of pecas) {
    const it = itens[p.i]
    if (it.k === 'forma' || (it.k === 'imagem' && it.flutuante)) continue
    const g = 'grupo' in it ? it.grupo : undefined
    const ult = blocos.at(-1)
    if (g && ult?.grupo?.id === g.id) { ult.pecas.push(p); continue }
    blocos.push({ grupo: g, abre: true, fecha: true, pecas: [p] })
  }
  for (const b of blocos) {
    if (!b.grupo) continue
    const prim = b.pecas[0], ult = b.pecas.at(-1)!
    const antes = itens[prim.i - 1] as { grupo?: Grupo } | undefined
    const depois = itens[ult.i + 1] as { grupo?: Grupo } | undefined
    b.abre = !prim.fatia?.continua && antes?.grupo?.id !== b.grupo.id
    b.fecha = !ult.fatia?.segue && depois?.grupo?.id !== b.grupo.id
  }
  return blocos
}

function GrupoV({ g, topo, base, children }: { g: Grupo; topo: boolean; base: boolean; children: ReactNode }) {
  const bl = espessura(g.bordas.esquerda), br = espessura(g.bordas.direita)
  return (
    <div style={{
      marginLeft: `${-(g.afastamento + bl)}pt`, marginRight: `${-(g.afastamento + br)}pt`,
      padding: `${topo ? g.afastamentoV ?? g.afastamento : 0}pt ${g.afastamento}pt ${base ? g.afastamentoV ?? g.afastamento : 0}pt`,
      borderLeft: tracoCss(g.bordas.esquerda), borderRight: tracoCss(g.bordas.direita),
      borderTop: topo ? tracoCss(g.bordas.topo) : 'none', borderBottom: base ? tracoCss(g.bordas.base) : 'none',
    }}>{children}</div>
  )
}
