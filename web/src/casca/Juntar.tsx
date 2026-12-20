// Juntar ocorrências (F2, 0127): dois ou mais fiscais registraram o mesmo
// fato em ocorrências separadas, e a coordenação junta aqui. Desenho aprovado
// no simulador entregas-sumauma/9-juntar-ocorrencias (07/11/2026).
//
// Três peças: a faixa de sugestões acima da lista, a comparação lado a lado
// (escolher a principal e, campo a campo, de onde vem o cabeçalho) e o aviso
// acima da ficha (juntada a qual, recebeu quais, desfazer).
// Quem decide o que é a mesma ocorrência é a coordenação: a sugestão só aponta.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  cabecalhosDasFichas,
  desfazerJuncao,
  juntarOcorrencias,
  nomeDoResponsavel,
  type CabecalhoDaFicha,
  type CampoDoCabecalho,
  type Diligencia,
  type Juntada,
} from '../dados'
import { categoriaLegivel, diaBelem, horaBelem } from './linhaDoTempo'
import { escolhasIniciais, NOTA_TODAS, type GrupoSugerido } from './juncao'

function fraseDosMotivos(g: GrupoSugerido) {
  const partes = g.motivos.map((m) => (m === 'perto' && g.distanciaM != null ? `a ${g.distanciaM} m` : m))
  return ['mesmo dia', ...partes].join(', ')
}

function quem(d: Diligencia | undefined) {
  if (!d) return 'ocorrência'
  return `${nomeDoResponsavel(d)} · ${horaBelem(d.criado_em)}`
}

export function FaixaSugestoes({
  grupos,
  porId,
  aoComparar,
}: {
  grupos: GrupoSugerido[]
  porId: (id: string) => Diligencia | undefined
  aoComparar: (ids: string[]) => void
}) {
  if (grupos.length === 0) return null
  return (
    <div className="oc-j-faixa" role="region" aria-label="Ocorrências que parecem a mesma">
      <b>
        {grupos.length === 1
          ? '1 grupo de ocorrências parece o mesmo fato'
          : `${grupos.length} grupos de ocorrências parecem o mesmo fato`}
      </b>
      {grupos.map((g) => (
        <div key={g.ids.join()} className="oc-j-grupo">
          <span>
            {g.ids.map((id) => quem(porId(id))).join(' e ')}
            <span className="oc-j-motivo"> ({fraseDosMotivos(g)})</span>
          </span>
          <button type="button" className="oc-b-btn" onClick={() => aoComparar(g.ids)}>
            Comparar
          </button>
        </div>
      ))}
    </div>
  )
}

const CAMPOS: { chave: CampoDoCabecalho; rotulo: string }[] = [
  { chave: 'tipo', rotulo: 'Tipo' },
  { chave: 'car', rotulo: 'CAR' },
  { chave: 'area', rotulo: 'Área' },
  { chave: 'nota', rotulo: 'Nota' },
]

function valorDo(campo: CampoDoCabecalho, d: Diligencia, c: CabecalhoDaFicha | undefined): string | null {
  switch (campo) {
    case 'tipo': {
      const t = c?.tipo_outro || c?.tipo_dano || d.categoria
      return t ? categoriaLegivel(t) : null
    }
    case 'car':
      return d.cod_imovel || null
    case 'area':
      return c?.area_estimada_ha != null ? `${Number(c.area_estimada_ha).toLocaleString('pt-BR')} ha` : null
    case 'nota':
      return c?.descricao?.trim() || null
  }
}

export function CompararJuntar({
  ids,
  porId,
  emRelatorio,
  aoFechar,
  aoJuntou,
}: {
  ids: string[]
  porId: (id: string) => Diligencia | undefined
  emRelatorio: Set<string> | null
  aoFechar: () => void
  aoJuntou: (principal: string) => void
}) {
  const idTitulo = useId()
  const fecharBtn = useRef<HTMLButtonElement>(null)
  // Mais antiga primeiro: é a candidata natural a principal.
  const ordem = useMemo(
    () =>
      [...ids].sort((a, b) => (porId(a)?.criado_em ?? '').localeCompare(porId(b)?.criado_em ?? '')),
    [ids, porId],
  )
  const [fichas, setFichas] = useState<Record<string, CabecalhoDaFicha> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [principal, setPrincipal] = useState(ordem[0])
  const [escolhas, setEscolhas] = useState<Partial<Record<CampoDoCabecalho, string>>>({})
  const [juntando, setJuntando] = useState(false)

  useEffect(() => {
    let vivo = true
    cabecalhosDasFichas(ordem)
      .then((f) => vivo && setFichas(f))
      .catch((e) => vivo && setErro(String((e as Error).message ?? e)))
    return () => {
      vivo = false
    }
  }, [ordem])

  const valor = (campo: CampoDoCabecalho, id: string) => {
    const d = porId(id)
    return d ? valorDo(campo, d, fichas?.[id]) : null
  }

  // Trocar a principal refaz as escolhas: o padrão é ficar com o dela.
  useEffect(() => {
    if (fichas) setEscolhas(escolhasIniciais(ordem, principal, valor))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichas, principal, ordem])

  useEffect(() => {
    fecharBtn.current?.focus()
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && !juntando && aoFechar()
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [aoFechar, juntando])

  const diasDiferentes = new Set(ordem.map((id) => diaBelem(porId(id)?.criado_em ?? ''))).size > 1
  const noRelatorio = ordem.filter((id) => emRelatorio?.has(id))
  const outras = ordem.filter((id) => id !== principal)
  const totalRegistros = ordem.reduce((n, id) => n + (porId(id)?.registros ?? 0), 0)

  async function juntar() {
    setJuntando(true)
    setErro(null)
    try {
      await juntarOcorrencias(principal, outras, escolhas)
      aoJuntou(principal)
    } catch (e) {
      setErro(String((e as Error).message ?? e))
      setJuntando(false)
    }
  }

  return createPortal(
    <div
      className="oc-b oc-j-veu"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      data-fora=""
      onClick={(e) => {
        if (!juntando && (e.target as HTMLElement).dataset.fora !== undefined) aoFechar()
      }}
    >
      <div className="oc-j-caixa">
        <div className="oc-j-topo">
          <h2 id={idTitulo}>Comparar e juntar</h2>
          <button ref={fecharBtn} type="button" className="oc-b-link fraco" onClick={aoFechar} disabled={juntando}>
            fechar
          </button>
        </div>
        <p className="oc-j-explica">
          Escolha quem assina: a ocorrência dessa pessoa fica como principal e recebe as evidências
          das outras, que ficam guardadas como juntadas e saem da lista. Dá para desfazer pela ficha
          da principal.
        </p>

        {!fichas && !erro && <p className="oc-b-carregando">buscando as fichas...</p>}

        {fichas && (
          <div className="oc-j-tabela" style={{ gridTemplateColumns: `110px repeat(${ordem.length}, minmax(0, 1fr))` }}>
            <span />
            {ordem.map((id) => (
              <label key={id} className={id === principal ? 'oc-j-col principal' : 'oc-j-col'}>
                <input
                  type="radio"
                  name="principal"
                  checked={id === principal}
                  onChange={() => setPrincipal(id)}
                />
                <span>
                  <b>{quem(porId(id))}</b>
                  <span className="oc-j-sub">
                    {porId(id)?.registros ?? 0} registro(s)
                    {porId(id)?.alerta_id != null && ` · alerta ${porId(id)?.alerta_id}`}
                  </span>
                  {id === principal && <span className="oc-b-pilula ok">assina</span>}
                </span>
              </label>
            ))}
            {CAMPOS.map(({ chave, rotulo }) => {
              const valores = ordem.map((id) => valor(chave, id))
              const distintos = new Set(valores.filter((v) => v != null))
              const escolher = distintos.size > 1
              return (
                <div
                  key={chave}
                  className={chave === 'nota' && escolher ? 'oc-j-linha com-todas' : 'oc-j-linha'}
                  role="radiogroup"
                  aria-label={rotulo}
                >
                  <span className="oc-j-rot">
                    {rotulo}
                    {escolher && <span className="oc-j-difere">diferem</span>}
                  </span>
                  {ordem.map((id, i) => {
                    const v = valores[i]
                    if (v == null) return <span key={id} className="oc-j-vazio">não registrado</span>
                    if (!escolher) return <span key={id}>{v}</span>
                    return (
                      <label key={id} className="oc-j-opcao">
                        <input
                          type="radio"
                          name={`campo-${chave}`}
                          checked={escolhas[chave] === id}
                          onChange={() => setEscolhas((e) => ({ ...e, [chave]: id }))}
                        />
                        <span>{v}</span>
                      </label>
                    )
                  })}
                  {chave === 'nota' && escolher && (
                    <label className="oc-j-opcao oc-j-todas">
                      <input
                        type="radio"
                        name="campo-nota"
                        checked={escolhas.nota === NOTA_TODAS}
                        onChange={() => setEscolhas((e) => ({ ...e, nota: NOTA_TODAS }))}
                      />
                      <span>
                        {distintos.size === 2 ? 'as duas' : 'todas'}, como notas separadas, na ordem em que
                        foram escritas
                      </span>
                    </label>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {diasDiferentes && (
          <p className="oc-j-aviso">Estas ocorrências são de dias diferentes. Confira antes de juntar.</p>
        )}
        {noRelatorio.length > 0 && (
          <p className="oc-j-aviso">
            {noRelatorio.length === 1 ? 'Uma delas já está' : `${noRelatorio.length} delas já estão`} num
            relatório. O relatório lê a ocorrência na hora de gerar: depois de juntar, a juntada aparece
            vazia nele, e as evidências passam para a principal.
          </p>
        )}
        {erro && (
          <p className="oc-j-aviso erro" role="alert">
            Não foi possível juntar: {erro}
          </p>
        )}

        <div className="oc-j-pe">
          <span>
            {outras.length} ocorrência(s) entram na principal, {totalRegistros} registro(s) ao todo.
          </span>
          <button type="button" className="oc-b-btn pri" disabled={!fichas || juntando} onClick={juntar}>
            {juntando ? 'juntando...' : 'Juntar'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function AvisoJuncao({
  d,
  juntadas,
  porId,
  coordeno,
  aoAbrir,
  aoDesfeito,
}: {
  d: Diligencia
  juntadas: Map<string, Juntada>
  porId: (id: string) => Diligencia | undefined
  coordeno: boolean
  aoAbrir: (id: string) => void
  aoDesfeito: () => void
}) {
  const [desfazendo, setDesfazendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const minha = juntadas.get(d.ocorrencia_id)
  const recebidas = [...juntadas.values()].filter((j) => j.incorporada_a === d.ocorrencia_id)

  if (minha) {
    const principal = porId(minha.incorporada_a)
    return (
      <div className="oc-j-ficha" role="status">
        <span>
          Juntada a <b>{quem(principal)}</b> em {diaBelem(minha.incorporada_em).split('-').reverse().join('/')} às{' '}
          {horaBelem(minha.incorporada_em)}. As evidências estão lá.
        </span>
        <button type="button" className="oc-b-link" onClick={() => aoAbrir(minha.incorporada_a)}>
          abrir a principal
        </button>
      </div>
    )
  }
  if (recebidas.length === 0) return null

  async function desfazer() {
    setDesfazendo(true)
    setErro(null)
    try {
      await desfazerJuncao(d.ocorrencia_id)
      aoDesfeito()
    } catch (e) {
      setErro(String((e as Error).message ?? e))
    }
    setDesfazendo(false)
  }

  return (
    <div className="oc-j-ficha" role="status">
      <span>
        Recebeu {recebidas.length === 1 ? 'a ocorrência' : `${recebidas.length} ocorrências`} de{' '}
        {recebidas.map((j) => quem(porId(j.id))).join(', ')}.
        {!coordeno && ' Tipo, área, nota e CAR agora são da coordenação.'}
      </span>
      {coordeno && (
        <button type="button" className="oc-b-link" disabled={desfazendo} onClick={desfazer}>
          {desfazendo ? 'desfazendo...' : 'desfazer a última junção'}
        </button>
      )}
      {erro && (
        <span className="erro" role="alert">
          {erro}
        </span>
      )}
    </div>
  )
}
