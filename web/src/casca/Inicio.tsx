import { mensagemDeErro } from '../erro.ts'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ancoraDoRecorte,
  atualizacoes,
  fotosEDocumentos,
  ocorrencias,
  paginasDeDocumento,
  todosOsPrioritarios,
  urlAssinada,
  TETO_PAGINAS_DE_DOCUMENTO,
  type Diligencia,
  type FonteAtualizacao,
  type Prioritario,
  type Tenant,
} from '../dados'
import { PROCEDENCIA_DA_IMAGEM } from '../Mapa'
import { CORES_DO_ALERTA, COR_EMBARGO, estadoDoAlerta, nomeDaClasse } from './camadas'
import { MapaInicio } from './MapaInicio'
import {
  AREA_GRANDE_HA,
  AREA_MINIMA_HA,
  DIA,
  JANELA_PAPEIS_DIAS,
  JANELA_PRIORITARIO_DIAS,
  QUANTOS_DO_CAMPO,
  QUANTOS_PARA_ONDE_IR,
  coberturaDosPrioritarios,
  contarPapeis,
  ddmm,
  ddmmBelem,
  deterAtrasado,
  diaUTC,
  etiquetasDoAlerta,
  fimDoDado,
  hectares,
  idadeDoAlerta,
  manchete,
  num,
  quandoComHora,
  quandoCurto,
  rotuloSemana,
  semanaDeDado,
  ultimasDoCampo,
  type ItemDoCampo,
  type Papeis,
} from './painel'

// Início da coordenação, VERSÃO 2 ("painel enxuto") do
// entregas-sumauma/1-site/simulador-inicio-repensado.html, escolhida pelo Flávio em 12/10/2026.
// Substitui a versão B de 08/10 (cinco números, "Precisa de você", equipe em
// campo, área por classe e o cartão de bases).
//
// Três perguntas da secretaria, cada uma num número: o que apareceu (alertas
// novos), quanto do que importa já teve gente em campo (prioritários com
// visita) e o que virou papel (documentos lavrados). Embaixo, o mapa com os
// cinco primeiros de "Para onde ir" e as últimas fotos do campo.
//
// ⚠ Regras do pedido, que não se afrouxam:
// - nada por fiscal: sem nome, sem ranking, sem contagem por pessoa, sem
//   "equipe em campo". "Do campo" mostra categoria, lugar e data, nunca quem;
// - nada que conte o próprio aplicativo (ocorrências por semana, registros);
// - todo número diz fonte e data em letra pequena, logo abaixo;
// - cor só com significado: as do alerta e do embargo vêm de camadas.ts;
// - a idade das bases não ocupa cartão fixo: vira aviso âmbar só quando o
//   DETER atrasa.
//
// Nenhuma função nova no banco: tudo pela RLS da sessão, com o que o site já
// lia (prioritarios_no_recorte, diligencias_do_tenant, ancora_do_recorte,
// fonte_atualizacao, alertas_no_recorte) mais duas leituras diretas da tabela
// `registro` (páginas de documento em 30 dias; fotos de seis ocorrências).

// Critério escrito, para o "i". Sai das constantes de painel.ts: mudar a régua
// lá muda a frase aqui.
const CRITERIO =
  `Detectado nos últimos ${JANELA_PRIORITARIO_DIAS} dias de dado, com ${AREA_MINIMA_HA} ha ou mais e algum achado ` +
  `(embargo ou autuação anterior no mesmo imóvel), ou com ${AREA_GRANDE_HA} ha ou mais. Regra fixa, sem pontuação.`
const VISITA =
  'Registro de campo é uma ocorrência do aplicativo ligada ao alerta; ida a campo sem vincular o alerta não entra na conta.'

function Info({ texto }: { texto: string }) {
  return (
    <span className="b-i" tabIndex={0} aria-label={texto}>
      i<span className="b-i-pop" role="tooltip">{texto}</span>
    </span>
  )
}

function Fonte({ children }: { children: ReactNode }) {
  return <span className="b-fonte">{children}</span>
}

// Barras de 8 semanas em tons neutros: a última (a semana da manchete) em
// tinta, as outras de contexto. Nenhuma cor de alerta aqui, porque barra não
// é situação de alerta.
function Barras({ valores }: { valores: number[] }) {
  const mx = Math.max(...valores, 1)
  return (
    <svg width="84" height="26" viewBox="0 0 84 26" role="img" aria-label={`alertas por semana, da mais antiga à mais nova: ${valores.join(', ')}`}>
      {valores.map((v, i) => (
        <rect
          key={i}
          x={i * 10.5}
          y={26 - (v / mx) * 24}
          width="7"
          height={Math.max(1, (v / mx) * 24)}
          rx="1.5"
          fill={i === valores.length - 1 ? '#1F3D33' : '#D3D7D2'}
        />
      ))}
    </svg>
  )
}

function Miniatura({ caminho, fotos }: { caminho: string; fotos: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => {
    let vivo = true
    urlAssinada(caminho).then((u) => vivo && setUrl(u))
    return () => {
      vivo = false
    }
  }, [caminho])
  return (
    <span className="ft">
      {url && !quebrou && <img src={url} alt="" loading="lazy" onError={() => setQuebrou(true)} />}
      <span className="q">
        {fotos} foto{fotos === 1 ? '' : 's'}
      </span>
    </span>
  )
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

type Props = {
  tenant: Tenant | null
  nome: string | null
  /** Abre a aba Mapa com estes filtros (casca/rota.ts), e só estes. */
  aoAbrirMapa: (filtros: Record<string, string>) => void
  aoAbrirAlerta: (id: number) => void
  /** Abre a ficha da ocorrência na aba Ocorrências. */
  aoAbrirOcorrencia: (id: string) => void
  aoAbrirOcorrencias: () => void
  aoAbrirAjustes: () => void
}

export function Inicio({ tenant, nome, aoAbrirMapa, aoAbrirAlerta, aoAbrirOcorrencia, aoAbrirOcorrencias, aoAbrirAjustes }: Props) {
  const [alertas, setAlertas] = useState<Prioritario[] | null>(null)
  const [ocs, setOcs] = useState<Diligencia[] | null>(null)
  const [ancora, setAncora] = useState<string | null>(null)
  const [fontes, setFontes] = useState<FonteAtualizacao[]>([])
  const [papeis, setPapeis] = useState<{ p: Papeis; noTeto: boolean } | 'erro' | null>(null)
  const [campo, setCampo] = useState<ItemDoCampo[] | 'erro' | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  // Relógio da leitura: as janelas de 30 dias e o "lido às" partem dele.
  const [lidoEm] = useState(() => Date.now())
  // Item de "Para onde ir" sob o mouse (realça o número) e o último clicado
  // (o mapa voa até ele; clicar de novo volta ao município).
  const [realce, setRealce] = useState<number | null>(null)
  const [voo, setVoo] = useState<{ id: number | null; vez: number } | null>(null)

  useEffect(() => {
    let vivo = true
    // Três meses de alerta cobrem as oito semanas das barras e os 60 dias da
    // régua, contados da âncora. A função pagina de 1.000 em 1.000 e o banco
    // corta em 5.000 por janela (prioritarios_no_recorte, 0055), o que fica
    // longe dos três meses de qualquer município do piloto.
    // As ocorrências vêm todas (arquivadas inclusive), como na aba Mapa: é o
    // mesmo `visitados`, e o número do Início bate com a lista de lá.
    Promise.all([todosOsPrioritarios(3, 'data'), ocorrencias({ soPendentes: false, incluirArquivadas: true }), ancoraDoRecorte()])
      .then(([a, o, an]) => {
        if (!vivo) return
        setAlertas(a)
        setOcs(o)
        setAncora(an?.ate ?? null)
        // "Do campo": as 18 ocorrências mais novas com arquivo, numa consulta
        // só; dessas saem as seis com foto. Ocorrência só com áudio ou papel
        // ocupa vaga de candidata, e por isso a folga de três vezes.
        const candidatas = o
          .filter((x) => !x.arquivada_em && x.com_arquivo > 0)
          .sort((x, y) => y.criado_em.localeCompare(x.criado_em))
          .slice(0, QUANTOS_DO_CAMPO * 3)
        return fotosEDocumentos(candidatas.map((x) => x.ocorrencia_id))
          .then((r) => vivo && setCampo(ultimasDoCampo(candidatas, r, Date.now())))
          .catch(() => vivo && setCampo('erro'))
      })
      .catch((e) => vivo && setErro(mensagemDeErro(e)))
    paginasDeDocumento(new Date(lidoEm - JANELA_PAPEIS_DIAS * DIA).toISOString())
      .then((r) => vivo && setPapeis({ p: contarPapeis(r.paginas), noTeto: r.noTeto }))
      .catch(() => vivo && setPapeis('erro'))
    atualizacoes().then((f) => vivo && setFontes(f))
    return () => {
      vivo = false
    }
  }, [lidoEm])

  const k = useMemo(() => {
    if (!alertas || !ocs) return null
    const fim = fimDoDado(alertas, ancora)
    const visitados = new Set(ocs.map((o) => o.alerta_id).filter((x): x is number => x != null))
    const cobertura = coberturaDosPrioritarios(alertas, fim, visitados)
    return {
      fim,
      visitados,
      semana: semanaDeDado(alertas, fim),
      cobertura,
      proximos: cobertura.pendentes.slice(0, QUANTOS_PARA_ONDE_IR),
      noMapa: alertas.filter((a) => idadeDoAlerta(a, fim) < JANELA_PRIORITARIO_DIAS),
    }
  }, [alertas, ocs, ancora])

  const municipio = (tenant?.nome ?? '').replace(/^SEMMA\s+/i, '') || 'o município'
  const deter = fontes.find((f) => f.fonte === 'deter')
  const atraso = deterAtrasado(deter?.executado_em, lidoEm)
  const ateDado = k?.fim != null ? ddmm(k.fim) : deter?.dado_ate ? ddmm(diaUTC(deter.dado_ate)) : null
  const deterAte = ateDado ? `DETER/INPE até ${ateDado}` : 'DETER/INPE'
  const leitura = deter
    ? atraso
      ? `, última leitura ${quandoComHora(deter.executado_em, lidoEm)}`
      : `, lido ${quandoCurto(deter.executado_em, lidoEm)}`
    : ''
  const fonteDeter = `DETER/INPE${ateDado ? `, dado até ${ateDado}` : ''}${leitura}`

  const hoje = new Date(lidoEm)
  const horaBelem = Number(hoje.toLocaleString('pt-BR', { hour: '2-digit', hour12: false, timeZone: 'America/Belem' }))
  const saudacao = horaBelem < 5 ? 'Boa noite' : horaBelem < 12 ? 'Bom dia' : horaBelem < 18 ? 'Boa tarde' : 'Boa noite'
  const dataHoje = hoje.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'America/Belem' })
  const primeiroNome = nome?.split(/\s+/)[0]

  const centro: [number, number] | null =
    tenant?.centro_lon != null && tenant.centro_lat != null ? [tenant.centro_lon, tenant.centro_lat] : null

  if (erro)
    return (
      <div className="b-inicio">
        <p className="b-erro">Não foi possível montar o Início: {erro}. O Mapa e as Ocorrências continuam disponíveis no menu.</p>
      </div>
    )

  const semana = k?.fim != null ? rotuloSemana(k.fim) : null
  const n = k?.cobertura.pendentes.length ?? 0

  return (
    <div className="b-inicio">
      {atraso != null && deter && (
        <div className="b-aviso" role="status">
          <span className="q">!</span>
          <div>
            <b>
              O DETER está sem leitura nova há {atraso} dias
            </b>{' '}
            (última em {quandoComHora(deter.executado_em, lidoEm)}). A carga diária pode ter falhado: os alertas desta tela
            podem estar defasados.
          </div>
          <button type="button" className="b-link" onClick={aoAbrirAjustes}>
            ver as bases
          </button>
        </div>
      )}

      <p className="b-saud">
        {primeiroNome ? `${saudacao}, ${primeiroNome}.` : `${saudacao}.`} {dataHoje.charAt(0).toUpperCase() + dataHoje.slice(1)}.
      </p>
      {k ? (
        <h2 className="b-manchete">
          {manchete({ municipio, fim: k.fim, semana: k.semana, cobertura: k.cobertura }).map((p, i) =>
            p.destaque ? <em key={i}>{p.texto}</em> : <span key={i}>{p.texto}</span>,
          )}
        </h2>
      ) : (
        <h2 className="b-manchete b-carregando">Lendo a semana de {municipio}...</h2>
      )}
      <Fonte>{fonteDeter} · registros de campo do aplicativo até hoje</Fonte>

      <div className="b-kpis3" data-tour="inicio-numeros">
        <div className="b-kpi3">
          <div className="b-rot">Alertas novos</div>
          <div className="linha">
            <div className="n">
              {k ? k.semana.novos : '·'}
              <small>alerta{k?.semana.novos === 1 ? '' : 's'}</small>
              <span className="seg2">{k ? num(k.semana.area) : '·'}</span>
              <small>ha</small>
            </div>
            {k && k.fim != null && <Barras valores={k.semana.semanas} />}
          </div>
          <div className="d">
            {semana ? `semana de ${semana}` : 'sem semana de dado'}
            {k?.semana.media != null && `; média das 7 anteriores: ${num(k.semana.media)} por semana`}
          </div>
          <div className="pe">
            <Fonte>DETER/INPE{semana ? `, alertas de ${semana}` : ''}</Fonte>
          </div>
        </div>

        <div className="b-kpi3">
          <div className="b-rot">
            Prioritários com registro de campo <Info texto={`${CRITERIO} ${VISITA}`} />
          </div>
          <div className="n">
            {/* Contagem e não porcentagem com barra: a barra lia como nota de
                desempenho da equipe. "16 de 25" informa o mesmo sem virar placar. */}
            {k ? k.cobertura.comVisita : '·'}
            <small>de {k ? k.cobertura.total : '·'}</small>
          </div>
          <div className="d">
            {k
              ? k.cobertura.total
                ? `alertas com achado ou acima de ${AREA_GRANDE_HA} ha, nos últimos ${JANELA_PRIORITARIO_DIAS} dias de dado`
                : `nenhum alerta com achado ou acima de ${AREA_GRANDE_HA} ha nos últimos ${JANELA_PRIORITARIO_DIAS} dias de dado`
              : 'lendo...'}
          </div>
          <div className="pe">
            <Fonte>
              {deterAte} e ocorrências ligadas no aplicativo, {JANELA_PRIORITARIO_DIAS} dias
            </Fonte>
          </div>
        </div>

        <div className="b-kpi3">
          <div className="b-rot">Papéis lavrados em {JANELA_PAPEIS_DIAS} dias</div>
          <div className="n">
            {papeis && papeis !== 'erro' ? papeis.p.total : '·'}
            <small>documento{papeis && papeis !== 'erro' && papeis.p.total === 1 ? '' : 's'}</small>
          </div>
          {papeis === 'erro' ? (
            <div className="d">Não foi possível ler os documentos agora.</div>
          ) : (
            papeis && (
              <div className="b-papeis">
                <span>
                  <b>{papeis.p.autos}</b>
                  {papeis.p.autos === 1 ? 'auto de infração' : 'autos de infração'}
                </span>
                <span>
                  <b>{papeis.p.embargos}</b>
                  {papeis.p.embargos === 1 ? 'termo de embargo' : 'termos de embargo'}
                </span>
                <span>
                  <b>{papeis.p.notificacoes}</b>
                  {papeis.p.notificacoes === 1 ? 'notificação' : 'notificações'}
                </span>
                {papeis.p.outros > 0 && (
                  <span title="termo de apreensão, documento de nome livre ou página sem tipo">
                    <b>{papeis.p.outros}</b>
                    {papeis.p.outros === 1 ? 'outro' : 'outros'}
                  </span>
                )}
              </div>
            )
          )}
          {papeis && papeis !== 'erro' && papeis.noTeto && (
            <div className="d">a conta parou nas {num(TETO_PAGINAS_DE_DOCUMENTO)} páginas mais recentes</div>
          )}
          <div className="pe">
            <Fonte>
              documentos fotografados nas ocorrências do aplicativo, {ddmmBelem(lidoEm - JANELA_PAPEIS_DIAS * DIA)} a{' '}
              {ddmmBelem(lidoEm)}
            </Fonte>
          </div>
        </div>
      </div>

      <div className="b-grade2">
        <section className="b-cart">
          <div className="cc">
            <h3>Mapa</h3>
            <span className="b-sub">
              {JANELA_PRIORITARIO_DIAS} dias de dado
              {k && k.proximos.length > 0 && `; ${k.proximos.length === 1 ? 'numerado o primeiro' : `numerados os ${k.proximos.length === 5 ? 'cinco' : k.proximos.length}`} ao lado`}
            </span>
            <button type="button" className="b-link dir" onClick={() => aoAbrirMapa({})}>
              abrir o mapa inteiro
            </button>
          </div>
          <div className="b-mapa-box">
            {k && (
              <MapaInicio
                alertas={k.noMapa}
                visitados={k.visitados}
                numerados={k.proximos}
                realce={realce}
                voo={voo}
                aoSelecionar={(id) => setVoo((v) => ({ id: v?.id === id ? null : id, vez: (v?.vez ?? 0) + 1 }))}
                aoAbrirAlerta={aoAbrirAlerta}
                centro={centro}
              />
            )}
            <div className="b-leg" aria-label="Legenda do mapa">
              {CORES_DO_ALERTA.map((c) => (
                <span key={c.estado} title={c.explica}>
                  <i className="b-pt" style={{ background: c.cor }} />
                  {c.rotulo}
                </span>
              ))}
              <span title="área embargada pelo IBAMA ou pela secretaria, sem desembargo">
                <i className="b-pt emb" style={{ background: `${COR_EMBARGO}59`, boxShadow: `inset 0 0 0 1.5px ${COR_EMBARGO}` }} />
                embargo
              </span>
            </div>
          </div>
          <div className="pe">
            <Fonte>
              {PROCEDENCIA_DA_IMAGEM} (EOX) · limite IBGE · {deterAte} · embargos IBAMA e da secretaria
            </Fonte>
          </div>
        </section>

        <section className="b-cart">
          <div className="cc" data-tour="inicio-ir">
            <h3>Para onde ir</h3>
            <Info texto={`Sem registro de campo. ${CRITERIO}`} />
            <span className="b-sub">mais recentes primeiro</span>
          </div>
          {k && k.proximos.length > 0 ? (
            <ul className="b-ir">
              {k.proximos.map((a, i) => {
                const cor = CORES_DO_ALERTA.find((c) => c.estado === estadoDoAlerta(a, k.visitados))?.cor
                return (
                  <li key={a.alerta_id} className={voo?.id === a.alerta_id ? 'sel' : ''}>
                    <button
                      type="button"
                      className="it"
                      onMouseEnter={() => setRealce(a.alerta_id)}
                      onMouseLeave={() => setRealce(null)}
                      onFocus={() => setRealce(a.alerta_id)}
                      onBlur={() => setRealce(null)}
                      onClick={() => setVoo((v) => ({ id: v?.id === a.alerta_id ? null : a.alerta_id, vez: (v?.vez ?? 0) + 1 }))}
                    >
                      <span className="num" style={{ background: cor }}>
                        {i + 1}
                      </span>
                      <span className="txt">
                        <span className="t">
                          {nomeDaClasse(a.classe)}
                          <span className="ha">{hectares(a.area_ha ?? 0)}</span>
                        </span>
                        <span className="m">{a.data_alerta ? `detectado ${ddmm(diaUTC(a.data_alerta))}` : 'data não informada'}</span>
                        <span className="chips">
                          {etiquetasDoAlerta(a).map((e, j) => (
                            <span key={j} className={`b-ach ${e.tom}`}>
                              {e.texto}
                            </span>
                          ))}
                        </span>
                      </span>
                    </button>
                    <button type="button" className="b-link abrir" onClick={() => aoAbrirAlerta(a.alerta_id)}>
                      abrir no Mapa ›
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="b-vazio">
              {!k
                ? 'Lendo...'
                : k.cobertura.total
                  ? `Todos os ${plural(k.cobertura.total, 'alerta prioritário', 'alertas prioritários')} já têm registro de campo.`
                  : `Nenhum alerta prioritário nos últimos ${JANELA_PRIORITARIO_DIAS} dias de dado.`}
            </p>
          )}
          <div className="pe pe-ir">
            {n > 0 && (
              <button type="button" className="b-link" onClick={() => aoAbrirMapa({ lista: 'prioritarios' })}>
                ver os {n} no Mapa ›
              </button>
            )}
            <Fonte>{deterAte} · CAR, embargos, autos · visitas do aplicativo</Fonte>
          </div>
        </section>
      </div>

      <section className="b-cart">
        <div className="cc">
          <h3>Do campo</h3>
          <span className="b-sub">últimas ocorrências com foto</span>
          <button type="button" className="b-link dir" onClick={aoAbrirOcorrencias}>
            ver todas as ocorrências
          </button>
        </div>
        {campo && campo !== 'erro' && campo.length > 0 ? (
          <div className="b-campo">
            {campo.map((c) => (
              <button type="button" key={c.ocorrencia_id} className="f" onClick={() => aoAbrirOcorrencia(c.ocorrencia_id)}>
                <Miniatura caminho={c.capa} fotos={c.fotos} />
                <span className="c">{c.categoria}</span>
                <span className="l">
                  {c.lugar && <span className="coord">{c.lugar}</span>}
                  {c.lugar ? ' · ' : ''}
                  {c.quando}
                </span>
                {c.documentos && <span className="doc">com {c.documentos}</span>}
              </button>
            ))}
          </div>
        ) : (
          <p className="b-vazio">
            {campo === 'erro'
              ? 'Não foi possível ler as fotos agora.'
              : campo
                ? 'Nenhuma ocorrência com foto chegou do aplicativo ainda.'
                : 'Lendo...'}
          </p>
        )}
        <div className="pe">
          <Fonte>ocorrências do aplicativo, lidas {quandoCurto(new Date(lidoEm).toISOString(), lidoEm)}</Fonte>
        </div>
      </section>
    </div>
  )
}
