// Liga a rota (rota.ts) ao histórico do navegador. Uma regra só evita o laço
// estado, endereço, popstate, estado: o endereço é escrito NO GESTO (navegar,
// filtrar, fechar), nunca por um efeito que observa o estado. O popstate só
// lê o endereço e põe no estado, sem escrever nada de volta (a não ser o
// conserto de um endereço que não vale, com replace, que não dispara nada).
//
// Passo novo (pushState): trocar de tela, abrir ficha, abrir foto ou mapa
// ampliado, abrir a Bancada. Troca no lugar (replaceState): filtro, e o que a
// tela escolhe sozinha (a primeira ficha da lista, o id que não existe).
//
// Fechar (o X, o Esc) desfaz o passo quando o passo anterior é o pai, com
// history.back(): assim o Voltar seguinte não reabre o que se acabou de
// fechar. Os filtros mexidos com a ficha aberta seguem junto (o pai é
// regravado ao chegar). Se o anterior não é o pai (veio de outra tela, ou do
// endereço colado), fechar troca o endereço no lugar.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  caminhoDaRota,
  ehAncestral,
  escreverRota,
  lerRota,
  rotaSemFicha,
  rotaVazia,
  type Rota,
  type Tela,
} from './rota.ts'

type Marca = { sumauma: 1; pai: string }

function marca(): Marca | null {
  const s = window.history.state as Partial<Marca> | null
  return s && s.sumauma === 1 && typeof s.pai === 'string' ? (s as Marca) : null
}

// O endereço inteiro com o hash novo; a busca (fora do hash) fica como está,
// menos o `?ocorrencia=` do link antigo.
function href(hash: string, semLegado = false) {
  const url = new URL(window.location.href)
  if (semLegado) url.searchParams.delete('ocorrencia')
  url.hash = hash
  return url.toString()
}

// O Início é a raiz do site, sem hash: o endereço de quem só entrou continua
// limpo, e o Voltar até lá mostra o mesmo endereço de sempre.
function hashDe(r: Rota) {
  const h = escreverRota(r)
  return h === '#/' ? '' : h
}

export function useRota(podeTelemetria: boolean) {
  const permitir = useCallback(
    (r: Rota): Rota => (r.tela === 'telemetria' && !podeTelemetria ? rotaVazia('inicio') : r),
    [podeTelemetria],
  )

  const [rota, setRota] = useState<Rota>(() => {
    const { rota: lida, legado } = lerRota(window.location.hash, window.location.search)
    const r = permitir(lida)
    // Endereço que não vale como veio (link antigo, caminho desconhecido,
    // telemetria sem permissão, filtro fora da régua): conserta no lugar. Sem
    // hash nenhum (a raiz do site), deixa como está.
    const certo = hashDe(r)
    if (legado || window.location.hash !== certo) {
      window.history.replaceState(window.history.state, '', href(certo, true))
    }
    return r
  })
  const atual = useRef(rota)
  // A última rota de cada tela: o menu volta a ela (a ficha do mapa e os
  // filtros continuam onde estavam, como antes do endereço existir).
  const ultima = useRef<Partial<Record<Tela, Rota>>>({ [rota.tela]: rota })
  // Fechar com history.back(): o que pôr no endereço quando o popstate chegar.
  const pendente = useRef<Rota | null>(null)

  const aplicar = useCallback((r: Rota) => {
    atual.current = r
    ultima.current[r.tela] = r
    setRota(r)
  }, [])

  useEffect(() => {
    function aoVoltar() {
      let r = permitir(lerRota(window.location.hash, window.location.search).rota)
      if (pendente.current) {
        r = pendente.current
        pendente.current = null
        window.history.replaceState(window.history.state, '', href(hashDe(r)))
      } else if (hashDe(r) !== window.location.hash) {
        // hash digitado à mão que não vale: conserta sem criar passo
        window.history.replaceState(window.history.state, '', href(hashDe(r)))
      }
      aplicar(r)
    }
    window.addEventListener('popstate', aoVoltar)
    return () => window.removeEventListener('popstate', aoVoltar)
  }, [permitir, aplicar])

  /** Troca o endereço no lugar, sem criar passo (filtros, escolha automática, id inválido). */
  const trocar = useCallback(
    (nova: Rota) => {
      const r = permitir(nova)
      const h = hashDe(r)
      if (window.location.hash !== h) window.history.replaceState(window.history.state, '', href(h))
      aplicar(r)
    },
    [permitir, aplicar],
  )

  /** Fecha a ficha ou a camada: desfaz o passo quando o anterior é o pai. */
  const fechar = useCallback(
    (alvo: Rota) => {
      const r = permitir(alvo)
      const m = marca()
      if (m && m.pai === caminhoDaRota(r) && caminhoDaRota(atual.current) !== m.pai) {
        pendente.current = r
        window.history.back()
        return
      }
      trocar(r)
    },
    [permitir, trocar],
  )

  /** Navegação: passo novo, a não ser que só os filtros mudem ou que seja fechar. */
  const navegar = useCallback(
    (nova: Rota) => {
      const r = permitir(nova)
      const de = atual.current
      if (escreverRota(r) === escreverRota(de)) return
      if (caminhoDaRota(r) === caminhoDaRota(de)) return trocar(r)
      if (ehAncestral(r, de)) return fechar(r)
      const m: Marca = { sumauma: 1, pai: caminhoDaRota(de) }
      window.history.pushState(m, '', href(hashDe(r)))
      aplicar(r)
    },
    [permitir, trocar, fechar, aplicar],
  )

  /** Para onde o menu leva: a última rota daquela tela, sem camada por cima. */
  const rotaDoMenu = useCallback((tela: Tela): Rota => {
    const r = ultima.current[tela]
    if (!r) return rotaVazia(tela)
    // A Bancada não volta pelo menu (como antes: a aba abre na lista).
    return { ...r, camada: null, relatorio: tela === 'relatorios' ? null : r.relatorio }
  }, [])

  /** A última rota conhecida de uma tela (o mapa fica montado escondido e precisa dela). */
  const ultimaDe = useCallback((tela: Tela): Rota => ultima.current[tela] ?? rotaVazia(tela), [])

  /** Antes de trocar de município (que recarrega a página): a ficha do endereço é do tenant que sai. */
  const esquecerFichas = useCallback(() => {
    window.history.replaceState(null, '', href(hashDe(rotaSemFicha(atual.current)), true))
  }, [])

  return { rota, navegar, trocar, fechar, rotaDoMenu, ultimaDe, esquecerFichas }
}
