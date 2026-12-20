// O painel de Dicas da Bancada (modelos fixos): botão flutuante no pé da
// tela e, ao clicar, uma gaveta por cima do papel. Versão V4 do simulador
// `entregas-sumauma/2-relatorios/b-dicas/simulador-dicas-do-relatorio.html`, aprovada pelo Flávio em 14/10.
//
// Regras do que se diz aqui (ver `dicas.ts`): tom de oferta, abre pelo que o
// relatório já tem, nada de MP nem promotor, a nota é do documento (faixa e
// fração), "agora não" sem justificativa, e nada trava a exportação.

import { useEffect, useRef, useState } from 'react'
import { ROTULO_FAIXA, type Faixa, type Peso, type Ponto, type SugestaoIA } from './dicas.ts'

export interface Dica {
  id: string
  n: number
  titulo: string
  ganho: string
  peso: Peso
  alvo: string | null
  ia: boolean
  /** Acrescentar: abrir o lugar no papel, ou aplicar o texto da IA. */
  podeAcrescentar: boolean
  sug?: SugestaoIA
}

const CHAVE_LARGURA = 'sumauma.relatorio.dicas.largura'
const ROT_PESO: Record<Peso, string> = { 3: 'faz mais diferença', 2: 'ajuda', 1: 'detalhe' }

function Sinal({ peso }: { peso: Peso }) {
  return <span className="dc-sinal" title={ROT_PESO[peso]} aria-label={ROT_PESO[peso]}>
    {[1, 2, 3].map((k) => <i key={k} className={k <= peso ? 'on' : ''} />)}</span>
}

export function Barra({ faixa, fr }: { faixa: Faixa; fr: number }) {
  return <div className={`dc-barra ${faixa}`}><div className="dc-preench" style={{ width: `${Math.round(fr * 100)}%` }} /><i style={{ left: '50%' }} /><i style={{ left: '80%' }} /></div>
}

/** O botão flutuante: diz para que serve e traz a nota em miniatura. */
export function BotaoDicas({ n, faixa, fr, aoAbrir }: { n: number; faixa: Faixa; fr: number; aoAbrir: () => void }) {
  return (
    <div className="dc-flut-wrap">
      <button className="dc-flut" data-tour-rel="dicas" onClick={aoAbrir} title="Abrir as dicas">
        <span className="dc-ic">✦</span>
        <span className="dc-flut-t"><b>{n ? `${n} ${n === 1 ? 'dica' : 'dicas'}` : 'Dicas'}</b>
          <small>{n ? 'para melhorar o relatório' : 'tudo coberto por aqui'}</small>
          <Barra faixa={faixa} fr={fr} /></span>
      </button>
    </div>
  )
}

export function GavetaDicas(p: {
  topo: number
  faixa: Faixa; fr: number; cobertos: Ponto[]; aplicaveis: number
  dicas: Dica[]; aberta: string | null; adiadas: { id: string; titulo: string }[]
  revisando: boolean; revisado: boolean; temTexto: boolean
  aoAbrirItem: (id: string | null) => void
  aoAcrescentar: (d: Dica) => void; aoVer: (d: Dica) => void; aoAdiar: (d: Dica) => void; aoVoltar: (id: string) => void
  aoRevisar: () => void; aoFechar: () => void
}) {
  const [largura, setLargura] = useState(() => { try { const v = Number(localStorage.getItem(CHAVE_LARGURA)); return v >= 280 ? v : 360 } catch { return 360 } })
  const [cob, setCob] = useState(false)
  const [adi, setAdi] = useState(false)
  const lista = useRef<HTMLDivElement>(null)
  // Item aberto por um marcador da margem: rola a LISTA até ele, nunca o papel.
  useEffect(() => { if (p.aberta) lista.current?.querySelector(`[data-dica="${p.aberta}"]`)?.scrollIntoView({ block: 'nearest' }) }, [p.aberta])

  const arrastar = (e: React.PointerEvent) => {
    e.preventDefault()
    let ultimo = largura
    const mover = (ev: PointerEvent) => { ultimo = Math.round(Math.min(Math.max(280, window.innerWidth - ev.clientX), 620)); setLargura(ultimo) }
    const soltar = () => {
      window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar)
      try { localStorage.setItem(CHAVE_LARGURA, String(ultimo)) } catch { /* sem storage: vale nesta visita */ }
    }
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar)
  }

  return (
    // ⚠ div e não aside: o estilos.css do app posiciona todo aside como o
    // painel flutuante do mapa (a gaveta ia parar à esquerda).
    <div className="dc-gaveta" role="complementary" style={{ top: p.topo, width: largura }} aria-label="Dicas para melhorar o relatório">
      <div className="dc-puxador" onPointerDown={arrastar} title="Arraste para mudar a largura" />
      <div className="dc-cab"><b>Dicas</b><span className="dc-beta">beta</span><span className="dc-esp" />
        <button className="dc-x" onClick={p.aoFechar} aria-label="Fechar as dicas" title="Fechar">×</button></div>
      <div className="dc-nota" title="Pontos que costumam fortalecer um relatório. A conta é deste documento, só por regras fixas, e o que não se aplica ao caso fica de fora.">
        <div className="dc-nota-l"><span>{ROTULO_FAIXA[p.faixa]}</span><span className="dc-frac">{p.cobertos.length} de {p.aplicaveis}</span></div>
        <Barra faixa={p.faixa} fr={p.fr} />
      </div>
      <div className="dc-corpo" ref={lista}>
        {p.cobertos.length > 0 && <>
          <button className="dc-linha dc-cob" onClick={() => setCob(!cob)} aria-expanded={cob}>
            <span>✓ {p.cobertos.length} {p.cobertos.length === 1 ? 'ponto já coberto' : 'pontos já cobertos'}</span><span className="dc-chev">{cob ? '−' : '+'}</span></button>
          {cob && <ul className="dc-cobertos">{p.cobertos.map((c) => <li key={c.id}>{c.temTexto}</li>)}</ul>}
        </>}
        {p.dicas.length > 0
          ? <ul className="dc-itens">{p.dicas.map((d) => {
              const on = p.aberta === d.id
              return <li key={d.id} data-dica={d.id} className={`dc-it${on ? ' on' : ''}${d.ia ? ' ia' : ''}`}>
                <button className="dc-it-cab" onClick={() => p.aoAbrirItem(on ? null : d.id)} aria-expanded={on}>
                  <span className={`dc-num p${d.peso}`}>{d.n}</span><span className="dc-it-t">{d.titulo}</span><Sinal peso={d.peso} />
                  <span className="dc-chev">{on ? '−' : '+'}</span></button>
                {on && <div className="dc-it-corpo">
                  <p>{d.ganho}</p>
                  {d.sug?.novo && <p className="dc-novo"><span>Em vez de</span> “{d.sug.trecho}”<br /><span>ficaria</span> “{d.sug.novo}”</p>}
                  <div className="dc-acoes">
                    {d.podeAcrescentar && <button className="dc-prim" onClick={() => p.aoAcrescentar(d)}>Acrescentar</button>}
                    {d.alvo && <button className="dc-lnk" onClick={() => p.aoVer(d)}>Ver no papel</button>}
                    <button className="dc-lnk" onClick={() => p.aoAdiar(d)}>Agora não</button>
                  </div>
                </div>}
              </li>
            })}</ul>
          : <p className="dc-cinza">Nenhuma dica aberta por aqui.</p>}

        <div className="dc-ia">
          {p.revisando
            ? <div className="dc-revisando"><span className="dc-gira" />Revisando o texto...</div>
            : p.revisado
              ? <p className="dc-cinza">As sugestões da revisão estão na lista, em lilás. <button className="dc-lnk" disabled={!p.temTexto} onClick={p.aoRevisar}>Revisar de novo</button></p>
              : <><b>Revisão do texto com IA</b>
                  <p>Encontra o que a lista não vê: números que não batem com os dados de campo, trechos vagos, contexto que falta. Leva alguns segundos, e nada muda sem o seu OK.</p>
                  <button className="dc-ia-bt" disabled={!p.temTexto} onClick={p.aoRevisar}
                    title={p.temTexto ? '' : 'Depois de Processar: a revisão lê o texto redigido'}>Revisar o texto agora</button></>}
        </div>

        {p.adiadas.length > 0 && <>
          <button className="dc-linha dc-adiadas" onClick={() => setAdi(!adi)} aria-expanded={adi}>
            <span>{p.adiadas.length} {p.adiadas.length === 1 ? 'deixada' : 'deixadas'} para depois</span><span className="dc-chev">{adi ? '−' : '+'}</span></button>
          {adi && <ul className="dc-cobertos">{p.adiadas.map((a) => <li key={a.id}>{a.titulo} <button className="dc-lnk" onClick={() => p.aoVoltar(a.id)}>trazer de volta</button></li>)}</ul>}
        </>}
      </div>
    </div>
  )
}

/** Os marcadores numerados na margem do papel, ao lado do trecho de cada dica. */
export function Marcadores({ itens, aceso, aoClicar }: {
  itens: { id: string; n: number; peso: Peso; ia: boolean; x: number; y: number }[]
  aceso: string | null; aoClicar: (id: string) => void
}) {
  return <>{itens.map((m) => (
    <button key={m.id} className={`dc-marca p${m.peso}${m.ia ? ' ia' : ''}${aceso === m.id ? ' aceso' : ''}`}
      style={{ left: m.x, top: m.y }} onClick={() => aoClicar(m.id)} title={`Dica ${m.n}`}>{m.n}</button>
  ))}</>
}
