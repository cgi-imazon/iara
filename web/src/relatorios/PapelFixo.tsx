// O lado direito da Bancada quando a secretaria tem modelo fixo (`modelos/`).
//
// Decisão do Flávio (08/10): o relatório sai no papel da secretaria recriado à
// mão; (13/10) o molde é o papel SEM o caso; (14/10) todo texto gerado por IA
// fica claro na tela, em lilás, e precisa ser aprovado antes de sair no
// .docx. A tela e o arquivo leem a mesma descrição (`modelos/LEIA-ME.md`).
//
// (14/10, Bancada enxuta) O papel é o centro: uma barra numa linha só, a
// legenda das cores atrás de um "?", e a edição acontece NO papel: clicar num
// lugar abre o editor ali mesmo, logo abaixo do trecho. As Dicas são um botão
// flutuante no pé da tela que abre uma gaveta por cima do papel (`Dicas.tsx`),
// com marcadores numerados na margem.
//
// O que se grava fica em `relatorio_campo` (ver `fixo.ts`).

import { mensagemDeErro } from '../erro.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Papel from './modelos/Papel.tsx'
import { MODELOS, dadosDoApp, fatosDoSlot, gerarDocx, lacunas, resolver, type FotoEntrada, type Modelo, type Resolvido } from './modelos/index.ts'
import type { Fato, Leituras, Pacote, SecaoDeProsa } from './razao.ts'
import type { Campo } from './tipos.ts'
import type { FotoDoRelatorio } from './PapelReal.tsx'
import { rotuloDoFato } from './fontes.ts'
import * as api from './api.ts'
import { meuPerfil } from '../dados.ts'
import { IA_DO_PAPEL } from './orquestrar.ts'
import { chaveFigura, chaveLista, chaveSlot, entradaDosCampos, iaParaConferir, prosaDoCampo, slotsDeFigura } from './fixo.ts'
import { aplicarSugestao, nota, pontos, sugestoesValidas, type SugestaoIA } from './dicas.ts'
import { BotaoDicas, GavetaDicas, Marcadores, type Dica } from './Dicas.tsx'

type Foto = FotoDoRelatorio & { caminho: string }

const LARGURA_A4 = 794 // px a 96 ppp
const LARGURA_EDITOR = 440
const usd = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const vazio = (chave: string, valor_manual: string | null): Campo => ({ chave, candidatos: [], escolhido: null, valor_manual, aprovado: false })
const lerFigura = (c: Campo | undefined): api.FiguraGuardada | null => { try { return c?.valor_manual ? JSON.parse(c.valor_manual) : null } catch { return null } }

/** O que as Dicas guardam no relatório: o "agora não" e a última revisão com IA. */
interface EstadoDicas { agoraNao: string[]; ia: SugestaoIA[]; iaEm: string | null; aceitas: string[] }
const CHAVE_DICAS = 'dicas'
const lerDicas = (c: Campo | undefined): EstadoDicas => {
  try { return { agoraNao: [], ia: [], iaEm: null, aceitas: [], ...(c?.valor_manual ? JSON.parse(c.valor_manual) : {}) } } catch { return { agoraNao: [], ia: [], iaEm: null, aceitas: [] } }
}

/** A legenda das cores de origem: as mesmas do `papel.css`. */
const LEGENDA: { rotulo: string; dica: string; cls: string }[] = [
  { rotulo: 'aplicativo', dica: 'dado que o aplicativo coletou nas ocorrências', cls: 'app' },
  { rotulo: 'IA: aprovar', dica: 'texto redigido pela IA que ainda não foi aprovado', cls: 'ia' },
  { rotulo: 'IA aprovada', dica: 'texto da IA lido e aprovado', cls: 'iaok' },
  { rotulo: 'escrito aqui', dica: 'o que alguém escreveu ou escolheu nesta revisão', cls: 'man' },
  { rotulo: '[a preencher]', dica: 'o escritório completa', cls: 'esc' },
]

export function PapelFixo(props: {
  modelo: Modelo
  campos: Campo[]
  pacote: Pacote
  leituras: Leituras
  /** Os fatos de cada seção da razão (o que a redação recebe): a revisão usa. */
  porSecao: Record<SecaoDeProsa, Fato[]>
  fotos: Foto[]
  tenantId: string | null
  nome: string
  temOcorrencias: boolean
  /** Rascunho de demonstração do tour: nada chama IA nem baixa arquivo. */
  demo?: boolean
  /** A coluna de ocorrências recolhida: a barra mostra um atalho para ela. */
  ocorrencias?: { n: number; aoAbrir: () => void; aoVoltar: () => void; salvo: string } | null
  processando: boolean
  estimado: number
  aoProcessar: () => void
  aoRefazer: (slot: string) => Promise<void>
  refazendo: string | null
  garantirRascunho: () => Promise<string>
  salvar: (c: Campo) => Promise<void>
  aoTrocarModelo: () => void
  /** Quem vê mais de um município testa o template de outra secretaria. */
  outros?: { atual: string | null; aoTrocar: (k: string) => void } | null
  aoVerRegistro: (id: string) => void
  avisar: (t: string) => void
  aoErro: (t: string) => void
  aoExportado: (completo: boolean) => void
}) {
  const { modelo: m, campos, pacote, leituras, fotos } = props
  const [autor, setAutor] = useState<string | null>(null)
  useEffect(() => { void meuPerfil().then((p) => setAutor(p?.nome ?? null)) }, [])
  const [origem, setOrigem] = useState(true)
  const [legenda, setLegenda] = useState(false)
  const [menuModelo, setMenuModelo] = useState(false)
  const [editando, setEditando] = useState<{ id: string; top: number; left: number } | null>(null)
  const [exportando, setExportando] = useState(false)
  const paginacao = useRef<Record<string, number>>({})
  const raiz = useRef<HTMLDivElement>(null)

  // A folha cabe na coluna: a escala acompanha a largura (nunca maior que 1).
  const caixa = useRef<HTMLDivElement>(null)
  const [escala, setEscala] = useState(1)
  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const ro = new ResizeObserver(() => setEscala(Math.min(1, Math.max(0.45, (el.clientWidth - 72) / LARGURA_A4))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ------------------------------------------------- o que entra no papel --
  const hoje = useMemo(() => new Date().toISOString(), [])
  const app = useMemo(() => dadosDoApp(pacote, { municipio: m.municipio, hoje, leituras, autor }), [pacote, m.municipio, hoje, leituras, autor])

  // Proporção de cada foto: medida no navegador; até lá, 4:3.
  const [dims, setDims] = useState<Map<string, { w: number; h: number }>>(new Map())
  useEffect(() => {
    for (const f of fotos) {
      if (dims.has(f.id) || !f.url) continue
      const img = new Image()
      img.onload = () => setDims((d) => new Map(d).set(f.id, { w: img.naturalWidth, h: img.naturalHeight }))
      img.src = f.url
    }
  }, [fotos]) // eslint-disable-line react-hooks/exhaustive-deps
  const fotosEntrada = useMemo((): FotoEntrada[] => fotos.map((f) => ({
    id: f.id, src: f.url, largura: dims.get(f.id)?.w ?? 800, altura: dims.get(f.id)?.h ?? 600,
    legenda: f.texto, de: 'foto do aparelho, com hora e GPS', ocorrencia: f.ocorrencia_id,
  })), [fotos, dims])

  // Figuras do escritório: endereço assinado por uma hora, pedido uma vez.
  const deFigura = useMemo(() => slotsDeFigura(m), [m])
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    for (const id of deFigura) {
      const f = lerFigura(campos.find((c) => c.chave === chaveFigura(id)))
      if (f && !urls.has(f.caminho)) void api.urlDaFigura(f.caminho).then((u) => setUrls((x) => new Map(x).set(f.caminho, u)))
    }
  }, [campos, deFigura]) // eslint-disable-line react-hooks/exhaustive-deps
  const figuras = useMemo(() => {
    const r: Record<string, FotoEntrada> = {}
    for (const id of deFigura) {
      const f = lerFigura(campos.find((c) => c.chave === chaveFigura(id)))
      if (f && urls.get(f.caminho)) r[id] = { id, src: urls.get(f.caminho)!, largura: f.largura, altura: f.altura, de: `imagem do escritório (${f.nome})` }
    }
    return r
  }, [campos, deFigura, urls])

  const r = useMemo(() => resolver(m, entradaDosCampos(m, campos, app, fotosEntrada, figuras)), [m, campos, app, fotosEntrada, figuras])
  const faltam = useMemo(() => lacunas(m, r).map((x) => x.id), [m, r])
  const conferir = useMemo(() => iaParaConferir(m, r), [m, r])
  const processado = Object.entries(m.slots).some(([id, s]) => s.tipo === 'prosa' && r[id]?.origem === 'ia')

  // --------------------------------------------------------------- gravar --
  const gravar = useCallback(async (c: Campo) => { await props.garantirRascunho(); await props.salvar(c) }, [props])
  const campo = (chave: string) => campos.find((c) => c.chave === chave)

  // ----------------------------------------------- editar no próprio papel --
  /** Onde fica o lugar no papel, em coordenadas da raiz desta tela. */
  const ondeEsta = (id: string) => {
    // Só nas páginas: o Papel também desenha tudo uma vez, escondido, para medir.
    const el = raiz.current?.querySelector(`.rf-papel .mf-paginas [data-slot="${id}"], .rf-papel .mf-paginas [data-slot^="${id}."]`) as HTMLElement | null
    const base = raiz.current?.getBoundingClientRect()
    if (!el || !base) return null
    const b = el.getBoundingClientRect()
    return { el, top: b.bottom - base.top + 6, left: b.left - base.left, alto: b.top - base.top }
  }
  const abrirEditor = (id: string) => {
    const w = raiz.current?.clientWidth ?? 800
    const o = ondeEsta(id)
    const left = Math.max(12, Math.min((o?.left ?? 40) - 12, w - Math.min(LARGURA_EDITOR, w - 24) - 12))
    setEditando({ id, top: o?.top ?? 120, left })
  }
  const irPara = (id: string, editar = true) => {
    const o = ondeEsta(id)
    o?.el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (editar) window.setTimeout(() => abrirEditor(id), o ? 350 : 0)
  }
  const proxima = () => {
    const ordem = [...conferir, ...faltam.filter((id) => !conferir.includes(id))]
    if (!ordem.length) return
    const i = editando ? ordem.indexOf(editando.id) : -1
    irPara(ordem[(i + 1) % ordem.length])
  }
  // Esc fecha o editor.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setEditando(null) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  // ---------------------------------------------------------------- dicas --
  const estDicas = lerDicas(campo(CHAVE_DICAS))
  const gravarDicas = (e: Partial<EstadoDicas>) => gravar(vazio(CHAVE_DICAS, JSON.stringify({ ...estDicas, ...e })))
  const ps = useMemo(() => pontos({ m, r, app, pacote }), [m, r, app, pacote])
  const nt = useMemo(() => nota(ps), [ps])
  const editavel = (alvo: string | null) => !!alvo && !!m.slots[alvo] && m.slots[alvo].tipo !== 'fotos'
  const dicas: Dica[] = useMemo(() => {
    const regras = nt.faltam.filter((p) => !estDicas.agoraNao.includes(p.id))
      .map((p) => ({ id: p.id, titulo: p.titulo, ganho: p.ganho, peso: p.peso, alvo: p.alvo, ia: false, podeAcrescentar: editavel(p.alvo) && p.id !== 'fotos' }))
    const ia = estDicas.ia.filter((s) => !estDicas.agoraNao.includes(s.id) && !estDicas.aceitas.includes(s.id) && !!m.slots[s.secao])
      .map((s) => ({ id: s.id, titulo: s.titulo, ganho: s.texto, peso: s.peso, alvo: s.secao, ia: true, podeAcrescentar: true, sug: s }))
    return [...regras, ...ia].sort((a, b) => b.peso - a.peso).map((d, i) => ({ ...d, n: i + 1 }))
  }, [nt, estDicas.agoraNao.join(), estDicas.ia, estDicas.aceitas.join(), m]) // eslint-disable-line react-hooks/exhaustive-deps
  const [gaveta, setGaveta] = useState(false)
  const [dicaAberta, setDicaAberta] = useState<string | null>(null)
  const [aceso, setAceso] = useState<string | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [topoGaveta, setTopoGaveta] = useState(0)
  const abrirGaveta = (id: string | null = null) => {
    setTopoGaveta(Math.max(0, raiz.current?.closest('.rb-dir')?.getBoundingClientRect().top ?? 0))
    setGaveta(true); setDicaAberta(id); setEditando(null)
  }

  // Marcadores na margem: um por dica com lugar no papel, ao lado do trecho.
  const [marcas, setMarcas] = useState<{ id: string; n: number; peso: Dica['peso']; ia: boolean; x: number; y: number }[]>([])
  const medirMarcas = useCallback(() => {
    const base = raiz.current?.getBoundingClientRect()
    if (!base) return
    const usados: number[] = []
    const novas = dicas.flatMap((d) => {
      const o = d.alvo ? ondeEsta(d.alvo) : null
      const pg = o?.el.closest('.mf-pagina')?.getBoundingClientRect()
      if (!o || !pg) return []
      let y = o.alto
      while (usados.some((u) => Math.abs(u - y) < 24)) y += 24
      usados.push(y)
      return [{ id: d.id, n: d.n, peso: d.peso, ia: d.ia, x: pg.right - base.left + 8, y }]
    })
    setMarcas((v) => (JSON.stringify(v) === JSON.stringify(novas) ? v : novas))
  }, [dicas]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { medirMarcas() })
  useEffect(() => {
    const el = raiz.current
    if (!el) return
    const ro = new ResizeObserver(() => medirMarcas())
    ro.observe(el)
    return () => ro.disconnect()
  }, [medirMarcas])

  const acrescentar = async (d: Dica) => {
    if (d.ia && d.sug) {
      const c = campo(d.sug.secao)
      const atual = r[d.sug.secao]?.texto ?? ''
      const novo = aplicarSugestao(prosaDoCampo(c)?.texto ?? atual, d.sug)
      if (novo != null && c) {
        await gravar({ ...c, valor_manual: novo, aprovado: false })
        await gravarDicas({ aceitas: [...estDicas.aceitas, d.id] })
        props.avisar('Texto trocado no papel, em lilás: leia e aprove.')
        irPara(d.sug.secao, false)
        return
      }
    }
    setGaveta(false)
    if (d.alvo) irPara(d.alvo)
  }

  async function revisar() {
    if (revisando) return
    if (props.demo) { props.avisar('Na demonstração a revisão não roda: nada é enviado.'); return }
    setRevisando(true)
    try {
      const id = await props.garantirRascunho()
      const prosas = Object.keys(m.slots).filter((s) => m.slots[s].tipo === 'prosa' && r[s]?.origem !== 'lacuna' && !!r[s]?.texto.trim())
      const textos = Object.fromEntries(prosas.map((s) => [s, r[s].texto]))
      // Os fatos de todas as seções, sem repetir, numerados de 1 a n.
      const vistos = new Set<string>()
      const fatos = prosas.flatMap((s) => (m.slots[s].guia ? fatosDoSlot(m, s, props.porSecao, app) : []))
        .filter((f) => { const k = `${f.chave}\u0000${f.valor}`; if (vistos.has(k)) return false; vistos.add(k); return true })
        .map((f, i) => ({ n: i + 1, chave: f.chave, valor: f.valor, procedencia: f.procedencia, de: f.de }))
      const resp = await api.chamarIA({
        acao: 'revisar', relatorio_id: id, fatos, conferido: ps.filter((p) => p.aplica && p.tem).map((p) => p.temTexto),
        secoes: prosas.map((s) => ({ chave: s, titulo: m.slots[s].secao ?? m.slots[s].rotulo, texto: textos[s] })),
      }, IA_DO_PAPEL.conferencia)
      if (resp.erro) throw new Error(resp.erro)
      const ia = sugestoesValidas(resp.resposta, textos, fatos.length)
      await gravarDicas({ ia, iaEm: new Date().toISOString() })
      setDicaAberta(null)
      props.avisar(`${ia.length ? `${ia.length} ${ia.length === 1 ? 'sugestão nova' : 'sugestões novas'}, em lilás` : 'A revisão não achou o que sugerir'}${resp.simulado ? ' (modo simulado)' : `. Custo: US$ ${usd(resp.custo_centavos ?? 0)}`}.`)
    } catch (e) { props.aoErro(mensagemDeErro(e)) }
    setRevisando(false)
  }

  // ------------------------------------------------------------- exportar --
  async function exportar() {
    if (exportando) return
    if (props.demo) { props.avisar('Na demonstração nada é baixado.'); return }
    if (conferir.length) { irPara(conferir[0]); props.avisar(`Antes de baixar, leia e aprove ${conferir.length === 1 ? 'o texto' : `os ${conferir.length} textos`} da IA (em lilás).`); return }
    setExportando(true)
    try {
      const comBytes = await Promise.all(fotos.map(async (f, i) => ({ ...fotosEntrada[i], bytes: await api.bytesDaFoto(f.caminho) })))
      const figs: Record<string, FotoEntrada> = {}
      for (const [id, fg] of Object.entries(figuras)) {
        const g = lerFigura(campo(chaveFigura(id)))
        if (g) figs[id] = { ...fg, bytes: await api.bytesDaFigura(g.caminho) }
      }
      const rr = resolver(m, entradaDosCampos(m, campos, app, comBytes, figs))
      const docx = await gerarDocx(m, rr, {
        carregar: async (src) => new Uint8Array(await (await fetch(`/${src}`)).arrayBuffer()),
        paginasDasSecoes: paginacao.current, titulo: props.nome.trim() || m.nome,
      })
      api.baixar(new Blob([docx as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${props.nome.trim() || 'relatorio'}.docx`)
      props.aoExportado(faltam.length === 0)
      props.avisar(faltam.length
        ? `Baixado. ${faltam.length} ${faltam.length === 1 ? 'lacuna saiu' : 'lacunas saíram'} em amarelo no arquivo, para completar no Word.`
        : 'Baixado, sem lacuna.')
    } catch (e) { props.aoErro(mensagemDeErro(e)) }
    setExportando(false)
  }

  const pend = [
    conferir.length ? `${conferir.length} para aprovar` : null,
    faltam.length ? `${faltam.length} ${faltam.length === 1 ? 'lacuna' : 'lacunas'}` : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className="rf" ref={raiz} onClick={() => { setMenuModelo(false); setLegenda(false) }}>
      <div className="rf-barra">
        {props.ocorrencias && <>
          <button className="rel-link rf-volta" onClick={props.ocorrencias.aoVoltar} title="Voltar à lista de relatórios">lista</button>
          <button className="rf-chip" onClick={props.ocorrencias.aoAbrir} title="Mostrar as ocorrências">
            › {props.ocorrencias.n} {props.ocorrencias.n === 1 ? 'ocorrência' : 'ocorrências'}</button>
        </>}
        <div className="rf-menu-wrap" onClick={(e) => e.stopPropagation()}>
          <button className="rf-modelo" data-tour-rel="modelo" onClick={() => setMenuModelo(!menuModelo)} aria-expanded={menuModelo} title={`${m.nome}, recriado do papel da ${m.orgao}`}>
            {m.municipio} <span className="rf-v">▾</span></button>
          {menuModelo && <div className="rf-menu"><div className="rf-menu-t">{m.nome}</div><div className="rf-menu-s">Papel da {m.orgao}, recriado.</div>
            {props.outros && <div className="rb-outros" title="Só para quem vê mais de um município">
              {Object.entries(MODELOS).map(([k, x]) => <button key={k} className={props.outros!.atual === k ? 'on' : ''}
                onClick={() => { setMenuModelo(false); props.outros!.aoTrocar(k) }}>{x.municipio}</button>)}</div>}
            <button className="rel-link" onClick={() => { setMenuModelo(false); props.aoTrocarModelo() }}>Usar outro modelo (beta)</button></div>}
        </div>
        {pend
          ? <button className="rf-pend" data-tour-rel="pendencias" onClick={proxima} title="Ir para a próxima pendência">{pend} <span className="rf-v">›</span></button>
          : processado && <span className="rf-ok">tudo aprovado e preenchido</span>}
        <div className="rf-menu-wrap" onClick={(e) => e.stopPropagation()}>
          <button className="rf-q" onClick={() => setLegenda(!legenda)} aria-expanded={legenda} title="O que as cores querem dizer">?</button>
          {legenda && <div className="rf-menu rf-leg">
            {LEGENDA.map((l) => <div key={l.cls}><span className={`rf-cor ${l.cls}`}>{l.rotulo}</span> <small>{l.dica}</small></div>)}
            <label className="rf-chave"><input type="checkbox" checked={origem} onChange={(e) => setOrigem(e.target.checked)} /> mostrar a cor de todos os dados (a IA fica sempre em lilás)</label>
          </div>}
        </div>
        <span className="rf-esp" />
        {props.ocorrencias?.salvo && <span className="rf-salvo">{props.ocorrencias.salvo}</span>}
        <button className="rf-proc" data-tour-rel="processar" disabled={!props.temOcorrencias || props.processando}
          title={props.temOcorrencias ? `A IA lê os papéis e áudios e redige as seções em lilás. Estimado: US$ ${usd(props.estimado)}` : 'Marque ao menos uma ocorrência'}
          onClick={props.aoProcessar}>{processado ? '↻ Processar de novo' : 'Processar'}</button>
        <button className="rel-primario rf-exp" data-tour-rel="exportar" disabled={exportando} onClick={() => void exportar()}
          title={conferir.length ? 'Aprove os textos da IA (em lilás) antes de baixar' : 'Baixa o .docx no papel da secretaria'}>
          {exportando ? 'Gerando...' : conferir.length ? `Aprovar ${conferir.length} e exportar` : 'Exportar .docx'}</button>
      </div>

      <div className="rf-papel" ref={caixa}>
        <Papel modelo={m} resolvido={r} mostrarOrigem={origem} marcarIA escala={escala}
          aoClicarSlot={(id) => { setGaveta(false); abrirEditor(id) }}
          aoPaginar={(p) => { paginacao.current = p.secoes; window.requestAnimationFrame(medirMarcas) }} />
      </div>
      <Marcadores itens={marcas} aceso={aceso} aoClicar={(id) => abrirGaveta(id)} />

      {editando && editando.id.startsWith('t-') && <EditorDeTexto key={editando.id} estilo={{ top: editando.top, left: editando.left }}
        inicial={r[editando.id]?.texto ?? [...(raiz.current?.querySelectorAll(`.rf-papel .mf-paginas [data-slot="${editando.id}"]`) ?? [])].map((x) => x.textContent).join('')}
        editado={!!r[editando.id]} aoGravar={(t) => gravar(vazio(chaveSlot(editando.id), t)).then(() => setEditando(null))} aoFechar={() => setEditando(null)} />}
      {editando && m.slots[editando.id] && <Editor key={editando.id} id={editando.id} m={m} v={r[editando.id]} campos={campos}
        estilo={{ top: editando.top, left: editando.left }}
        figura={deFigura.has(editando.id)} refazendo={props.refazendo === editando.id}
        aoGravar={gravar} aoRefazer={() => void props.aoRefazer(editando.id)} aoVerRegistro={props.aoVerRegistro}
        aoSubirFigura={async (f) => {
          try {
            if (!props.tenantId) throw new Error('não achei o seu órgão: entre de novo')
            const rel = await props.garantirRascunho()
            const g = await api.subirFigura(props.tenantId, rel, editando.id, f)
            await gravar(vazio(chaveFigura(editando.id), JSON.stringify(g)))
          } catch (e) { props.aoErro(mensagemDeErro(e)) }
        }}
        aoProxima={proxima} aoFechar={() => setEditando(null)} />}

      {!gaveta && <BotaoDicas n={dicas.length} faixa={nt.faixa} fr={nt.fr} aoAbrir={() => abrirGaveta()} />}
      {gaveta && <GavetaDicas topo={topoGaveta} faixa={nt.faixa} fr={nt.fr} aplicaveis={nt.aplicaveis}
        cobertos={ps.filter((p) => p.aplica && p.tem)} dicas={dicas} aberta={dicaAberta}
        adiadas={estDicas.agoraNao.map((id) => ({ id, titulo: ps.find((p) => p.id === id)?.titulo ?? estDicas.ia.find((s) => s.id === id)?.titulo ?? id }))}
        revisando={revisando} revisado={!!estDicas.iaEm} temTexto={processado}
        aoAbrirItem={setDicaAberta}
        aoAcrescentar={(d) => void acrescentar(d)}
        aoVer={(d) => { if (!d.alvo) return; irPara(d.alvo, false); setAceso(null); window.setTimeout(() => setAceso(d.id), 20) }}
        aoAdiar={(d) => void gravarDicas({ agoraNao: [...estDicas.agoraNao, d.id] })}
        aoVoltar={(id) => void gravarDicas({ agoraNao: estDicas.agoraNao.filter((x) => x !== id) })}
        aoRevisar={() => void revisar()} aoFechar={() => { setGaveta(false); setDicaAberta(null) }} />}
    </div>
  )
}

// ------------------------------------------------------------- o editor --
function Editor({ id, m, v, campos, estilo, figura, refazendo, aoGravar, aoRefazer, aoVerRegistro, aoSubirFigura, aoProxima, aoFechar }: {
  id: string; m: Modelo; v: Resolvido | undefined; campos: Campo[]; estilo: { top: number; left: number }; figura: boolean; refazendo: boolean
  aoGravar: (c: Campo) => Promise<void>; aoRefazer: () => void; aoVerRegistro: (id: string) => void
  aoSubirFigura: (f: File) => Promise<void>; aoProxima: () => void; aoFechar: () => void
}) {
  const s = m.slots[id]
  const daIA = s.tipo === 'prosa' ? campos.find((c) => c.chave === id) : undefined
  const prosa = prosaDoCampo(daIA)
  const escrito = campos.find((c) => c.chave === (s.tipo === 'prosa' ? id : chaveSlot(id)))?.valor_manual ?? null
  const [texto, setTexto] = useState(s.tipo === 'prosa' ? (prosa?.texto ?? escrito ?? '') : (escrito ?? (v && !v.vazio && v.origem !== 'lacuna' ? v.texto : '')))
  const arquivo = useRef<HTMLInputElement>(null)

  const gravarTexto = (t: string | null) => aoGravar(vazio(chaveSlot(id), t))
  const titulo = s.secao ?? s.rotulo.replace(/^./, (c) => c.toUpperCase())
  const tipo = s.tipo === 'prosa' ? (prosa ? 'texto redigido pela IA' : 'seção que a IA redige')
    : s.tipo === 'campo_app' ? 'dado do aplicativo' : s.tipo === 'fotos' ? 'fotos das ocorrências'
      : figura ? 'figura do escritório' : s.lista ? 'lista do escritório' : 'o escritório preenche'

  return (
    // Abre logo abaixo do trecho clicado, no próprio papel (Flávio, 14/10:
    // "editar o texto direto no doc"), com o cursor já no texto.
    <div className="rf-editor" role="dialog" aria-label={`Editar: ${titulo}`} style={{ top: estilo.top, left: estilo.left }}
      onClick={(e) => e.stopPropagation()}>
      <div className="rf-ed-cab">
        <div><span className={`rf-tipo ${s.tipo}`}>{tipo}</span><h4>{titulo}</h4></div>
        <button className="rf-x" onClick={aoFechar} aria-label="fechar">×</button>
      </div>
      {v?.de && <p className="rf-de">De onde vem: {v.de}.</p>}

      {/* ----------------------------------------------- prosa da IA -- */}
      {s.tipo === 'prosa' && (prosa ? <>
        <div className={`rf-aviso-ia ${prosa.aprovado ? 'ok' : ''}`}>
          {prosa.aprovado
            ? <><b>Aprovado.</b> Este texto foi gerado por IA e aprovado por alguém da secretaria.</>
            : <><b>Texto gerado por IA.</b> Leia contra os fatos abaixo antes de aprovar: a IA pode errar, e o relatório só sai depois da sua aprovação.</>}
        </div>
        <textarea autoFocus className="rf-texto" rows={9} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="rf-acoes">
          <button className="rel-primario" onClick={() => void aoGravar({ ...daIA!, valor_manual: texto !== prosa.texto || daIA!.valor_manual != null ? texto : null, aprovado: true }).then(aoProxima)}>
            {prosa.aprovado ? 'Gravar' : texto !== prosa.texto ? 'Gravar e aprovar' : 'Aprovar'}</button>
          {texto !== prosa.texto && <button onClick={() => void aoGravar({ ...daIA!, valor_manual: texto, aprovado: false })}>Gravar sem aprovar</button>}
          {daIA!.valor_manual != null && <button onClick={() => { setTexto(daIA!.candidatos.at(-1)!.valor); void aoGravar({ ...daIA!, valor_manual: null, aprovado: false }) }}>voltar ao texto da IA</button>}
          <button disabled={refazendo} onClick={aoRefazer}>{refazendo ? 'Refazendo...' : 'Refazer com a IA'}</button>
        </div>
        {!!prosa.fatos?.length && <div className="rf-fatos">
          <b>Fatos que a IA recebeu</b>
          {prosa.fatos.map((f) => <div key={f.n} className="rf-fato"><i>{f.n}</i> {rotuloDoFato(f, false)}
            <span className="rf-fato-de">{f.de}</span>
            {f.registro && <button className="rel-link" onClick={() => aoVerRegistro(f.registro!)}>ver</button>}</div>)}
        </div>}
      </> : <>
        <p className="rf-p">A IA redige esta seção ao <b>Processar</b>, só com os fatos das ocorrências marcadas{s.guia ? `: ${s.guia.oQue.charAt(0).toLowerCase()}${s.guia.oQue.slice(1)}` : '.'}</p>
        <p className="rf-p">Ou escreva você mesmo (sai como texto escrito aqui, não da IA):</p>
        <textarea autoFocus className="rf-texto" rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="rf-acoes">
          <button className="rel-primario" disabled={!texto.trim()} onClick={() => void aoGravar(vazio(id, texto)).then(aoProxima)}>Gravar</button>
          {escrito != null && <button onClick={() => { setTexto(''); void aoGravar(vazio(id, null)) }}>apagar</button>}
        </div>
      </>)}

      {/* ------------------------------------------------ figura -- */}
      {figura && <>
        <p className="rf-p">{v?.figura ? 'Figura posta pelo escritório.' : 'O aplicativo não produz esta figura: o escritório sobe a imagem (PNG ou JPEG).'}</p>
        <div className="rf-acoes">
          <button className="rel-primario" onClick={() => arquivo.current?.click()}>{v?.figura ? 'Trocar a imagem' : 'Subir a imagem'}</button>
          {v?.figura && <button onClick={() => void aoGravar(vazio(chaveFigura(id), null))}>tirar</button>}
          <input ref={arquivo} type="file" hidden accept="image/png,image/jpeg" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void aoSubirFigura(f) }} />
        </div>
      </>}

      {/* ------------------------------------------------- lista -- */}
      {s.lista && <EditorDeLista id={id} s={s} campos={campos} aoGravar={aoGravar} />}

      {/* ---------------------------------- texto: escritório e app -- */}
      {s.tipo !== 'prosa' && s.tipo !== 'fotos' && !figura && !s.lista && <>
        {s.tipo === 'campo_app' && <p className="rf-p">{v && !v.vazio && v.origem === 'aplicativo'
          ? 'Veio do aplicativo. Corrija só se estiver errado: a correção vale para este relatório.'
          : 'O aplicativo traria este dado, mas as ocorrências marcadas não o têm. Pode escrever aqui.'}</p>}
        {!!s.sugestoes?.length && <div className="rf-sug">
          {s.sugestoes.map((x) => <button key={x} className={`rb-chip ${escrito === x ? 'on' : ''}`} onClick={() => { setTexto(x); void gravarTexto(x).then(aoProxima) }}>{x.trim()}</button>)}
        </div>}
        <textarea autoFocus className="rf-texto" rows={texto.length > 80 ? 4 : 2} value={texto} placeholder={s.exemplo ? `como no papel: ${s.exemplo}` : s.rotulo}
          onChange={(e) => setTexto(e.target.value)} />
        <div className="rf-acoes">
          <button className="rel-primario" disabled={!texto.trim() || texto === escrito} onClick={() => void gravarTexto(texto).then(aoProxima)}>Gravar</button>
          <button onClick={() => { setTexto(''); void gravarTexto('') }} title="O papel sai com o campo vazio, sem lacuna">deixar em branco</button>
          {escrito != null && <button onClick={() => { setTexto(''); void gravarTexto(null) }}>{s.tipo === 'campo_app' ? 'voltar ao do aplicativo' : 'desfazer'}</button>}
        </div>
      </>}

      {s.tipo === 'fotos' && <p className="rf-p">As fotos das ocorrências marcadas entram aqui, em ordem de hora, com a legenda do aplicativo.</p>}
    </div>
  )
}

/** Texto fixo do papel: qualquer trecho se reescreve na revisão (Flávio,
 *  15/10: "todo texto do doc precisa ser editável"). */
function EditorDeTexto({ inicial, editado, estilo, aoGravar, aoFechar }: {
  inicial: string; editado: boolean; estilo: { top: number; left: number }
  aoGravar: (t: string | null) => Promise<void>; aoFechar: () => void
}) {
  const [texto, setTexto] = useState(inicial)
  return (
    <div className="rf-editor" role="dialog" aria-label="Editar o texto" style={{ top: estilo.top, left: estilo.left }} onClick={(e) => e.stopPropagation()}>
      <div className="rf-ed-cab">
        <div><span className="rf-tipo fixo">texto do modelo</span><h4>Editar o texto</h4></div>
        <button className="rf-x" onClick={aoFechar} aria-label="fechar">×</button>
      </div>
      <textarea autoFocus className="rf-texto" rows={Math.min(10, Math.max(3, Math.ceil(texto.length / 60)))} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="rf-acoes">
        <button className="rel-primario" disabled={texto === inicial} onClick={() => void aoGravar(texto)}>Gravar</button>
        {editado && <button onClick={() => void aoGravar(null)}>voltar ao texto do modelo</button>}
      </div>
    </div>
  )
}

function EditorDeLista({ id, s, campos, aoGravar }: {
  id: string; s: Modelo['slots'][string]; campos: Campo[]; aoGravar: (c: Campo) => Promise<void>
}) {
  const ler = (): Record<string, string>[] => { try { const x = JSON.parse(campos.find((c) => c.chave === chaveLista(id))?.valor_manual ?? '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }
  const [itens, setItens] = useState<Record<string, string>[]>(() => { const l = ler(); return l.length ? l : [{}] })
  // Campo de catálogo ou calculado se deixa em branco: o papel completa.
  const chaves = Object.entries(s.lista!)
  const gravar = (l: Record<string, string>[]) => aoGravar(vazio(chaveLista(id), JSON.stringify(l.filter((it) => Object.values(it).some((x) => x?.trim())))))
  return <>
    <p className="rf-p">Um item por linha do papel. Campos com "auto" saem do catálogo ou da conta quando ficam em branco.</p>
    {itens.map((it, i) => <div className="rf-item" key={i}>
      {chaves.map(([k, c]) => <label key={k}><span>{c.rotulo}{c.catalogo || c.calculado ? ' (auto)' : ''}</span>
        <input value={it[k] ?? ''} onChange={(e) => setItens(itens.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></label>)}
      {itens.length > 1 && <button className="rel-link" onClick={() => { const l = itens.filter((_, j) => j !== i); setItens(l); void gravar(l) }}>tirar este item</button>}
    </div>)}
    <div className="rf-acoes">
      <button className="rel-primario" onClick={() => void gravar(itens)}>Gravar</button>
      <button onClick={() => setItens([...itens, {}])}>mais um item</button>
    </div>
  </>
}
