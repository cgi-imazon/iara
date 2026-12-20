// O que o sistema de integração em teste decidiu, e quanto custou cada rodada.
//
// PROVISÓRIO, como a faixa do topo (Flávio, 08/10: comparar os quatro
// sistemas na prática). Mostra a decisão da IA com o porquê de cada seção,
// porque decisão que não se vê não se avalia; e o histórico de rodadas do
// relatório, que é a régua da comparação (custo, chamadas, tempo, falhas).

import { useState } from 'react'
import type { MapaGuardado } from './api.ts'
import type { Integracao } from './ia.ts'
import { INTEGRACOES } from './ia.ts'
import { rotuloDoFato } from './fontes.ts'
import { rotuloIA, type Conferencia, type Execucao, type PlanoGuardado } from './orquestrar.ts'

const PAPEL: Record<string, string> = {
  objetivo: 'objetivo', localizacao: 'localização', constatacoes: 'constatações de campo',
  conclusoes: 'conclusões', escritorio: 'escritório (fica lacuna)',
}
const usd = (c: number) => (c / 100).toFixed(c < 10 ? 3 : 2).replace('.', ',')
const quando = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const nomeDo = (s: string) => INTEGRACOES.find((i) => i.id === s)?.rotulo ?? s

export function PainelIntegracao({ integ, mapa, plano, conferencia, historico, teto, aoEsquecerMapa }: {
  integ: Integracao
  mapa: MapaGuardado | null
  plano: PlanoGuardado | null
  conferencia: Conferencia | null
  historico: Execucao[]
  teto: number
  aoEsquecerMapa: () => void
}) {
  const [aberto, setAberto] = useState(true)
  const fato = (n: number) => { const f = plano?.fatos[n - 1]; return f ? `${n}. ${rotuloDoFato(f)}` : `${n}` }

  return (
    <div className="pi-caixa rb-faixa">
      <div className="pi-cab">
        <b>Integração (beta): {nomeDo(integ)}</b>
        <button className="rel-link" onClick={() => setAberto(!aberto)}>{aberto ? 'recolher' : 'ver o que a IA decidiu'}</button>
      </div>
      {aberto && <>
        {integ === 'atual' && <p className="pi-p">A palavra-chave do título decide o papel de cada seção e o código distribui os fatos. Nenhuma IA na integração.</p>}

        {(integ === 'hibrido' || integ === 'simples') && (!mapa
          ? <p className="pi-p">Ainda não há mapa deste modelo. Ao clicar em Processar, a IA {integ === 'hibrido' ? 'olha só as seções que a palavra-chave não reconheceu' : 'diz o papel de todas as seções'} e o mapa fica guardado no modelo.</p>
          : <>
              <p className="pi-p">
                {mapa.tentativas === 0 ? 'A palavra-chave reconheceu todas as seções: nenhuma chamada.'
                  : <>Mapa de {rotuloIA(mapa.modelo_ia)} em {quando(mapa.em)}, {mapa.tentativas} {mapa.tentativas > 1 ? 'chamadas' : 'chamada'}, US$ {usd(mapa.custo_centavos)}.</>}
                {' '}<button className="rel-link" onClick={aoEsquecerMapa}>apagar e mapear de novo</button>
              </p>
              {mapa.recusado && <p className="pi-p pi-alerta">O código recusou a resposta duas vezes ({mapa.recusado}). Vale a regra fixa.</p>}
              {Object.keys(mapa.secoes).length > 0 && <ul className="pi-lista">
                {Object.entries(mapa.secoes).map(([t, s]) => <li key={t}>
                  <b>{t}</b>: {PAPEL[s.papel] ?? s.papel}
                  {s.recebe?.length ? <span className="pi-fraco"> · recebe {s.recebe.join(', ')}</span> : null}
                  {s.porque && <div className="pi-fraco">{s.porque}</div>}
                </li>)}
              </ul>}
              {mapa.ajustes?.length ? <p className="pi-p pi-fraco">Ajustes do código: {mapa.ajustes.join('; ')}</p> : null}
            </>)}

        {integ === 'completa' && (!plano
          ? <p className="pi-p">Ainda sem plano para este modelo. O Processar descreve cada foto (Haiku 5.5), planeja o documento (Opus 5.5), redige cada seção com a orientação do plano (Sonnet 5.5) e confere o todo (Sonnet 5.5). Teto: US$ {usd(teto)} por rodada.</p>
          : <>
              <p className="pi-p">
                <span className={`pi-selo ${plano.plano.caso}`}>{plano.plano.caso === 'varios' ? 'vários casos' : 'um caso só'}</span>{' '}
                {plano.plano.porque}
                <span className="pi-fraco"> · plano de {rotuloIA(plano.modelo_ia)} em {quando(plano.em)}, US$ {usd(plano.custo_centavos)}, {plano.fatos.length} fatos, {plano.plano.fotos.length} fotos escolhidas</span>
              </p>
              <ul className="pi-lista">
                {plano.plano.secoes.map((s) => <li key={s.titulo}>
                  <b>{s.titulo}</b>: {PAPEL[s.papel] ?? s.papel}{s.papel !== 'escritorio' && <span className="pi-fraco"> · {s.fatos.length} fatos</span>}
                  {s.orientacao && <div className="pi-fraco">{s.orientacao}</div>}
                </li>)}
              </ul>
              {(plano.plano.alertas.length > 0 || (conferencia?.alertas.length ?? 0) > 0) && <div className="pi-alertas">
                <div className="pi-rot">Contradições e avisos</div>
                {plano.plano.alertas.map((a, k) => <div key={`p${k}`} className="pi-alerta">
                  <span className="pi-de">plano</span> {a.texto}{a.fatos.length > 0 && <span className="pi-fraco"> ({a.fatos.map(fato).join('; ')})</span>}</div>)}
                {conferencia?.alertas.map((a, k) => <div key={`c${k}`} className="pi-alerta">
                  <span className="pi-de">conferência</span> {a.texto}{a.fatos.length > 0 && <span className="pi-fraco"> ({a.fatos.map(fato).join('; ')})</span>}</div>)}
              </div>}
              {plano.ajustes.length > 0 && <p className="pi-p pi-fraco">Ajustes do código no plano: {plano.ajustes.join('; ')}</p>}
            </>)}

        {historico.length > 0 && <div className="rolar pi-hist">
          <div className="pi-rot">Rodadas deste relatório</div>
          <table>
            <thead><tr><th>Quando</th><th>Sistema</th><th>Custo</th><th>Chamadas</th><th>Tempo</th><th>Falhas</th></tr></thead>
            <tbody>{[...historico].reverse().slice(0, 8).map((h, k) => <tr key={k}>
              <td>{quando(h.em)}</td><td>{nomeDo(h.sistema)}{h.simulado ? ' (simulado)' : ''}</td>
              <td>US$ {usd(h.custo_centavos)}</td><td>{h.chamadas}</td><td>{h.segundos} s</td>
              <td title={h.nota}>{h.falhas}{h.nota ? ' *' : ''}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </>}
    </div>
  )
}
