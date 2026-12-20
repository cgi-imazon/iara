// A aba Relatórios: a lista e a bancada.
//
// Criar e revisar acontecem numa tela só, a bancada (`Bancada.tsx`), que é a
// versão escolhida pelo Flávio em 05/10 no simulador das três versões. A
// tela de três blocos empilhados, a tela de exportar e a revisão em lista de
// campos saíram: PDF e foto viram Word e passam pelo mesmo papel.
//
// Na primeira visita, um convite para o tour (`TourRelatorios.tsx`, opção A
// do simulador de onboarding, 08/10); o "?" ao lado do título reabre.

import { useCallback, useEffect, useRef, useState } from 'react'
import './relatorios.css'
import { meuPerfil, ocorrenciasRecentes, type Ocorrencia, type Tenant } from '../dados.ts'
import * as api from './api.ts'
import { dataBR } from './razao.ts'
import { Bancada } from './Bancada.tsx'
import { TourRelatorios, tourDosRelatoriosVisto } from './TourRelatorios.tsx'
import type { ModeloRelatorio, Relatorio } from './tipos.ts'
import type { Rota } from '../casca/rota.ts'
import { modeloFixoDe } from './modelos/index.ts'

type Linha = Relatorio & { ocorrencias: string[] }

// A Bancada aberta mora no endereço (#/relatorios/<id>, #/relatorios/novo):
// abrir é passo, e o Voltar do navegador volta à lista. O tour não entra.
export function Relatorios({
  tenant,
  rota,
  navegar,
  trocar,
  fechar,
}: {
  tenant: Tenant | null
  rota: Rota
  navegar: (r: Rota) => void
  trocar: (r: Rota) => void
  fechar: (r: Rota) => void
}) {
  const rel = rota.relatorio
  const [tenantId, setTenantId] = useState<string | null>(null)
  const [relatorios, setRelatorios] = useState<Linha[]>([])
  const [modelos, setModelos] = useState<ModeloRelatorio[]>([])
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([])
  const [resumos, setResumos] = useState<Map<string, api.ResumoOc>>(new Map())
  const [aberto, setAberto] = useState<Linha | null>(null)
  const [modeloInicial, setModeloInicial] = useState<string | null>(null)
  const [iniciais, setIniciais] = useState<string[] | undefined>(undefined)
  const [vez, setVez] = useState(0)
  const [tour, setTour] = useState(false)
  const [recado, setRecado] = useState<string | null>(null)
  const [carregado, setCarregado] = useState(false)
  // Relatório que nasceu nesta Bancada (era "novo"): o endereço passa a dizer
  // o id, e a Bancada continua a mesma, sem remontar.
  const criado = useRef<string | null>(null)

  useEffect(() => { meuPerfil().then((p) => setTenantId(p?.tenant_id ?? null)) }, [])

  const recarregar = useCallback(async () => {
    const [r, m, o] = await Promise.all([api.listarRelatorios(), api.listarModelos(), ocorrenciasRecentes(200)])
    setRelatorios(r); setModelos(m); setOcorrencias(o); setCarregado(true)
    setResumos(await api.resumoDasOcorrencias(o.map((x) => x.id)))
  }, [])
  useEffect(() => { void recarregar() }, [recarregar])

  const bancada = (r: Linha | null, modelo: string | null, ocs?: string[]) => {
    setAberto(r); setModeloInicial(modelo); setIniciais(ocs); setVez((v) => v + 1)
    criado.current = null
    navegar({ ...rota, relatorio: r ? r.id : 'novo', filtros: !r && modelo ? { modelo } : {} })
  }
  // Bancada pedida pelo endereço (F5, link, Avançar): o retrato do relatório
  // sai da lista, uma vez. Id que a lista não tem (apagado, de outro
  // município) volta à lista sem erro.
  const modeloDoEndereco = rota.filtros.modelo ?? null
  useEffect(() => {
    if (!rel) { criado.current = null; return }
    if (rel === 'novo') {
      if (aberto) { setAberto(null); setModeloInicial(modeloDoEndereco); setIniciais(undefined); setVez((v) => v + 1) }
      return
    }
    if (rel === criado.current || aberto?.id === rel || !carregado) return
    const r = relatorios.find((x) => x.id === rel)
    if (r) { setAberto(r); setModeloInicial(null); setIniciais(undefined); setVez((v) => v + 1) }
    else trocar({ ...rota, relatorio: null, filtros: {} })
  }, [rel, carregado, relatorios, aberto, modeloDoEndereco, rota, trocar])
  // Saiu da Bancada pelo Voltar do navegador: a lista relê, como no "voltar à lista".
  const tinhaBancada = useRef(!!rel)
  useEffect(() => {
    if (tinhaBancada.current && !rel) void recarregar()
    tinhaBancada.current = !!rel
  }, [rel, recarregar])
  const pronta = rel === 'novo' || (rel != null && (rel === criado.current || aberto?.id === rel))

  // O convite espera a lista pintar: aparecer antes dá a impressão de que a
  // página quebrou (o mesmo atraso do tour do site).
  useEffect(() => {
    if (tourDosRelatoriosVisto()) return
    const t = window.setTimeout(() => setTour(true), 600)
    return () => window.clearTimeout(t)
  }, [])
  useEffect(() => {
    if (!recado) return
    const t = window.setTimeout(() => setRecado(null), 5000)
    return () => window.clearTimeout(t)
  }, [recado])

  if (rel && pronta) {
    return <Bancada key={vez} tenantId={tenantId} tenant={tenant} modelos={modelos} relatorios={relatorios}
      ocorrencias={ocorrencias} resumos={resumos} aberto={rel === 'novo' || rel === criado.current ? null : aberto}
      modeloInicial={rel === 'novo' ? (modeloInicial ?? modeloDoEndereco) : modeloInicial} ocorrenciasIniciais={iniciais}
      aoCriar={(id) => { criado.current = id; trocar({ ...rota, relatorio: id, filtros: {} }) }}
      aoVoltar={() => fechar({ ...rota, relatorio: null, filtros: {} })} aoMudar={() => void api.listarRelatorios().then(setRelatorios)} />
  }
  if (rel) return <div className="rel-wrap rel-b"><p className="rel-vazio">abrindo o relatório...</p></div>

  const lista = (
      <div className="rel-wrap rel-b">
        {/* Diagramação do desenho original (simulador do site, 08/10): coluna
            centrada e mais estreita, uma linha de explicação, criar em
            verde-limão, e cada relatório com uma ação principal só; o que é
            ocasional (novo com este modelo, apagar) vira link discreto. */}
        <div className="rel-cab">
          <div>
            <div className="rel-titulo">
              <h2>Relatórios</h2>
              <button className="rel-rever" onClick={() => setTour(true)} title="Rever o tour" aria-label="Rever o tour da aba Relatórios"><i>?</i>Rever o tour</button>
            </div>
            <p className="rel-sub">O relatório sai no papel da secretaria. A Bancada abre ao criar ou ao continuar um rascunho.</p>
          </div>
          <button className="rel-novo" data-tour-rel="criar" onClick={() => bancada(null, null)}>Novo relatório</button>
        </div>
        {relatorios.length === 0 && <p className="rel-vazio">Nenhum relatório ainda. O primeiro começa em "Novo relatório".</p>}
        {relatorios.map((r) => (
          <div className="rel-item" key={r.id}>
            <div className="rel-corpo">
              <div className="rel-l1">
                <span className="nm">{r.nome}</span>
                <span className={`rel-est ${r.estado}`}>{r.estado}</span>
              </div>
              <div className="meta">
                {r.estado === 'exportado' ? 'exportado em ' : 'atualizado em '}{dataBR(r.atualizado_em)}
                {' · '}{(() => {
                  const m = modelos.find((x) => x.id === r.modelo_id)
                  if (m) return `modelo ${m.nome}`
                  const f = modeloFixoDe(tenant)
                  return f ? `modelo da ${f.orgao}` : 'sem modelo'
                })()}
              </div>
              <div className="rel-ocs">
                {r.ocorrencias.length === 0
                  ? <span className="rel-ocz">sem ocorrência: só papéis</span>
                  : r.ocorrencias.map((id) => {
                      const o = ocorrencias.find((x) => x.id === id)
                      const quem = o?.autor?.nome?.split(' ')[0]
                      return <span className="rel-ocz" key={id}>{o ? [o.titulo ?? 'Ocorrência', quem, dataBR(o.criado_em_dispositivo).slice(0, 5)].filter(Boolean).join(' · ') : id.slice(0, 8)}</span>
                    })}
              </div>
              {(r.modelo_id || r.estado === 'rascunho') && (
                <div className="rel-links">
                  {r.modelo_id && <button className="rel-link" onClick={() => bancada(null, r.modelo_id)}>novo com este modelo</button>}
                  {r.estado === 'rascunho' && (
                    <button className="rel-link" onClick={async () => {
                      if (!window.confirm(`Apagar o rascunho "${r.nome}"? Não dá para desfazer.`)) return
                      await api.apagarRelatorio(r.id); void recarregar()
                    }}>apagar</button>
                  )}
                </div>
              )}
            </div>
            <button className="rel-abrir" onClick={() => bancada(r, null)}>
              {r.estado === 'exportado' ? 'Abrir' : 'Continuar'}
            </button>
          </div>
        ))}
        {recado && <div className="rb-recado" role="status">{recado}</div>}
      </div>
  )

  // Enquanto o tour está aberto, é ele quem desenha a tela: a lista por baixo
  // ou a Bancada de demonstração. Fechar devolve a lista de verdade.
  if (tour) {
    return <TourRelatorios lista={lista} tenant={tenant} aoFechar={(como) => {
      setTour(false)
      if (como === 'pular') setRecado('Tour fechado. Para rever, clique no ? ao lado de Relatórios.')
      if (como === 'criar') bancada(null, null)
    }} />
  }
  return lista
}
