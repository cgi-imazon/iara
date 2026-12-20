// O tour guiado da aba Relatórios: a opção A do
// entregas-sumauma/2-relatorios/c-desenhos-anteriores/simulador-onboarding-relatorios.html, escolhida pelo Flávio em 08/10.
//
// Mostra o caminho inteiro uma vez, na tela de verdade: o botão de criar na
// lista e, na Bancada real, nome, ocorrências, modelo, Processar, o texto
// para ler e aprovar, a origem de cada frase, salvar e exportar. A pessoa só
// clica em Próximo.
//
// ⚠ O tour é SÓ demonstração (pedido do Flávio): a Bancada que ele mostra é a
// de verdade, mas montada com `demonstracao`, que lê de `demonstracao.ts` e
// não grava em lugar nenhum. Além disso, enquanto este componente está
// montado, `abrirDemonstracao` trava as gravações em `api.ts`. A Bancada de
// demonstração vive só aqui dentro: fechar o tour, por qualquer caminho,
// desmonta ela e solta a trava no mesmo commit.
//
// O visual repete o do tour de primeiro acesso do site (casca/tour.css):
// mesmo véu, mesma moldura âmbar, mesmo balão e mesmos botões. O componente
// de lá não serve aqui (os passos dele são fixos e o buraco é um só), e o CSS
// dele é contrato da casca; por isso a cópia, em tour-relatorios.css.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './tour-relatorios.css'
import type { Tenant } from '../dados.ts'
import { abrirDemonstracao } from './api.ts'
import { Bancada } from './Bancada.tsx'
import { modeloFixoDe } from './modelos/index.ts'
import {
  MODELO_DEMONSTRACAO, OCORRENCIAS_DEMONSTRACAO, RESUMOS_DEMONSTRACAO, apiDaDemonstracao, relatorioDaDemonstracao, type Etapa,
} from './demonstracao.ts'

const CHAVE_VISTO = 'sumauma.tour.relatorios'

/** Já viu ou dispensou o tour neste navegador. Sem storage, responde que não:
 *  o convite volta na próxima visita, o que é inofensivo. */
export function tourDosRelatoriosVisto(): boolean {
  try { return localStorage.getItem(CHAVE_VISTO) === '1' } catch { return false }
}
function marcarVisto() {
  try { localStorage.setItem(CHAVE_VISTO, '1') } catch { /* sem storage: o convite volta na próxima visita */ }
}

// ---------------------------------------------------------------- passos --
interface Passo {
  /** Onde o passo acontece: a lista de verdade ou a Bancada de demonstração
   *  num dos estados do rascunho. */
  tela: 'lista' | Etapa
  /** Seletores dos alvos; o que não estiver na tela fica de fora do destaque. */
  alvos: string[]
  titulo: string
  texto: ReactNode
  /** O passo pede um clique no alvo: só o buraco deixa o clique passar. */
  livre?: boolean
  /** Índice do alvo em que o balão se apoia (padrão: todos juntos). */
  ancora?: number
}
const A = (nome: string) => `[data-tour-rel="${nome}"]`

// Os nomes dos botões são os da tela, entre aspas tipográficas, para a pessoa
// achar com os olhos o que o texto diz.
const PASSOS: Passo[] = [
  { tela: 'lista', alvos: [A('criar')], titulo: 'Cada relatório começa aqui',
    texto: <>“Criar novo relatório” abre a bancada: as ocorrências de campo (fotos, áudios, notas e papéis) de um lado, o papel da sua secretaria do outro.</> },
  { tela: 'sem-modelo', alvos: [A('nome')], titulo: 'Um nome para achar depois',
    texto: <>O nome serve para você achar o relatório na lista. Daqui em diante é um rascunho de demonstração: nada do que aparece é gravado.</> },
  { tela: 'sem-modelo', alvos: [A('modelo-subir'), A('modelo-existentes')], titulo: 'Primeiro, o modelo',
    texto: <>É o relatório que a secretaria já usa, em Word, PDF ou foto: solte o arquivo aqui ou use um modelo que já existe. Ele aparece deste lado e fica editável.</> },
  { tela: 'com-modelo', alvos: [A('ocorrencias')], titulo: 'Marque as ocorrências',
    texto: <>Cada uma que você marca entra no relatório, e o papel ao lado muda na hora. Os filtros de período encurtam a lista, e “ver conteúdo” abre as fotos, os áudios, as notas e os papéis de cada uma.</> },
  { tela: 'marcada', alvos: [A('processar')], titulo: 'Processar',
    texto: <>A IA lê os papéis fotografados, transcreve os áudios e redige as seções. O custo estimado aparece embaixo do botão, antes de clicar. Aqui nada é enviado nem cobrado.</> },
  { tela: 'processada', alvos: ['[data-prosa="constatacoes"]'], titulo: 'Leia e aprove',
    texto: <>O texto redigido entra no próprio papel, com a etiqueta “ler e aprovar”. Clique nela para aprovar ou editar: nada vale antes da sua leitura.</> },
  { tela: 'processada', alvos: ['[data-prosa="constatacoes"] .rel-fonte', '.rel-real .rel-balao'], livre: true, ancora: 0,
    titulo: 'Cada frase diz de onde veio',
    texto: <>O número depois da frase abre “De onde veio esta frase”: a medida do aparelho, a foto do papel ou o áudio. Clique nele para ver.</> },
  { tela: 'processada', alvos: [A('salvo'), A('salvar'), A('exportar')], ancora: 2, titulo: 'Salvo sozinho, pronto para baixar',
    texto: <>“salvo às” mostra a última gravação, e “Salvar” grava na hora. “Exportar .docx” baixa o arquivo no formato da secretaria, sem as marcas de origem.</> },
]
// Secretaria com modelo fixo (14/10): o relatório abre no papel dela, o texto
// da IA se aprova no próprio papel, o amarelo é do escritório e há as Dicas.
const PASSOS_FIXO: Passo[] = [
  { tela: 'lista', alvos: [A('criar')], titulo: 'Cada relatório começa aqui',
    texto: <>“Novo relatório” abre a bancada: as ocorrências de campo (fotos, áudios, notas e papéis) de um lado, o papel da sua secretaria do outro.</> },
  { tela: 'sem-modelo', alvos: [A('nome')], titulo: 'Um nome para achar depois',
    texto: <>O nome serve para você achar o relatório na lista. Daqui em diante é um rascunho de demonstração: nada do que aparece é gravado.</> },
  { tela: 'sem-modelo', alvos: [A('modelo'), '.rf-papel .mf-paginas .mf-pagina'], ancora: 0, titulo: 'O papel da sua secretaria',
    texto: <>O relatório já abre no papel que a secretaria usa, recriado igual. Azul é o que vem do aplicativo; amarelo, o que o escritório completa. Outro modelo, só se precisar, por este menu.</> },
  { tela: 'com-modelo', alvos: [A('ocorrencias')], titulo: 'Marque as ocorrências',
    texto: <>Cada uma que você marca entra no relatório, e o papel ao lado muda na hora. Os filtros de período encurtam a lista, e “ver conteúdo” abre as fotos, os áudios, as notas e os papéis de cada uma.</> },
  { tela: 'marcada', alvos: [A('processar')], titulo: 'Processar',
    texto: <>A IA lê os papéis fotografados, transcreve os áudios e redige as partes de texto do papel. O custo estimado aparece ao passar o mouse no botão. Aqui nada é enviado nem cobrado.</> },
  { tela: 'processada', alvos: ['.rf-papel .mf-paginas .mf-slot[data-origem="ia"]'], titulo: 'Leia e aprove',
    texto: <>O texto da IA fica em lilás, tracejado enquanto ninguém aprova. Clique nele para editar ali mesmo e aprovar: o arquivo só sai depois.</> },
  { tela: 'processada', alvos: ['.rf-papel .mf-paginas .mf-lacuna', A('pendencias')], ancora: 0, titulo: 'O que falta, em amarelo',
    texto: <>Clique num campo amarelo para escrever, escolher uma sugestão ou deixar em branco. O selo no topo leva à próxima pendência.</> },
  { tela: 'processada', alvos: [A('dicas')], titulo: 'Dicas, se quiser',
    texto: <>Sugestões opcionais para deixar o relatório mais completo: o que ele já tem e o que dá para acrescentar. Nada ali é obrigatório.</> },
  { tela: 'processada', alvos: [A('salvo'), A('exportar')], ancora: 1, titulo: 'Salvo sozinho, pronto para baixar',
    texto: <>“salvo às” mostra a última gravação. “Exportar .docx” baixa o arquivo no papel da secretaria, sem as cores.</> },
]
// O que o "Processando" da demonstração mostra entre o passo de Processar e o
// texto pronto, no ritmo do simulador. Ninguém é chamado.
const PROCESSANDO = ['Lendo 1 papel', 'Transcrevendo 1 áudio', 'Redigindo 4 seções']
const MODELOS = [MODELO_DEMONSTRACAO]

type Fase = { tipo: 'convite' } | { tipo: 'passo'; i: number } | { tipo: 'processando'; n: number } | { tipo: 'fim' }
type Caixa = { x: number; y: number; w: number; h: number }
const FOLGA = 6

function medirAlvos(alvos: string[]): (Caixa | null)[] {
  return alvos.map((s) => {
    const el = document.querySelector(s)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return r.width || r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
  })
}
const mesma = (a: (Caixa | null)[], b: (Caixa | null)[]) =>
  a.length === b.length && a.every((c, i) => (c && b[i] ? c.x === b[i]!.x && c.y === b[i]!.y && c.w === b[i]!.w && c.h === b[i]!.h : c === b[i]))

interface Props {
  /** A lista de verdade: fica por baixo do convite, do primeiro passo e do fim. */
  lista: ReactNode
  tenant: Tenant | null
  /** 'pular': fechou antes do fim (Pular, Esc, "Agora não"). 'criar': quer
   *  começar um relatório de verdade. O visto já foi gravado em todos. */
  aoFechar: (como: 'fechar' | 'pular' | 'criar') => void
}

export function TourRelatorios({ lista, tenant, aoFechar }: Props) {
  const [fase, setFase] = useState<Fase>({ tipo: 'convite' })
  const [caixas, setCaixas] = useState<(Caixa | null)[]>([])
  // A Bancada abre por cima um "ver de perto" quando a pessoa clica em "ver a
  // origem": enquanto ele estiver aberto, o tour sai da frente.
  const [oculto, setOculto] = useState(false)
  const balao = useRef<HTMLDivElement>(null)
  const seta = useRef<HTMLSpanElement>(null)
  const principal = useRef<HTMLButtonElement>(null)
  const rolou = useRef(-1)
  const idTitulo = useId(), idTexto = useId()

  // A segunda trava: enquanto o tour vive, `api.ts` recusa gravar. A limpeza
  // do efeito solta a trava, seja qual for o caminho de saída.
  useEffect(() => abrirDemonstracao(), [])

  const fixo = useMemo(() => modeloFixoDe(tenant), [tenant])
  const passos = fixo ? PASSOS_FIXO : PASSOS
  const iProcessar = passos.findIndex((p) => p.alvos[0] === A('processar'))
  const processando = useMemo(() => fixo
    ? ['Lendo 1 papel', 'Transcrevendo 1 áudio', `Redigindo ${Object.values(fixo.slots).filter((s) => s.tipo === 'prosa' && s.guia).length} partes de texto`]
    : PROCESSANDO, [fixo])
  const passo = fase.tipo === 'passo' ? passos[fase.i] : null
  const tela: 'lista' | Etapa = passo ? passo.tela : fase.tipo === 'processando' ? 'marcada' : 'lista'

  // Uma fonte e um relatório por etapa, guardados: a Bancada recarrega os
  // campos quando o relatório muda de identidade, e o tour re-renderiza a
  // cada medida.
  const bancada = useMemo(() => tela === 'lista' ? null : { api: apiDaDemonstracao(tela, fixo), aberto: relatorioDaDemonstracao(tela, !!fixo) }, [tela, fixo])

  const sair = useCallback((como: 'fechar' | 'pular' | 'criar') => { marcarVisto(); aoFechar(como) }, [aoFechar])
  const ir = useCallback((i: number) => {
    if (i < 0) return
    if (i >= passos.length) { marcarVisto(); setFase({ tipo: 'fim' }); return }
    rolou.current = -1
    setCaixas([])
    setFase({ tipo: 'passo', i })
  }, [passos.length])
  const proximo = useCallback(() => {
    if (fase.tipo !== 'passo') return
    if (fase.i === iProcessar) setFase({ tipo: 'processando', n: 0 })
    else ir(fase.i + 1)
  }, [fase, ir, iProcessar])

  // O "Processando" anda sozinho e desemboca no passo do texto pronto.
  useEffect(() => {
    if (fase.tipo !== 'processando') return
    const t = window.setTimeout(() => {
      if (fase.n < processando.length) setFase({ tipo: 'processando', n: fase.n + 1 })
      else ir(iProcessar + 1)
    }, fase.n < processando.length ? 650 : 350)
    return () => window.clearTimeout(t)
  }, [fase, ir, iProcessar, processando])

  // ------------------------------------------------------------ medir --
  // Os alvos aparecem depois: a Bancada carrega e o papel é desenhado de forma
  // assíncrona. Por isso se mede de novo a cada mudança no DOM, além de rolar
  // e redimensionar; e o alvo é trazido para a vista na primeira vez que existe.
  const medir = useCallback(() => {
    setOculto(!!document.querySelector('.rb-peek'))
    if (!passo || fase.tipo !== 'passo') return
    if (rolou.current !== fase.i) {
      const el = document.querySelector(passo.alvos[0])
      if (el) { rolou.current = fase.i; el.scrollIntoView({ block: 'center', inline: 'nearest' }) }
    }
    const n = medirAlvos(passo.alvos)
    setCaixas((v) => (mesma(v, n) ? v : n))
  }, [passo, fase])

  useLayoutEffect(() => { medir() }, [medir])
  useEffect(() => {
    if (fase.tipo !== 'passo') return
    let quadro = 0
    const agendar = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(medir) }
    window.addEventListener('resize', agendar)
    window.addEventListener('scroll', agendar, true)
    // Só filhos e texto: o tour escreve estilo (atributo) no balão a cada
    // medida, e observar atributo faria a medida chamar a si mesma.
    const mo = new MutationObserver(agendar)
    mo.observe(document.body, { childList: true, subtree: true, characterData: true })
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('resize', agendar); window.removeEventListener('scroll', agendar, true); mo.disconnect() }
  }, [fase.tipo, medir])

  // O balão: embaixo do alvo; sem espaço, em cima; depois à direita e à
  // esquerda (a ordem do simulador). Nunca sai da janela.
  useLayoutEffect(() => {
    const b = balao.current, s = seta.current
    if (!b || !s || !passo) return
    const W = window.innerWidth, H = window.innerHeight
    const presentes = caixas.filter((c): c is Caixa => !!c)
    const base = passo.ancora != null && caixas[passo.ancora] ? [caixas[passo.ancora]!] : presentes
    // O balão do papel ("De onde veio esta frase") entra na conta: o do tour
    // não pode cobrir o que a pessoa acabou de abrir.
    const doPapel = passo.alvos.map((sel, k) => (sel.includes('rel-balao') ? caixas[k] : null)).filter((c): c is Caixa => !!c)
    const usar = [...base, ...doPapel.filter((c) => !base.includes(c))]
    const bw = b.offsetWidth, bh = b.offsetHeight, g = 16
    Object.assign(s.style, { top: '', bottom: '', left: '', right: '', display: usar.length ? '' : 'none' })
    if (!usar.length) {
      b.style.left = Math.max(12, (W - bw) / 2) + 'px'; b.style.top = Math.max(12, (H - bh) / 2) + 'px'
      return
    }
    const u = usar.reduce((a, r) => ({ x1: Math.min(a.x1, r.x), y1: Math.min(a.y1, r.y), x2: Math.max(a.x2, r.x + r.w), y2: Math.max(a.y2, r.y + r.h) }),
      { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity })
    u.x1 -= FOLGA; u.y1 -= FOLGA; u.x2 += FOLGA; u.y2 += FOLGA
    const cx = (u.x1 + u.x2) / 2, cy = (u.y1 + u.y2) / 2
    let x: number, y: number, lado: 'baixo' | 'cima' | 'dir' | 'esq'
    if (u.y2 + g + bh < H - 8) { lado = 'baixo'; y = u.y2 + g; x = cx - bw / 2 }
    else if (u.y1 - g - bh > 8) { lado = 'cima'; y = u.y1 - g - bh; x = cx - bw / 2 }
    else if (u.x2 + g + bw < W - 8) { lado = 'dir'; x = u.x2 + g; y = cy - bh / 2 }
    else { lado = 'esq'; x = u.x1 - g - bw; y = cy - bh / 2 }
    x = Math.min(Math.max(12, x), W - bw - 12); y = Math.min(Math.max(12, y), H - bh - 12)
    b.style.left = x + 'px'; b.style.top = y + 'px'
    const ao = (v: number, max: number) => Math.min(Math.max(16, v), max - 30) + 'px'
    if (lado === 'baixo') { s.style.top = '-7px'; s.style.left = ao(cx - x - 7, bw) }
    if (lado === 'cima') { s.style.bottom = '-7px'; s.style.left = ao(cx - x - 7, bw) }
    if (lado === 'dir') { s.style.left = '-7px'; s.style.top = ao(cy - y - 7, bh) }
    if (lado === 'esq') { s.style.right = '-7px'; s.style.top = ao(cy - y - 7, bh) }
  })

  // ----------------------------------------------------------- teclado --
  // Foco no botão principal a cada passo: Enter avança.
  useEffect(() => { principal.current?.focus({ preventScroll: true }) }, [fase, oculto])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        // Com o "ver de perto" aberto, o Esc fecha só ele (clicar no fundo é
        // o que a Bancada já entende como fechar).
        if (oculto) { (document.querySelector('.rel-fundo') as HTMLElement | null)?.click(); return }
        sair(fase.tipo === 'fim' ? 'fechar' : 'pular')
      } else if (oculto) {
        return
      } else if (fase.tipo === 'passo' && e.key === 'ArrowRight') { e.preventDefault(); proximo() }
      else if (fase.tipo === 'passo' && e.key === 'ArrowLeft') { e.preventDefault(); ir(fase.i - 1) }
      else if (e.key === 'Tab') {
        // aria-modal promete que o foco não sai do diálogo; o teclado cumpre.
        const bts = [...document.querySelectorAll<HTMLButtonElement>('.trl-dialogo button')]
        if (!bts.length) return
        const pos = bts.indexOf(document.activeElement as HTMLButtonElement)
        e.preventDefault()
        bts[e.shiftKey ? (pos <= 0 ? bts.length - 1 : pos - 1) : (pos + 1) % bts.length].focus()
      }
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [fase, oculto, proximo, ir, sair])

  // ------------------------------------------------------------ desenho --
  const palco = tela === 'lista' || !bancada ? lista : (
    <Bancada key={tela} demonstracao={bancada.api} tenantId={null} tenant={tenant} modelos={MODELOS} relatorios={[]}
      ocorrencias={OCORRENCIAS_DEMONSTRACAO} resumos={RESUMOS_DEMONSTRACAO} aberto={bancada.aberto} modeloInicial={null}
      aoVoltar={() => sair('pular')} aoMudar={() => {}} />
  )

  let camada: ReactNode = null
  if (fase.tipo === 'convite') {
    camada = <div className="trl-fundo">
      <div className="trl-convite trl-dialogo" role="dialog" aria-modal="true" aria-labelledby={idTitulo} aria-describedby={idTexto}>
        <span className="trl-selo">Novo</span>
        <h3 id={idTitulo}>Quer ver como funciona?</h3>
        <p id={idTexto}>Leva um minuto. O tour usa um rascunho de demonstração e não grava nada.</p>
        <div className="trl-bts">
          <button type="button" className="trl-btn" onClick={() => sair('pular')}>Agora não</button>
          <button type="button" className="trl-btn trl-pri" ref={principal} onClick={() => ir(0)}>Começar o tour</button>
        </div>
        <p className="trl-obs">Dá para rever depois no <b>?</b> ao lado do título.</p>
      </div>
    </div>
  } else if (fase.tipo === 'fim') {
    camada = <div className="trl-fundo">
      <div className="trl-convite trl-dialogo" role="dialog" aria-modal="true" aria-labelledby={idTitulo} aria-describedby={idTexto}>
        <h3 id={idTitulo}>Pronto.</h3>
        <p id={idTexto}>O rascunho de demonstração foi descartado. Para rever, clique no <b>?</b> ao lado de Relatórios.</p>
        <div className="trl-bts">
          <button type="button" className="trl-btn" onClick={() => sair('fechar')}>Fechar</button>
          <button type="button" className="trl-btn trl-pri" ref={principal} onClick={() => sair('criar')}>Criar meu relatório</button>
        </div>
      </div>
    </div>
  } else if (fase.tipo === 'processando') {
    camada = <div className="trl-fundo trl-claro">
      <div className="trl-proc" role="status" aria-live="polite">
        <h3>Processando</h3>
        <p className="trl-obs">Demonstração: nada é enviado nem cobrado.</p>
        {processando.map((r, k) => <div key={r} className={`rel-passo ${k < fase.n ? 'ok' : k === fase.n ? 'agora' : 'pend'}`}>
          <i className="ic" /><span>{r}</span><span className="q">{k < fase.n ? 'pronto' : ''}</span></div>)}
      </div>
    </div>
  } else if (passo && !oculto) {
    const W = window.innerWidth, H = window.innerHeight
    const furos = caixas.filter((c): c is Caixa => !!c).map((c) => ({ x: c.x - FOLGA, y: c.y - FOLGA, w: c.w + FOLGA * 2, h: c.h + FOLGA * 2 }))
    const i = fase.tipo === 'passo' ? fase.i : 0
    const ult = i === passos.length - 1
    camada = <div className="trl-spot">
      <svg className="trl-veu" width={W} height={H} aria-hidden="true">
        <defs><mask id="trl-furos">
          <rect width={W} height={H} fill="white" />
          {furos.map((f, k) => <rect key={k} x={f.x} y={f.y} width={f.w} height={f.h} rx={10} fill="black" />)}
        </mask></defs>
        <rect width={W} height={H} className="trl-escuro" mask="url(#trl-furos)" />
        {furos.map((f, k) => <rect key={k} x={f.x} y={f.y} width={f.w} height={f.h} rx={10} className="trl-moldura" />)}
      </svg>
      {/* Segura os cliques. No passo que pede clique no alvo, a área
          bloqueada é a tela MENOS os buracos (evenodd), e só ali o clique passa. */}
      {passo.livre && furos.length
        ? <svg className="trl-veu" width={W} height={H} aria-hidden="true">
            <path className="trl-bloqueio" fillRule="evenodd"
              d={`M0 0H${W}V${H}H0Z ${furos.map((f) => `M${f.x} ${f.y}h${f.w}v${f.h}h${-f.w}Z`).join(' ')}`} />
          </svg>
        : <div className="trl-bloq" />}
      <div className="trl-pop trl-dialogo" ref={balao} role="dialog" aria-modal="true" aria-labelledby={idTitulo} aria-describedby={idTexto}>
        <span className="trl-seta" ref={seta} />
        <div className="trl-bolinhas" aria-hidden="true">{passos.map((_, k) => <i key={k} className={k <= i ? 'on' : ''} />)}</div>
        <div className="trl-passo" aria-live="polite">Passo {i + 1} de {passos.length}</div>
        <h4 id={idTitulo}>{passo.titulo}</h4>
        <p id={idTexto}>{passo.texto}</p>
        <div className="trl-bts">
          <button type="button" className="trl-pular" onClick={() => sair('pular')}>Pular</button>
          {i > 0 && <button type="button" className="trl-btn trl-peq" onClick={() => ir(i - 1)}>Voltar</button>}
          <button type="button" className="trl-btn trl-pri trl-peq" ref={principal} onClick={proximo}>{ult ? 'Concluir' : 'Próximo'}</button>
        </div>
      </div>
    </div>
  }

  return <>
    {palco}
    {camada && createPortal(<div className="trl-raiz">{camada}</div>, document.body)}
  </>
}
