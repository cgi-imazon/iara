// A revisão no papel da própria secretaria.
//
// O .docx do modelo é desenhado como ele é (timbre, fonte, recuo, figuras),
// pelo docx-preview. Em cima dele, o plano (`plano.ts`) diz o que é do caso
// antigo, e esse conteúdo dá lugar ao deste relatório: o React desenha o
// conteúdo novo por PORTAIS dentro do próprio papel, nos lugares certos.
//
// Por que assim, e não uma lista de campos num papel genérico: o fiscal valida
// olhando o relatório que ele reconhece, e foto que ele não vê ele não valida
// (Flávio, 05/10, depois do primeiro teste com relatório real). A tabela "o
// que eu entendi do seu papel" foi rejeitada pelo mesmo motivo.
//
// ⚠ O que se edita aqui é o CONTEÚDO DO CASO, nunca o texto fixo do modelo:
// o arquivo exportado é montado de novo a partir do .docx original
// (`montar.ts`), e edição no texto fixo sumiria sem aviso.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { renderAsync } from 'docx-preview'
import { planejar, type MapaDeSecoes, type Plano } from './plano.ts'
import { valorDe, type Campo } from './tipos.ts'
import { trechos, rotuloDoFato, ocorrenciaDoFato, PROCEDENCIA, type FatoCitado } from './fontes.ts'

export interface FotoDoRelatorio { id: string; url: string; hora: string; quando?: string; texto: string | null; ocorrencia_id: string }
/** Um fato que vai alimentar a seção, mostrado antes de processar. */
export interface FatoPrevia { t: string; de: string; tipo: 'mediu' | 'leu' | 'relatado' }

// O que se arrasta da bancada para o papel: foto para figura, nota ou áudio
// para seção. O tipo vai no próprio formato do arrasto, porque durante o
// arrastar o navegador só deixa ler os tipos, não o dado.
export const ARRASTO_FOTO = 'sumauma/foto'
export const ARRASTO_TRECHO = 'sumauma/trecho'
export interface Decisao { acao: 'texto' | 'branco' | 'tirar' | 'imagem' | 'manter'; texto?: string; imagem?: string }
/** O que o modelo trazia numa seção: os parágrafos tirados, com o índice no plano. */
type Original = { i: number; el: HTMLElement }

interface Estilo { className: string; style: CSSProperties; span: { className: string; style: CSSProperties } }
interface Montagem {
  plano: Plano
  data: HTMLElement | null
  titulo: HTMLElement | null
  rotulos: { chave: string; rotulo: string; el: HTMLElement }[]
  secoes: { i: number; titulo: string; chave: string | null; gabinete: boolean; el: HTMLElement; cabeca: HTMLElement; figuras: number; originais: Original[] }[]
  assinatura: HTMLElement | null
  estilo: { corpo: Estilo; legenda: Estilo; legendaTexto: CSSProperties; figura: Estilo; assinatura: { e: Estilo; texto: string }[]; grupo: number }
}

const camel = (s: string) => s.trim().replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
function estiloReact(css: string | null): CSSProperties {
  const o: Record<string, string> = {}
  for (const d of (css ?? '').split(';')) { const i = d.indexOf(':'); if (i > 0) o[camel(d.slice(0, i))] = d.slice(i + 1).trim() }
  return o as CSSProperties
}
const estiloDe = (p: Element | undefined | null): Estilo => {
  const s = p?.querySelector('span')
  return { className: p?.className ?? '', style: estiloReact(p?.getAttribute('style') ?? ''),
    span: { className: s?.className ?? '', style: estiloReact(s?.getAttribute('style') ?? '') } }
}

/** Prepara o papel desenhado: tira o que é do caso antigo e abre os lugares
 *  onde o conteúdo novo entra. Roda uma vez por arquivo. */
function preparar(raiz: HTMLElement, mapa: MapaDeSecoes | null): Montagem {
  // ⚠ O docx-preview 0.4.1 gera a regra do estilo Normal para o parágrafo
  // (".docx p, p.docx_normal span") e não para o texto: o texto cai na fonte
  // do tema. A regra certa é copiada daqui, com as declarações do próprio
  // arquivo, sem nada de Paragominas.
  const css = [...raiz.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n')
  const normal = /\.docx p, p\.docx_\w+ span\s*\{([^}]*)\}/.exec(css)?.[1]
  if (normal) raiz.insertAdjacentHTML('afterbegin', `<style>.rel-real .docx p span{${normal}}</style>`)

  // Parágrafos e tabelas de primeiro nível, na ordem do arquivo: é a mesma
  // lista que `paragrafosDoXml` monta, inclusive o "vem depois de tabela".
  const pars: HTMLElement[] = [], tabelas: HTMLElement[] = [], aposTabela = new Set<number>()
  let vimTabela = false
  for (const a of raiz.querySelectorAll('article')) for (const e of a.children) {
    if (e.tagName === 'TABLE') { tabelas.push(e as HTMLElement); vimTabela = true }
    else if (e.tagName === 'P') { if (vimTabela) aposTabela.add(pars.length); pars.push(e as HTMLElement); vimTabela = false }
  }
  // O mapa de seções da IA (sistemas híbrido, simples e completo) entra aqui e
  // no `montar.ts` igual: a tela e o arquivo têm que concordar.
  const plano = planejar(pars.map((p, i) => ({ texto: p.textContent ?? '', imagens: p.querySelectorAll('img').length, ...(aposTabela.has(i) ? { aposTabela: true } : {}) })), mapa)
  const pe = plano.papeis
  const corpoModelo = pars.find((p, i) => pe[i] === 'corpo' && (p.textContent ?? '').trim().length > 40)
  // A legenda de CAMPO primeiro, como em `montar.ts`: a do mapa de escritório
  // pode ter outra formatação, e a tela tem que mostrar o que o arquivo terá.
  const legendaModelo = plano.figuras.find((f) => f.campo && f.legenda != null) ?? plano.figuras.find((f) => f.legenda != null)
  const figuraModelo = plano.figuras.find((f) => f.campo) ?? plano.figuras[0]
  const assin = plano.assinatura ? pars.slice(plano.assinatura.de, plano.assinatura.ate).filter((p) => (p.textContent ?? '').trim()) : []
  const estilo = {
    corpo: estiloDe(corpoModelo), legenda: estiloDe(legendaModelo ? pars[legendaModelo.legenda!] : corpoModelo),
    // a descrição da legenda tem formatação própria (itálico em Paragominas):
    // é o trecho mais longo da legenda do modelo
    legendaTexto: estiloReact(legendaModelo ? ([...pars[legendaModelo.legenda!].querySelectorAll('span')]
      .sort((a, b) => (b.textContent ?? '').length - (a.textContent ?? '').length)[0]?.getAttribute('style') ?? '') : ''),
    figura: estiloDe(figuraModelo ? pars[figuraModelo.par] : corpoModelo),
    assinatura: assin.slice(0, plano.assinatura?.grupo ?? 1).map((p) => ({ e: estiloDe(p), texto: (p.textContent ?? '').trim() })),
    grupo: plano.assinatura?.grupo ?? 1,
  }

  const lugar = (tag: 'span' | 'div', cls: string) => { const e = document.createElement(tag); e.className = cls; return e }
  /** Corta o texto do parágrafo em `corte` e põe o lugar novo ali. */
  const abrirNoTexto = (p: HTMLElement, corte: RegExp): HTMLElement => {
    const t = p.textContent ?? ''
    const m = corte.exec(t)
    const span = p.querySelector('span')
    const el = lugar('span', 'rel-lugar')
    if (!m || !span) { p.appendChild(el); return el }
    ;[...p.querySelectorAll('span')].slice(1).forEach((s) => s.remove())
    span.textContent = t.slice(0, m.index)
    span.after(el, document.createTextNode(t.slice(m.index + m[0].length)))
    return el
  }

  const data = plano.data != null ? abrirNoTexto(pars[plano.data], /\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4}/i) : null
  const titulo = plano.titulo != null ? abrirNoTexto(pars[plano.titulo], /\d+\s*\/\s*\d{4}/) : null
  const rotulos = plano.rotulos.map((r) => {
    r.continuacao.forEach((i) => pars[i].remove())
    return { chave: r.chave, rotulo: r.rotulo, el: abrirNoTexto(pars[r.par], /(?<=:)[\s\S]*$/) }
  })
  const secoes: Montagem['secoes'] = []
  plano.secoes.forEach((s, i) => {
    if (!s.chave && !s.gabinete) return
    const figuras = plano.figuras.filter((f) => f.secao === i).length
    const originais = pars.slice(s.de, s.ate).map((p, k) => ({ i: s.de + k, el: p.cloneNode(true) as HTMLElement }))
    for (let j = s.de; j < s.ate; j++) pars[j].remove()
    const el = lugar('div', 'rel-lugar-sec')
    pars[s.par].after(el)
    secoes.push({ i, titulo: s.titulo, chave: s.chave, gabinete: s.gabinete, el, cabeca: pars[s.par], figuras, originais })
  })
  let assinatura: HTMLElement | null = null
  if (plano.assinatura) {
    const ref = pars[plano.assinatura.de]
    assinatura = lugar('div', 'rel-lugar-sec')
    ref.before(assinatura)
    for (let j = plano.assinatura.de; j < plano.assinatura.ate; j++) pars[j].remove()
  }
  // O texto fixo que sobrou se edita direto no papel (Flávio, 07/10). A edição
  // vai para `edicoes` e o `montar.ts` a aplica no arquivo; por isso fica de
  // fora o que tem lugar de conteúdo novo dentro (data, número, rótulos) e o
  // que tem imagem (apagar ali levaria a figura sem o arquivo saber).
  pars.forEach((p, i) => { if (p.isConnected && !p.querySelector('.rel-lugar, img')) marcarEditavel(p, `p:${i}`) })
  tabelas.forEach((t, k) => t.querySelectorAll('p').forEach((p, j) => { if (!p.querySelector('img')) marcarEditavel(p as HTMLElement, `t:${k}:${j}`) }))
  return { plano, data, titulo, rotulos, secoes, assinatura, estilo }
}

function marcarEditavel(p: HTMLElement, chave: string) {
  p.dataset.ed = chave
  p.dataset.orig ??= p.textContent ?? ''
  try { p.contentEditable = 'plaintext-only' } catch { p.contentEditable = 'true' }
  p.spellcheck = false
}

/** Troca o texto mantendo a formatação do primeiro trecho, como o arquivo. */
function definirTexto(p: HTMLElement, texto: string) {
  const spans = [...p.querySelectorAll('span')]
  if (!spans.length) { p.textContent = texto; return }
  spans.slice(1).forEach((x) => x.remove())
  spans[0].textContent = texto
}

/** Os parágrafos que o modelo trazia numa seção, desenhados de novo. */
function Originais({ nos, editavel, className }: { nos: Original[]; editavel: boolean; className: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current!.replaceChildren(...nos.map(({ i, el }) => {
      const c = el.cloneNode(true) as HTMLElement
      if (editavel && !c.querySelector('img')) marcarEditavel(c, `p:${i}`)
      return c
    }))
  }, [nos, editavel])
  return <div ref={ref} className={className} />
}

// ------------------------------------------------------------------ props --
interface Props {
  arquivo: ArrayBuffer
  campos: Campo[]
  fotos: FotoDoRelatorio[]
  /** As fotos fora do papel, para pôr de volta. */
  fotosFora: FotoDoRelatorio[]
  equipe: { nome: string; matricula: string | null }[]
  data: string
  decisoes: Record<string, Decisao>
  aoSalvar: (c: Campo) => void
  aoDecidir: (chave: string, d: Decisao | null, lembrar: boolean) => void
  aoOrdenarFotos: (ids: string[]) => void
  /** Foto solta no papel, vinda da bancada ou de outra figura: entra na
   *  posição `j` (nulo: no fim). */
  aoSoltarFoto: (id: string, j: number | null) => void
  /** Nota ou áudio solto numa seção de prosa. */
  aoSoltarTrecho: (registroId: string, secao: string) => void
  /** Antes de processar: os fatos que cada seção vai usar. */
  previa: Record<string, FatoPrevia[]>
  /** Seções escritas para outra seleção de ocorrências. */
  desatualizadas: Set<string>
  aoRefazer: (secao: string) => void
  refazendo: string | null
  /** Ocorrência sob o mouse na bancada: o papel acende o que veio dela. */
  foco: string | null
  aoContar?: (lacunas: number) => void
  /** Texto fixo do modelo editado no papel, por chave (`p:3`, `t:0:5`). */
  edicoes: Record<string, string>
  aoEditarFixo: (chave: string, texto: string | null) => void
  /** Abrir de perto o registro de onde um fato saiu (foto, áudio, nota, papel). */
  aoVerRegistro: (registroId: string) => void
  /** Papel de cada seção decidido pela IA, por título (teste de integração).
   *  Nulo: só a palavra-chave decide, como sempre. */
  mapa?: MapaDeSecoes | null
}

type Aberto = { tipo: 'campo' | 'lacuna' | 'foto' | 'prosa' | 'fonte'; chave: string; x: number; y: number; extra?: number; fatos?: FatoCitado[] }

/** Link do Word vira `href` do jeito que veio no arquivo, inclusive
 *  `javascript:`. No papel ninguém navega: fica só o que é endereço comum. */
export function desarmarLinks(raiz: HTMLElement) {
  for (const a of raiz.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (!/^(https?:|mailto:|#)/i.test(href.trim())) a.removeAttribute('href')
  }
}

export function PapelReal(props: Props) {
  const { arquivo, campos, fotos, fotosFora, equipe, data, decisoes, aoSalvar, aoDecidir, aoOrdenarFotos,
    aoSoltarFoto, aoSoltarTrecho, previa, desatualizadas, aoRefazer, refazendo, foco, aoContar, edicoes, aoEditarFixo, aoVerRegistro, mapa = null } = props
  const caixa = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [m, setM] = useState<Montagem | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<Aberto | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [arrasto, setArrasto] = useState<string | null>(null)
  const [alvo, setAlvo] = useState<string | null>(null)
  const [escala, setEscala] = useState(1)

  // O papel encolhe para caber na largura que sobra ao lado da bancada: A4 a
  // 96 dpi tem 794 px, e a bancada larga deixa menos que isso num notebook.
  useLayoutEffect(() => {
    const c = caixa.current
    if (!c || !m) return
    const medir = () => {
      const pagina = host.current?.querySelector('section.docx') as HTMLElement | null
      if (!pagina) return
      setEscala(Math.min(1, (c.clientWidth - 24) / (pagina.offsetWidth + 8)))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(c)
    return () => ro.disconnect()
  }, [m])

  useEffect(() => {
    aoContar?.(caixa.current?.querySelectorAll('.rel-lac, .rel-bloco-lac, .rel-fig-lac').length ?? 0)
  })

  const [verOriginal, setVerOriginal] = useState<Set<number>>(new Set())
  // O que já foi editado aparece editado, inclusive depois de recarregar.
  useEffect(() => {
    if (!m) return
    for (const el of caixa.current!.querySelectorAll<HTMLElement>('[data-ed]')) {
      const chave = el.dataset.ed!
      const v = edicoes[chave] ?? el.dataset.orig ?? ''
      if (document.activeElement !== el && el.textContent !== v) definirTexto(el, v)
      el.classList.toggle('rel-editado', edicoes[chave] !== undefined)
    }
  }, [m, edicoes, decisoes, verOriginal])

  // Salvar ao sair do parágrafo; Enter sai em vez de quebrar a linha (o
  // arquivo não teria como guardar a quebra no lugar certo).
  const prosaAtual = useRef<Record<string, { c: Campo; v: string }>>({})
  const editar = useRef(aoEditarFixo); editar.current = aoEditarFixo
  const salvarProsa = useRef(aoSalvar); salvarProsa.current = aoSalvar
  useEffect(() => {
    const c = caixa.current
    if (!c || !m) return
    const sair = (e: FocusEvent) => {
      const alvo = e.target as HTMLElement
      const fixo = alvo.closest?.('[data-ed]') as HTMLElement | null
      if (fixo) { const v = fixo.textContent ?? ''; editar.current(fixo.dataset.ed!, v === fixo.dataset.orig ? null : v); return }
      const prosa = alvo.closest?.('[data-prosa]') as HTMLElement | null
      if (!prosa) return
      const chave = prosa.dataset.prosa!
      const atual = prosaAtual.current[chave]
      if (!atual) return
      const novo = [...c.querySelectorAll<HTMLElement>(`[data-prosa="${chave}"]`)].map((p) => {
        const x = p.cloneNode(true) as HTMLElement
        x.querySelectorAll('.rel-etq, .rel-fonte').forEach((e) => e.remove())
        return (x.textContent ?? '').trim()
      }).filter(Boolean).join('\n\n')
      if (novo !== atual.v.trim()) salvarProsa.current({ ...atual.c, valor_manual: novo, aprovado: false })
    }
    const tecla = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === 'Enter' && t.closest?.('[data-ed], [data-prosa]')) { e.preventDefault(); t.blur() }
    }
    c.addEventListener('focusout', sair)
    c.addEventListener('keydown', tecla)
    return () => { c.removeEventListener('focusout', sair); c.removeEventListener('keydown', tecla) }
  }, [m])

  // soltar: foto em figura, nota ou áudio em seção
  const tipoDo = (e: React.DragEvent) => e.dataTransfer.types.includes(ARRASTO_FOTO) ? 'foto' : e.dataTransfer.types.includes(ARRASTO_TRECHO) ? 'trecho' : null
  const aceitar = (tipo: 'foto' | 'trecho', chave: string) => ({
    onDragOver: (e: React.DragEvent) => { if (tipoDo(e) !== tipo) return; e.preventDefault(); if (alvo !== chave) setAlvo(chave) },
    onDragLeave: () => setAlvo((a) => (a === chave ? null : a)),
    onDrop: (e: React.DragEvent) => {
      if (tipoDo(e) !== tipo) return
      e.preventDefault(); setAlvo(null); setArrasto(null)
      const id = e.dataTransfer.getData(tipo === 'foto' ? ARRASTO_FOTO : ARRASTO_TRECHO)
      if (!id) return
      if (tipo === 'foto') aoSoltarFoto(id, chave === 'fim' ? null : Number(chave.slice(4)))
      else aoSoltarTrecho(id, chave.slice(4))
    },
  })

  useLayoutEffect(() => {
    let vivo = true
    const alvo = host.current!
    alvo.innerHTML = ''; setM(null); setErro(null)
    // ⚠ `renderAltChunks: false`: o padrão do docx-preview desenha a página da
    // web embutida num Word (altChunk) num iframe SEM sandbox, com a origem do
    // Iara e a sessão de quem abriu (revisão de 20/10/2026, WEB-01).
    renderAsync(arquivo.slice(0), alvo, undefined, { inWrapper: true, breakPages: true, experimental: true, ignoreLastRenderedPageBreak: true, renderAltChunks: false })
      .then(() => { if (vivo) { desarmarLinks(alvo); setM(preparar(alvo, mapa)) } })
      .catch((e) => { if (vivo) setErro(String(e)) })
    return () => { vivo = false }
  }, [arquivo, JSON.stringify(mapa)]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const fora = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.rel-balao, .rel-marca')) setAberto(null) }
    document.addEventListener('click', fora)
    return () => document.removeEventListener('click', fora)
  }, [])

  const campo = (chave: string) => campos.find((c) => c.chave === chave)
  const abrir = (tipo: Aberto['tipo'], chave: string, ev: React.MouseEvent, extra?: number, fatos?: FatoCitado[]) => {
    ev.stopPropagation()
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
    const b = caixa.current!.getBoundingClientRect()
    setAberto({ tipo, chave, extra, fatos, x: Math.max(0, Math.min(r.left - b.left, b.width - 370)), y: r.bottom - b.top + 8 })
  }

  const P = (e: Estilo, filhos: ReactNode, chave?: string | number, cls = '') => (
    <p key={chave} className={`${e.className} ${cls}`} style={e.style}><span className={e.span.className} style={e.span.style}>{filhos}</span></p>
  )

  /** Valor medido ou lido; sem valor, lacuna amarela. */
  const Marca = ({ chave, rotulo }: { chave: string; rotulo: string }) => {
    const c = campo(chave)
    const v = c ? valorDe(c) : null
    const leu = c && c.escolhido != null && c.candidatos[c.escolhido]?.procedencia === 'leu'
    if (v == null) {
      const n = c?.candidatos.length ?? 0
      return <span className="rel-marca rel-lac" onClick={(e) => abrir('campo', chave, e)}>{n > 1 ? `escolher ${rotulo.toLowerCase()}` : rotulo.toLowerCase()}</span>
    }
    return <span className={`rel-marca ${leu ? 'rel-leu' : 'rel-med'} ${c?.valor_manual ? 'rel-cor' : ''}`} onClick={(e) => abrir('campo', chave, e)}>{v}</span>
  }

  if (erro) return <div className="rel-erro">Não consegui desenhar o modelo: {erro}</div>

  const s = m?.estilo
  const textoDe = (t: string) => t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  const fotoAtual = aberto?.tipo === 'foto' ? fotos[aberto.extra!] : null

  return (
    <div className="rel-real" ref={caixa}>
      <div ref={host} style={{ zoom: escala }} />
      {m && s && <>
        {m.data && createPortal(<span className="rel-marca rel-med" title="data de hoje">{data}</span>, m.data)}
        {m.titulo && createPortal(<><Marca chave="numero_relatorio" rotulo="nº" />/{data.slice(-4)}</>, m.titulo)}
        {m.rotulos.map((r) => createPortal(<> <Marca chave={r.chave} rotulo={r.rotulo} /></>, r.el, r.chave))}

        {m.secoes.map((sec) => {
          if (sec.chave) {
            const c = campo(sec.chave)
            const v = c ? valorDe(c) : null
            const ok = !!c?.aprovado
            const fatos = previa[sec.chave] ?? []
            if (c && v != null) prosaAtual.current[sec.chave] = { c, v }
            // O texto redigido, quando ninguém mexeu nele, vem com a origem de
            // cada frase: o candidato guarda o texto marcado e os fatos.
            const cand = c && !c.valor_manual ? c.candidatos.find((k) => k.valor === v && k.marcado) : undefined
            const citado = cand?.marcado && cand.fatos?.length ? trechos(cand.marcado) : null
            const versao = v ? `${v.length}:${v.slice(0, 16)}:${v.slice(-16)}` : ''
            return createPortal(<div className={`rel-regiao ${alvo === `sec:${sec.chave}` ? 'alvo' : ''}`} {...aceitar('trecho', `sec:${sec.chave}`)}>
              {v != null && desatualizadas.has(sec.chave) && <div className="rel-desatualizado">
                <span>Escrita para outra seleção de ocorrências.</span>
                <button disabled={refazendo != null} onClick={() => aoRefazer(sec.chave!)}>{refazendo === sec.chave ? 'Refazendo...' : 'Refazer esta seção · ~US$ 0,02'}</button>
              </div>}
              {v == null
                ? <div className="rel-previa">
                    <div className="q">Será redigida ao processar, a partir de:</div>
                    {fatos.length
                      ? <div className="fatos">{fatos.map((f, j) => <span key={j} className={`rel-fato ${f.tipo}`} title={f.de}>{f.t}</span>)}</div>
                      : <div className="vazio">nenhuma ocorrência escolhida ainda</div>}
                    {sec.originais.some((o) => (o.el.textContent ?? '').trim()) && <button className="rel-link rel-ver-original" onClick={() => setVerOriginal((x) => {
                      const n = new Set(x); if (n.has(sec.i)) n.delete(sec.i); else n.add(sec.i); return n })}>
                      {verOriginal.has(sec.i) ? 'esconder o que o modelo trazia' : 'ver o que o modelo trazia aqui'}</button>}
                    {verOriginal.has(sec.i) && <Originais nos={sec.originais} editavel={false} className="rel-originais consulta" />}
                  </div>
                : editando === sec.chave
                  ? <div className="rel-editor" key="e">
                      <textarea defaultValue={v} id={`ed-${sec.chave}`} rows={Math.max(6, v.length / 90)} />
                      <button className="rel-primario" onClick={() => {
                        const t = (document.getElementById(`ed-${sec.chave}`) as HTMLTextAreaElement).value
                        aoSalvar({ ...c!, valor_manual: t, aprovado: true }); setEditando(null)
                      }}>Salvar e aprovar</button>
                      <button onClick={() => setEditando(null)}>Cancelar</button>
                    </div>
                  : (citado ?? textoDe(v).map((t) => [{ texto: t, fatos: [] as number[] }])).map((partes, j) => (
                      <p key={`${versao}:${j}`} className={`${s.corpo.className} ${ok ? '' : 'rel-prosa-nova'}`} style={s.corpo.style}
                        data-prosa={sec.chave!} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false}>
                        <span className={s.corpo.span.className} style={s.corpo.span.style}>{j === 0 && (
                          <span className={`rel-marca rel-etq ${ok ? 'ok' : ''}`} contentEditable={false} onClick={(e) => abrir('prosa', sec.chave!, e)}>
                            {ok ? 'aprovado' : 'ler e aprovar'}</span>)}
                          {partes.map((pt, k) => <span key={k}>{pt.texto}{pt.fatos.length > 0 && (
                            <sup className="rel-marca rel-fonte" contentEditable={false} title="de onde veio esta frase"
                              onClick={(e) => abrir('fonte', sec.chave!, e, undefined, pt.fatos.map((n) => cand!.fatos!.find((f) => f.n === n)).filter((f): f is FatoCitado => !!f))}>
                              {pt.fatos.join(',')}</sup>)}</span>)}</span></p>))}
              {sec.chave === 'constatacoes' && <div onDragOver={(e) => e.stopPropagation()} onDrop={(e) => e.stopPropagation()}>
                {fotos.map((f, j) => (
                  <div key={f.id} className={`rel-fig ${arrasto === f.id ? 'arrastando' : ''} ${alvo === `fig:${j}` ? 'alvo' : ''} ${foco === f.ocorrencia_id ? 'rel-foco' : ''}`}
                    {...aceitar('foto', `fig:${j}`)}>
                    {P(s.figura, <img src={f.url} alt={f.texto ?? ''} draggable className="rel-marca rel-foto"
                      onDragStart={(e) => { e.dataTransfer.setData(ARRASTO_FOTO, f.id); e.dataTransfer.effectAllowed = 'move'; setArrasto(f.id) }}
                      onDragEnd={() => setArrasto(null)}
                      onClick={(e) => abrir('foto', f.id, e, j)} />, 'i')}
                    <p className={s.legenda.className} style={s.legenda.style}>
                      <span className={s.legenda.span.className} style={s.legenda.span.style}>Figura {j + 1}:</span>{' '}
                      <span className="rel-med" style={s.legendaTexto}>{f.texto || 'Registro fotográfico'}</span>.</p>
                  </div>
                ))}
                <div className={`rel-solta ${alvo === 'fim' ? 'alvo' : ''}`} {...aceitar('foto', 'fim')}>
                  {fotos.length
                    ? `Solte uma foto aqui para acrescentar figura. As ${fotos.length} acima estão em ordem de hora; arraste para trocar.`
                    : 'As fotos das ocorrências escolhidas entram aqui, uma figura cada.'}
                </div>
                {fotosFora.length > 0 && <div className="rel-fora">
                  {fotosFora.length} {fotosFora.length > 1 ? 'fotos fora' : 'foto fora'} do papel:
                  {fotosFora.map((f) => <img key={f.id} src={f.url} title={`${f.hora} · voltar para o papel`}
                    onClick={() => aoSoltarFoto(f.id, null)} />)}
                </div>}
              </div>}
            </div>, sec.el, sec.i)
          }
          // seção de escritório
          const chave = `secao:${sec.titulo}`
          const d = decisoes[chave]
          sec.cabeca.classList.toggle('rel-tirada', d?.acao === 'tirar')
          if (d?.acao === 'manter') return createPortal(<>
            <div className="rel-mantido"><span className="rel-marca rel-etq ok" onClick={(e) => abrir('lacuna', chave, e)}>texto do modelo, mantido</span>
              <span>clique no texto para editar</span></div>
            <Originais nos={sec.originais} editavel className="rel-originais" />
          </>, sec.el, sec.i)
          return createPortal(<>
            {d?.acao === 'tirar'
              ? <div className="rel-retirada">seção "{sec.titulo.toLowerCase()}" fora do relatório · <button className="rel-link" onClick={() => aoDecidir(chave, null, false)}>pôr de volta</button></div>
              : d?.acao === 'texto' && d.texto
                ? textoDe(d.texto).map((t, j) => P(s.corpo, <>{j === 0 && <span className="rel-marca rel-etq ok" onClick={(e) => abrir('lacuna', chave, e)}>escrito por você</span>}{t}</>, j))
                : d?.acao === 'branco'
                  ? P(s.corpo, <span className="rel-marca" onClick={(e) => abrir('lacuna', chave, e)}>______________________________</span>, 'b')
                  : <div className="rel-marca rel-bloco-lac" onClick={(e) => abrir('lacuna', chave, e)}>
                      <b>Lacuna.</b> "{sec.titulo.toLowerCase()}" é trabalho de escritório: o aparelho não tem esse dado.
                      Clique para escrever, manter o texto do modelo, deixar a linha em branco ou tirar a seção.</div>}
            {d?.acao !== 'tirar' && Array.from({ length: sec.figuras }, (_, j) => {
              const cf = `figura:${sec.titulo}:${j}`
              const df = decisoes[cf]
              if (df?.acao === 'tirar') return null
              return df?.acao === 'imagem' && df.imagem
                ? <div key={cf}>{P(s.figura, <img src={df.imagem} className="rel-marca rel-foto" onClick={(e) => abrir('lacuna', cf, e)} />, 'i')}</div>
                : <div key={cf} className="rel-marca rel-fig-lac" onClick={(e) => abrir('lacuna', cf, e)}>
                    <b>Figura de escritório</b><span>o aparelho não tem imagem para este lugar</span></div>
            })}
          </>, sec.el, sec.i)
        })}

        {m.assinatura && createPortal(<>{(equipe.length ? equipe : [{ nome: '______________', matricula: null }]).map((p, i) =>
          <div key={i} className="rel-assina">{s.assinatura.map(({ e, texto }, j) => P(e,
            j === 0 ? <span className="rel-med">{p.nome}</span>
              : j === s.grupo - 1 ? <span className="rel-med">Mat. {p.matricula ?? '______'}</span>
              : texto, j))}</div>)}</>, m.assinatura)}
      </>}

      {aberto && <div className="rel-balao" style={{ left: aberto.x, top: aberto.y }}>
        {aberto.tipo === 'campo' && <BalaoCampo campo={campo(aberto.chave)} chave={aberto.chave} aoSalvar={(c) => { aoSalvar(c); setAberto(null) }} />}
        {aberto.tipo === 'prosa' && (() => { const c = campo(aberto.chave)!; return <>
          <div className="q2">{c.aprovado ? 'Texto aprovado' : 'Texto redigido pela IA'}</div>
          <div className="rel-dica" style={{ marginBottom: 10 }}>Escrito só com os fatos desta seção. O que veio de nota ou áudio sai como relatado. Os números depois de cada frase dizem de onde ela veio: clique neles para conferir. Leia antes de aprovar.</div>
          <button className="rel-primario" onClick={() => { aoSalvar({ ...c, aprovado: !c.aprovado }); setAberto(null) }}>{c.aprovado ? 'Desfazer aprovação' : 'Aprovar texto'}</button>{' '}
          <button onClick={() => { setEditando(aberto.chave); setAberto(null) }}>Editar</button>
        </> })()}
        {aberto.tipo === 'fonte' && aberto.fatos && <>
          <div className="q2">De onde veio esta frase</div>
          {aberto.fatos.length === 0 && <div className="rel-dica">A redação citou um fato que não estava na lista. Trate a frase como sem fonte.</div>}
          {aberto.fatos.map((f) => <div key={f.n} className={`rel-fonte-item ${f.procedencia}`}>
            <div className="v">{rotuloDoFato(f, false)}</div>
            <div className="de">{PROCEDENCIA[f.procedencia] ?? f.procedencia} · {f.de}{ocorrenciaDoFato(f) ? ` · ocorrência de ${ocorrenciaDoFato(f)}` : ''}</div>
            {f.registro && <button className="rel-link" onClick={() => { aoVerRegistro(f.registro!); setAberto(null) }}>ver a origem</button>}
          </div>)}
        </>}
        {aberto.tipo === 'lacuna' && <BalaoLacuna chave={aberto.chave} decisao={decisoes[aberto.chave]}
          aoDecidir={(d, l) => { aoDecidir(aberto.chave, d, l); setAberto(null) }} />}
        {aberto.tipo === 'foto' && fotoAtual && <>
          <div className="q2">Figura {aberto.extra! + 1}</div>
          <div className="rel-dica">{fotoAtual.hora}{fotoAtual.texto ? ` · ${fotoAtual.texto}` : ''}. Arraste a foto para mudar de lugar.</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <button disabled={aberto.extra === 0} onClick={() => { const ids = fotos.map((x) => x.id); const j = aberto.extra!;
              [ids[j - 1], ids[j]] = [ids[j], ids[j - 1]]; aoOrdenarFotos(ids); setAberto(null) }}>subir</button>
            <button disabled={aberto.extra === fotos.length - 1} onClick={() => { const ids = fotos.map((x) => x.id); const j = aberto.extra!;
              [ids[j + 1], ids[j]] = [ids[j], ids[j + 1]]; aoOrdenarFotos(ids); setAberto(null) }}>descer</button>
            <button onClick={() => { aoOrdenarFotos(fotos.filter((x) => x.id !== fotoAtual.id).map((x) => x.id)); setAberto(null) }}>tirar do papel</button>
          </div>
        </>}
      </div>}
    </div>
  )
}

function BalaoCampo({ campo, chave, aoSalvar }: { campo: Campo | undefined; chave: string; aoSalvar: (c: Campo) => void }) {
  const base: Campo = campo ?? { chave, candidatos: [], escolhido: null, valor_manual: null, aprovado: false }
  const [meu, setMeu] = useState(base.valor_manual ?? '')
  return <>
    {base.candidatos.length > 0 && <div className="rel-dica" style={{ marginBottom: 6 }}>De onde veio:</div>}
    {base.candidatos.map((c, i) => (
      <button key={i} className={`rel-op ${base.escolhido === i && !base.valor_manual ? 'on' : ''}`}
        onClick={() => aoSalvar({ ...base, escolhido: i, valor_manual: null })}>
        <span className="v">{c.valor}</span><span className="de">{c.de}</span></button>
    ))}
    {base.candidatos.length === 0 && <div className="rel-dica" style={{ marginBottom: 8 }}>Nenhuma fonte alcança este campo. Escreva, ou ele sai em branco no papel.</div>}
    <input className="rel-campo" type="text" value={meu} onChange={(e) => setMeu(e.target.value)} placeholder="escrever outro valor" />
    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
      <button className="rel-primario" disabled={!meu.trim()} onClick={() => aoSalvar({ ...base, valor_manual: meu.trim() })}>Usar este</button>
      {base.valor_manual && <button onClick={() => aoSalvar({ ...base, valor_manual: null })}>Voltar ao medido</button>}
    </div>
  </>
}

function BalaoLacuna({ chave, decisao, aoDecidir }: { chave: string; decisao?: Decisao; aoDecidir: (d: Decisao | null, lembrar: boolean) => void }) {
  const figura = chave.startsWith('figura:')
  const [texto, setTexto] = useState(decisao?.texto ?? '')
  const [lembrar, setLembrar] = useState(true)
  return <>
    <div className="q2">{figura ? 'Figura de escritório' : chave.replace('secao:', '')}</div>
    {figura
      ? <label className="rel-primario" style={{ display: 'inline-block', cursor: 'pointer', marginBottom: 8 }}>Subir imagem
          <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (!f) return
            const r = new FileReader(); r.onload = () => aoDecidir({ acao: 'imagem', imagem: String(r.result) }, false); r.readAsDataURL(f) }} /></label>
      : <><textarea className="rel-campo" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escrever agora" style={{ width: '100%' }} />
          <button className="rel-primario" disabled={!texto.trim()} onClick={() => aoDecidir({ acao: 'texto', texto: texto.trim() }, false)}>Salvar texto</button>{' '}
          <button onClick={() => aoDecidir({ acao: 'branco' }, lembrar)}>Linha em branco</button>{' '}
          <button onClick={() => aoDecidir({ acao: 'manter' }, lembrar)}>Manter o texto do modelo</button>{' '}</>}
    <button onClick={() => aoDecidir({ acao: 'tirar' }, lembrar)}>Tirar {figura ? 'a figura' : 'a seção'}</button>
    <label className="rel-dica" style={{ display: 'flex', gap: 6, marginTop: 10 }}>
      <input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />
      Fazer igual nos próximos relatórios deste modelo (vale para "em branco", "manter" e "tirar")
    </label>
  </>
}
