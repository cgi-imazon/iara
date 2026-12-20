import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './tour.css'

// Tour guiado do site novo (ideia 2 do entregas-sumauma/1-site/simulador-aviso-site-novo.html,
// escolhida pelo Flávio em 08/10/2026). Quem usa a Iara uma vez por semana
// não lê nota de versão: o tour ensina apontando o lugar exato, em poucos
// passos, e depois some. O estado (convite, tour, nada) mora no App, que é
// quem sabe em que tela a pessoa está; aqui fica só o desenho e a medição.
//
// Os alvos são marcados no DOM com data-tour="..." pelas telas, e não por ref:
// o tour não pode obrigar Lado e Início a expor refs só para ele, e um alvo que
// sumir (item escondido, tela mudada) vira passo pulado em vez de erro.

export type EstadoTour = 'convite' | 'tour' | null

const CHAVE_VISTO = 'sumauma.tour.visto'

/** Já viu (ou dispensou) o tour neste navegador. Sem storage, responde que não:
 *  o convite volta na próxima visita, o que é inofensivo. */
function jaVisto(): boolean {
  try {
    return localStorage.getItem(CHAVE_VISTO) === '1'
  } catch {
    return false
  }
}

function marcarVisto() {
  try {
    localStorage.setItem(CHAVE_VISTO, '1')
  } catch {
    /* sem storage: o convite volta na próxima visita */
  }
}

// Sete passos, menos de um minuto (a Equipe entrou em 03/12/2026). Mapa e Ocorrências andam juntos porque
// mudaram do mesmo jeito (lista parada à esquerda, ficha ao lado), e Ajustes
// divide o destaque com o item de rever para a pessoa sair sabendo onde ele
// fica. Relatórios só aponta: ao abrir a aba, quem explica é o onboarding dela,
// e as duas camadas nunca falam ao mesmo tempo.
type Passo = { alvos: string[]; titulo: string; texto: string }

const PASSOS: Passo[] = [
  {
    alvos: ['lado'],
    titulo: 'A navegação agora mora aqui',
    texto:
      'O que ficava na barra de cima está nesta barra, com o brasão do município no topo. A seta ao lado do nome recolhe a barra quando você quiser mais espaço.',
  },
  {
    alvos: ['inicio-numeros'],
    titulo: 'O site abre no Início',
    texto:
      'Antes ele abria no mapa. Agora a primeira tela conta a semana do município numa frase e em três números: alertas novos, quanto dos alertas prioritários já teve ida a campo e quantos papéis foram lavrados em 30 dias.',
  },
  {
    alvos: ['inicio-ir'],
    titulo: 'Para onde ir',
    texto:
      'Os alertas prioritários ainda sem registro de campo, os mais recentes primeiro, com o motivo de cada um. Os cinco primeiros levam número no mapa ao lado; "ver no Mapa" abre a lista inteira.',
  },
  {
    alvos: ['nav-mapa', 'nav-ocorrencias'],
    titulo: 'Mapa e Ocorrências: lista e ficha lado a lado',
    texto:
      'No Mapa, a lista de alertas fica à esquerda e a ficha abre ao lado; os chips de cima ligam e desligam camadas, e a legenda diz o que cada cor quer dizer. Ocorrências segue o mesmo jeito, e o número na barra conta as que esperam decisão.',
  },
  {
    alvos: ['nav-relatorios'],
    titulo: 'Relatórios: novo',
    texto:
      'Uma forma nova de montar o relatório a partir das evidências de campo. Na primeira vez que você abrir a aba, ela mesma explica como funciona.',
  },
  {
    alvos: ['nav-equipe'],
    titulo: 'A equipe da secretaria',
    texto:
      'Quem entra no aplicativo e na web. A coordenação cria acessos, gera senha provisória, desativa ou remove contas por aqui; os fiscais veem a lista.',
  },
  {
    alvos: ['nav-ajustes', 'rever'],
    titulo: 'Ajustes e este tour',
    texto:
      'Mudar senha, bases da secretaria e fontes de dados ficam em Ajustes. Logo abaixo está o Tour pelo site, para rever quando quiser.',
  },
]

const POR_EXTENSO = ['nenhum', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito']

// Quanto tempo o anel "Para rever, é aqui" fica aceso depois do tour.
const ANEL_MS = 3500

type Caixa = { left: number; top: number; right: number; bottom: number }

/** Retângulo que cobre todos os alvos presentes do passo, em coordenadas da
 *  janela. Elemento com tamanho zero conta como ausente: é o que sobra de um
 *  item escondido por display:none. */
function caixaDe(alvos: string[]): Caixa | null {
  let c: Caixa | null = null
  for (const a of alvos) {
    const el = document.querySelector(`[data-tour="${a}"]`)
    if (!el) continue
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) continue
    c = c
      ? { left: Math.min(c.left, r.left), top: Math.min(c.top, r.top), right: Math.max(c.right, r.right), bottom: Math.max(c.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  return c
}

const existe = (p: Passo) => caixaDe(p.alvos) !== null

type Props = {
  /** 'convite' quer dizer "convide se for a primeira visita": o App pode
   *  nascer com ele sempre, porque quem lê a chave do navegador é o Tour, e
   *  quem já viu recebe aoMudar(null) sem ver nada. 'tour' abre direto. */
  aberto: EstadoTour
  /** Chamado com 'tour' ao aceitar o convite e com null ao dispensar,
   *  concluir ou pular (o visto já foi gravado nesses casos). */
  aoMudar: (estado: EstadoTour) => void
}

export function Tour({ aberto, aoMudar }: Props) {
  // O convite espera um instante: aparecer antes de o Início pintar dá a
  // impressão de que a página quebrou, e é o mesmo atraso do simulador.
  const [pronto, setPronto] = useState(false)
  const [nConvite, setNConvite] = useState(PASSOS.length)
  // Os passos com alvo na tela, calculados ao abrir o tour. "Passo N de M"
  // conta só estes, para não prometer um passo que vai ser pulado.
  const [passos, setPassos] = useState<Passo[] | null>(null)
  const [i, setI] = useState(0)
  const [anel, setAnel] = useState(false)

  const popRef = useRef<HTMLDivElement>(null)
  const buracoRef = useRef<HTMLDivElement>(null)
  const primRef = useRef<HTMLButtonElement>(null)
  const anelRef = useRef<HTMLDivElement>(null)
  const anelTxtRef = useRef<HTMLDivElement>(null)
  const focoAntes = useRef<HTMLElement | null>(null)
  const timerAnel = useRef<number | undefined>(undefined)
  const idTitulo = useId()
  const idTexto = useId()

  useEffect(() => {
    const t = window.setTimeout(() => {
      setNConvite(PASSOS.filter(existe).length || PASSOS.length)
      setPronto(true)
    }, 600)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => () => window.clearTimeout(timerAnel.current), [])

  // A decisão de primeira visita mora aqui, junto da chave, para o App não
  // precisar conhecer o localStorage do tour.
  const [visto] = useState(jaVisto)
  useEffect(() => {
    if (aberto === 'convite' && visto) aoMudar(null)
  }, [aberto, visto, aoMudar])

  // Layout effect, e não effect: quando o tour é aberto a partir de outra
  // tela, o Início monta no mesmo commit, e só depois dele os alvos existem.
  // Aqui o DOM já está no lugar e nada pisca antes de o tour aparecer.
  useLayoutEffect(() => {
    if (aberto !== 'tour') {
      setPassos(null)
      return
    }
    focoAntes.current = document.activeElement as HTMLElement | null
    window.clearTimeout(timerAnel.current)
    setAnel(false)
    setPassos(PASSOS.filter(existe))
    setI(0)
  }, [aberto])

  const fase: 'convite' | 'tour' | null =
    aberto === 'tour' && passos ? 'tour' : aberto === 'convite' && pronto && !visto ? 'convite' : null
  const passo = fase === 'tour' && passos ? passos[i] : undefined

  const acenderRever = useCallback(() => {
    if (!document.querySelector('[data-tour="rever"]')) return
    window.clearTimeout(timerAnel.current)
    setAnel(true)
    timerAnel.current = window.setTimeout(() => setAnel(false), ANEL_MS)
  }, [])

  const fechar = useCallback(() => {
    marcarVisto()
    aoMudar(null)
    // O foco volta para onde estava (o item "Rever o tour", se veio dele).
    focoAntes.current?.focus?.({ preventScroll: true })
    acenderRever()
  }, [aoMudar, acenderRever])

  const andar = useCallback(
    (d: number) => {
      if (!passos) return
      const n = i + d
      if (n < 0) return
      if (n >= passos.length) fechar()
      else setI(n)
    },
    [i, passos, fechar],
  )

  // Medição imperativa, como no simulador: escrever left/top direto no estilo
  // evita um render do React a cada evento de scroll.
  const medir = useCallback(() => {
    const W = window.innerWidth
    const H = window.innerHeight
    if (passo) {
      const pop = popRef.current
      const bur = buracoRef.current
      if (pop && bur) {
        const c = caixaDe(passo.alvos)
        const pw = pop.offsetWidth
        const ph = pop.offsetHeight
        if (!c) {
          // O alvo sumiu no meio do caminho: escurece tudo e centraliza o balão.
          bur.dataset.vazio = '1'
          Object.assign(bur.style, { left: W / 2 + 'px', top: H / 2 + 'px', width: '0px', height: '0px' })
          pop.style.left = Math.max(12, (W - pw) / 2) + 'px'
          pop.style.top = Math.max(12, (H - ph) / 2) + 'px'
        } else {
          delete bur.dataset.vazio
          const pad = 6
          const x0 = Math.max(4, c.left - pad)
          const y0 = Math.max(4, c.top - pad)
          const x1 = Math.min(W - 4, c.right + pad)
          const y1 = Math.min(H - 4, c.bottom + pad)
          Object.assign(bur.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' })
          // À direita do alvo; sem espaço, embaixo; sem espaço embaixo, em cima.
          let x = c.right + 18
          let y = c.top
          if (x + pw > W - 12) {
            x = Math.min(c.left, W - pw - 12)
            y = c.bottom + 18
            if (y + ph > H - 12) y = c.top - ph - 18
          }
          pop.style.left = Math.max(12, x) + 'px'
          pop.style.top = Math.max(12, Math.min(y, H - ph - 12)) + 'px'
        }
      }
    }
    if (anel && anelRef.current && anelTxtRef.current) {
      const c = caixaDe(['rever'])
      if (c) {
        Object.assign(anelRef.current.style, { left: c.left + 'px', top: c.top + 'px', width: c.right - c.left + 'px', height: c.bottom - c.top + 'px' })
        const t = anelTxtRef.current
        t.style.left = Math.min(c.right + 14, W - t.offsetWidth - 8) + 'px'
        t.style.top = (c.top + c.bottom) / 2 - t.offsetHeight / 2 + 'px'
      }
    }
  }, [passo, anel])

  // A cada passo, traz o alvo para a vista (o "Precisa de você" pode estar
  // abaixo da dobra em tela baixa) e mede antes de pintar.
  useLayoutEffect(() => {
    if (passo) {
      const el = passo.alvos.map((a) => document.querySelector(`[data-tour="${a}"]`)).find(Boolean)
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    medir()
  }, [passo, medir])

  // Remede quando a janela muda, quando qualquer rolagem acontece (captura,
  // porque quem rola é o .b-corpo, não a janela) e quando o DOM muda: os
  // números do Início chegam depois e empurram o "Precisa de você" para baixo.
  useEffect(() => {
    if (!passo && !anel) return
    let quadro = 0
    const agendar = () => {
      cancelAnimationFrame(quadro)
      quadro = requestAnimationFrame(medir)
    }
    window.addEventListener('resize', agendar)
    window.addEventListener('scroll', agendar, true)
    const mo = new MutationObserver(agendar)
    mo.observe(document.body, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(quadro)
      window.removeEventListener('resize', agendar)
      window.removeEventListener('scroll', agendar, true)
      mo.disconnect()
    }
  }, [passo, anel, medir])

  // Foco no botão principal a cada passo e ao abrir o convite: Enter avança.
  useEffect(() => {
    if (fase) primRef.current?.focus({ preventScroll: true })
  }, [fase, i])

  // Teclado: Esc fecha, setas andam, Tab fica preso dentro do diálogo
  // (aria-modal promete isso ao leitor de tela; o teclado precisa cumprir).
  useEffect(() => {
    if (!fase) return
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        fechar()
      } else if (fase === 'tour' && e.key === 'ArrowRight') {
        e.preventDefault()
        andar(1)
      } else if (fase === 'tour' && e.key === 'ArrowLeft') {
        e.preventDefault()
        andar(-1)
      } else if (e.key === 'Tab') {
        const caixa = document.querySelector('.tg-dialogo')
        const bts = caixa ? [...caixa.querySelectorAll<HTMLButtonElement>('button')] : []
        if (!bts.length) return
        const pos = bts.indexOf(document.activeElement as HTMLButtonElement)
        const prox = e.shiftKey ? (pos <= 0 ? bts.length - 1 : pos - 1) : pos === -1 || pos === bts.length - 1 ? 0 : pos + 1
        e.preventDefault()
        bts[prox].focus()
      }
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [fase, andar, fechar])

  // Nenhum alvo na tela (não deveria acontecer no Início): encerra sem drama.
  useEffect(() => {
    if (fase === 'tour' && passos && !passos.length) fechar()
  }, [fase, passos, fechar])

  if (!fase && !anel) return null

  let conteudo = null
  if (fase === 'convite') {
    conteudo = (
      <div className="tg-fundo">
        <div className="tg-convite tg-dialogo" role="dialog" aria-modal="true" aria-labelledby={idTitulo} aria-describedby={idTexto}>
          <h3 id={idTitulo}>A Iara mudou de cara</h3>
          <p id={idTexto}>
            Quer ver onde ficou cada coisa? São {POR_EXTENSO[nConvite] ?? nConvite} passos, menos de um minuto.
          </p>
          <div className="tg-bts">
            <button type="button" className="tg-btn" onClick={fechar}>
              Agora não
            </button>
            <button type="button" className="tg-btn tg-pri" ref={primRef} onClick={() => aoMudar('tour')}>
              Começar o tour
            </button>
          </div>
        </div>
      </div>
    )
  } else if (passo && passos) {
    const ult = i === passos.length - 1
    conteudo = (
      <div className="tg-spot">
        <div className="tg-buraco" ref={buracoRef} />
        <div
          className="tg-pop tg-dialogo"
          ref={popRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={idTitulo}
          aria-describedby={idTexto}
        >
          <div className="tg-bolinhas" aria-hidden="true">
            {passos.map((_, k) => (
              <i key={k} className={k <= i ? 'on' : ''} />
            ))}
          </div>
          <div className="tg-passo" aria-live="polite">
            Passo {i + 1} de {passos.length}
          </div>
          <h4 id={idTitulo}>{passo.titulo}</h4>
          <p id={idTexto}>{passo.texto}</p>
          <div className="tg-bts">
            {ult ? (
              <span className="tg-mola" />
            ) : (
              <button type="button" className="tg-pular" onClick={fechar}>
                pular
              </button>
            )}
            {i > 0 && (
              <button type="button" className="tg-btn tg-peq" onClick={() => andar(-1)}>
                Voltar
              </button>
            )}
            <button type="button" className="tg-btn tg-pri tg-peq" ref={primRef} onClick={() => andar(1)}>
              {ult ? 'Concluir' : 'Próximo'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return createPortal(
    <div className="tg-raiz">
      {conteudo}
      {anel && (
        <>
          <div className="tg-anel" ref={anelRef} aria-hidden="true" />
          <div className="tg-anel-txt" ref={anelTxtRef} role="status">
            Para rever, é aqui
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}
