import { useEffect, useMemo, useState } from 'react'
import { type Diligencia, type Tenant } from '../dados'
import { ehPontoNulo, pontoDe } from '../ponto'
import { baixarPacoteDeOcorrencia } from '../evidencias'
import { registrarEvento } from '../telemetria'
import type { OcorrenciaAbertaInfo } from '../App'
import { nomeDaClasse } from './camadas'
import type { Carga, Carregador } from './cargaOcorrencia'
import { ContagemPorTipo, Icone, IC_BAIXAR } from './IconesOcorrencia'
import {
  categoriaLegivel,
  diaBelem,
  grausMinutosSegundos,
  horaBelem,
  montarLinhaDoTempo,
  pontosDe,
  quando,
  resumir,
  sequenciasDoVisor,
  type ConstatacaoCampo,
  type Evento,
  type RegistroCampo,
} from './linhaDoTempo'
import { VisorFoto } from './VisorFoto'
import { MiniMapa } from './MapaDoLugar'
import { PilulaAutor } from './PilulaAutor'
import type { PedidoVerNoMapa } from './enquadre'
import { escreverRota, rotaVazia, type Camada } from './rota'

// Ficha da ocorrência na versão B (08/10/2026), no desenho do simulador
// aprovado (modelo.html, fichaOc com {semSaida, mini}): cabeçalho com quem e
// quando, pendência, mini-mapa, quatro fatos, linha do tempo e as duas ações.
// Substitui, NESTA tela, a DetalheOcorrencia do App.tsx, que continua sendo a
// ficha que abre sobre o mapa. As duas leem as mesmas funções de dados.ts, e
// tudo o que a antiga mostrava continua aqui: descrição da foto, transcrição
// do áudio, link para baixar o áudio, nota e ponto da constatação, tipo de
// dano, área estimada, precisão, coordenada e o começo do hash.
//
// A linha do tempo segue o aplicativo: cada coisa na hora em que o fiscal a
// registrou, no relógio do aparelho e na hora de Belém.

// Miniatura de foto ou página. O link assinado vem do carregador (o mesmo da
// lista, então a primeira foto já costuma estar pronta). Clicar abre o visor
// sobre a própria tela (VisorFoto); até 08/10 abria o arquivo numa aba nova,
// e a ficha sumia de vista. O `data-visor` é por onde o visor devolve o foco
// à miniatura da foto em que parou.
function Miniatura({
  registro,
  carregador,
  rotulo,
  pagina = false,
  aoAbrir,
}: {
  registro: RegistroCampo
  carregador: Carregador
  rotulo: string
  pagina?: boolean
  aoAbrir: (registroId: string) => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => {
    let vivo = true
    if (registro.caminho_armazenamento) {
      carregador
        .url(registro.caminho_armazenamento, true)
        .then((u) => vivo && setUrl(u))
        .catch(() => {})
    }
    return () => {
      vivo = false
    }
  }, [registro.caminho_armazenamento, carregador])

  const titulo = [
    rotulo,
    horaBelem(registro.capturado_em),
    registro.precisao_m != null ? `precisão ${Math.round(Number(registro.precisao_m))} m` : null,
    registro.texto,
  ]
    .filter(Boolean)
    .join(' · ')
  const classe = pagina ? 'oc-f-ft pagina' : 'oc-f-ft'
  if (!url || quebrou) {
    // Sem arquivo (ainda subindo do aparelho) ou sem link: o quadrado
    // continua no lugar, para a contagem bater com o que se vê.
    return <span className={`${classe} vazia`} title={registro.caminho_armazenamento ? titulo : `${titulo} · arquivo ainda não chegou`} />
  }
  return (
    <button
      type="button"
      className={classe}
      data-visor={registro.id}
      onClick={() => aoAbrir(registro.id)}
      title={`${titulo} · ver ampliada`}
    >
      <img src={url} alt={rotulo} loading="lazy" onError={() => setQuebrou(true)} />
    </button>
  )
}

// Hash e precisão de cada arquivo, atrás de um clique: a ficha antiga
// mostrava em cada cartão, e é o que o processo confere. Na linha do tempo
// ficaria ruído em toda linha.
function Conferir({ itens }: { itens: RegistroCampo[] }) {
  if (!itens.some((r) => r.hash_sha256 || r.precisao_m != null)) return null
  return (
    <details className="oc-f-conferir">
      <summary>hash e precisão</summary>
      <ul>
        {itens.map((r, i) => (
          <li key={r.id}>
            <span className="mono">
              {itens.length > 1 ? `${i + 1}. ` : ''}
              {horaBelem(r.capturado_em)}
            </span>
            {r.precisao_m != null && <span>precisão {Math.round(Number(r.precisao_m))} m</span>}
            {r.hash_sha256 && (
              <code title={`SHA-256 calculado no aparelho: ${r.hash_sha256}`}>{r.hash_sha256.slice(0, 16)}...</code>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Audio({ registro, carregador }: { registro: RegistroCampo; carregador: Carregador }) {
  // `undefined` enquanto pede o link; `null` quando o servidor não deu link
  // (arquivo ainda não subiu do aparelho, ou sumiu do bucket).
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    if (registro.caminho_armazenamento) {
      carregador
        .url(registro.caminho_armazenamento, true)
        .then((u) => vivo && setUrl(u))
        .catch(() => vivo && setUrl(null))
    } else setUrl(null)
    return () => {
      vivo = false
    }
  }, [registro.caminho_armazenamento, carregador])
  return (
    <div className="oc-f-audio">
      {url ? (
        <>
          <audio controls preload="none" src={url}>
            <a href={url}>baixar o áudio</a>
          </audio>
          {/* O m4a do aparelho nem sempre toca em todo navegador. O link
              evita que a evidência fique inacessível quando o player não dá
              conta (mesma regra da ficha antiga). */}
          <a className="oc-b-link fraco" href={url} download>
            baixar
          </a>
        </>
      ) : (
        <span className="sem">
          {url === undefined
            ? 'preparando o áudio...'
            : registro.caminho_armazenamento
              ? 'o arquivo do áudio não abriu'
              : 'o arquivo ainda não chegou ao servidor'}
        </span>
      )}
    </div>
  )
}

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`
}

function Coordenada({ lonlat, precisao, nula = false }: { lonlat: [number, number] | null; precisao: number | null; nula?: boolean }) {
  if (!lonlat && precisao == null && !nula) return null
  return (
    <div className="oc-f-coord">
      {lonlat && <span className="mono">{grausMinutosSegundos(lonlat[1], lonlat[0])}</span>}
      {nula && <span title="Localização vazia gravada pelo aparelho; o registro não foi alterado">coordenada inválida (0,0)</span>}
      {precisao != null && <span>precisão {Math.round(Number(precisao))} m</span>}
    </div>
  )
}

function FichaDaConstatacao({ c }: { c: ConstatacaoCampo }) {
  return (
    <>
      {c.descricao && c.descricao.trim() && <div className="oc-f-nota">{c.descricao}</div>}
      {(c.tipo_dano || c.area_estimada_ha != null) && (
        <div className="oc-f-sub">
          {c.tipo_dano && <span>dano: {categoriaLegivel(c.tipo_dano).toLowerCase()}</span>}
          {c.area_estimada_ha != null && (
            <span>área estimada: {Number(c.area_estimada_ha).toLocaleString('pt-BR')} ha</span>
          )}
        </div>
      )}
      <Coordenada lonlat={c.lonlat} precisao={c.precisao_m} />
    </>
  )
}

function rotuloDaConstatacao(c: ConstatacaoCampo) {
  const nota = !!(c.descricao && c.descricao.trim())
  if (nota && c.lonlat) return 'ponto e nota'
  if (c.lonlat) return 'ponto marcado'
  if (nota) return 'nota'
  return 'ficha'
}

function lonlatDoRegistro(r: RegistroCampo): [number, number] | null {
  return pontoDe(r.geom)
}

function ItemDaLinha({
  e,
  diaDaOcorrencia,
  carregador,
  aoAbrirAlerta,
  aoAbrirVisor,
}: {
  e: Evento
  diaDaOcorrencia: string
  carregador: Carregador
  aoAbrirAlerta: (id: number) => void
  aoAbrirVisor: (registroId: string) => void
}) {
  // A hora sozinha basta no dia em que a ocorrência nasceu; registro de
  // outro dia (o fiscal voltou ao lugar) leva a data junto.
  const dia = diaBelem(e.em)
  const hora = dia === diaDaOcorrencia ? horaBelem(e.em) : `${dia.slice(8, 10)}/${dia.slice(5, 7)} ${horaBelem(e.em)}`
  let titulo: React.ReactNode
  let corpo: React.ReactNode = null
  switch (e.tipo) {
    case 'origem':
      titulo =
        e.alertaId != null ? (
          <>
            aberta a partir do{' '}
            <button type="button" className="oc-b-link" onClick={() => aoAbrirAlerta(e.alertaId as number)}>
              alerta {e.alertaId}
            </button>
          </>
        ) : (
          'aberta pelo fiscal, sem alerta'
        )
      break
    case 'fotos':
      titulo = plural(e.itens.length, 'foto', 'fotos')
      corpo = (
        <>
          <div className="oc-f-grade">
            {e.itens.map((r, i) => (
              <Miniatura key={r.id} registro={r} carregador={carregador} rotulo={`foto ${i + 1}`} aoAbrir={aoAbrirVisor} />
            ))}
          </div>
          {/* A descrição da foto é metadado que o fiscal escreveu no visor:
              gravado e invisível é indistinguível de perdido. */}
          {e.itens.some((r) => r.texto) && (
            <ul className="oc-f-legendas">
              {e.itens.map((r, i) =>
                r.texto ? (
                  <li key={r.id}>
                    <b>foto {i + 1}</b> {r.texto}
                  </li>
                ) : null,
              )}
            </ul>
          )}
          <Conferir itens={e.itens} />
        </>
      )
      break
    case 'documento':
      titulo = `${e.nome}, ${plural(e.paginas.length, 'página', 'páginas')}`
      corpo = (
        <>
          <div className="oc-f-grade">
            {e.paginas.map((r, i) => (
              <Miniatura
                key={r.id}
                registro={r}
                carregador={carregador}
                rotulo={`página ${r.pagina ?? i + 1}`}
                pagina
                aoAbrir={aoAbrirVisor}
              />
            ))}
          </div>
          {e.paginas.some((r) => r.texto) && (
            <ul className="oc-f-legendas">
              {e.paginas.map((r, i) =>
                r.texto ? (
                  <li key={r.id}>
                    <b>página {r.pagina ?? i + 1}</b> {r.texto}
                  </li>
                ) : null,
              )}
            </ul>
          )}
          <Conferir itens={e.paginas} />
        </>
      )
      break
    case 'audio':
      titulo = 'áudio'
      corpo = (
        <>
          <Audio registro={e.registro} carregador={carregador} />
          {/* O texto do registro de áudio é a transcrição, quando existe. */}
          {e.registro.texto && (
            <div className="oc-f-transcricao">
              <span className="oc-b-rot">Transcrição</span>
              {e.registro.texto}
            </div>
          )}
          <Conferir itens={[e.registro]} />
        </>
      )
      break
    case 'nota':
      titulo = 'nota'
      corpo = (
        <>
          {e.registro.texto && <div className="oc-f-nota">{e.registro.texto}</div>}
          <Coordenada lonlat={lonlatDoRegistro(e.registro)} precisao={e.registro.precisao_m} nula={ehPontoNulo(e.registro.geom)} />
        </>
      )
      break
    case 'ponto':
      titulo =
        e.registro.precisao_m != null
          ? `ponto marcado, precisão ${Math.round(Number(e.registro.precisao_m))} m`
          : 'ponto marcado'
      corpo = (
        <>
          <Coordenada lonlat={lonlatDoRegistro(e.registro)} precisao={null} nula={ehPontoNulo(e.registro.geom)} />
          {e.registro.texto && <div className="oc-f-nota">{e.registro.texto}</div>}
        </>
      )
      break
    case 'ficha':
      titulo = rotuloDaConstatacao(e.constatacao)
      corpo = <FichaDaConstatacao c={e.constatacao} />
      break
    case 'outro':
      titulo = e.registro.tipo
      corpo = e.registro.texto ? <div className="oc-f-nota">{e.registro.texto}</div> : null
      break
  }
  return (
    <li className={e.tipo === 'origem' ? 'origem' : undefined}>
      <span className="bola" aria-hidden="true" />
      <div className="cab">
        <span className="h">{hora}</span> · {titulo}
      </div>
      {corpo}
    </li>
  )
}

function PilulaSituacao({ d, emRelatorio }: { d: Diligencia; emRelatorio: boolean }) {
  if (d.arquivada_em) return <span className="oc-b-pilula cinza">arquivada</span>
  if (emRelatorio) return <span className="oc-b-pilula azul">em relatório</span>
  // "completa" saiu com as pendências (08/10): sem a cobrança, ela marcava
  // como completa até a ocorrência sem categoria. Sem pílula é o normal.
  return null
}


export function FichaOcorrencia({
  d,
  carregador,
  tenant,
  emRelatorio,
  aoFechar,
  aoAbrir,
  aoAbrirOcorrencia,
  aoVerNoMapa,
  camada = null,
  aoCamada,
  aoDescartarCamada,
}: {
  d: Diligencia
  carregador: Carregador
  tenant: Tenant | null
  emRelatorio: boolean
  aoFechar: () => void
  aoAbrir: (alertaId: number) => void
  aoAbrirOcorrencia: (o: OcorrenciaAbertaInfo) => void
  // "Ver no Mapa" do mini-mapa ampliado: a aba Mapa enquadra o lugar.
  aoVerNoMapa?: (pedido: PedidoVerNoMapa) => void
  // O visor e o mapa ampliado moram no endereço (#/ocorrencias/<id>/foto/<r>,
  // .../mapa): abrir é passo, e o Voltar do navegador fecha.
  camada?: Camada | null
  aoCamada?: (c: Camada | null) => void
  /** A foto do endereço não é desta ocorrência: tira a camada sem criar passo. */
  aoDescartarCamada?: () => void
}) {
  const [carga, setCarga] = useState<Carga | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [baixando, setBaixando] = useState(false)
  const [avisoPacote, setAvisoPacote] = useState<string | null>(null)
  const [linkCopiado, setLinkCopiado] = useState(false)
  // Registro aberto no visor de fotos, ou nenhum. Sem quem guarde no
  // endereço, fica só aqui.
  const [noVisorLocal, setNoVisorLocal] = useState<string | null>(null)
  const noVisor = aoCamada ? (camada?.tipo === 'foto' ? camada.id : null) : noVisorLocal
  const setNoVisor = (id: string | null) =>
    aoCamada ? aoCamada(id ? { tipo: 'foto', id } : null) : setNoVisorLocal(id)

  useEffect(() => {
    let vivo = true
    setCarga(null)
    setErro(null)
    carregador
      .carga(d.ocorrencia_id, true)
      .then((c) => vivo && setCarga(c))
      .catch((e) => vivo && setErro(String((e as Error).message ?? e)))
    return () => {
      vivo = false
    }
  }, [d.ocorrencia_id, carregador])

  // Esc fecha a ficha, como a antiga. Os menus da lista param o próprio Esc
  // antes de chegar aqui.
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [aoFechar])

  const resumo = useMemo(() => (carga ? resumir(carga.registros, carga.constatacoes) : null), [carga])
  const pontos = useMemo(() => (carga ? pontosDe(carga.registros, carga.constatacoes) : []), [carga])
  const eventos = useMemo(
    () =>
      carga
        ? montarLinhaDoTempo(carga.registros, carga.constatacoes, { em: d.criado_em, alertaId: d.alerta_id })
        : [],
    [carga, d.criado_em, d.alerta_id],
  )
  const sequencias = useMemo(() => sequenciasDoVisor(eventos), [eventos])
  // O visor anda pela sequência de quem foi clicado: foto entre fotos,
  // página entre páginas (ver sequenciasDoVisor).
  const visor = useMemo(() => {
    if (!noVisor) return null
    for (const itens of [sequencias.fotos, sequencias.paginas]) {
      const i = itens.findIndex((it) => it.registro.id === noVisor)
      if (i >= 0) return { itens, inicial: i }
    }
    return null
  }, [noVisor, sequencias])
  // Foto do endereço que não está nesta ocorrência (link velho, id trocado).
  useEffect(() => {
    if (carga && noVisor && !visor) aoDescartarCamada?.()
  }, [carga, noVisor, visor, aoDescartarCamada])

  const info: OcorrenciaAbertaInfo = {
    ocorrencia_id: d.ocorrencia_id,
    titulo: d.titulo,
    categoria: d.categoria ? categoriaLegivel(d.categoria) : null,
    autor: d.autor,
    criado_em: d.criado_em,
  }

  async function copiarLink() {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = escreverRota({ ...rotaVazia('ocorrencias'), ocorrencia: d.ocorrencia_id })
    try {
      await navigator.clipboard.writeText(url.toString())
      setLinkCopiado(true)
      setTimeout(() => setLinkCopiado(false), 2000)
    } catch {
      window.prompt('Copie o link da ocorrência:', url.toString())
    }
  }

  // Mesmo pacote e mesmo evento da ficha antiga (DetalheOcorrencia): a RPC
  // registros_para_pacote_ocorrencia, com manifesto, hash e coordenada.
  async function baixarPacote() {
    setBaixando(true)
    setAvisoPacote(null)
    try {
      const r = await baixarPacoteDeOcorrencia(d.ocorrencia_id, tenant?.nome ?? 'municipio')
      registrarEvento('export_zip', { alertas: 0, arquivos: r.arquivos, lote: false })
      setAvisoPacote(
        `${r.arquivos} arquivo(s)` +
          (r.semArquivo > 0 ? `, ${r.semArquivo} registro(s) sem arquivo só no manifesto` : '') +
          (r.faltaram > 0 ? `. ATENÇÃO: ${r.faltaram} arquivo(s) não puderam ser baixados` : '') +
          '.',
      )
    } catch (e) {
      setAvisoPacote(`Não foi possível montar o pacote: ${String((e as Error).message ?? e)}`)
    }
    setBaixando(false)
  }

  return (
    <article className="oc-f" aria-label="Ficha da ocorrência">
      <div className="oc-f-topo">
        <span className="oc-b-rot">Ocorrência de campo</span>
        <span className="oc-f-saidas">
          <button type="button" className="oc-b-link fraco" onClick={copiarLink} aria-label="Copiar o link desta ocorrência">
            {linkCopiado ? 'link copiado' : 'copiar link'}
          </button>
          <button type="button" className="oc-b-link fraco" onClick={() => aoAbrirOcorrencia(info)}>
            Ver no mapa
          </button>
        </span>
      </div>
      <h2 className={d.categoria ? 'oc-f-titulo' : 'oc-f-titulo sem'}>
        {d.categoria ? categoriaLegivel(d.categoria) : 'Sem categoria'}
      </h2>
      <div className="oc-f-linha">
        <PilulaAutor nome={d.autor} autorId={d.autor_id} />
        <span>abriu {quando(d.criado_em)}</span>
        {(d.arquivada_em || emRelatorio) && (
          <>
            <span aria-hidden="true">·</span>
            <PilulaSituacao d={d} emRelatorio={emRelatorio} />
          </>
        )}
      </div>

      {/* Sem caixa de pendência (08/10, Flávio): categoria ou evidência
          faltando é coisa pequena e a ficha não cobra a SEMMA por isso. O
          título "Sem categoria" já diz o fato. As ações vêm logo aqui, no
          alto, para não ficarem escondidas depois da linha do tempo. */}
      <div className="oc-f-acoes">
        <button type="button" className="oc-b-btn pri" disabled={baixando} onClick={baixarPacote}>
          <Icone d={IC_BAIXAR} />
          {baixando ? 'montando o pacote...' : 'Baixar evidências'}
        </button>
      </div>
      {avisoPacote && (
        <p className="oc-f-aviso" role="status">
          {avisoPacote}
        </p>
      )}

      {carga ? (
        <MiniMapa
          pontos={pontos}
          alertaId={d.alerta_id}
          titulo={d.categoria ? categoriaLegivel(d.categoria) : 'Ocorrência sem categoria'}
          aoVerNoMapa={aoVerNoMapa}
          aberto={aoCamada ? camada?.tipo === 'mapa' : undefined}
          aoAbrirMapa={aoCamada && ((sim) => aoCamada(sim ? { tipo: 'mapa' } : null))}
        />
      ) : (
        <div className="oc-f-mini vazio" aria-hidden="true" />
      )}

      <dl className="oc-f-fatos">
        <div>
          <dt>Coordenada</dt>
          <dd className="mono">
            {pontos[0] ? grausMinutosSegundos(pontos[0][1], pontos[0][0]) : carga ? 'sem coordenada' : '...'}
          </dd>
        </div>
        <div>
          <dt>Origem</dt>
          <dd>
            {d.alerta_id != null ? (
              <>
                <button type="button" className="oc-b-link" onClick={() => aoAbrir(d.alerta_id as number)}>
                  alerta {d.alerta_id}
                </button>
                {d.classe_alerta && (
                  <span className="oc-f-dd-sub">{nomeDaClasse(d.classe_alerta).toLowerCase()}, segundo o DETER</span>
                )}
              </>
            ) : (
              'aberta pelo fiscal, sem alerta'
            )}
          </dd>
        </div>
        <div>
          {/* Tudo o que a web vê já chegou ao servidor: o que ainda está no
              aparelho não existe para ela. A palavra é a do aplicativo. */}
          <dt>Envio</dt>
          <dd>No Servidor</dd>
        </div>
        <div>
          <dt>Registros</dt>
          <dd>{resumo ? <ContagemPorTipo resumo={resumo} /> : <span className="oc-f-dd-sub">contando...</span>}</dd>
        </div>
        {d.cod_imovel && (
          <div className="largo">
            <dt>Imóvel (CAR)</dt>
            <dd className="mono oc-f-car">{d.cod_imovel}</dd>
          </div>
        )}
      </dl>

      <h3 className="oc-f-secao">
        Linha do tempo
        <span
          className="oc-f-i"
          tabIndex={0}
          role="note"
          aria-label="Os horários são os do aparelho do fiscal, na hora de Belém."
          title="Os horários são os do aparelho do fiscal, na hora de Belém, na ordem em que ele registrou."
        >
          i
        </span>
      </h3>
      {erro && <p className="oc-f-erro">Não foi possível carregar os registros: {erro}</p>}
      {!carga && !erro && <p className="oc-f-carregando">buscando os registros...</p>}
      {carga && (
        <ul className="oc-f-tl">
          {eventos.map((e, i) => (
            <ItemDaLinha
              key={i}
              e={e}
              diaDaOcorrencia={diaBelem(d.criado_em)}
              carregador={carregador}
              aoAbrirAlerta={aoAbrir}
              aoAbrirVisor={setNoVisor}
            />
          ))}
        </ul>
      )}
      {visor && (
        <VisorFoto
          itens={visor.itens}
          inicial={visor.inicial}
          carregador={carregador}
          aoFechar={() => setNoVisor(null)}
        />
      )}

    </article>
  )
}
