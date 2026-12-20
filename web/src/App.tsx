import { mensagemDeErro } from './erro.ts'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { Mapa } from './Mapa'
import {
  alertaPorId,
  atualizacoes,
  faixaDeDatas,
  groundingDoAlerta,
  prioritariosNoRecorte,
  todosOsPrioritarios,
  ancoraDoRecorte,
  meuPerfil,
  meuTenant,
  meusTenants,
  escolherTenant,
  ocorrencias,
  temBaseMunicipal,
  ocorrenciasDoAlerta,
  alertasNoRecorte,
  registrarFeedbackAlerta,
  constatacoesDaOcorrencia,
  registrosDaOcorrencia,
  ocorrenciaPorId,
  previsiaDoAlerta,
  classesPrevisiaDosAlertas,
  urlAssinada,
  type CategoriaFeedback,
  type FonteAtualizacao,
  type Recorte,
  type Grounding,
  type Ocorrencia,
  type Perfil,
  type Prioritario,
  type PrevisiaDoAlerta,
  type RiscoDosAlertas,
  type Constatacao,
  type Registro,
  type RegistroBruto,
  type Tenant,
  type TenantDisponivel,
} from './dados'
import { ladoDoAlerta, referenciasDoMotivo, type Entrada, type Faixa } from './motivos'
// Extensão explícita de propósito: no APFS insensível a caixa, './Telemetria'
// resolve para telemetria.ts (o que ENVIA eventos) e o build quebra.
import { Relatorios } from './relatorios/Relatorios.tsx'
import { Telemetria } from './Telemetria.tsx'
import {
  baixarPacoteDeEvidencias,
  baixarPacoteDeOcorrencia,
} from './evidencias'
import { registrarEvento } from './telemetria'
import { baixarPlanilha } from './planilha'
import { baixarGeojson, baixarKml, baixarShapefile } from './geodados'
import './estilos.css'
import { Inicio } from './casca/Inicio'
import { Ajustes, GerenciarEquipe } from './casca/Ajustes'
import { Ocorrencias } from './casca/Ocorrencias'
import type { Caixa } from './casca/enquadre'
import { Tour, type EstadoTour } from './casca/Tour'
import { CriarSenha, Login } from './Login'
import { Lado, type ItemMenu } from './casca/Lado'
import { CORES_DO_ALERTA, estadoDoAlerta, frase, motivosDoLugar, nomeDaClasse } from './casca/camadas'
import { escreverRota, rotaVazia, type Rota, type Tela } from './casca/rota'
import { ehPrioritario } from './casca/painel'
import { useRota } from './casca/useRota'

function Evidencia({ registro }: { registro: Registro }) {
  const [url, setUrl] = useState<string | null>(null)
  // Todo arquivo tem link assinado, não só foto: o áudio gravado em campo era
  // a única evidência que não dava para conferir de fora do aparelho.
  useEffect(() => {
    if (registro.caminho_armazenamento) {
      urlAssinada(registro.caminho_armazenamento).then(setUrl)
    }
  }, [registro])

  const imagem = registro.tipo === 'foto' || registro.tipo === 'documento'

  return (
    <li className="evidencia">
      <span className="tipo">{registro.tipo}</span>
      {url && imagem && (
        <a href={url} target="_blank" rel="noopener noreferrer" title="abrir no tamanho real">
          <img src={url} alt={`${registro.tipo} de campo`} />
        </a>
      )}
      {url && registro.tipo === 'audio' && (
        <div className="audio">
          <audio controls preload="none" src={url}>
            <a href={url}>baixar o áudio</a>
          </audio>
          {/* O m4a do aparelho nem sempre toca em todo navegador. O link evita
              que a evidência fique inacessível quando o player não dá conta. */}
          <a className="baixar" href={url} download>
            baixar
          </a>
        </div>
      )}
      {registro.texto && <p>{registro.texto}</p>}
      <span className="meta">
        {dataHoraBelem(registro.capturado_em)}
        {registro.precisao_m != null && ` · precisão ${Math.round(Number(registro.precisao_m))} m`}
      </span>
      {registro.hash_sha256 && <code>{registro.hash_sha256.slice(0, 16)}...</code>}
    </li>
  )
}

// Consultas oficiais por fonte. SINAFLOR tem link direto por registro
// (verificado 13/08); IBAMA tem a API pública do PAMGIA (JSON cru, serve de
// conferência). CAR federal (captcha) e LDI da SEMAS (lista estadual, não é o
// embargo municipal) saíram da ficha em 21/08 a pedido do Guilherme.
const CONSULTAS = {
  sinaflor: (nro: string) =>
    `https://sinaflor2.ibama.gov.br/sinaflor2autorizacao/qrcode/${encodeURIComponent(nro)}`,
  pamgiaEmbargo: (numTad: string) =>
    `https://pamgia.ibama.gov.br/server/rest/services/01_Publicacoes_Bases/adm_embargos_ibama_a/MapServer/0/query?where=${encodeURIComponent(`num_tad='${numTad}'`)}&outFields=*&f=json`,
  pamgiaAuto: (numAuto: string) =>
    `https://pamgia.ibama.gov.br/server/rest/services/app_dadosabertos/adm_auto_infracao_p/FeatureServer/0/query?where=${encodeURIComponent(`num_auto_infracao='${numAuto}'`)}&outFields=*&f=json`,
  terrabrasilis: 'https://terrabrasilis.dpi.inpe.br/app/map/alerts',
  // Consulta o DETER por LOCAL e DATA, nunca pelo gid. O gid da camada corrente
  // é reatribuído a cada publicação: conferido em 15/08/2026, quatro dos nossos
  // identificadores apontavam para polígonos de outros municípios, de 348 a 806
  // km de distância, e um tinha deixado de existir. O polígono deste alerta
  // continua lá, com outro número.
  // A janela é o centroide mais ou menos 0,02 grau (~2,2 km), que cobre a
  // distância entre o centroide e o polígono real de um MultiPolygon. Com o
  // filtro de data isso devolveu exatamente uma feição no caso testado.
  deterPorLocal: (lat: number, lon: number, dataAlerta: string) => {
    const d = 0.02
    const cql = `view_date='${dataAlerta}' AND BBOX(geom,${lon - d},${lat - d},${lon + d},${lat + d})`
    return (
      'https://terrabrasilis.dpi.inpe.br/geoserver/deter-amz/ows?service=WFS&version=1.0.0' +
      '&request=GetFeature&typeName=deter-amz:deter_amz&outputFormat=application/json' +
      `&CQL_FILTER=${encodeURIComponent(cql)}`
    )
  },
}

// Cabeçalho de cada bloco do índice. Só os tipos que sustentam alguma frase: o
// alerta não entra na lista numerada.
const ROTULO_DO_TIPO: Record<string, string> = {
  imovel: 'Imóvel',
  embargo: 'Embargos',
  desembargo: 'Desembargos',
  auto: 'Autos de infração',
  autorizacao: 'Autorizações de supressão',
}

// Cada registro oficial vira uma linha numerada, e a frase da checagem aponta
// para os números que a sustentam. É o desenho A de docs/grounding-alternativas.html:
// a referência liga afirmação e prova, que hoje ficam na mesma tela sem se falar.
function juntar(...partes: (string | false | null | undefined)[]) {
  return partes.filter(Boolean).join(' · ')
}

// Data e hora SEMPRE em Belém (04/09): registro de campo é probatório, e a
// hora que vale é a do fato no Pará, não a do fuso de quem olha a tela. A web
// já fazia isso no carimbo do DETER; agora vale para todo timestamp exibido.
function dataHoraBelem(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Belem',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function data(valor: unknown) {
  const texto = valor == null ? '' : String(valor)
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : texto
}

function hectares(valor: unknown) {
  const n = Number(valor)
  return Number.isFinite(n) ? `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ha` : ''
}

function numero(valor: number) {
  return valor.toLocaleString('pt-BR')
}

// O código do CAR tem 43 caracteres e não cabe na linha: o que identifica na
// leitura são as pontas, e o código inteiro está dentro, no campo cru.
function codigoCurto(codigo: string) {
  return codigo.length > 24 ? `${codigo.slice(0, 16)}...${codigo.slice(-4)}` : codigo
}

function montarEntradas(dados: Grounding, item: Prioritario): Entrada[] {
  const entradas: Entrada[] = []
  const dataAlerta = dados.alerta?.data_alerta

  if (dados.imovel) {
    const codigo = String(dados.imovel.cod_imovel ?? '')
    entradas.push({
      chave: `imovel:${codigo}`,
      tipo: 'imovel',
      titulo: `Imóvel ${codigoCurto(codigo)}`,
      sub: juntar(
        'SICAR federal',
        dados.imovel.condicao ? `cadastro ${dados.imovel.condicao}` : null,
        dados.imovel.tipo_imovel ? String(dados.imovel.tipo_imovel) : null,
        hectares(dados.imovel.area_ha),
      ),
      registro: dados.imovel,
    })
  }

  dados.embargos.forEach((e, i) => {
    // Embargo sem data conta como anterior, que é o que o banco faz
    // (`data_embargo is null or data_embargo <= data_alerta` no recálculo).
    // Auto sem data não: lá a condição é `data_auto is not null`.
    const quando = ladoDoAlerta(e.data_embargo, dataAlerta) ?? 'anterior'
    entradas.push({
      chave: `embargo:${e.num_tad ?? e.num_auto ?? i}:${i}`,
      tipo: 'embargo',
      quando,
      titulo: `Embargo ${e.num_tad ?? e.num_auto ?? 'sem número'}`,
      sub: juntar(
        e.fonte ? String(e.fonte) : 'fonte não informada',
        data(e.data_embargo),
        hectares(e.area_embargada_ha),
        quando === 'posterior' ? 'lavrado DEPOIS deste alerta' : null,
        e.data_embargo == null ? 'sem data: o banco trata como anterior ao alerta' : null,
        e.dentro_do_alerta === true ? 'o alerta cai dentro desta área' : null,
        e.apenas_no_imovel === true ? 'área do imóvel, mas não toca este alerta' : null,
      ),
      registro: e,
      link:
        e.fonte === 'IBAMA' && e.num_tad
          ? { url: CONSULTAS.pamgiaEmbargo(String(e.num_tad)), rotulo: 'conferir na base pública do PAMGIA/IBAMA (JSON)' }
          : undefined,
    })
  })

  dados.desembargos.forEach((d, i) => {
    entradas.push({
      chave: `desembargo:${d.num_desembargo ?? i}:${i}`,
      tipo: 'desembargo',
      titulo: `Desembargo ${d.num_desembargo ?? 'sem número'}`,
      sub: juntar(String(d.fonte ?? ''), data(d.data_desembargo), hectares(d.area_ha)),
      registro: d,
    })
  })

  // O mesmo auto pode vir em mais de uma linha na base de origem, diferindo só
  // na geometria (ex.: 623/2023 da SEMMA, 2 pontos), e a geometria não aparece
  // nos campos: seriam duas linhas idênticas. Uma linha por auto, declarando
  // quantas localizações a base traz.
  const porAuto = new Map<string, RegistroBruto[]>()
  for (const a of dados.autos) {
    const chave = `${a.fonte}|${a.num_auto}`
    porAuto.set(chave, [...(porAuto.get(chave) ?? []), a])
  }
  for (const [chave, linhas] of porAuto) {
    const a = linhas[0]
    const quando = ladoDoAlerta(a.data_auto, dataAlerta)
    entradas.push({
      chave: `auto:${chave}`,
      tipo: 'auto',
      quando,
      titulo: `Auto de infração ${a.num_auto ?? 'sem número'}`,
      sub: juntar(
        a.fonte ? String(a.fonte) : 'fonte não informada',
        data(a.data_auto),
        a.enquadramento ? String(a.enquadramento) : null,
        quando === 'posterior' ? 'lavrado DEPOIS deste alerta' : null,
        quando === undefined ? 'sem data: não entra em nenhuma das duas contagens' : null,
        linhas.length > 1 ? `a base traz ${linhas.length} localizações deste auto` : null,
      ),
      registro: a,
      link:
        a.fonte === 'IBAMA' && a.num_auto
          ? { url: CONSULTAS.pamgiaAuto(String(a.num_auto)), rotulo: 'conferir na base pública do PAMGIA/IBAMA (JSON)' }
          : undefined,
    })
  }

  dados.autorizacoes.forEach((s, i) => {
    entradas.push({
      chave: `sinaflor:${s.nro_autorizacao ?? i}:${i}`,
      tipo: 'autorizacao',
      titulo: `Autorização SINAFLOR ${s.nro_autorizacao ?? 'sem número'}`,
      sub: juntar('SINAFLOR federal', data(s.data_emissao), s.situacao ? String(s.situacao) : null),
      registro: s,
      link: s.nro_autorizacao
        ? { url: CONSULTAS.sinaflor(String(s.nro_autorizacao)), rotulo: 'abrir a autorização no SINAFLOR (PDF)' }
        : undefined,
    })
  })

  if (dados.alerta) {
    entradas.push({
      chave: `alerta:${dados.alerta.id_fonte ?? dados.alerta.id}`,
      tipo: 'alerta',
      titulo: `Alerta ${dados.alerta.id_fonte ?? dados.alerta.id ?? ''}`,
      sub: juntar(
        `${dados.alerta.fonte ?? 'DETER'}/INPE`,
        data(dados.alerta.data_alerta),
        hectares(dados.alerta.area_ha),
      ),
      registro: dados.alerta,
      link:
        item.lat != null && item.lon != null && item.data_alerta
          ? {
              url: CONSULTAS.deterPorLocal(Number(item.lat), Number(item.lon), item.data_alerta),
              rotulo: 'conferir no DETER/INPE por local e data (JSON)',
            }
          : undefined,
    })
  }

  return entradas
}

// Os registros oficiais deixaram de ser sob demanda: com a ficha ocupando o
// lugar da lista há espaço para eles, e o dossiê do imóvel é montado a partir
// deles. Botão a menos entre a frase e a prova que a sustenta.
// A frase inteira é o link para as linhas que a sustentam. Um `href` sozinho
// não bastaria: a linha é um `details` fechado, então saltar até ela mostraria
// só o resumo dobrado. Abre a primeira, rola até ela e marca todas.
//
// Marca TODAS, e não só o alvo do salto, porque o marcador "[2-3, 7]" saiu do
// meio do texto em 19/08 e era ele que dizia que a frase se apoia em mais de um
// registro. Com as três linhas marcadas de uma vez, o leitor rola o índice e
// chega em todas. O que o corte custou, no tamanho certo: dava para ver QUAIS
// registros sustentam cada frase sem clicar. As contagens que a frase afirma
// ("autuado 3 vezes antes") vêm do banco e continuam na tela.
//
// A marca é persistente em vez do piscar de 1,6s de antes: quando a frase
// aponta para sete autos, o leitor precisa rolar atrás deles, e um destaque que
// apaga sozinho não sobrevive à rolagem. Sai no clique seguinte.
//
// Só a primeira abre. Abrir as sete despejaria sete blocos de JSON cru entre o
// leitor e o resto do índice, e o teto da RPC é 50 por tipo: a marca no resumo
// dobrado já basta para achar as outras.
function irParaRegistro(evento: React.MouseEvent<HTMLAnchorElement>, faixas: readonly Faixa[]) {
  const alvos = faixas
    .flatMap((faixa) =>
      Array.from({ length: faixa.ate - faixa.alvo + 1 }, (_, k) => faixa.alvo + k),
    )
    .map((n) => document.getElementById(`reg-${n}`))
    .filter((el): el is HTMLElement => el != null)
  if (alvos.length === 0) return
  evento.preventDefault()
  document.querySelectorAll('.indice li.apontado').forEach((el) => el.classList.remove('apontado'))
  for (const alvo of alvos) alvo.classList.add('apontado')
  // O índice agora vive dentro de um `details` fechado. Abrir só a linha não
  // adianta: conteúdo de `details` fechado não tem caixa, e o `scrollIntoView`
  // rolaria para lugar nenhum. Primeiro o de fora, depois a linha.
  alvos[0].closest('details.registros')?.setAttribute('open', '')
  alvos[0].querySelector('details')?.setAttribute('open', '')
  alvos[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function useGrounding(item: Prioritario) {
  const [dados, setDados] = useState<Grounding | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    setDados(null)
    setErro(null)
    groundingDoAlerta(item.alerta_id)
      .then((r) => ativo && setDados(r))
      .catch((e) => ativo && setErro(String((e as Error).message ?? e)))
    return () => {
      ativo = false
    }
  }, [item.alerta_id])

  // Todos os tipos voltam ao índice: com ele fechado atrás de um `details`, o
  // custo de tela do embargo, do auto e da autorização passou a ser zero, e
  // reduzi-lo aos embargos fazia a frase sobre auto virar texto morto.
  //
  // O alerta fica de fora, e não por espaço: número em lista numerada promete
  // ser citado, e nenhuma frase cita o alerta. Ele é o que está sendo
  // conferido, não prova dele.
  //
  // O filtro mora aqui, num lugar só, porque é ele que define ao mesmo tempo a
  // numeração das linhas e os alvos de `referenciasDoMotivo`: dois filtros
  // iguais em componentes diferentes sairiam do lugar no primeiro que alguém
  // mudasse, e a frase passaria a apontar para a linha errada.
  const indice = useMemo(
    () => (dados ? montarEntradas(dados, item).filter((entrada) => entrada.tipo !== 'alerta') : []),
    [dados, item],
  )
  return { erro, dados, indice }
}

function Conferencia({ estado }: { estado: ReturnType<typeof useGrounding> }) {
  const { erro, dados, indice } = estado

  return (
    <div className="conferencia">
      {erro && <p className="erro">{erro}</p>}
      {!dados && !erro && <p className="vazio">buscando os registros...</p>}
      {dados && (
        <>
          {/* O índice inteiro vai para dentro de um `details` com a contagem
              visível fechada: com ele aberto, sete blocos de registro cru
              empurravam para fora da tela justamente o que decide a viagem. A
              contagem no `summary` é o que impede o corte de virar omissão -
              fechado, ele ainda declara quantos registros existem.

              O cabeçalho de grupo fica: sem ele o leitor vê registros crus sem
              saber de que tipo são. O agrupamento é o mesmo de sempre porque a
              numeração corrida depende dele, e é ela que os alvos das frases
              usam. */}
          {/* O teto da RPC (0039: 50 por tipo) morava no bloco "Conferido
              contra", que saiu em 20/08. A frase veio junto para cá porque não
              era daquele bloco: ela qualifica o índice, que ficou. Sem ela, a
              contagem do `summary` lê como o conjunto inteiro justamente quando
              não é, e índice cortado em silêncio é afirmação falsa de
              completude. Em Paragominas, 21 de 400 alertas conferidos batem o
              teto nos autos. */}
          {[dados.embargos, dados.desembargos, dados.autos, dados.autorizacoes].some(
            (lista) => lista.length >= 50,
          ) && (
            <p className="nota-conferencia">
              <strong className="teto">
                A consulta traz no máximo 50 registros por tipo e este alerta bateu o teto: há
                outros que não estão listados.
              </strong>
            </p>
          )}

          {indice.length > 0 && (
          <details className="registros">
          <summary>
            {indice.length === 1 ? 'Ver o registro' : `Ver os ${numero(indice.length)} registros`}
          </summary>
          <ul className="indice">
            {indice.map((entrada, i) => (
              <Fragment key={entrada.chave}>
                {(i === 0 || indice[i - 1].tipo !== entrada.tipo) && (
                  <li className="grupo">{ROTULO_DO_TIPO[entrada.tipo] ?? entrada.tipo}</li>
                )}
                <li id={`reg-${i + 1}`}>
                <details>
                  <summary>
                    <span className="n">[{i + 1}]</span>
                    <span className="corpo">
                      <span className="titulo">{entrada.titulo}</span>
                      <span className="sub">{entrada.sub}</span>
                    </span>
                  </summary>
                  <div className="bruto">
                    <dl>
                      {Object.entries(entrada.registro)
                        .filter(([chave, valor]) => valor != null && valor !== '' && chave !== 'dentro_do_alerta' && chave !== 'apenas_no_imovel')
                        .map(([chave, valor]) => (
                          <div key={chave} className={String(valor).length > 40 ? 'longo' : undefined}>
                            <dt>{chave}</dt>
                            <dd>{String(valor)}</dd>
                          </div>
                        ))}
                    </dl>
                    {entrada.link && (
                      <a
                        className="fonte-oficial"
                        href={entrada.link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {entrada.link.rotulo}
                      </a>
                    )}
                  </div>
                </details>
                </li>
              </Fragment>
            ))}
          </ul>

          <p className="nota-conferencia">
            Cada linha abre o registro como veio da base. O código do CAR aparece abreviado, e o
            valor inteiro está dentro.
          </p>
          </details>
          )}

          {/* Volta a ser "registro oficial", e não "embargo": o índice voltou a
              listar os cinco tipos, então a ausência é sobre todos eles. O
              denominador dessa ausência é a tabela logo acima, e é por isso que
              a frase aponta para ela em vez de dizer "nas bases carregadas",
              que não diz tamanho nenhum. */}
          {indice.length === 0 && (
            <p className="vazio">
              Nenhum registro oficial cruzado com este alerta nas bases conferidas acima.
            </p>
          )}

        </>
      )}
    </div>
  )
}

// O menu do W1 tem seis itens. Alertas não entra porque vive dentro do mapa
// (planning 13/08), e Semana está fora até existir a entidade de operação: hoje
// `ocorrencia.autor_id` é quem registrou, não quem foi designado, e não há
// agendamento. É o triângulo área/alerta/operação que ficou em aberto em 13/08.
// Ajustes não entra no menu: a engrenagem à direita já leva lá, e dois caminhos
// para a mesma tela na mesma barra é ruído.
// Paradas do slider de janela temporal. `null` = tudo.
const JANELAS: { meses: number | null; rotulo: string; curto: string }[] = [
  { meses: 1, rotulo: '1 mês', curto: '1m' },
  { meses: 2, rotulo: '2 meses', curto: '2m' },
  { meses: 3, rotulo: '3 meses', curto: '3m' },
  { meses: 6, rotulo: '6 meses', curto: '6m' },
  { meses: 12, rotulo: '1 ano', curto: '1a' },
  { meses: null, rotulo: 'tudo', curto: 'tudo' },
]

// Telemetria é de quem desenvolve e opera a instalação. Quem decide é o banco
// (RPC telemetria_liberada); a web só pergunta, para esconder o menu de quem
// não pode. A resposta fica na sessão da aba: o link direto para a telemetria
// não cai no Início enquanto a pergunta não volta.
const CHAVE_TELEMETRIA = 'iara.telemetria'
function useTelemetriaLiberada(usuario: string): boolean {
  const [pode, setPode] = useState(() => sessionStorage.getItem(CHAVE_TELEMETRIA) === usuario)
  useEffect(() => {
    let vivo = true
    supabase.rpc('telemetria_liberada').then(({ data, error }) => {
      if (!vivo) return
      if (error) { console.warn('telemetria_liberada:', error.message); return }
      const sim = data === true
      if (sim) sessionStorage.setItem(CHAVE_TELEMETRIA, usuario); else sessionStorage.removeItem(CHAVE_TELEMETRIA)
      setPode(sim)
    })
    return () => { vivo = false }
  }, [usuario])
  return pode
}

// Redesenho B (08/10/2026): Início abre o site e o mapa ganha aba própria.
// Ajustes volta a ser item, no pé da barra lateral, longe do trabalho.
const MENU: { id: Tela; texto: string; icone: ItemMenu['icone'] }[] = [
  { id: 'inicio', texto: 'Início', icone: 'inicio' },
  { id: 'mapa', texto: 'Mapa', icone: 'mapa' },
  { id: 'ocorrencias', texto: 'Ocorrências', icone: 'lista' },
  { id: 'relatorios', texto: 'Relatórios', icone: 'doc' },
  // Aba própria (20/09). Relatório não é uma vista da lista de ocorrências: é
  // outro trabalho, feito na sede, com outra pergunta na frente ("o que falta
  // para este documento sair?"). Espremer isso dentro da ficha faria a ficha
  // virar formulário, que é o erro que a ficha já cometeu uma vez em 22/08.
  { id: 'telemetria', texto: 'Telemetria', icone: 'grafico' },
  // Antes era uma seção de Ajustes (Flávio, 03/12). O rótulo muda pelo papel,
  // abaixo: "Gerenciar equipe" para a coordenação, "Equipe" para o fiscal.
  { id: 'equipe', texto: 'Equipe', icone: 'equipe' },
  { id: 'ajustes', texto: 'Ajustes', icone: 'ajustes' },
]

// O mínimo que a ficha de ocorrência precisa para abrir. A lista tem tudo
// isso; o balão do mapa tem título e autor. O resto a ficha busca sozinha.
// Seta na bandeja: o ícone de download que Android e Windows usam. Acompanha
// a palavra "Baixar" nos dois botões da lista (decisão do Guilherme, 17/09,
// mockup uxui-v3/downloads-opcao2.html, variante 2a).
export function IconeBaixar() {
  return (
    <svg className="icone-baixar" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  )
}

export type OcorrenciaAbertaInfo = {
  ocorrencia_id: string
  titulo: string | null
  categoria: string | null
  autor: string | null
  criado_em: string | null
}

// Ficha do alerta na Entrega 4 de 21/08/2026. Três partes, nesta ordem:
// identidade, as quatro perguntas que decidem a viagem e o índice de registros
// atrás de um clique, com os cinco tipos dentro.
//
// A tabela "Conferido contra" (o tamanho de cada base) e o rodapé "Idade de cada
// base" saíram em 20/08, por decisão do Guilherme. Foram removidos, não
// escondidos: o histórico do git é o registro. Duas consequências ficam de pé, e
// quem for reabrir o assunto precisa saber que elas não foram resolvidas, só
// tiradas da tela.
//
// 1. As afirmações de ausência da ficha ("Não", "nenhum registro oficial
//    cruzado") não declaram mais contra que tamanho de base se procurou. O dado
//    existe: é a RPC `cobertura_das_bases`.
//
// 2. A base que a secretaria manda pela tela de ajustes NÃO tem carimbo de
//    atualização nenhum, e o defeito continua existindo com o rodapé fora da
//    tela. Ela entra por `enviarBase` e nunca passa por `registrar_atualizacao`,
//    então não aparece em `fonte_atualizacao`. A data do arquivo no storage é
//    quando alguém subiu o arquivo, e `max(data_auto)` é data de auto: as duas
//    seriam número inventado com cara de carimbo. Quem for exibir idade de base
//    aqui de novo tem que dizer, para essa base, que não se sabe.

// Rótulos humanos das categorias que a RPC aceita. A ordem é a frequência
// esperada em campo: erro de lugar primeiro, "outro" por último.
const CATEGORIAS_DE_FEEDBACK: { valor: CategoriaFeedback; rotulo: string }[] = [
  { valor: 'lugar_errado', rotulo: 'Alerta no lugar errado' },
  { valor: 'area_nao_confere', rotulo: 'A área não confere' },
  { valor: 'ja_verificado', rotulo: 'Já verificado em campo' },
  { valor: 'imovel_errado', rotulo: 'Imóvel errado ou ausente' },
  { valor: 'outro', rotulo: 'Outro' },
]

// Alertas que já receberam feedback nesta sessão. Vive fora do componente para
// sobreviver ao fechar e reabrir da ficha: um envio por alerta por sessão. A
// memória some no recarregamento, e tudo bem: é freio de repetição, não trava
// de negócio.
const feedbackJaEnviado = new Set<number>()

// "Algo errado neste alerta?": o caminho de exceção da ficha. Botão discreto
// que abre um formulário embutido; o envio some atrás de uma confirmação
// apagada. Falha de RPC (inclusive enquanto a migração não chega) mantém o
// formulário aberto com a mensagem de erro, para o fiscal não perder o texto.
export function FeedbackAlerta({ alertaId }: { alertaId: number }) {
  const [aberto, setAberto] = useState(false)
  const [categoria, setCategoria] = useState<CategoriaFeedback | null>(null)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [enviado, setEnviado] = useState(() => feedbackJaEnviado.has(alertaId))

  async function enviar() {
    if (!categoria || enviando) return
    setEnviando(true)
    setErro(null)
    try {
      await registrarFeedbackAlerta(alertaId, categoria, texto)
      feedbackJaEnviado.add(alertaId)
      setEnviado(true)
    } catch {
      // O motivo técnico não ajuda quem está na ficha; a mensagem é uma só.
      setErro('Não foi possível enviar agora. Tente de novo mais tarde.')
    }
    setEnviando(false)
  }

  if (enviado) {
    return <p className="feedback-alerta confirmado">Feedback registrado. Obrigado.</p>
  }

  if (!aberto) {
    return (
      <button type="button" className="feedback-alerta abrir" onClick={() => setAberto(true)}>
        Algo errado neste alerta?
      </button>
    )
  }

  return (
    <form
      className="feedback-alerta formulario"
      onSubmit={(evento) => {
        evento.preventDefault()
        void enviar()
      }}
    >
      <fieldset>
        <legend>O que está errado?</legend>
        {CATEGORIAS_DE_FEEDBACK.map((c) => (
          <label key={c.valor} className="opcao">
            <input
              type="radio"
              name="categoria-feedback"
              value={c.valor}
              checked={categoria === c.valor}
              onChange={() => setCategoria(c.valor)}
            />
            {c.rotulo}
          </label>
        ))}
      </fieldset>
      <label className="texto-livre">
        Conte o que viu (opcional)
        <textarea rows={3} value={texto} onChange={(evento) => setTexto(evento.target.value)} />
      </label>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button type="submit" disabled={enviando || categoria == null}>
          {enviando ? 'Enviando...' : 'Enviar'}
        </button>
        <button
          type="button"
          className="cancelar"
          onClick={() => {
            setAberto(false)
            setErro(null)
            setCategoria(null)
            setTexto('')
          }}
        >
          Cancelar
        </button>
      </div>
    </form>
  )
}

// PrevisIA na ficha (0117): rótulo da classe e a parte de uma geometria que
// cai na classe de aviso ou acima. Classe nula = fora das células com valor.
function rotuloPrevisia(p: PrevisiaDoAlerta, classe: number | null) {
  return p.classes.find((c) => c.classe === classe)?.rotulo ?? 'sem previsão'
}
function partePrevisiaDeAviso(p: PrevisiaDoAlerta, fatias: { classe: number; ha: number; fracao: number }[]) {
  const acima = fatias.filter((f) => f.classe >= p.classe_aviso)
  return { ha: acima.reduce((t, f) => t + f.ha, 0), fracao: acima.reduce((t, f) => t + f.fracao, 0) }
}
const porcento = (f: number) => `${Math.round(f * 100)}%`

export function Detalhe({
  item,
  aoFechar,
  aoFecharTudo,
  tenant,
}: {
  item: Prioritario
  aoFechar: () => void
  aoFecharTudo: () => void
  tenant: Tenant | null
}) {
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([])
  const [erroOcorrencias, setErroOcorrencias] = useState<string | null>(null)
  const [registros, setRegistros] = useState<Record<string, Registro[]>>({})
  const [constatacoes, setConstatacoes] = useState<Record<string, Constatacao[]>>({})
  const voltar = useRef<HTMLButtonElement>(null)
  const [baixando, setBaixando] = useState(false)
  const [avisoPacote, setAvisoPacote] = useState<string | null>(null)
  const [previsia, setPrevisia] = useState<PrevisiaDoAlerta | null>(null)

  async function baixarPacote() {
    setBaixando(true)
    setAvisoPacote(null)
    try {
      const r = await baixarPacoteDeEvidencias(item, tenant?.nome ?? 'municipio')
      registrarEvento('export_zip', { alertas: 1, arquivos: r.arquivos, lote: false })
      // O que entrou e o que não entrou, declarado na tela e não só dentro do
      // arquivo: quem baixou precisa saber antes de mandar para a procuradoria.
      setAvisoPacote(
        `${r.ocorrencias} ocorrência(s), ${r.arquivos} arquivo(s)` +
          (r.semArquivo > 0 ? `, ${r.semArquivo} registro(s) sem arquivo só no manifesto` : '') +
          (r.faltaram > 0 ? `. ATENÇÃO: ${r.faltaram} arquivo(s) não puderam ser baixados` : '') +
          '.',
      )
    } catch (e) {
      setAvisoPacote(`Não foi possível montar o pacote: ${String((e as Error).message ?? e)}`)
    }
    setBaixando(false)
  }
  // O índice numerado é o que a frase da checagem referencia: as duas coisas
  // vivem na mesma ficha, então o estado do grounding mora aqui, não dentro
  // do painel.
  const grounding = useGrounding(item)

  // Esc fecha a ficha: é o que se tenta primeiro para dispensar um painel.
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [aoFechar])

  // A ficha toma o lugar da lista, então o foco precisa ir para a saída: sem
  // isso o teclado cai no `body` quando o `aside` vira `hidden`.
  useEffect(() => {
    voltar.current?.focus()
  }, [])

  useEffect(() => {
    let ativo = true
    setErroOcorrencias(null)
    ocorrenciasDoAlerta(item.alerta_id)
      .then(async (lista) => {
        if (!ativo) return
        setOcorrencias(lista)
        const mapa: Record<string, Registro[]> = {}
        const fichas: Record<string, Constatacao[]> = {}
        for (const ocorrencia of lista) {
          mapa[ocorrencia.id] = await registrosDaOcorrencia(ocorrencia.id)
          fichas[ocorrencia.id] = await constatacoesDaOcorrencia(ocorrencia.id)
        }
        if (ativo) {
          setRegistros(mapa)
          setConstatacoes(fichas)
        }
      })
      // Falha de rede não pode virar "ninguém registrou nada": é a mesma
      // mentira por omissão da lista vazia, corrigida em 14/08.
      .catch((e) => ativo && setErroOcorrencias(String((e as Error).message ?? e)))
    return () => {
      ativo = false
    }
  }, [item.alerta_id])

  useEffect(() => {
    let ativo = true
    setPrevisia(null)
    previsiaDoAlerta(item.alerta_id).then((p) => ativo && setPrevisia(p))
    return () => {
      ativo = false
    }
  }, [item.alerta_id])

  // Motivos que só repetem um campo da ficha saem; o do CAR vira nota do CAR.
  const cruzaImoveis = item.motivos.find((m) => m.startsWith('cruza ')) ?? null
  const achados = item.motivos.filter(
    // A idade e a área chegam em duas redações conforme a versão da função no
    // banco ("alerta recente: 3 dias" no local, "alerta de 90 dias" em
    // produção); nenhuma das duas é achado, as duas já estão nos campos.
    (m) => !/^(alerta (recente|antigo):|alerta de \d|área grande:|área de \d|cruza )/i.test(m),
  )
  // Só o rótulo muda; o texto original continua indo para referenciasDoMotivo.
  const rotulo = (m: string) =>
    frase(
      m.startsWith('o alerta está ')
        ? 'Alerta ' + m.slice('o alerta está '.length)
        : m.charAt(0).toUpperCase() + m.slice(1),
    )

  return (
    <section className="detalhe">
      {/* A ficha ocupa o lugar da lista, então a volta precisa ser a primeira
          coisa da coluna: é o caminho de saída, não uma ação da ficha. */}
      <div className="detalhe-saidas">
        <button
          ref={voltar}
          className="voltar-lista"
          onClick={aoFechar}
          aria-label="Voltar para a lista de alertas"
        >
          <span aria-hidden="true">&#8592;</span> alertas
        </button>
        {/* O X fecha a ficha E recolhe o painel: é o gesto "quero só o mapa",
            distinto da volta para a lista. */}
        <button
          type="button"
          className="fechar-tudo"
          onClick={aoFecharTudo}
          aria-label="Fechar a ficha e mostrar só o mapa"
          title="só o mapa"
        >
          &#215;
        </button>
      </div>
      <div className="detalhe-topo">
        {/* Redesenho B: a classe é o título; o número do alerta vira
            identificação, ao lado da data e da área. */}
        <h2>{nomeDaClasse(item.classe)}</h2>
        <p className="detalhe-id">
          Alerta DETER <code>{item.alerta_id}</code>
          {item.data_alerta && <> · detectado em {dataCurta(item.data_alerta)}</>}
          {item.dias_desde_alerta != null && <>, {haQuanto(item.dias_desde_alerta)}</>}
          {item.area_ha ? <> · <b>{Number(item.area_ha).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ha</b></> : null}
        </p>
      </div>
      {/* Identidade e checagem num bloco só (21/08, pedido do Guilherme):
          "alerta recente: N dias" e "área grande: N ha" repetiam Detectado em
          e Área, e "cruza N imóveis" é qualificação do CAR. O que sobra dos
          motivos (embargo, reincidência...) é o achado de verdade, e vai em
          destaque antes dos campos. O link para o registro que sustenta a
          frase continua o mesmo. */}
      {achados.length > 0 && (
        <ul className="achados">
          {achados.map((motivo, i) => {
            const faixas = referenciasDoMotivo(motivo, grounding.indice)
            return (
              <li key={`${i}:${motivo}`}>
                {faixas ? (
                  <a
                    className="aponta"
                    href={`#reg-${faixas[0].alvo}`}
                    onClick={(e) => irParaRegistro(e, faixas)}
                  >
                    {rotulo(motivo)}
                  </a>
                ) : (
                  rotulo(motivo)
                )}
              </li>
            )
          })}
        </ul>
      )}

      {previsia?.alerta.aviso && (
        <ul className="achados previsia">
          <li>
            Alerta em área de risco previsto {rotuloPrevisia(previsia, previsia.alerta.dominante).toLowerCase()}
            <span className="nota"> PrevisIA {previsia.ano}, Imazon{previsia.classes_provisorias && ', classes provisórias'}</span>
          </li>
        </ul>
      )}

      <dl className="fatos">
        <div>
          <dt>Detectado em</dt>
          <dd>
            {item.data_alerta ? dataCurta(item.data_alerta) : 'sem data'}
            {item.dias_desde_alerta != null && (
              <span className="nota">{haQuanto(item.dias_desde_alerta)}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Área</dt>
          <dd>{item.area_ha ? `${Number(item.area_ha).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha` : 'não informada'}</dd>
        </div>
        <div>
          <dt>Classe</dt>
          <dd>{item.classe ? nomeDaClasse(item.classe) : 'não informada'}</dd>
        </div>
        <div>
          <dt>Coordenada</dt>
          <dd>
            {item.lat != null && item.lon != null ? (
              <>
                <code>{grausMinutos(Number(item.lat), Number(item.lon))}</code>
                <span className="nota">{`${Number(item.lat).toFixed(5)}, ${Number(item.lon).toFixed(5)}`}</span>
              </>
            ) : (
              'não calculada'
            )}
          </dd>
        </div>
        {previsia && (
          <div className="largo">
            <dt>Risco previsto (PrevisIA {previsia.ano})</dt>
            <dd>
              {previsia.alerta.dominante == null
                ? 'fora da área com previsão'
                : `${rotuloPrevisia(previsia, previsia.alerta.dominante)}, ${porcento(previsia.alerta.fracao ?? 0)} da área do alerta`}
              <span className="nota">
                previsão por quadrado de 1 km, não é detecção{previsia.classes_provisorias && '; classes provisórias, a confirmar com o Imazon'}
              </span>
            </dd>
          </div>
        )}
      </dl>

      <dl className="fatos imovel">
        <div className="largo">
          <dt>Imóvel (CAR)</dt>
          <dd className="codigo">{item.cod_imovel ?? 'alerta fora de imóvel cadastrado'}</dd>
          {cruzaImoveis && <dd className="nota">{cruzaImoveis}</dd>}
        </div>
        <div className="largo">
          <dt>Condição do CAR</dt>
          <dd>{item.condicao_imovel ?? 'não se aplica'}</dd>
        </div>
        {grounding.dados?.imovel && (
          <>
            <div>
              <dt>Tipo</dt>
              <dd>{String(grounding.dados.imovel.tipo_imovel ?? 'não informado')}</dd>
            </div>
            <div>
              <dt>Área do imóvel</dt>
              <dd>{hectares(grounding.dados.imovel.area_ha) || 'não informada'}</dd>
            </div>
          </>
        )}
        {previsia?.imovel && (() => {
          const im = previsia.imovel
          const acima = partePrevisiaDeAviso(previsia, im.distribuicao)
          return (
            <div className="largo">
              <dt>Risco previsto no imóvel</dt>
              <dd>
                predomina {rotuloPrevisia(previsia, im.dominante).toLowerCase()}
                <span className="nota">
                  {rotuloPrevisia(previsia, previsia.classe_aviso)} ou mais: {porcento(acima.fracao)} da área
                  ({acima.ha.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ha)
                </span>
              </dd>
            </div>
          )
        })()}
      </dl>

      <Conferencia estado={grounding} />

      {/* Depois de tudo o que a ficha afirma, a rota para discordar dela. A
          chave força remontagem quando a ficha troca de alerta sem desmontar:
          categoria e texto de um alerta não podem vazar para o outro. */}
      <FeedbackAlerta key={item.alerta_id} alertaId={item.alerta_id} />

      <h3>Registros de ocorrências</h3>
      {erroOcorrencias && (
        <p className="erro">
          Não foi possível carregar os registros de ocorrências deste alerta: {erroOcorrencias}. Isto não
          significa que não existam.
        </p>
      )}
      {!erroOcorrencias && ocorrencias.length === 0 && (
        <p className="vazio">Nenhum fiscal registrou nada neste alerta.</p>
      )}
      {/* O rascunho de relatório saiu da tela em 23/08 (decisão do Guilherme).
          O gerador continua em relatorio.ts para quando voltar. */}
      {/* Pacote do CASO: uma pasta por ocorrência, mais o manifesto com hash,
          coordenada, hora e matrícula de cada registro. Sem o manifesto o ZIP
          perde ponto e nota, que não têm binário e são metade dos registros, e
          perde o que faz a foto valer como prova. */}
      {ocorrencias.length > 0 && (
        <div className="pacote">
          <button className="relatorio" disabled={baixando} onClick={baixarPacote}>
            {baixando ? 'montando o pacote...' : 'Baixar evidências (ZIP)'}
          </button>
          {avisoPacote && <p className="vazio">{avisoPacote}</p>}
        </div>
      )}

      {ocorrencias.map((ocorrencia) => (
        <article key={ocorrencia.id} className="ocorrencia">
          <header>
            <strong>{ocorrencia.titulo ?? 'Ocorrência sem título'}</strong>
            <span className="meta">
              registrada em {dataHoraBelem(ocorrencia.criado_em_dispositivo)}
            </span>
          </header>
          <ul className="evidencias">
            {(constatacoes[ocorrencia.id] ?? []).map((c) => (
              <li key={c.id} className="evidencia">
                <span className="tipo">{c.lonlat ? 'ponto e nota' : 'nota'}</span>
                {c.descricao && <p>{c.descricao}</p>}
                {c.tipo_dano && <p>dano: {c.tipo_dano}</p>}
                {c.area_estimada_ha != null && <p>área estimada: {c.area_estimada_ha} ha</p>}
                <span className="meta">
                  {dataHoraBelem(c.criado_em_dispositivo)}
                  {c.lonlat && ` · ${c.lonlat[1].toFixed(5)}, ${c.lonlat[0].toFixed(5)}`}
                  {c.precisao_m != null && ` · precisão ${Math.round(Number(c.precisao_m))} m`}
                </span>
              </li>
            ))}
            {(registros[ocorrencia.id] ?? []).map((registro) => (
              <Evidencia key={registro.id} registro={registro} />
            ))}
          </ul>
        </article>
      ))}
    </section>
  )
}

// Ficha da ocorrência de campo SEM alerta (pedido de Paragominas, 04/09: a
// ocorrência de 01/09, com 37 registros, não tinha como ser vista na web).
// Mesmo lugar e mesmos gestos da ficha do alerta: coluna ao lado do mapa,
// Esc fecha, pacote de evidências próprio.
export function DetalheOcorrencia({
  item,
  aoFechar,
  tenant,
}: {
  item: OcorrenciaAbertaInfo
  aoFechar: () => void
  tenant: Tenant | null
}) {
  const [registros, setRegistros] = useState<Registro[]>([])
  const [constatacoes, setConstatacoes] = useState<Constatacao[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [baixando, setBaixando] = useState(false)
  const [avisoPacote, setAvisoPacote] = useState<string | null>(null)
  const voltar = useRef<HTMLButtonElement>(null)
  const [linkCopiado, setLinkCopiado] = useState(false)

  async function copiarLink() {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = escreverRota({ ...rotaVazia('mapa'), ocorrencia: item.ocorrencia_id })
    try {
      await navigator.clipboard.writeText(url.toString())
      setLinkCopiado(true)
      setTimeout(() => setLinkCopiado(false), 2000)
    } catch {
      window.prompt('Copie o link da ocorrência:', url.toString())
    }
  }

  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [aoFechar])

  useEffect(() => {
    voltar.current?.focus()
  }, [])

  useEffect(() => {
    let ativo = true
    setErro(null)
    Promise.all([registrosDaOcorrencia(item.ocorrencia_id), constatacoesDaOcorrencia(item.ocorrencia_id)])
      .then(([r, c]) => {
        if (!ativo) return
        setRegistros(r)
        setConstatacoes(c)
      })
      .catch((e) => ativo && setErro(String((e as Error).message ?? e)))
    return () => {
      ativo = false
    }
  }, [item.ocorrencia_id])

  async function baixarPacote() {
    setBaixando(true)
    setAvisoPacote(null)
    try {
      const r = await baixarPacoteDeOcorrencia(item.ocorrencia_id, tenant?.nome ?? 'municipio')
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
    <section className="detalhe">
      <div className="detalhe-saidas">
        <button
          ref={voltar}
          className="voltar-lista"
          onClick={aoFechar}
          aria-label="Fechar a ficha da ocorrência"
        >
          <span aria-hidden="true">&#8592;</span> voltar
        </button>
        <button className="voltar-lista copiar-link" onClick={copiarLink} aria-label="Copiar o link desta ocorrência">
          {linkCopiado ? 'link copiado' : 'copiar link'}
        </button>
      </div>
      <div className="detalhe-topo">
        <h2>{item.categoria ?? item.titulo ?? 'Ocorrência de campo'}</h2>
      </div>
      <dl className="fatos">
        <div>
          <dt>Origem</dt>
          <dd>registrada em campo, sem alerta associado</dd>
        </div>
        {item.autor && (
          <div>
            <dt>Fiscal</dt>
            <dd>{item.autor}</dd>
          </div>
        )}
        {item.criado_em && (
          <div>
            <dt>Criada em</dt>
            <dd>{dataHoraBelem(item.criado_em)}</dd>
          </div>
        )}
        <div>
          <dt>Registros</dt>
          <dd>{registros.length + constatacoes.length}</dd>
        </div>
      </dl>

      <div className="acoes-detalhe">
        <button className="relatorio" disabled={baixando} onClick={baixarPacote}>
          {baixando ? 'montando o pacote...' : 'Baixar evidências (ZIP)'}
        </button>
        {avisoPacote && <p className="vazio">{avisoPacote}</p>}
      </div>

      {erro && <p className="erro">Não foi possível carregar os registros: {erro}</p>}

      <ul className="evidencias">
        {constatacoes.map((c) => (
          <li key={c.id} className="evidencia">
            <span className="tipo">{c.lonlat ? 'ponto e nota' : 'nota'}</span>
            {c.descricao && <p>{c.descricao}</p>}
            {c.tipo_dano && <p>dano: {c.tipo_dano}</p>}
            {c.area_estimada_ha != null && <p>área estimada: {c.area_estimada_ha} ha</p>}
            <span className="meta">
              {dataHoraBelem(c.criado_em_dispositivo)}
              {c.lonlat && ` · ${c.lonlat[1].toFixed(5)}, ${c.lonlat[0].toFixed(5)}`}
              {c.precisao_m != null && ` · precisão ${Math.round(Number(c.precisao_m))} m`}
            </span>
          </li>
        ))}
        {registros.map((registro) => (
          <Evidencia key={registro.id} registro={registro} />
        ))}
      </ul>
    </section>
  )
}

// "há 1 dias" saía da conta crua; o app diz hoje, ontem, há N dias.
function haQuanto(dias: number): string {
  return dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`
}

// Coordenada como o aplicativo mostra (graus, minutos e segundos): é o que o
// fiscal dita no rádio e digita no GPS. O decimal fica embaixo, para SIG.
function grausMinutos(lat: number, lon: number): string {
  const um = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v)
    const g = Math.floor(a)
    const m = Math.floor((a - g) * 60)
    const s = Math.round(((a - g) * 60 - m) * 60)
    return `${g}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${v < 0 ? neg : pos}`
  }
  return `${um(lat, 'N', 'S')} ${um(lon, 'L', 'O')}`
}

// O primeiro motivo costuma ser a idade ("alerta recente: 3 dias"), que a data
// ao lado já diz. Na linha da lista vale o primeiro motivo que é achado.
function motivoDeLista(item: Prioritario): string | null {
  const m = motivosDoLugar(item.motivos)[0]
  return m ? frase(m) : null
}

function dataCurta(data: string): string {
  const [a, m, d] = data.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

function Painel({ sessao }: { sessao: Session }) {
  const [itens, setItens] = useState<Prioritario[]>([])
  const [baixando, setBaixando] = useState(false)
  const [progresso, setProgresso] = useState(0)
  const [erroPlanilha, setErroPlanilha] = useState<string | null>(null)
  const [baixandoGeo, setBaixandoGeo] = useState(false)
  const [avisoGeo, setAvisoGeo] = useState<string | null>(null)
  // Menu Baixar (planilha e os três formatos de polígono): fecha com Esc ou
  // clique fora.
  const [menuBaixar, setMenuBaixar] = useState(false)
  const caixaPoligonos = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menuBaixar) return
    function fechar(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') setMenuBaixar(false)
        return
      }
      if (!caixaPoligonos.current?.contains(e.target as Node)) setMenuBaixar(false)
    }
    document.addEventListener('mousedown', fechar)
    document.addEventListener('keydown', fechar)
    return () => {
      document.removeEventListener('mousedown', fechar)
      document.removeEventListener('keydown', fechar)
    }
  }, [menuBaixar])

  // Polígonos + colunas de cruzamento num arquivo de SIG. O RPC do mapa corta
  // em 2.000 feições; quando corta, o arquivo declara isso na tela em vez de
  // sair com cara de acervo completo (mesma regra da planilha).
  async function exportarGeo(formato: 'geojson' | 'kml' | 'shapefile') {
    setBaixandoGeo(true)
    setAvisoGeo(null)
    try {
      registrarEvento(`export_${formato}`, { janela: meses, ordem })
      const [colecao, itensCompletos] = await Promise.all([
        alertasNoRecorte(meses),
        todosOsPrioritarios(meses, ordem),
      ])
      const nome = tenant?.nome ?? 'municipio'
      if (formato === 'geojson') baixarGeojson(colecao, itensCompletos, nome)
      else if (formato === 'kml') baixarKml(colecao, itensCompletos, nome)
      else await baixarShapefile(colecao, itensCompletos, nome)
      if (colecao.recorte?.truncado) {
        setAvisoGeo(
          `O arquivo saiu com ${colecao.recorte.desenhados.toLocaleString('pt-BR')} de ` +
            `${(colecao.recorte.no_recorte ?? 0).toLocaleString('pt-BR')} alertas da janela: o mapa ` +
            'corta em 2.000 feições. Reduza a janela de tempo para um arquivo completo.',
        )
      }
    } catch (e) {
      setAvisoGeo(`Não foi possível montar o arquivo: ${mensagemDeErro(e)}`)
    } finally {
      setBaixandoGeo(false)
    }
  }
  const [carregandoLista, setCarregandoLista] = useState(true)
  // O endereço (#/...) é quem diz a tela, a ficha e os filtros (casca/rota.ts).
  // O mapa fica montado escondido nas outras telas, e por isso lê a ÚLTIMA
  // rota do mapa, não a atual.
  const podeTelemetria = useTelemetriaLiberada(sessao.user.id)
  const { rota, navegar, trocar, fechar, rotaDoMenu, ultimaDe, esquecerFichas } = useRota(podeTelemetria)
  const tela = rota.tela
  const rotaMapa = tela === 'mapa' ? rota : ultimaDe('mapa')
  const selecionadoId = rotaMapa.alerta
  // Ficha da ocorrência sem alerta: convive com a ficha do alerta como as duas
  // colunas possíveis ao lado do mapa; abrir uma fecha a outra. O endereço só
  // guarda o id; o resto (título, autor) vem de quem abriu ou do banco.
  const ocorrenciaId = rotaMapa.alerta == null ? rotaMapa.ocorrencia : null
  const [infosOcorrencia, setInfosOcorrencia] = useState<Record<string, OcorrenciaAbertaInfo>>({})
  const ocorrenciaAberta = ocorrenciaId ? (infosOcorrencia[ocorrenciaId] ?? null) : null
  // "Ver no Mapa" do mapa ampliado da ficha de ocorrência (08/10): o lugar que
  // a aba Mapa deve enquadrar. Fica guardado até o mapa existir, que na
  // primeira visita só acontece depois de a aba abrir (mapaVisitado).
  const [focoMapa, setFocoMapa] = useState<{ caixa: Caixa; alertaId: number | null; vez: number } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  // Ordenação no lugar dos filtros (decisão 13/08): "data" = mais recentes
  // primeiro (padrão); "area" = maiores áreas. Mora no endereço (?ordem=area).
  const ordem: 'data' | 'area' = rotaMapa.filtros.ordem === 'area' ? 'area' : 'data'
  // Coluna recolhida: só o mapa na tela (Guilherme, 22/08). A ficha de um
  // alerta aberto reabre a coluna, senão não há onde ler.
  const [colunaRecolhida, setColunaRecolhida] = useState(false)
  const [tenant, setTenant] = useState<Tenant | null>(null)
  // Mais de um tenant disponível só para Imazon e Moiru: o nome do órgão no
  // cabeçalho vira um seletor. Com um só, é texto como sempre foi.
  const [tenantsDisponiveis, setTenantsDisponiveis] = useState<TenantDisponivel[]>([])
  const [baseMunicipal, setBaseMunicipal] = useState(false)
  // O mapa da aba Mapa só monta na primeira visita: montado escondido, o
  // MapLibre nasce com tamanho zero, e quem fica no Início não paga o satélite
  // duas vezes.
  const [mapaVisitado, setMapaVisitado] = useState(false)
  useEffect(() => {
    if (tela === 'mapa') setMapaVisitado(true)
  }, [tela])
  // Chip "Novo" em Relatórios até a primeira visita à aba (pedido de 08/10).
  // Fica no navegador: é aviso de novidade, não dado; sumir em outro
  // computador só depois de visitar lá também é aceitável.
  const [relatoriosVisto, setRelatoriosVisto] = useState(() => {
    try {
      return localStorage.getItem('sumauma.relatorios.visto') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (tela !== 'relatorios' || relatoriosVisto) return
    setRelatoriosVisto(true)
    try {
      localStorage.setItem('sumauma.relatorios.visto', '1')
    } catch {
      /* sem storage: o chip volta na próxima visita */
    }
  }, [tela, relatoriosVisto])
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  // Tour de primeiro acesso ao site novo (ideia 2 do simulador do aviso,
  // escolhida em 08/10). 'convite' só convida se o navegador ainda não viu.
  const [tour, setTour] = useState<EstadoTour>('convite')
  // Alertas com ocorrência ligada: é o que pinta "com ida a campo" na lista e
  // no mapa (casca/camadas.ts). Mesma leitura que a tela de Ocorrências faz.
  const [visitados, setVisitados] = useState<Set<number>>(new Set())
  // Classe PrevisIA dominante por alerta (0117). Vazio sem PrevisIA: o chip
  // "Maior risco" nem aparece.
  const [riscoPrevisia, setRiscoPrevisia] = useState<RiscoDosAlertas>({ porAlerta: new Map(), rotulo: new Map() })
  const filtroLista = (rotaMapa.filtros.lista ?? 'todos') as 'novos' | 'achado' | 'risco' | 'prioritarios' | 'todos'

  // Filtro do mapa: troca o endereço no lugar (não é passo). O valor padrão
  // sai do endereço, para o link ficar curto.
  function filtrarMapa(chave: 'lista' | 'meses' | 'ordem', valor: string, padrao: string) {
    const base = ultimaDe('mapa')
    const filtros = { ...base.filtros }
    if (valor === padrao) delete filtros[chave]
    else filtros[chave] = valor
    trocar({ ...base, filtros })
  }
  const setFiltroLista = (v: string) => filtrarMapa('lista', v, 'todos')
  const setOrdem = (v: 'data' | 'area') => filtrarMapa('ordem', v, 'data')

  // Abrir no mapa: um passo no histórico. A ficha de uma fecha a da outra.
  const abrirNoMapa = useCallback(
    (ficha: { alerta?: number | null; ocorrencia?: OcorrenciaAbertaInfo | null }, filtros?: Record<string, string>) => {
      const base = ultimaDe('mapa')
      const oc = ficha.ocorrencia ?? null
      if (oc) setInfosOcorrencia((m) => ({ ...m, [oc.ocorrencia_id]: oc }))
      const r: Rota = {
        ...base,
        tela: 'mapa',
        alerta: ficha.alerta ?? null,
        ocorrencia: ficha.alerta == null && oc ? oc.ocorrencia_id : null,
        filtros: filtros ?? base.filtros,
      }
      navegar(r)
    },
    [navegar, ultimaDe],
  )
  const fecharFichaDoMapa = useCallback(() => {
    fechar({ ...ultimaDe('mapa'), alerta: null, ocorrencia: null })
  }, [fechar, ultimaDe])

  // Ficha da ocorrência no mapa aberta pelo endereço (F5, link colado, Voltar):
  // o endereço só tem o id, e o resto vem do banco. A busca só roda com a
  // sessão e o tenant resolvidos, senão a RLS devolve nada e o link parece
  // morto (primeiro teste, 17/09). Id que a RLS não devolve (não existe, ou é
  // de outro município) tira a ficha do endereço, sem erro.
  useEffect(() => {
    if (!tenant || !ocorrenciaId || infosOcorrencia[ocorrenciaId]) return
    let vivo = true
    const id = ocorrenciaId
    ocorrenciaPorId(id).then((o) => {
      if (!vivo) return
      if (!o) {
        if (tela === 'mapa') trocar({ ...ultimaDe('mapa'), ocorrencia: null })
        return
      }
      registrarEvento('ficha_ocorrencia_aberta', { origem_clique: 'link' })
      setInfosOcorrencia((m) => ({
        ...m,
        [id]: {
          ocorrencia_id: o.id,
          titulo: o.titulo,
          categoria: null,
          autor: o.autor?.nome ?? null,
          criado_em: o.criado_em_dispositivo,
        },
      }))
    })
    return () => {
      vivo = false
    }
  }, [tenant, ocorrenciaId, infosOcorrencia, tela, trocar, ultimaDe])

  // 2 meses medido em 15/08: 1 mês deixa Ulianópolis com 3 alertas e Tailândia
  // com 16, tela vazia. 2 meses dá 15 e 43, e Altamira fica em 215, mesma ordem
  // do limite de 200 que o mapa tinha antes.
  // O slider anda em passos nomeados, não em número de meses: as paradas não
  // são lineares (1, 2, 3, 6, 12, tudo) e arrastar por 12 posições para chegar
  // em "1 ano" seria pior que os botões que isto substituiu.
  const passo = Math.max(
    0,
    JANELAS.findIndex((j) => String(j.meses ?? 'tudo') === (rotaMapa.filtros.meses ?? '2')),
  )
  const setPasso = (i: number) => filtrarMapa('meses', String(JANELAS[i].meses ?? 'tudo'), '2')
  const meses = JANELAS[passo].meses
  const [noRecorte, setNoRecorte] = useState(0)
  const [recorteMapa, setRecorteMapa] = useState<Recorte | null>(null)
  const [ancora, setAncora] = useState<{ ate: string | null; alertas_no_municipio: number } | null>(null)
  const [carimbos, setCarimbos] = useState<FonteAtualizacao[]>([])
  useEffect(() => {
    meuTenant().then(setTenant)
    meusTenants().then(setTenantsDisponiveis)
    meuPerfil().then(setPerfil)
    ocorrencias({ soPendentes: false, incluirArquivadas: true })
      .then((l) => setVisitados(new Set(l.map((o) => o.alerta_id).filter((x): x is number => x != null))))
      .catch(() => {})
    classesPrevisiaDosAlertas().then(setRiscoPrevisia)
    temBaseMunicipal().then(setBaseMunicipal)
    atualizacoes().then(setCarimbos)
    ancoraDoRecorte().then(setAncora)
  }, [])

  useEffect(() => {
    let atual = true
    setErro(null)
    setCarregandoLista(true)
    prioritariosNoRecorte(meses, ordem)
      .then((r) => {
        if (!atual) return
        setItens(r.itens)
        setNoRecorte(r.noRecorte)
        setCarregandoLista(false)
      })
      .catch((e) => {
        if (!atual) return
        setErro(String(e.message ?? e))
        setCarregandoLista(false)
      })
    return () => {
      atual = false
    }
  }, [ordem, meses])

  // O recorte que a lista mostra, dito na tela. A lista traz no máximo 300 de
  // um acervo que em Altamira passa de 19 mil, e sem esta frase o fiscal não
  // tem como saber que está vendo uma parte.
  // O recorte é temporal e a âncora é a data mais recente do DADO, não hoje: o
  // DETER atrasa 14 a 26 dias, e ancorar em hoje foi o que mostrou 1 alerta de
  // 1.288 em Ulianópolis em 14/08. A tela diz as duas coisas, senão o fiscal lê
  // "poucos alertas" como "pouco desmatamento".
  const recorte = useMemo(() => {
    if (itens.length === 0) return null
    const faixa = faixaDeDatas(itens)
    const doAcervo = ancora?.alertas_no_municipio
      ? ` de ${ancora.alertas_no_municipio.toLocaleString('pt-BR')} no acervo do município`
      : ''
    const janela =
      meses === null ? 'todo o acervo carregado' : `últimos ${JANELAS[passo].rotulo} de dado`
    // Teto declarado. O pecado antigo não era ter limite, era ter limite que
    // ninguém via: o mapa desenhava 200 de 19.019 sem uma palavra na tela.
    const cortado =
      noRecorte > itens.length
        ? ` A lista mostra ${itens.length.toLocaleString('pt-BR')} de ${noRecorte.toLocaleString('pt-BR')} nesta janela.`
        : ''
    const noMapa =
      recorteMapa?.truncado
        ? ` O mapa desenha ${recorteMapa.desenhados.toLocaleString('pt-BR')} dos ${(recorteMapa.no_recorte ?? 0).toLocaleString('pt-BR')}.`
        : ''
    const base = faixa
      ? `${itens.length.toLocaleString('pt-BR')} alerta${itens.length === 1 ? '' : 's'}${doAcervo}: ${janela}, entre ${dataCurta(faixa.de)} e ${dataCurta(faixa.ate)}.`
      : `${itens.length} alerta(s)${doAcervo}: ${janela}.`
    const ancoragem =
      meses === null ? '' : ' A janela termina na última detecção disponível, não em hoje.'
    return base + ancoragem + cortado + noMapa
  }, [itens, ancora, meses, passo, noRecorte, recorteMapa])

  // "Tem que ser claro quando o dado foi atualizado" (planning 13/08): a fonte
  // pública do DETER chega com dias de atraso, e servir alerta velho como novo
  // é o anti-exemplo que motivou o pipeline.
  const carimboDeter = useMemo(() => {
    const deter = carimbos.find((c) => c.fonte === 'deter')
    if (!deter) return null
    // dado_ate é DATA pura (sem fuso): ancorar ao meio-dia UTC evita voltar um
    // dia. executado_em sai SEMPRE no fuso de Belém (usuário é secretaria do
    // Pará; quem olhar de outro fuso vê a mesma hora que o fiscal vê).
    const diaData = new Date(`${(deter.dado_ate ?? '').slice(0, 10)}T12:00:00Z`)
    const executado = new Date(deter.executado_em)
    const formatoDia: Intl.DateTimeFormatOptions = {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'America/Belem',
    }
    return `DETER até ${
      deter.dado_ate ? diaData.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '?'
    } · atualizado ${executado.toLocaleDateString('pt-BR', formatoDia)} ${executado.toLocaleTimeString(
      'pt-BR',
      { hour: '2-digit', minute: '2-digit', timeZone: 'America/Belem' },
    )}`
  }, [carimbos])

  // Os quatro recortes da lista (redesenho B). "Novos" conta da última
  // detecção disponível, não de hoje: o DETER chega com semanas de atraso.
  const grupos = useMemo(() => {
    const fim = ancora?.ate ? new Date(`${ancora.ate}T12:00:00Z`).getTime() : null
    const novo = (i: Prioritario) =>
      fim != null && i.data_alerta != null && fim - new Date(`${i.data_alerta}T12:00:00Z`).getTime() < 7 * 24 * 3600 * 1000
    const estado = (i: Prioritario) => estadoDoAlerta(i, visitados)
    return {
      novos: itens.filter(novo),
      achado: itens.filter((i) => estado(i) === 'achado'),
      // "Maior risco" (pedido de 15/10): todo alerta que cruza o PrevisIA, da
      // classe dominante maior para a menor. Dentro da classe, a ordem da lista
      // (sort estável).
      risco: itens
        .filter((i) => riscoPrevisia.porAlerta.has(i.alerta_id))
        .sort((a, b) => (riscoPrevisia.porAlerta.get(b.alerta_id) ?? 0) - (riscoPrevisia.porAlerta.get(a.alerta_id) ?? 0)),
      // "Para onde ir" do Início (?lista=prioritarios): a régua de
      // casca/painel.ts, sem visita, na ordem que a lista já tem (a do
      // servidor: mais recentes primeiro, ou maiores com ?ordem=area).
      prioritarios: itens.filter((i) => ehPrioritario(i, fim) && estado(i) !== 'campo'),
      todos: itens,
      estado,
    }
  }, [itens, ancora, visitados, riscoPrevisia])
  const listados = grupos[filtroLista]

  // Alerta que não está entre os 300 da lista: vem de um clique nas Ocorrências
  // ou num polígono do mapa fora do recorte. Sem isto a ficha não abre e o
  // clique morre sem dizer nada.
  const [avulso, setAvulso] = useState<Prioritario | null>(null)

  useEffect(() => {
    if (selecionadoId == null) {
      setAvulso(null)
      return
    }
    if (itens.some((i) => i.alerta_id === selecionadoId)) return
    // Mesmo cuidado do link da ocorrência: sem o tenant resolvido a RLS não
    // devolve nada. Alerta que não volta (número que não existe, ou de outro
    // município) sai do endereço em silêncio.
    if (!tenant) return
    let ativo = true
    const id = selecionadoId
    alertaPorId(id).then((a) => {
      if (!ativo) return
      setAvulso(a)
      if (!a && tela === 'mapa') trocar({ ...ultimaDe('mapa'), alerta: null })
    })
    return () => {
      ativo = false
    }
  }, [selecionadoId, itens, tenant, tela, trocar, ultimaDe])

  const selecionado = useMemo(
    () =>
      itens.find((i) => i.alerta_id === selecionadoId) ??
      (avulso && avulso.alerta_id === selecionadoId ? avulso : null),
    [itens, avulso, selecionadoId],
  )

  // Estáveis: o mapa é criado uma vez e guarda os callbacks.
  const aoClicarAlerta = useCallback(
    (id: number) => {
      registrarEvento('ficha_aberta', { origem_clique: 'mapa' })
      abrirNoMapa({ alerta: id })
    },
    [abrirNoMapa],
  )

  const aoAbrirOcorrenciaDoMapa = useCallback(
    // Pedido de 15/10: a ocorrência clicada no mapa abre a ficha completa na
    // tela de Ocorrências, como o clique do Início.
    (id: string) => {
      registrarEvento('ficha_ocorrencia_aberta', { origem_clique: 'mapa' })
      navegar({ ...rotaVazia('ocorrencias'), ocorrencia: id })
    },
    [navegar],
  )

  // Enquadramento inicial do mapa: a caixa dos alertas do próprio município.
  const enquadre = useMemo<[[number, number], [number, number]] | null>(() => {
    const pontos = itens.filter((i) => i.lon != null && i.lat != null)
    if (pontos.length === 0) return null
    const lons = pontos.map((i) => i.lon as number)
    const lats = pontos.map((i) => i.lat as number)
    return [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ]
  }, [itens])

  return (
    <div className="aplicacao b-app">
      {/* Barra superior: marca e órgão à esquerda, conta à direita.
          O menu do centro saiu: com Mapa e Alertas numa vista só, ele existia
          para separar UMA tela de configuração, e dava a Ajustes o mesmo peso
          visual do trabalho. Ajustes virou engrenagem ao lado da conta, que é
          onde se procura configuração. A engrenagem alterna: estando nos
          ajustes, ela volta para o mapa, senão a tela não teria saída. */}
      <Lado
        tela={tela}
        itens={MENU.filter((m) => m.id !== 'telemetria' || podeTelemetria).map((m) => ({
          ...m,
          texto: m.id === 'equipe' && perfil?.papel === 'coordenador' ? 'Gerenciar equipe' : m.texto,
          novo: m.id === 'relatorios' && !relatoriosVisto,
        }))}
        aoIr={(id) => navegar(rotaDoMenu(id as Tela))}
        recolherSozinho={tela === 'relatorios' && !!rota.relatorio}
        tenant={tenant}
        tenantsDisponiveis={tenantsDisponiveis}
        aoTrocarTenant={async (id) => {
          const erro = await escolherTenant(id)
          if (erro) window.alert(`Não deu para trocar de município: ${erro}`)
          else {
            // A ficha no endereço é do município que sai: depois do reload ela
            // tentaria abrir um id de outro tenant.
            esquecerFichas()
            window.location.reload()
          }
        }}
        nome={perfil?.nome ?? null}
        papel={perfil?.papel ?? null}
        email={sessao.user.email ?? ''}
        aoSair={() => supabase.auth.signOut()}
        aoReverTour={() => {
          navegar(rotaDoMenu('inicio'))
          setTour('tour')
        }}
      />

      <div className="b-corpo">
      {tela === 'inicio' && (
        <Inicio
          tenant={tenant}
          nome={perfil?.nome ?? null}
          // O Início diz exatamente o recorte que abre ("ver os N no Mapa"
          // abre a lista com esses N): os filtros são os dele, não os da
          // última visita ao Mapa.
          aoAbrirMapa={(filtros) => {
            setColunaRecolhida(false)
            navegar({ ...rotaVazia('mapa'), filtros })
          }}
          aoAbrirAlerta={(id) => {
            registrarEvento('ficha_aberta', { origem_clique: 'inicio' })
            setColunaRecolhida(false)
            abrirNoMapa({ alerta: id })
          }}
          aoAbrirOcorrencia={(id) => {
            registrarEvento('ficha_ocorrencia_aberta', { origem_clique: 'inicio' })
            navegar({ ...rotaVazia('ocorrencias'), ocorrencia: id })
          }}
          aoAbrirOcorrencias={() => navegar(rotaDoMenu('ocorrencias'))}
          aoAbrirAjustes={() => navegar(rotaDoMenu('ajustes'))}
        />
      )}

      {tela === 'equipe' && <GerenciarEquipe tenant={tenant} />}
      {tela === 'ajustes' && <Ajustes tenant={tenant} />}
      {tela === 'relatorios' && (
        <Relatorios tenant={tenant} rota={rota} navegar={navegar} trocar={trocar} fechar={fechar} />
      )}
      {tela === 'telemetria' && <Telemetria />}
      {tela === 'ocorrencias' && (
        <Ocorrencias
          tenant={tenant}
          rota={rota}
          navegar={navegar}
          trocar={trocar}
          fechar={fechar}
          aoAbrir={(id) => abrirNoMapa({ alerta: id })}
          aoAbrirOcorrencia={(o) => {
            registrarEvento('ficha_ocorrencia_aberta', { origem_clique: 'lista_mapa' })
            abrirNoMapa({ ocorrencia: o })
          }}
          aoVerNoMapa={({ alertaId, lon, lat, caixa }) => {
            // Com alerta, a ficha dele abre ao lado; sem alerta, o mapa fica
            // livre, centrado nos pontos, para ligar as camadas em volta.
            if (alertaId != null) registrarEvento('ficha_aberta', { origem_clique: 'mapa_da_ocorrencia' })
            if (alertaId != null) setColunaRecolhida(false)
            setFocoMapa((f) => ({
              caixa: caixa ?? [
                [lon, lat],
                [lon, lat],
              ],
              alertaId,
              vez: (f?.vez ?? 0) + 1,
            }))
            abrirNoMapa({ alerta: alertaId })
          }}
        />
      )}

      <div
        className={[
          'palco',
          selecionado || ocorrenciaAberta ? 'com-ficha' : '',
          colunaRecolhida && !selecionado && !ocorrenciaAberta ? 'recolhido' : '',
        ].join(' ')}
        hidden={tela !== 'mapa'}
      >
      {/* Recolhido: o chip preserva o recorte declarado (quantos, que janela)
          para o teto nunca sumir da tela junto com o painel. Reabre no estado
          em que estava: a seleção não é tocada. */}
      {colunaRecolhida && !selecionado && !ocorrenciaAberta && (
        <button
          type="button"
          className="chip-alertas"
          onClick={() => setColunaRecolhida(false)}
          aria-label="Mostrar a lista de alertas"
        >
          {noRecorte.toLocaleString('pt-BR')} alerta{noRecorte === 1 ? '' : 's'}
          <span className="chip-janela">
            {meses === null ? 'todo o acervo' : JANELAS[passo].rotulo}
          </span>
        </button>
      )}
      <aside
        className="ml"
        hidden={colunaRecolhida}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setColunaRecolhida(true)
        }}
      >
        <div className="ml-topo">
          <div className="ml-titulo">
            <h2>Alertas</h2>
            <span className="ml-n">
              {noRecorte.toLocaleString('pt-BR')} em {meses === null ? 'todo o acervo' : JANELAS[passo].rotulo}
            </span>
            <button
              type="button"
              className="ml-recolher"
              onClick={() => setColunaRecolhida(true)}
              aria-label="Esconder a lista de alertas"
              title="só o mapa"
            >
              ‹
            </button>
          </div>
          <div className="ml-chips" role="tablist" aria-label="Recorte da lista">
            {(
              [
                // Chega só pelo "ver os N no Mapa" do Início, e só aparece
                // enquanto está ligado: é o recorte de lá, dito com o nome de
                // lá, e um clique em outro chip sai dele.
                ...(filtroLista === 'prioritarios' ? ([['prioritarios', 'Para onde ir']] as const) : []),
                ['novos', 'Novos'],
                ['achado', 'Com achado'],
                ...(riscoPrevisia.porAlerta.size > 0 ? ([['risco', 'Maior risco']] as const) : []),
                ['todos', 'Todos'],
              ] as const
            ).map(([k, r]) => (
              <button
                key={k}
                role="tab"
                aria-selected={filtroLista === k}
                className={filtroLista === k ? 'on' : ''}
                onClick={() => setFiltroLista(k)}
              >
                {r}
                <span className="n">{grupos[k].length}</span>
              </button>
            ))}
          </div>
        </div>

        {erro && <p className="ml-erro">{erro}</p>}
        {/* Lista vazia NUNCA pode ser lida como "não há desmatamento aqui". O
            texto diz que o problema é a carga do dado, e mostra até quando a
            fonte foi lida, que é o que permite ao fiscal julgar. */}
        {!erro && !carregandoLista && itens.length === 0 && (
          <div className="ml-vazio" role="status">
            <strong>Nenhum alerta carregado para este município.</strong>
            <p>
              Isto é um problema de carga de dado, não uma informação sobre a área: não significa
              que não houve desmatamento. {carimboDeter ? `Última leitura: ${carimboDeter}.` : 'Nenhuma leitura de fonte foi registrada ainda.'}
            </p>
            <p>Avise a coordenação antes de tirar qualquer conclusão desta tela.</p>
          </div>
        )}
        {!erro && !carregandoLista && itens.length > 0 && listados.length === 0 && (
          <div className="ml-vazio" role="status">
            <strong>Nada neste recorte.</strong>
            <p>Escolha "Todos" ou amplie a janela de tempo no rodapé.</p>
          </div>
        )}

        <ul className="ml-lista">
          {listados.map((item) => {
            const cor = CORES_DO_ALERTA.find((c) => c.estado === grupos.estado(item))
            return (
              <li key={item.alerta_id}>
                <button
                  className={item.alerta_id === selecionadoId ? 'ml-it on' : 'ml-it'}
                  onClick={() => {
                    registrarEvento('ficha_aberta', { origem_clique: 'lista' })
                    abrirNoMapa({ alerta: item.alerta_id })
                  }}
                >
                  <i style={{ background: cor?.cor === '#FFFFFF' ? '#D3D7D2' : cor?.cor }} title={cor?.rotulo} />
                  <span className="txt">
                    <b>{nomeDaClasse(item.classe)}</b>
                    <small>
                      {filtroLista === 'risco' && `${riscoPrevisia.rotulo.get(riscoPrevisia.porAlerta.get(item.alerta_id) ?? 0) ?? ''} · `}
                      {item.area_ha ? `${Number(item.area_ha).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ha` : 'área não informada'}
                      {motivoDeLista(item) ? ` · ${motivoDeLista(item)}` : ''}
                    </small>
                  </span>
                  <time>{item.data_alerta ? dataCurta(item.data_alerta).slice(0, 5) : ''}</time>
                </button>
              </li>
            )
          })}
        </ul>

        <footer className="ml-pe">
          {recorte && <p className="ml-recorte">{recorte}</p>}
          {avisoGeo && <p className="ml-recorte">{avisoGeo}</p>}
          {/* Falha na planilha não pode ser silenciosa: sem isto o clique não faz
              nada e o fiscal conclui que o botão está quebrado, ou pior, que não
              há dado. */}
          {erroPlanilha && (
            <p className="ml-erro">Não foi possível montar a planilha: {erroPlanilha}. Nenhum arquivo foi baixado.</p>
          )}
          <div className="ml-controles">
            {/* Select nativo para a janela: teclado, leitor de tela e celular de
                graça (decisão de 23/08). As opções dizem só o período. */}
            <select
              className="ml-janela"
              aria-label="Janela de tempo"
              value={passo}
              onChange={(e) => {
                registrarEvento('janela_alterada', { janela: JANELAS[Number(e.target.value)].curto })
                setPasso(Number(e.target.value))
              }}
            >
              {JANELAS.map((j, i) => (
                <option key={j.rotulo} value={i}>
                  {j.rotulo}
                </option>
              ))}
            </select>
            <div className="ml-ordem" role="group" aria-label="Ordem">
              <button className={ordem === 'data' ? 'on' : ''} onClick={() => setOrdem('data')}>
                recentes
              </button>
              <button className={ordem === 'area' ? 'on' : ''} onClick={() => setOrdem('area')}>
                área
              </button>
            </div>
            {/* A planilha NÃO exporta o que a lista tem na mão: ela pagina até o
                fim da janela escolhida. Polígonos para SIG (Tailândia, 04/09):
                shapefile para o ArcGIS, GeoJSON para o QGIS, KML para Google
                Earth e Avenza. Tudo num menu: gesto ocasional. */}
            <div className="ml-baixar" ref={caixaPoligonos}>
              <button
                className="ml-baixar-btn"
                disabled={noRecorte === 0 || baixando || baixandoGeo}
                aria-haspopup="menu"
                aria-expanded={menuBaixar}
                onClick={() => setMenuBaixar((v) => !v)}
              >
                <IconeBaixar />
                {baixando
                  ? `planilha ${progresso.toLocaleString('pt-BR')} de ${noRecorte.toLocaleString('pt-BR')}`
                  : baixandoGeo
                    ? 'montando...'
                    : 'Baixar'}
              </button>
              {menuBaixar && (
                <div className="ml-menu" role="menu">
                  <span className="ml-menu-cab">{noRecorte.toLocaleString('pt-BR')} alertas da janela</span>
                  <button
                    role="menuitem"
                    onClick={async () => {
                      setMenuBaixar(false)
                      setErroPlanilha(null)
                      setBaixando(true)
                      setProgresso(0)
                      try {
                        registrarEvento('export_csv', { janela: meses, ordem })
                        const todos = await todosOsPrioritarios(meses, ordem, (feitos) => setProgresso(feitos))
                        baixarPlanilha(todos, tenant?.nome ?? 'municipio')
                      } catch (e) {
                        setErroPlanilha(mensagemDeErro(e))
                      } finally {
                        setBaixando(false)
                      }
                    }}
                  >
                    planilha (CSV)
                  </button>
                  {(
                    [
                      ['shapefile', 'shapefile (ArcGIS)'],
                      ['geojson', 'GeoJSON (QGIS)'],
                      ['kml', 'KML (Google Earth, Avenza)'],
                    ] as const
                  ).map(([formato, rotulo]) => (
                    <button
                      key={formato}
                      role="menuitem"
                      onClick={() => {
                        setMenuBaixar(false)
                        void exportarGeo(formato)
                      }}
                    >
                      {rotulo}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <p className="ml-fontes">
            {carimboDeter && <span className="ml-carimbo">{carimboDeter}</span>}
            Alertas: DETER/INPE. Imóveis: CAR/SICAR. Embargos e autos: IBAMA
            {baseMunicipal && tenant ? ` e ${tenant.nome}` : ''}. Autorizações: SINAFLOR.
          </p>
        </footer>
      </aside>

      {/* A ficha é uma coluna colada à lista, como no Google Maps: o mapa
          continua inteiro à direita em vez de ficar coberto pelo painel.
          A key por alerta remonta a ficha na troca: sem ela o índice do alerta
          anterior sobrevive um quadro e as referências da checagem apontam para
          as provas de outro alerta. */}
      {selecionado && (
        <Detalhe
          key={selecionado.alerta_id}
          item={selecionado}
          aoFechar={fecharFichaDoMapa}
          aoFecharTudo={() => {
            fecharFichaDoMapa()
            setColunaRecolhida(true)
          }}
          tenant={tenant}
        />
      )}

      {!selecionado && ocorrenciaAberta && (
        <DetalheOcorrencia
          key={ocorrenciaAberta.ocorrencia_id}
          item={ocorrenciaAberta}
          aoFechar={fecharFichaDoMapa}
          tenant={tenant}
        />
      )}

      <main>
        {mapaVisitado && <Mapa
          meses={meses}
          aoContarRecorte={setRecorteMapa}
          selecionado={selecionado}
          aoClicarAlerta={aoClicarAlerta}
          ocorrenciaFoco={ocorrenciaId}
          aoAbrirOcorrencia={aoAbrirOcorrenciaDoMapa}
          enquadre={enquadre}
          foco={focoMapa}
        />}
      </main>
      </div>
      </div>
      {/* Sempre montado: o anel "Para rever, é aqui" vive nele depois que o
          tour fecha. Só convida e só roda no Início, onde estão os alvos. */}
      <Tour aberto={tela === 'inicio' ? tour : null} aoMudar={setTour} />
    </div>
  )
}

export default function App() {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      // Login automático de AMBIENTE DE TESTE: a variável só existe no escopo
      // Preview da Vercel, apontando para a conta de teste da branch. Em
      // produção ela não existe e este bloco é morto. Se a senha estiver
      // errada, cai na tela de login normal em vez de girar em loop.
      const automatico = import.meta.env.VITE_LOGIN_AUTOMATICO as string | undefined
      if (!data.session && automatico?.includes(':')) {
        const [email, ...senha] = automatico.split(':')
        const { data: entrada } = await supabase.auth.signInWithPassword({
          email,
          password: senha.join(':'),
        })
        setSessao(entrada.session)
        setCarregando(false)
        return
      }
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_evento, nova) => setSessao(nova))
    return () => data.subscription.unsubscribe()
  }, [])

  if (carregando) return <div className="carregando">carregando...</div>
  if (!sessao) return <Login />
  // Senha provisória (0128): a sessão existe, mas o banco não mostra nada a
  // ela. A pessoa cria a própria senha antes de ver qualquer tela.
  if (sessao.user.app_metadata?.senha_provisoria) return <CriarSenha sessao={sessao} />
  return <Painel sessao={sessao} />
}
