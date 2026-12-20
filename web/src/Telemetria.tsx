import { useEffect, useState, type ReactNode } from 'react'
import {
  telemetriaAtividade,
  telemetriaDownloadPorUsuario,
  telemetriaDownloads,
  telemetriaOcorrenciasPorDia,
  telemetriaFunil,
  telemetriaIntegridade,
  telemetriaSync,
  telemetriaWeb,
  type AtividadeFiscal,
  type Download,
  type DownloadUsuario,
  type EventoWeb,
  type OcorrenciaDia,
  type Funil,
  type Integridade,
  type SyncDia,
} from './telemetriaDados'

// Página interna de telemetria (coordenação/Imazon). Oito painéis, um por
// pergunta operacional; cada um declara a fonte no rodapé para o número ser
// auditável. Janela fixa de 30 dias: seletor de período é decisão adiada até
// alguém sentir falta.
const DIAS = 30

// A coleta com contexto (bytes, duração, origem) entrou em 24/08; antes disso
// não existe dado para estas perguntas. Painel vazio diz isso em vez de
// desenhar um gráfico em branco que parece "zero atividade".
const SEM_DADO = 'sem dado ainda; a telemetria com contexto nasceu em 24/08'

type Carga<T> =
  | { estado: 'carregando' }
  | { estado: 'erro'; mensagem: string }
  | { estado: 'pronto'; dado: T }

function useCarga<T>(buscar: () => Promise<T>): Carga<T> {
  const [carga, setCarga] = useState<Carga<T>>({ estado: 'carregando' })
  useEffect(() => {
    let ativo = true
    buscar()
      .then((dado) => ativo && setCarga({ estado: 'pronto', dado }))
      .catch(
        (e) => ativo && setCarga({ estado: 'erro', mensagem: String((e as Error).message ?? e) }),
      )
    return () => {
      ativo = false
    }
    // A função vem de fora só para tipar; roda uma vez, na montagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return carga
}

const ptBR = (n: number) => n.toLocaleString('pt-BR')

function fmtMin(min: number | null): string {
  if (min == null) return 's/d'
  if (min < 90) return `${ptBR(Math.round(min))} min`
  return `${(min / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`
}

function fmtSeg(s: number | null): string {
  if (s == null) return 's/d'
  if (s < 90) return `${ptBR(Math.round(s))} s`
  return `${(s / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min`
}

function fmtMB(mb: number | null): string {
  if (mb == null) return 's/d'
  return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}

// '2026-08-24' vira '24/08' sem passar por Date: aqui o dia é rótulo, não
// instante, e Date faria o fuso deslocar o rótulo.
const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

function Painel({
  titulo,
  pergunta,
  fonte,
  largo,
  children,
}: {
  titulo: string
  pergunta: string
  fonte: string
  largo?: boolean
  children: ReactNode
}) {
  return (
    <section className={largo ? 'tele-painel largo' : 'tele-painel'}>
      <h3>{titulo}</h3>
      <p className="tele-pergunta">{pergunta}</p>
      {children}
      <p className="tele-fonte">Fontes: {fonte}</p>
    </section>
  )
}

function Corpo<T>({
  carga,
  vazio,
  children,
}: {
  carga: Carga<T>
  vazio: (dado: T) => boolean
  children: (dado: T) => ReactNode
}) {
  if (carga.estado === 'carregando') return <p className="tele-vazio">carregando…</p>
  if (carga.estado === 'erro')
    return <p className="tele-erro">Não deu para carregar: {carga.mensagem}</p>
  if (vazio(carga.dado)) return <p className="tele-vazio">{SEM_DADO}</p>
  return <>{children(carga.dado)}</>
}

// ---- 1 · Saúde do sync -----------------------------------------------------

function GraficoSync({ dias }: { dias: SyncDia[] }) {
  const L = 720
  const topo = 18
  const base = 112
  const xDe = (i: number) => (dias.length === 1 ? L / 2 : (i * L) / (dias.length - 1))
  const teto = Math.max(1, ...dias.flatMap((d) => [d.p50_min ?? 0, d.p90_min ?? 0]))
  const yDe = (v: number) => base - ((base - topo) * v) / teto

  // Dia sem valor quebra a linha em segmentos: ligar por cima de um buraco
  // desenharia uma medição que não houve.
  function segmentos(chave: 'p50_min' | 'p90_min') {
    const segs: { pontos: string[]; indices: number[] }[] = [{ pontos: [], indices: [] }]
    dias.forEach((d, i) => {
      const v = d[chave]
      if (v == null) {
        if (segs[segs.length - 1].pontos.length > 0) segs.push({ pontos: [], indices: [] })
      } else {
        segs[segs.length - 1].pontos.push(`${xDe(i).toFixed(1)},${yDe(v).toFixed(1)}`)
        segs[segs.length - 1].indices.push(i)
      }
    })
    return segs.filter((s) => s.pontos.length > 0)
  }

  return (
    <svg className="tele-grafico" viewBox={`0 0 ${L} 140`} role="img" aria-label="Lag de sync por dia">
      <line x1="0" y1={base} x2={L} y2={base} stroke="var(--regua)" />
      {dias.map((d, i) =>
        d.falhas > 0 ? (
          <rect
            key={d.dia}
            x={xDe(i) - 4}
            y={topo}
            width="8"
            height={base - topo}
            fill="#a03b28"
            opacity="0.45"
          >
            <title>{`${diaCurto(d.dia)}: ${ptBR(d.falhas)} falha(s) de sync`}</title>
          </rect>
        ) : null,
      )}
      {segmentos('p90_min').map((s, k) => (
        <polyline
          key={`p90-${k}`}
          points={s.pontos.join(' ')}
          fill="none"
          stroke="var(--floresta)"
          strokeWidth="2.5"
        />
      ))}
      {segmentos('p50_min').map((s, k) => (
        <polyline
          key={`p50-${k}`}
          points={s.pontos.join(' ')}
          fill="none"
          stroke="var(--atencao)"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
      ))}
      {dias.map((d, i) => (
        <g key={`pt-${d.dia}`}>
          {d.p90_min != null && <circle cx={xDe(i)} cy={yDe(d.p90_min)} r="2.5" fill="var(--floresta)">
            <title>{`${diaCurto(d.dia)}: p90 ${fmtMin(d.p90_min)} · p50 ${fmtMin(d.p50_min)} · ${ptBR(d.registros)} registro(s)`}</title>
          </circle>}
          {d.p50_min != null && <circle cx={xDe(i)} cy={yDe(d.p50_min)} r="2" fill="var(--atencao)" />}
        </g>
      ))}
      <text x="6" y="12" fontSize="10" fill="var(--suave)">
        verde = p90 do lag · azul = p50 · barra tijolo = dia com falha de sync · teto {fmtMin(teto)}
      </text>
      <text x="0" y="132" fontSize="10" fill="var(--suave)">
        {diaCurto(dias[0].dia)}
      </text>
      <text x={L} y="132" fontSize="10" fill="var(--suave)" textAnchor="end">
        {diaCurto(dias[dias.length - 1].dia)}
      </text>
    </svg>
  )
}

function PainelSync() {
  const carga = useCarga(() => telemetriaSync(DIAS))
  return (
    <Painel
      largo
      titulo="1 · Saúde do sync"
      pergunta="O registro de campo chega em quanto tempo? Onde falha?"
      fonte="ocorrencia/registro (criado_em_dispositivo x recebido_em) + evento_uso sync_falhou, sessao_expirada"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0}>
        {(dias) => {
          const ultimo = [...dias].reverse().find((d) => d.p50_min != null)
          const falhas = dias.reduce((s, d) => s + d.falhas, 0)
          const sessoes = dias.reduce((s, d) => s + d.sessoes_expiradas, 0)
          return (
            <>
              <div className="tele-kpis">
                <div className="tele-kpi">
                  <b>{fmtMin(ultimo?.p50_min ?? null)}</b>
                  <span>p50 aparelho ao servidor, último dia com dado</span>
                </div>
                <div className="tele-kpi">
                  <b>{fmtMin(ultimo?.p90_min ?? null)}</b>
                  <span>p90, último dia com dado</span>
                </div>
                <div className="tele-kpi">
                  <b>{ptBR(falhas)}</b>
                  <span>falhas de sync, {DIAS} dias</span>
                </div>
                <div className="tele-kpi">
                  <b>{ptBR(sessoes)}</b>
                  <span>sessões expiradas em campo, {DIAS} dias</span>
                </div>
              </div>
              <GraficoSync dias={dias} />
            </>
          )
        }}
      </Corpo>
    </Painel>
  )
}

// ---- 2 · Funil do alerta ---------------------------------------------------

function PainelFunil() {
  const carga = useCarga(() => telemetriaFunil(DIAS))
  const etapas = (f: Funil) => [
    { rotulo: 'no recorte', valor: f.no_recorte, cor: 'var(--caixa)', opacidade: 1, tinta: 'var(--tinta)' },
    { rotulo: 'abertos', valor: f.abertos, cor: 'var(--floresta)', opacidade: 0.55, tinta: 'var(--tinta)' },
    { rotulo: 'registrar tocado', valor: f.registrar, cor: 'var(--floresta)', opacidade: 0.8, tinta: '#fff' },
    { rotulo: 'ocorrência criada', valor: f.ocorrencias, cor: 'var(--floresta)', opacidade: 1, tinta: '#fff' },
  ]
  return (
    <Painel
      titulo="2 · Funil do alerta"
      pergunta="O app leva o fiscal ao alerta, ou o recorte apodrece?"
      fonte="alerta_prioritario (denominador) + alerta_aberto, registro_via_alerta, ocorrencia.alerta_id. Por município."
    >
      <Corpo
        carga={carga}
        vazio={(f) => f.no_recorte === 0 && f.abertos === 0 && f.registrar === 0 && f.ocorrencias === 0}
      >
        {(f) => {
          const maior = Math.max(1, ...etapas(f).map((e) => e.valor))
          return (
            <svg className="tele-grafico" viewBox="0 0 340 150" role="img" aria-label="Funil do alerta">
              {etapas(f).map((e, i) => {
                const largura = e.valor === 0 ? 0 : Math.max(4, (300 * e.valor) / maior)
                const dentro = largura > 150
                const texto = `${e.rotulo} · ${ptBR(e.valor)}`
                return (
                  <g key={e.rotulo}>
                    <rect x="10" y={14 + i * 32} width={largura} height="22" rx="5" fill={e.cor} opacity={e.opacidade}>
                      <title>{texto}</title>
                    </rect>
                    <text
                      x={dentro ? 16 : 10 + largura + 6}
                      y={29 + i * 32}
                      fontSize="11"
                      fill={dentro ? e.tinta : 'var(--tinta)'}
                    >
                      {texto}
                    </text>
                  </g>
                )
              })}
            </svg>
          )
        }}
      </Corpo>
    </Painel>
  )
}

// ---- 3 · Atividade por fiscal ----------------------------------------------

function Heatmap({ atividade }: { atividade: AtividadeFiscal[] }) {
  // Colunas: os últimos DIAS dias corridos, com ou sem dado, senão o buraco
  // de fim de semana some e a semana parece mais cheia do que foi.
  const hoje = new Date()
  const diasLista = Array.from({ length: DIAS }, (_, i) => {
    const d = new Date(hoje.getTime() - (DIAS - 1 - i) * 24 * 3600 * 1000)
    return d.toISOString().slice(0, 10)
  })
  const valor = new Map<string, { ocorrencias: number; capturas: number }>()
  for (const a of atividade) {
    const chave = `${a.nome}|${a.dia}`
    const atual = valor.get(chave) ?? { ocorrencias: 0, capturas: 0 }
    valor.set(chave, {
      ocorrencias: atual.ocorrencias + a.ocorrencias,
      capturas: atual.capturas + a.capturas,
    })
  }
  const totais = new Map<string, number>()
  for (const a of atividade)
    totais.set(a.nome, (totais.get(a.nome) ?? 0) + a.ocorrencias + a.capturas)
  const fiscais = [...totais.keys()].sort((a, b) => (totais.get(b) ?? 0) - (totais.get(a) ?? 0))
  const maximo = Math.max(1, ...[...valor.values()].map((v) => v.ocorrencias + v.capturas))

  // "Ulianópolis 3f2a": órgão e quatro letras do id, sem nome (0129).
  const rotuloL = 116
  const passoCol = 20
  const passoLinha = 22
  const largura = rotuloL + diasLista.length * passoCol + 4
  const altura = fiscais.length * passoLinha + 26

  return (
    <div className="tele-rolagem">
      <svg width={largura} height={altura} role="img" aria-label="Atividade por fiscal e dia">
        {fiscais.map((nome, linha) => (
          <g key={nome}>
            <text x="2" y={linha * passoLinha + 14} fontSize="10" fill="var(--suave)">
              {nome.length > 18 ? `${nome.slice(0, 17)}…` : nome}
            </text>
            {diasLista.map((dia, col) => {
              const v = valor.get(`${nome}|${dia}`)
              const total = v ? v.ocorrencias + v.capturas : 0
              return (
                <rect
                  key={dia}
                  x={rotuloL + col * passoCol}
                  y={linha * passoLinha}
                  width="18"
                  height="18"
                  rx="3"
                  fill={total === 0 ? 'var(--caixa)' : 'var(--floresta)'}
                  opacity={total === 0 ? 1 : 0.25 + (0.75 * total) / maximo}
                >
                  <title>
                    {`${nome} · ${diaCurto(dia)}: ${ptBR(v?.ocorrencias ?? 0)} ocorrência(s), ${ptBR(v?.capturas ?? 0)} captura(s)`}
                  </title>
                </rect>
              )
            })}
          </g>
        ))}
        {diasLista.map((dia, col) =>
          col % 5 === 0 ? (
            <text
              key={`rot-${dia}`}
              x={rotuloL + col * passoCol}
              y={fiscais.length * passoLinha + 16}
              fontSize="9"
              fill="var(--suave)"
            >
              {diaCurto(dia)}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  )
}

function PainelAtividade() {
  const carga = useCarga(() => telemetriaAtividade(DIAS))
  return (
    <Painel
      titulo="3 · Atividade por fiscal"
      pergunta="Quanto cada pessoa produziu, por dia. Sem nome desde a 0129: órgão e quatro letras do id."
      fonte="evento_uso (ocorrencia_criada, foto/audio/documento) por usuario_id"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0}>
        {(atividade) => (
          <>
            <Heatmap atividade={atividade} />
            <p className="tele-legenda">célula = dia · cor = ocorrências + capturas · o número está no tooltip</p>
          </>
        )}
      </Corpo>
    </Painel>
  )
}

// ---- 4 · Downloads de mapa -------------------------------------------------

const ROTULO_DOWNLOAD: Record<Download['evento'], string> = {
  download_recorte: 'recorte do município',
  download_satelite: 'imagem de satélite',
}

function PainelDownloads() {
  const carga = useCarga(() => telemetriaDownloads(DIAS))
  return (
    <Painel
      titulo="4 · Downloads de mapa"
      pergunta="Quanto pesa e quanto demora, de verdade, por download?"
      fonte="evento_uso download_recorte/download_satelite {bytes, tiles, duracao_ms}"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0 || d.every((x) => x.vezes === 0)}>
        {(downloads) => {
          const maior = Math.max(1, ...downloads.map((d) => d.media_mb ?? 0))
          const altura = downloads.length * 34 + 6
          return (
            <svg className="tele-grafico" viewBox={`0 0 340 ${altura}`} role="img" aria-label="Downloads de mapa">
              {downloads.map((d, i) => {
                const largura = d.media_mb == null ? 0 : Math.max(4, (150 * d.media_mb) / maior)
                return (
                  <g key={d.evento}>
                    <text x="2" y={i * 34 + 20} fontSize="10" fill="var(--suave)">
                      {ROTULO_DOWNLOAD[d.evento] ?? d.evento}
                    </text>
                    <rect x="120" y={i * 34 + 10} width={largura} height="14" rx="4" fill="var(--atencao)">
                      <title>{`${ROTULO_DOWNLOAD[d.evento] ?? d.evento}: ${ptBR(d.vezes)} download(s)`}</title>
                    </rect>
                    <text x={124 + largura} y={i * 34 + 21} fontSize="10" fill="var(--suave)" className="tele-mono">
                      {`${fmtMB(d.media_mb)} · mediana ${fmtSeg(d.mediana_s)} · ${ptBR(d.vezes)}x`}
                    </text>
                  </g>
                )
              })}
            </svg>
          )
        }}
      </Corpo>
    </Painel>
  )
}

// ---- 5 · Integridade de evidência ------------------------------------------

const ORIGENS: { chave: keyof Integridade['origem_coordenada']; rotulo: string; cor: string; opacidade: number }[] = [
  { chave: 'camera', rotulo: 'câmera', cor: 'var(--floresta)', opacidade: 1 },
  { chave: 'exif', rotulo: 'exif', cor: 'var(--floresta)', opacidade: 0.55 },
  { chave: 'registro', rotulo: 'registro', cor: 'var(--atencao)', opacidade: 0.8 },
  { chave: 'ausente', rotulo: 'ausente', cor: '#a03b28', opacidade: 0.7 },
]

function PainelIntegridade() {
  const carga = useCarga(() => telemetriaIntegridade())
  return (
    <Painel
      titulo="5 · Integridade de evidência"
      pergunta="O que estamos levando pro processo?"
      fonte="registro.origem_coordenada, motivo_pendencia, auditoria_conflito"
    >
      <Corpo
        carga={carga}
        vazio={(d) =>
          ORIGENS.every((o) => (d.origem_coordenada?.[o.chave] ?? 0) === 0) &&
          d.concluidas === 0 &&
          d.conflitos_30d === 0
        }
      >
        {(d) => {
          const partes = ORIGENS.map((o) => ({ ...o, valor: d.origem_coordenada?.[o.chave] ?? 0 })).filter(
            (o) => o.valor > 0,
          )
          const total = partes.reduce((s, o) => s + o.valor, 0)
          const pct =
            d.concluidas > 0
              ? `${((100 * d.concluidas_sem_evidencia) / d.concluidas).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
              : 's/d'
          let x = 0
          const util = 340 - 2 * Math.max(0, partes.length - 1)
          return (
            <>
              <div className="tele-kpis">
                <div className="tele-kpi">
                  <b>{pct}</b>
                  <span>
                    concluídas sem evidência ({ptBR(d.concluidas_sem_evidencia)} de {ptBR(d.concluidas)})
                  </span>
                </div>
                <div className="tele-kpi">
                  <b>{ptBR(d.conflitos_30d)}</b>
                  <span>conflitos de escrita, 30 dias</span>
                </div>
              </div>
              {total > 0 && (
                <svg className="tele-grafico" viewBox="0 0 340 46" role="img" aria-label="Origem da coordenada">
                  {partes.map((o) => {
                    const largura = (util * o.valor) / total
                    const inicio = x
                    x += largura + 2
                    return (
                      <rect key={o.chave} x={inicio} y="8" width={largura} height="18" rx="4" fill={o.cor} opacity={o.opacidade}>
                        <title>{`${o.rotulo}: ${ptBR(o.valor)}`}</title>
                      </rect>
                    )
                  })}
                  <text x="0" y="42" fontSize="10" fill="var(--suave)">
                    origem da coordenada: {partes.map((o) => `${o.rotulo} ${ptBR(o.valor)}`).join(' · ')}
                  </text>
                </svg>
              )}
            </>
          )
        }}
      </Corpo>
    </Painel>
  )
}

// ---- 6 · Web e loja --------------------------------------------------------

function PainelWeb() {
  const carga = useCarga(() => telemetriaWeb(DIAS))
  return (
    <Painel
      titulo="6 · Web e loja"
      pergunta="A secretaria usa a mesa? O app abre e não cai?"
      fonte="evento_uso origem='web' + telemetria_loja (App Store Connect API, aguarda a chave .p8)"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0 || d.every((x) => x.vezes === 0)}>
        {(eventos: EventoWeb[]) => (
          <table className="tabela tele-tabela">
            <thead>
              <tr>
                <th>evento</th>
                <th className="n">vezes, {DIAS} dias</th>
              </tr>
            </thead>
            <tbody>
              {eventos.map((e) => (
                <tr key={e.evento}>
                  <td className="codigo">{e.evento}</td>
                  <td className="n">{ptBR(e.vezes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Corpo>
      <p className="tele-nota">dados da loja aguardam chave da API do App Store Connect</p>
    </Painel>
  )
}

// ---- 7 · Quem baixou o recorte ---------------------------------------------

// Este painel nasceu em 27/08 de uma pergunta que a telemetria não respondia:
// o fiscal está com o mapa velho ou com o novo? Não existe renovação
// automática do recorte (só o toque em baixar), então "corrigimos o dado no
// banco" e "o fiscal está vendo o dado corrigido" são duas coisas diferentes.
// O tamanho do último download é o que separa as duas: em Tailândia ele saltou
// de 5 KB (2 polígonos de embargo, do município errado) para 173 KB (195, os
// certos) no mesmo dia da correção.
function PainelDownloadUsuario() {
  const carga = useCarga(() => telemetriaDownloadPorUsuario(DIAS))
  return (
    <Painel
      largo
      titulo="7 · Quem baixou o recorte"
      pergunta="Cada fiscal está com o mapa atualizado no aparelho, ou com o cache velho?"
      fonte="evento_uso download_recorte (bytes e duracao_ms nas propriedades) + perfil + tenant"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0}>
        {(linhas: DownloadUsuario[]) => (
          <table className="tabela tele-tabela">
            <thead>
              <tr>
                <th>município</th>
                <th>quem (sem nome)</th>
                <th className="n">vezes</th>
                <th>último download</th>
                <th className="n">tamanho do último</th>
                <th className="n">duração média</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={`${l.municipio}|${l.nome}`}>
                  <td>{l.municipio}</td>
                  <td>{l.nome}</td>
                  <td className="n">{ptBR(l.vezes)}</td>
                  <td>{l.ultimo ? new Date(l.ultimo).toLocaleString('pt-BR') : 's/d'}</td>
                  <td className="n">{l.kb_ultimo == null ? 's/d' : `${ptBR(l.kb_ultimo)} KB`}</td>
                  <td className="n">{fmtSeg(l.seg_medio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Corpo>
      <p className="tele-nota">
        quem não aparece nunca baixou; tamanho pequeno demais para o município costuma ser cache
        anterior a uma correção de dado
      </p>
    </Painel>
  )
}

// ---- 8 · Ocorrências por dia -----------------------------------------------

// Atravessa municípios de propósito (SECURITY DEFINER na 0090): a pergunta é
// comparativa, e o total sozinho esconde que um município está em zero.
function PainelOcorrenciasDia() {
  const carga = useCarga(() => telemetriaOcorrenciasPorDia(DIAS))
  return (
    <Painel
      largo
      titulo="8 · Ocorrências criadas por dia"
      pergunta="Quem está registrando em campo, e em que dias? Algum município parou?"
      fonte="ocorrencia.criado_em_dispositivo (fuso de Belém, não UTC) + tenant"
    >
      <Corpo carga={carga} vazio={(d) => d.length === 0}>
        {(linhas: OcorrenciaDia[]) => {
          const municipios = [...new Set(linhas.map((l) => l.municipio))].sort()
          const dias = [...new Set(linhas.map((l) => l.dia))].sort()
          const em = new Map(linhas.map((l) => [`${l.dia}|${l.municipio}`, l.criadas]))
          const total = (m: string) =>
            linhas.filter((l) => l.municipio === m).reduce((s, l) => s + l.criadas, 0)
          return (
            <table className="tabela tele-tabela">
              <thead>
                <tr>
                  <th>dia</th>
                  {municipios.map((m) => (
                    <th key={m} className="n">
                      {m}
                    </th>
                  ))}
                  <th className="n">total</th>
                </tr>
              </thead>
              <tbody>
                {dias.map((d) => (
                  <tr key={d}>
                    <td>{diaCurto(d)}</td>
                    {municipios.map((m) => {
                      const n = em.get(`${d}|${m}`) ?? 0
                      return (
                        <td key={m} className="n">
                          {n === 0 ? '·' : ptBR(n)}
                        </td>
                      )
                    })}
                    <td className="n">
                      {ptBR(municipios.reduce((s, m) => s + (em.get(`${d}|${m}`) ?? 0), 0))}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <b>total</b>
                  </td>
                  {municipios.map((m) => (
                    <td key={m} className="n">
                      <b>{ptBR(total(m))}</b>
                    </td>
                  ))}
                  <td className="n">
                    <b>{ptBR(linhas.reduce((s, l) => s + l.criadas, 0))}</b>
                  </td>
                </tr>
              </tbody>
            </table>
          )
        }}
      </Corpo>
      <p className="tele-nota">
        dia do aparelho, não do servidor: ocorrência criada offline aparece no dia em que o trabalho
        aconteceu, e a linha pode crescer depois que a fila subir
      </p>
    </Painel>
  )
}

// ---- página ----------------------------------------------------------------

export function Telemetria() {
  return (
    <section className="tela">
      <h2>Telemetria</h2>
      <p className="tele-sub">
        Página interna. RPCs agregadas por município, nenhuma linha crua. Janela: últimos {DIAS} dias.
      </p>
      <div className="tele-grade">
        <PainelSync />
        <PainelFunil />
        <PainelAtividade />
        <PainelDownloads />
        <PainelIntegridade />
        <PainelWeb />
        <PainelDownloadUsuario />
        <PainelOcorrenciasDia />
      </div>
    </section>
  )
}
