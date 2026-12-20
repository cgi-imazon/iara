// A faixa provisória que escolhe a IA da leitura e da redação e o sistema que
// junta as ocorrências no documento (ver `ia.ts`).
// Some quando a escolha de modelo deixar de ser teste.

import { useState } from 'react'
import './seletor-ia.css'
import { ESFORCOS, INTEGRACOES, MODELOS_IA, escolherIa, escolherIntegracao, iaEscolhida, integracaoEscolhida, type EscolhaIA, type Integracao } from './ia.ts'

export function SeletorIA({ aoMudar, aoMudarIntegracao }: { aoMudar?: (v: EscolhaIA) => void; aoMudarIntegracao?: (v: Integracao) => void }) {
  const [v, setV] = useState<EscolhaIA>(iaEscolhida)
  const [integ, setInteg] = useState<Integracao>(integracaoEscolhida)
  const dica = INTEGRACOES.find((i) => i.id === integ)?.dica
  const modelo = MODELOS_IA.find((m) => m.id === v.modelo) ?? MODELOS_IA[0]
  const mudar = (n: EscolhaIA) => { setV(n); escolherIa(n); aoMudar?.(n) }
  return (
    <div className="sia-faixa" role="group" aria-label="IA usada nos testes">
      <span className="sia-rot">Beta · IA da leitura e da redação</span>
      <select className="sia-sel" value={v.modelo} aria-label="Modelo"
        onChange={(e) => mudar({ ...v, modelo: e.target.value })}>
        {MODELOS_IA.map((m) => <option key={m.id} value={m.id}>{m.rotulo} · US$ {m.entrada}/{m.saida}</option>)}
      </select>
      <select className="sia-sel" value={modelo.esforco ? v.esforco ?? '' : ''} disabled={!modelo.esforco} aria-label="Esforço"
        onChange={(e) => mudar({ ...v, esforco: e.target.value || null })}>
        {modelo.esforco
          ? <><option value="">esforço padrão</option>{ESFORCOS.map((x) => <option key={x} value={x}>esforço {x}</option>)}</>
          : <option value="">esforço não se aplica</option>}
      </select>
      <span className="sia-preco" title="dólares por milhão de tokens, entrada/saída">por milhão de tokens</span>
      <span className="sia-sep" aria-hidden="true" />
      <span className="sia-rot">Integração</span>
      <select className="sia-sel" value={integ} aria-label="Sistema de integração das ocorrências" title={dica}
        onChange={(e) => { const n = e.target.value as Integracao; setInteg(n); escolherIntegracao(n); aoMudarIntegracao?.(n) }}>
        {INTEGRACOES.map((i) => <option key={i.id} value={i.id}>{i.rotulo}</option>)}
      </select>
      {integ === 'completa' && <span className="sia-preco">o modelo acima vale só para ler papel; os papéis da completa têm modelo próprio</span>}
    </div>
  )
}
