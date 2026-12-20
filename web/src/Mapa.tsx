import { useEffect, useRef, useState } from 'react'
import {
  LngLatBounds,
  Map as MapaLibre,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import urlDoWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection } from 'geojson'
import {
  alertaGeojson,
  alertasDesenhados,
  alertasNoRecorte,
  embargoAreasGeojson,
  ocorrencias,
  carDoMunicipio,
  contextoDoAlerta,
  evidenciasNoMapa,
  pontosDaOcorrencia,
  limiteDoMunicipio,
  camadaPrevisia,
  urlAssinada,
  type CamadaPrevisia,
  type Prioritario,
  type Recorte,
} from './dados'
import { caixaDeGeojson, enquadrarCaixa, type Caixa } from './casca/enquadre'
import { anotarSituacao, SITUACAO_CAR } from './situacao'
import { CORES_DO_ALERTA, COR_EMBARGO, estadoDoAlerta, type EstadoAlerta } from './casca/camadas'

// O MapLibre 6 monta a URL do worker com `new URL('./maplibre-gl-worker.mjs',
// import.meta.url)`. Depois do bundle, import.meta.url é o do nosso index-*.js,
// então ele pede /assets/maplibre-gl-worker.mjs, que não existe: o rewrite de
// SPA devolve o index.html, o worker tenta parsear HTML como JavaScript e morre
// sem estourar erro na página. Sem worker, o MapLibre não converte GeoJSON em
// tile: o satélite (raster) aparece e NENHUMA camada vetorial desenha.
// `?worker&url` porque o worker do MapLibre importa um chunk compartilhado:
// com `?url` puro o Vite copia o arquivo cru, a importação não resolve e o
// worker morre do mesmo jeito. O `?worker` empacota as dependências junto.
setWorkerUrl(urlDoWorker)

const VAZIO: FeatureCollection = { type: 'FeatureCollection', features: [] }

// O balão é montado como HTML, então o que vem do banco precisa ser escapado:
// descrição de campo é texto livre digitado pelo fiscal.
function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}



// Sentinel-2 cloudless da EOX: imagem aberta do programa Copernicus, sem mensalidade.
export const ESTILO: StyleSpecification = {
  version: 8,
  sources: {
    satelite: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      maxzoom: 14,
      attribution: 'Sentinel-2 cloudless (EOX), dados Copernicus',
    },
  },
  layers: [{ id: 'satelite', type: 'raster', source: 'satelite' }],
}

// WEB-03b do relatório do Imazon: "exibir a data da imagem e o sensor que está
// sendo visualizado no mapa". Mesma frase do aplicativo (`app/src/mapa/satelite.ts`).
//
// ⚠ MOSAICO DE 2020, NÃO IMAGEM DE HOJE. `s2cloudless-2020` monta cada pedaço
// da tela com a passagem menos nublada daquele ano: não há data única para o
// que se vê. Quem olha um alerta de 2026 sobre este fundo precisa saber que a
// imagem embaixo é de seis anos antes; a atribuição do MapLibre diz o sensor,
// mas não dizia o ano.
export const PROCEDENCIA_DA_IMAGEM = 'imagem: Sentinel-2, mosaico de 2020'

// WEB-04a do relatório do Imazon: "diferenciar os símbolos por tipo de
// registro". Até aqui todo registro era o mesmo círculo verde, e um ponto de
// coordenada era indistinguível de uma foto sem clicar nele.
//
// ⚠ ESTA LISTA É A FONTE ÚNICA. A camada do mapa e a legenda leem daqui: cor
// pintada num lugar e legendada noutro diverge calada, e cor sem legenda é
// enfeite - é o que já está escrito no comentário da legenda do alerta.
//
// ⚠ NÃO HÁ `glyphs` NO ESTILO (o basemap é raster, `ESTILO` acima), então
// símbolo com letra ou ícone exigiria um servidor de fontes novo. O que dá para
// diferenciar sem dependência nova é cor e tamanho, e é o que se faz: as cinco
// cores são distinguíveis também em deuteranopia, que é a daltonia comum.
const CORES_DO_REGISTRO: { tipo: string; rotulo: string; cor: string }[] = [
  { tipo: 'foto', rotulo: 'foto', cor: '#e8a33d' },
  { tipo: 'audio', rotulo: 'áudio', cor: '#8c6bb1' },
  { tipo: 'documento', rotulo: 'documento', cor: '#2d7fb8' },
  { tipo: 'nota', rotulo: 'nota escrita', cor: '#3e6659' },
  { tipo: 'ponto', rotulo: 'ponto marcado', cor: '#d94f45' },
]

/** A expressão de cor por tipo, no formato do MapLibre. O último valor é o
 *  padrão: tipo que não estiver na lista sai cinza, visível e sem mentir sobre
 *  o que é. */
// Camadas que a pessoa liga e desliga, como os chips do aplicativo (pedido de
// 08/10: "deve ser claro como incluir ou excluir camadas"). O ponto colorido
// do chip é a cor da camada no mapa.
// O chip do PrevisIA só aparece no município que tem a camada carregada.
// Cor quase branca some no papel da legenda; a amostra ganha anel (casca.css).
function amostraClara(cor: string): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(cor)
  if (!m) return false
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.85
}

type IdCamada = 'alertas' | 'registros' | 'car' | 'embargos' | 'previsia'
const CAMADAS: { id: IdCamada; rotulo: string; cor: string }[] = [
  { id: 'alertas', rotulo: 'Alertas', cor: '#F26A3D' },
  { id: 'registros', rotulo: 'Registros de ocorrências', cor: '#e8a33d' },
  { id: 'car', rotulo: 'Imóveis (CAR)', cor: '#F2C744' },
  { id: 'embargos', rotulo: 'Embargos', cor: COR_EMBARGO },
  { id: 'previsia', rotulo: 'Risco previsto (PrevisIA)', cor: '#f84b4b' },
]

// Cor do alerta pelo estado guardado no feature-state (ver camadas.ts). Sem
// estado ainda (a consulta não voltou), sai branco, como era antes.
const COR_DO_ALERTA = [
  'match',
  ['coalesce', ['feature-state', 'estado'], 'sem'],
  ...CORES_DO_ALERTA.flatMap((c) => [c.estado, c.cor]),
  '#ffffff',
] as unknown as string

const COR_POR_TIPO: (string | string[])[] = [
  'match',
  ['get', 'tipo'],
  ...CORES_DO_REGISTRO.flatMap((c) => [c.tipo, c.cor]),
  '#9aa0a6',
]

// Centro da caixa de cada polígono de alerta, com o mesmo id: o feature-state
// da cor vale para as duas fontes.
function centros(colecao: FeatureCollection): FeatureCollection {
  const features = colecao.features.flatMap((f) => {
    const caixa = new LngLatBounds()
    const andar = (c: unknown): void => {
      if (Array.isArray(c) && typeof c[0] === 'number') caixa.extend(c as [number, number])
      else if (Array.isArray(c)) c.forEach(andar)
    }
    if (f.geometry && 'coordinates' in f.geometry) andar(f.geometry.coordinates)
    if (caixa.isEmpty()) return []
    const c = caixa.getCenter()
    return [{ type: 'Feature' as const, id: f.id, properties: f.properties, geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] } }]
  })
  return { type: 'FeatureCollection', features }
}

type Props = {
  selecionado: Prioritario | null
  aoClicarAlerta: (alertaId: number) => void
  // Ocorrência de campo aberta (pode não ter alerta): o mapa enquadra os
  // registros dela, que já estão na fonte `evidencias`.
  ocorrenciaFoco: string | null
  aoAbrirOcorrencia: (ocorrenciaId: string, titulo: string | null, autor: string | null) => void
  // Canto sudoeste e nordeste dos alertas do município. Substitui o centro fixo
  // de Paragominas: enquadrar pelo dado serve tanto para Ulianópolis quanto para
  // Altamira, que é oito vezes maior e não caberia num zoom escolhido à mão.
  enquadre: [[number, number], [number, number]] | null
  // Pedido de "Ver no Mapa" (mapa ampliado da ficha de ocorrência): enquadra
  // a caixa do lugar (alerta e pontos) no centro do que a ficha deixa livre.
  // `vez` muda a cada pedido, para o mesmo lugar poder ser pedido de novo.
  foco?: { caixa: Caixa; alertaId: number | null; vez: number } | null
  meses: number | null
  aoContarRecorte: (r: Recorte | null) => void
}

export function Mapa({
  selecionado,
  aoClicarAlerta,
  ocorrenciaFoco,
  aoAbrirOcorrencia,
  enquadre,
  foco = null,
  meses,
  aoContarRecorte,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  // A ficha flutua sobre a esquerda do mapa (redesenho B, 08/10): sem descontar
  // a parte dela que cobre o mapa, o enquadre "cabia" mas o alvo ficava atrás
  // do painel (G, 17/09). Medido contra o próprio contêiner, porque o mapa não
  // começa mais na borda da janela: tem a barra lateral e a lista antes.
  const folgaDaFicha = (minimo: number) => {
    const ficha = document.querySelector('.palco .detalhe')?.getBoundingClientRect()
    const caixa = container.current?.getBoundingClientRect()
    if (!ficha || !caixa) return minimo
    return Math.max(minimo, ficha.right - caixa.left + 50)
  }
  const mapa = useRef<MapaLibre | null>(null)
  // Os cliques chegam por referência: com as funções nas dependências do
  // efeito de criação, o Início (que passa funções novas a cada render)
  // destruía e recriava o mapa, e um efeito antigo chegava a mexer no mapa
  // novo ainda carregando ("Style is not done loading").
  const clicarAlerta = useRef(aoClicarAlerta)
  const abrirOcorrencia = useRef(aoAbrirOcorrencia)
  useEffect(() => {
    clicarAlerta.current = aoClicarAlerta
    abrirOcorrencia.current = aoAbrirOcorrencia
  }, [aoClicarAlerta, aoAbrirOcorrencia])
  // Camada completa do CAR: pesada, só busca no primeiro liga e guarda aqui.
  const [camadas, setCamadas] = useState<Record<IdCamada, boolean>>({
    alertas: true,
    registros: true,
    car: false,
    embargos: false,
    previsia: false,
  })
  const [previsia, setPrevisia] = useState<CamadaPrevisia | null>(null)
  const mostrarCar = camadas.car
  const [legendaAberta, setLegendaAberta] = useState(true)
  const [contagem, setContagem] = useState<Record<EstadoAlerta, number> | null>(null)
  const embargosCarregados = useRef(false)
  const carCache = useRef<FeatureCollection | null>(null)
  const evidenciasCache = useRef<FeatureCollection | null>(null)
  // Conta as chegadas da RPC: o enquadre da ocorrência aberta depende disso.
  const [evidenciasVersao, setEvidenciasVersao] = useState(0)
  const [temEvidencia, setTemEvidencia] = useState(false)
  // Estado, não ref: a lista fica pronta antes do mapa, então o primeiro clique
  // costuma chegar enquanto as camadas ainda carregam. Como ref, o efeito de
  // seleção saía sem fazer nada e nunca mais rodava, porque ref não
  // re-renderiza. O alerta ficava selecionado no React e ausente no mapa.
  const [pronto, setPronto] = useState(false)
  const jaEnquadrou = useRef(false)
  // Alerta para o qual o enquadre já foi feito: a seleção só enquadra uma vez
  // por alerta (a lista recarregada troca a identidade do objeto e puxava o
  // mapa de volta), e o "Ver no Mapa" reserva o enquadre para si.
  const enquadradoPara = useRef<number | null>(null)
  const focoFeito = useRef<number | null>(null)

  useEffect(() => {
    if (!container.current || mapa.current) return
    const m = new MapaLibre({
      container: container.current,
      style: ESTILO,
      // Abre no Pará e se ajusta ao município assim que os alertas chegam.
      center: [-51.5, -5.0],
      zoom: 5,
    })
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new ScaleControl({ unit: 'metric' }))
    mapa.current = m

    m.on('load', async () => {
      m.addSource('alertas', { type: 'geojson', data: VAZIO })
      // Centro de cada alerta, para o zoom do município: um polígono de 5 ha
      // vira um pixel a 30 km de escala e o mapa parecia vazio.
      m.addSource('alertas-centro', { type: 'geojson', data: VAZIO })
      m.addSource('selecionado', { type: 'geojson', data: VAZIO })
      // Limite municipal (IBGE) e malha completa do CAR (pedidos de 04/09).
      // Ficam ABAIXO das demais camadas na ordem de inserção: são contexto de
      // fundo, nunca podem cobrir alerta ou evidência.
      m.addSource('limite', { type: 'geojson', data: VAZIO })
      m.addSource('car', { type: 'geojson', data: VAZIO })
      // Contexto do alerta aberto: imóvel, embargo e desembargo que cruzam com
      // ele. Saíram do mapa geral em 15/08 porque a legenda confundia, mas ao
      // abrir um alerta são o que explica a checagem.
      m.addSource('contexto', { type: 'geojson', data: VAZIO })
      // Onde a equipe esteve. Não segue o recorte de tempo dos alertas: campo
      // não envelhece pelo alerta que o originou.
      m.addSource('evidencias', { type: 'geojson', data: VAZIO })
      m.addSource('embargos', { type: 'geojson', data: VAZIO })

      // Só o contorno das áreas dos alertas (decisão do user, 15/08). Saíram a
      // legenda, o preenchimento por `qtd_cruzamentos`, as áreas e os pontos de
      // embargo e o contorno do imóvel: a legenda confundia mais do que
      // ajudava, e cor sem legenda é enfeite.
      //
      // O preenchimento continua existindo com opacidade baixa e cor única
      // porque camada de linha é alvo de clique quase impossível, e é o clique
      // no polígono que abre a ficha. Não é classificação: é a área do alerta.
      // Contorno fino do CAR completo, atrás de interruptor (default desligado:
      // milhares de polígonos). Cor do imóvel do contexto, mais discreta.
      // Preenchimento quase invisível só para o clique achar o imóvel.
      m.addLayer({
        id: 'car-area',
        type: 'fill',
        source: 'car',
        layout: { visibility: 'none' },
        paint: { 'fill-color': '#000000', 'fill-opacity': 0.01 },
      })
      m.addLayer({
        id: 'car-linha',
        type: 'line',
        source: 'car',
        layout: { visibility: 'none' },
        paint: {
          // cor por situação do CAR (SEMMA de Tailândia, 16/09); desconhecido fica amarelo
          'line-color': [
            'match',
            ['get', 'situacao'],
            'validado', '#3E6659',
            'ativo', '#F2C744',
            'pendente', '#7FB3E0',
            'suspenso', '#A03B28',
            'cancelado', '#8C8C8C',
            '#f2c744',
          ],
          'line-width': 0.9,
          'line-opacity': 0.75,
        },
      })
      m.on('click', 'car-area', (evento: MapLayerMouseEvent) => {
        const p = evento.features?.[0]?.properties
        if (!p) return
        const rotulo = SITUACAO_CAR.find((x) => x.chave === p.situacao)?.rotulo ?? 'situação desconhecida'
        const corpo =
          `<div class="balao"><strong>${escapar(rotulo)}</strong>` +
          `<div>${escapar(String(p.cod_imovel ?? 'sem código'))}</div>` +
          (p.condicao ? `<div>${escapar(String(p.condicao))}</div>` : '') +
          `<div class="balao-nota">status SICAR ${escapar(String(p.status ?? '?'))}; cadastro autodeclarado</div>` +
          `</div>`
        new Popup({ closeButton: true }).setLngLat(evento.lngLat).setHTML(corpo).addTo(m)
      })
      // Áreas embargadas sem desembargo casado (IBAMA e secretaria), atrás de
      // interruptor. A RLS de embargo_area recorta pelo município da sessão.
      m.addLayer({
        id: 'embargos-area',
        type: 'fill',
        source: 'embargos',
        layout: { visibility: 'none' },
        paint: { 'fill-color': COR_EMBARGO, 'fill-opacity': 0.3 },
      })
      m.addLayer({
        id: 'embargos-linha',
        type: 'line',
        source: 'embargos',
        layout: { visibility: 'none' },
        paint: { 'line-color': COR_EMBARGO, 'line-width': 1.2 },
      })
      m.on('click', 'embargos-area', (evento: MapLayerMouseEvent) => {
        const p = evento.features?.[0]?.properties
        if (!p) return
        const corpo =
          `<div class="balao"><strong>Área embargada · ${escapar(String(p.orgao ?? 'IBAMA'))}</strong>` +
          (p.num_tad ? `<div>termo ${escapar(String(p.num_tad))}</div>` : '') +
          (p.data_embargo ? `<div>embargo em ${escapar(String(p.data_embargo))}</div>` : '') +
          (p.area_embargada_ha ? `<div>${escapar(String(p.area_embargada_ha))} ha</div>` : '') +
          (p.motivo ? `<div class="balao-nota">${escapar(String(p.motivo))}</div>` : '') +
          `</div>`
        new Popup({ closeButton: true }).setLngLat(evento.lngLat).setHTML(corpo).addTo(m)
      })
      // Limite do município: linha branca tracejada, sempre visível quando o
      // ETL tiver carregado a malha do IBGE.
      m.addLayer({
        id: 'limite-linha',
        type: 'line',
        source: 'limite',
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.6,
          'line-opacity': 0.85,
          'line-dasharray': [4, 2],
        },
      })
      m.addLayer({
        id: 'contexto-area',
        type: 'fill',
        source: 'contexto',
        filter: ['!=', ['get', 'camada'], 'imovel'],
        paint: {
          'fill-color': ['case', ['==', ['get', 'camada'], 'desembargo'], '#2b7fb8', '#c026d3'],
          'fill-opacity': 0.35,
        },
      })
      m.addLayer({
        id: 'contexto-linha',
        type: 'line',
        source: 'contexto',
        paint: {
          'line-color': ['case', ['==', ['get', 'camada'], 'imovel'], '#f2c744', '#ffffff'],
          'line-width': ['case', ['==', ['get', 'camada'], 'imovel'], 2, 1.2],
          'line-dasharray': ['case', ['==', ['get', 'camada'], 'imovel'], ['literal', [2, 1]], ['literal', [1, 0]]],
        },
      })
      m.addLayer({
        id: 'alertas-preenchimento',
        type: 'fill',
        source: 'alertas',
        paint: { 'fill-color': COR_DO_ALERTA, 'fill-opacity': 0.16 },
      })
      m.addLayer({
        id: 'alertas-contorno',
        type: 'line',
        source: 'alertas',
        paint: { 'line-color': COR_DO_ALERTA, 'line-width': 1.6 },
      })
      // Ponto do alerta abaixo do zoom 12, com raio pela raiz da área: some
      // quando o polígono já se lê sozinho.
      m.addLayer({
        id: 'alertas-ponto',
        type: 'circle',
        source: 'alertas-centro',
        maxzoom: 12,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['sqrt', ['coalesce', ['get', 'area_ha'], 1]], 0, 3, 3, 5, 10, 11] as unknown as number,
          // Anel, não ponto cheio: os registros de campo são pontos cheios com
          // borda branca, e a cor "com achado" ficava parecida com a de foto.
          'circle-color': COR_DO_ALERTA,
          'circle-opacity': 0.22,
          'circle-stroke-color': COR_DO_ALERTA,
          'circle-stroke-width': 2.5,
        },
      })
      // O alerta aberto sai da camada geral e ganha fonte própria, com a
      // geometria cheia. Realce por filtro sobre a camada simplificada deixava
      // um contorno fora de registro com a borda real.
      m.addLayer({
        id: 'selecionado-area',
        type: 'fill',
        source: 'selecionado',
        paint: { 'fill-color': '#f2c744', 'fill-opacity': 0.25 },
      })
      m.addLayer({
        id: 'selecionado-contorno',
        type: 'line',
        source: 'selecionado',
        paint: { 'line-color': '#f2c744', 'line-width': 3 },
      })

      m.addLayer({
        id: 'evidencias-ponto',
        type: 'circle',
        source: 'evidencias',
        paint: {
          // Ponto marcado é maior: é o único registro cuja razão de existir é a
          // coordenada, e no meio de um punhado de fotos ele sumia.
          'circle-radius': ['match', ['get', 'tipo'], 'ponto', 8, 6] as unknown as number,
          'circle-color': COR_POR_TIPO as unknown as string,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })

      // A evidência abre balão com o que ela é e um link para o arquivo. É o
      // "clicar e ter acesso": o ponto no território leva à prova, sem passar
      // pela ficha.
      m.on('click', 'evidencias-ponto', async (evento: MapLayerMouseEvent) => {
        // Foto e áudio gravados no mesmo instante caem no MESMO ponto e um
        // círculo cobre o outro; o balão mostrava só o de cima e o áudio
        // "sumia" (relato do G, 17/09). Lista todos os registros sob o clique.
        const vistos = new Set<string>()
        const todos = (evento.features ?? [])
          .map((f) => f.properties)
          .filter((q): q is NonNullable<typeof q> => !!q)
          .filter((q) => {
            const id = String(q.registro_id)
            if (vistos.has(id)) return false
            vistos.add(id)
            return true
          })
        const p = todos[0]
        if (!p) return
        const linhas = await Promise.all(
          todos.map(async (q) => {
            // hora do fato em Belém, como em toda a interface (04/09)
            const quando = new Date(String(q.capturado_em)).toLocaleString('pt-BR', { timeZone: 'America/Belem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            const url = q.caminho ? await urlAssinada(String(q.caminho)) : null
            return (
              `<div class="balao-registro"><strong>${escapar(String(q.tipo))}</strong>` +
              ` <span>${escapar(quando)}${q.autor ? ' · ' + escapar(String(q.autor)) : ''}</span>` +
              (q.precisao_m ? `<div>precisão ${Math.round(Number(q.precisao_m))} m</div>` : '') +
              (q.texto ? `<div>${escapar(String(q.texto))}</div>` : '') +
              (url ? `<div><a href="${url}" target="_blank" rel="noopener noreferrer">abrir o arquivo</a></div>` : '') +
              `</div>`
            )
          }),
        )
        const corpo =
          `<div class="balao">` +
          `<div>${escapar(String(p.titulo ?? 'ocorrência sem título'))}</div>` +
          (todos.length > 1 ? `<div>${todos.length} registros neste ponto</div>` : '') +
          linhas.join('') +
          // O ponto verde agora leva à ficha da ocorrência, com ou sem alerta:
          // era o buraco confirmado em campo em 01/09 (B12).
          (p.ocorrencia_id
            ? `<div><a href="#" data-ocorrencia="${escapar(String(p.ocorrencia_id))}">abrir a ocorrência</a></div>`
            : '') +
          `</div>`
        const balao = new Popup({ closeButton: true }).setLngLat(evento.lngLat).setHTML(corpo).addTo(m)
        balao
          .getElement()
          .querySelector('a[data-ocorrencia]')
          ?.addEventListener('click', (e) => {
            e.preventDefault()
            balao.remove()
            abrirOcorrencia.current(
              String(p.ocorrencia_id),
              p.titulo != null ? String(p.titulo) : null,
              p.autor != null ? String(p.autor) : null,
            )
          })
      })
      for (const camada of ['evidencias-ponto']) {
        m.on('mouseenter', camada, () => {
          m.getCanvas().style.cursor = 'pointer'
        })
        m.on('mouseleave', camada, () => {
          m.getCanvas().style.cursor = ''
        })
      }

      for (const camada of ['alertas-preenchimento', 'alertas-ponto']) {
        m.on('click', camada, (evento: MapLayerMouseEvent) => {
          const feicao = evento.features?.[0]
          if (feicao) clicarAlerta.current(Number(feicao.properties?.alerta_id))
        })
        m.on('mouseenter', camada, () => {
          m.getCanvas().style.cursor = 'pointer'
        })
        m.on('mouseleave', camada, () => {
          m.getCanvas().style.cursor = ''
        })
      }

      setPronto(true)
    })

    return () => {
      m.remove()
      mapa.current = null
      setPronto(false)
    }
  }, [])

  // A carga dos alertas é efeito próprio e não parte do `load`: o recorte muda
  // enquanto o mapa está aberto, e refazer o mapa a cada troca perderia o
  // enquadramento e o alerta selecionado.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    let atual = true
    alertasNoRecorte(meses)
      .then((colecao) => {
        if (!atual) return
        ;(m.getSource('alertas') as GeoJSONSource | undefined)?.setData(colecao)
        ;(m.getSource('alertas-centro') as GeoJSONSource | undefined)?.setData(centros(colecao))
        aoContarRecorte(colecao.recorte ?? null)
      })
      .catch(() => {
        if (!atual) return
        ;(m.getSource('alertas') as GeoJSONSource | undefined)?.setData(VAZIO)
        ;(m.getSource('alertas-centro') as GeoJSONSource | undefined)?.setData(VAZIO)
        aoContarRecorte(null)
      })
    evidenciasNoMapa()
      .then((colecao) => {
        if (!atual) return
        evidenciasCache.current = colecao
        setTemEvidencia((colecao.features ?? []).length > 0)
        ;(m.getSource('evidencias') as GeoJSONSource | undefined)?.setData(colecao)
        setEvidenciasVersao((v) => v + 1)
      })
      .catch(() => {})
    return () => {
      atual = false
    }
  }, [pronto, meses, aoContarRecorte])

  // Limite municipal: uma busca só, quando o mapa fica pronto. Sem malha
  // carregada a coleção volta nula e a camada fica vazia, sem erro.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    let atual = true
    limiteDoMunicipio()
      .then((limite) => {
        if (atual && limite) (m.getSource('limite') as GeoJSONSource | undefined)?.setData(limite)
      })
      .catch(() => {})
    return () => {
      atual = false
    }
  }, [pronto])

  // Estado de cada alerta desenhado, para a cor. Duas leituras que a web já
  // fazia (prioritarios_no_recorte e diligencias_do_tenant); o resultado vai
  // para o feature-state, que sobrevive à troca de dados da fonte.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    let atual = true
    Promise.all([alertasDesenhados(meses), ocorrencias({ soPendentes: false, incluirArquivadas: true })])
      .then(([alertas, ocs]) => {
        if (!atual) return
        const visitados = new Set(ocs.map((o) => o.alerta_id).filter((x): x is number => x != null))
        const conta: Record<EstadoAlerta, number> = { achado: 0, campo: 0, sem: 0 }
        for (const a of alertas) {
          const estado = estadoDoAlerta(a, visitados)
          conta[estado]++
          m.setFeatureState({ source: 'alertas', id: a.alerta_id }, { estado })
          m.setFeatureState({ source: 'alertas-centro', id: a.alerta_id }, { estado })
        }
        setContagem(conta)
      })
      .catch(() => atual && setContagem(null))
    return () => {
      atual = false
    }
  }, [pronto, meses])

  // Alertas e registros: só alternam visibilidade, já estão carregados.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    const vis = (ligado: boolean) => (ligado ? 'visible' : 'none')
    for (const c of ['alertas-preenchimento', 'alertas-contorno', 'alertas-ponto']) m.setLayoutProperty(c, 'visibility', vis(camadas.alertas))
    m.setLayoutProperty('evidencias-ponto', 'visibility', vis(camadas.registros))
    for (const c of ['embargos-area', 'embargos-linha']) m.setLayoutProperty(c, 'visibility', vis(camadas.embargos))
    if (!camadas.embargos || embargosCarregados.current) return
    embargosCarregados.current = true
    embargoAreasGeojson()
      .then((c) => (m.getSource('embargos') as GeoJSONSource | undefined)?.setData(c))
      .catch(() => {
        embargosCarregados.current = false
      })
  }, [pronto, camadas])

  // PrevisIA: uma busca só, quando o mapa fica pronto. As células vêm do banco
  // fundidas por classe (5 feições) e entram ABAIXO de todas as camadas, antes
  // de `car-area`, desligadas: é previsão sobre o território e nunca pode
  // cobrir alerta nem evidência. "Muito baixo" (3/4 das células) fica quase
  // transparente, senão o município inteiro vira névoa e o risco some.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    let atual = true
    camadaPrevisia()
      .then((c) => {
        if (!atual || !c || m.getSource('previsia')) return
        m.addSource('previsia', { type: 'geojson', data: c.geojson })
        const cor: unknown[] = ['match', ['get', 'classe']]
        for (const k of c.classes) cor.push(k.classe, k.cor)
        cor.push('#000000')
        m.addLayer(
          {
            id: 'previsia',
            type: 'fill',
            source: 'previsia',
            layout: { visibility: 'none' },
            paint: {
              'fill-color': cor as ExpressionSpecification,
              // Muito baixo sem tinta: o satélite aparece onde o risco é desprezível.
              'fill-opacity': ['match', ['get', 'classe'], 1, 0, 2, 0.35, 3, 0.55, 4, 0.7, 0.82],
              'fill-antialias': false,
            },
          },
          'car-area',
        )
        setPrevisia(c)
      })
      .catch(() => {})
    return () => {
      atual = false
    }
  }, [pronto])

  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || !previsia) return
    m.setLayoutProperty('previsia', 'visibility', camadas.previsia ? 'visible' : 'none')
  }, [pronto, previsia, camadas.previsia])

  // Malha do CAR: busca no primeiro liga e depois só alterna a visibilidade.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    for (const camada of ['car-linha', 'car-area']) m.setLayoutProperty(camada, 'visibility', mostrarCar ? 'visible' : 'none')
    if (!mostrarCar || carCache.current) return
    let atual = true
    carDoMunicipio()
      .then((r) => {
        if (!atual) return
        const car = anotarSituacao(r.car)
        carCache.current = car
        ;(m.getSource('car') as GeoJSONSource | undefined)?.setData(car)
      })
      .catch(() => {})
    return () => {
      atual = false
    }
  }, [pronto, mostrarCar])

  // Ocorrência aberta: enquadra os registros dela.
  // Duas causas de "abriu e não centralizou" (relato do G em 17/09, preview de dev):
  // 1. corrida: a fonte `evidencias` chega por RPC depois que a ficha já abriu,
  //    e o efeito só rodava na abertura. Agora depende da versão do cache e,
  //    se o cache ainda não tem a ocorrência (ou ela ficou fora do teto de 2000),
  //    busca os pontos dela direto no banco.
  // 2. a ficha vira coluna no mesmo instante e o contêiner do mapa muda de
  //    largura durante a animação; o enquadre calculado antes fica deslocado.
  //    Espera o próximo quadro, força `resize()` e só então enquadra.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || !ocorrenciaFoco) return
    let atual = true
    const enquadrar = (pontos: [number, number][]) => {
      if (!atual || pontos.length === 0) return
      const limites = new LngLatBounds()
      for (const p of pontos) limites.extend(p)
      jaEnquadrou.current = true
      requestAnimationFrame(() => {
        if (!atual) return
        m.resize()
        // A ficha flutua sobre a esquerda do mapa: sem descontar a largura dela,
        // o enquadre "cabia" mas os pontos ficavam atrás do painel (G, 17/09).
        // Folga e zoom máximo são os de casca/enquadre.ts (08/10).
        enquadrarCaixa(m, limites.toArray() as Caixa, { esquerda: folgaDaFicha(0), duracao: 900 })
      })
    }
    // Registros vêm do cache da RPC; a constatação (ponto marcado na nota) não
    // está nele, então o banco é consultado sempre e as duas listas se somam.
    const doCache = (evidenciasCache.current?.features ?? [])
      .filter((f) => (f.properties as { ocorrencia_id?: string } | null)?.ocorrencia_id === ocorrenciaFoco)
      .flatMap((f) => (f.geometry.type === 'Point' ? [f.geometry.coordinates as [number, number]] : []))
    if (doCache.length > 0) enquadrar(doCache)
    pontosDaOcorrencia(ocorrenciaFoco)
      .then((doBanco) => enquadrar([...doCache, ...doBanco]))
      .catch(() => {})
    return () => {
      atual = false
    }
  }, [pronto, ocorrenciaFoco, evidenciasVersao])

  // Enquadra o município uma vez, quando os alertas chegam. Depois disso quem
  // manda no enquadramento é a seleção, senão o mapa puxaria o fiscal de volta
  // toda vez que a lista fosse recarregada. Seleção, ocorrência e "Ver no
  // Mapa" marcam jaEnquadrou também: na primeira visita a lista pode chegar
  // DEPOIS deles, e o município passava por cima do lugar pedido.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || !enquadre || jaEnquadrou.current) return
    jaEnquadrou.current = true
    m.fitBounds(enquadre, { padding: 60, maxZoom: 11, duration: 0 })
  }, [pronto, enquadre])

  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    const doAlerta = m.getSource('selecionado') as GeoJSONSource | undefined
    const doContexto = m.getSource('contexto') as GeoJSONSource | undefined
    if (!selecionado) {
      enquadradoPara.current = null
      doAlerta?.setData(VAZIO)
      doContexto?.setData(VAZIO)
      return
    }
    jaEnquadrou.current = true
    contextoDoAlerta(selecionado.alerta_id)
      .then((c) => doContexto?.setData(c))
      .catch(() => doContexto?.setData(VAZIO))

    let atual = true
    alertaGeojson(selecionado.alerta_id)
      .then((colecao) => {
        if (!atual) return
        doAlerta?.setData(colecao)
        // Já enquadrado para este alerta (pelo "Ver no Mapa", ou por esta
        // mesma seleção antes de a lista recarregar): só desenha.
        if (enquadradoPara.current === selecionado.alerta_id) return
        enquadradoPara.current = selecionado.alerta_id
        const limites = caixaDeGeojson(colecao)
        // Folga pequena e proporcional (12% de cada lado) e zoom máximo 16,5
        // (casca/enquadre.ts, 08/10). Era 80 pixels e zoom 15, que deixava
        // alerta de 1 a 5 ha do tamanho de um polegar no meio da mata. O
        // pedido de campo de 23/08 (não colar no polígono, mostrar o entorno)
        // continua atendido pela folga e pelo teto do zoom.
        if (limites) enquadrarCaixa(m, limites, { esquerda: folgaDaFicha(0), duracao: 900 })
        else if (selecionado.lon != null && selecionado.lat != null) {
          m.flyTo({ center: [selecionado.lon, selecionado.lat], zoom: 12, duration: 900 })
        }
      })
      .catch(() => {
        if (!atual) return
        doAlerta?.setData(VAZIO)
        if (enquadradoPara.current === selecionado.alerta_id) return
        enquadradoPara.current = selecionado.alerta_id
        if (selecionado.lon != null && selecionado.lat != null) {
          m.flyTo({ center: [selecionado.lon, selecionado.lat], zoom: 12, duration: 900 })
        }
      })

    // Trocar de alerta durante a busca fazia a resposta antiga chegar depois e
    // enquadrar o mapa no polígono errado.
    return () => {
      atual = false
    }
  }, [selecionado, pronto])

  // "Ver no Mapa" do mapa ampliado da ficha de ocorrência: o lugar inteiro
  // (contorno do alerta e pontos dos registros) no centro do que a ficha do
  // alerta deixa livre. Com alerta, espera a ficha dele estar na tela, que é
  // de onde sai a folga da esquerda; na primeira visita o mapa ainda nem
  // existia quando o pedido nasceu, e é este efeito que o atende ao ficar
  // pronto. Cada pedido (vez) é atendido uma vez só.
  const alertaSelecionado = selecionado?.alerta_id ?? null
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || !foco || focoFeito.current === foco.vez) return
    if (foco.alertaId != null && alertaSelecionado !== foco.alertaId) return
    focoFeito.current = foco.vez
    jaEnquadrou.current = true
    // Reserva o enquadre: o contorno que a seleção ainda vai buscar só desenha.
    // Com a ficha aberta à esquerda, a legenda aberta à direita cobria o
    // contorno do alerta (sobra meio mapa entre as duas): ela recolhe, e
    // volta com um clique no cabeçalho dela.
    if (foco.alertaId != null) {
      enquadradoPara.current = foco.alertaId
      setLegendaAberta(false)
    }
    let atual = true
    requestAnimationFrame(() => {
      if (!atual) return
      // A aba estava escondida até agora: o contêiner acabou de ganhar tamanho.
      m.resize()
      enquadrarCaixa(m, foco.caixa, { esquerda: folgaDaFicha(0) })
    })
    return () => {
      atual = false
    }
  }, [pronto, foco, alertaSelecionado])

  return (
    <>
      {/* A tarja vermelha "Ambiente de teste" saiu em 08/10 (pedido do Flávio,
          no redesenho B). O aviso continua no selo do pé da barra lateral. */}
      <div className="mapa-area">
        <div ref={container} className="mapa" />
        <div className="m-camadas" role="group" aria-label="Camadas do mapa">
          {CAMADAS.filter((c) => c.id !== 'previsia' || previsia).map((c) => (
            <button
              key={c.id}
              type="button"
              className={camadas[c.id] ? 'm-camada on' : 'm-camada'}
              aria-pressed={camadas[c.id]}
              title={camadas[c.id] ? `Esconder ${c.rotulo.toLowerCase()}` : `Mostrar ${c.rotulo.toLowerCase()}`}
              onClick={() => setCamadas((x) => ({ ...x, [c.id]: !x[c.id] }))}
            >
              <i style={{ background: c.cor }} />
              {c.rotulo}
            </button>
          ))}
        </div>
        {/* Uma legenda só, sempre no mesmo canto, com uma seção por camada
            ligada. As quatro legendas soltas de antes apareciam e sumiam em
            lugares diferentes conforme o que estava aberto. */}
        <div className={legendaAberta ? 'm-legenda' : 'm-legenda fechada'} aria-label="Legenda do mapa">
          <button type="button" className="m-legenda-cab" onClick={() => setLegendaAberta((x) => !x)} aria-expanded={legendaAberta}>
            Legenda <span aria-hidden="true">{legendaAberta ? '▾' : '▸'}</span>
          </button>
          {legendaAberta && (
            <div className="m-legenda-corpo">
              {selecionado && (
                <section>
                  <h4>Alerta aberto</h4>
                  <div className="m-item"><i className="area" style={{ borderColor: '#f2c744', background: 'rgba(242,199,68,.35)' }} /><span><b>o alerta</b></span></div>
                  <div className="m-item"><i className="area tracejada" style={{ borderColor: '#f2c744' }} /><span><b>imóvel do CAR</b> em que ele cai</span></div>
                  <div className="m-item"><i className="area clara" style={{ borderColor: '#fff', background: 'rgba(192,38,211,.5)' }} /><span><b>área embargada</b> que cruza com ele</span></div>
                  <div className="m-item"><i className="area clara" style={{ borderColor: '#fff', background: 'rgba(43,127,184,.5)' }} /><span><b>área desembargada</b></span></div>
                </section>
              )}
              {camadas.alertas && (
                <section>
                  <h4>Alertas DETER</h4>
                  {CORES_DO_ALERTA.map((c) => (
                    <div className="m-item" key={c.estado}>
                      <i className={amostraClara(c.cor) ? 'area clara' : 'area'} style={{ borderColor: c.cor, background: `${c.cor}40` }} />
                      <span>
                        <b>{c.rotulo}</b>
                        {contagem ? ` · ${contagem[c.estado]}` : ''}
                        <small>{c.explica}</small>
                      </span>
                    </div>
                  ))}
                </section>
              )}
              {camadas.registros && temEvidencia && (
                <section>
                  <h4>Registros de ocorrências</h4>
                  <div className="m-grade">
                    {CORES_DO_REGISTRO.map((c) => (
                      <div className="m-item" key={c.tipo}>
                        <i className="ponto" style={{ background: c.cor }} />
                        <span>{c.rotulo}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {camadas.car && (
                <section>
                  <h4>Imóveis do CAR, por situação</h4>
                  <div className="m-grade">
                    {SITUACAO_CAR.map((x) => (
                      <div className="m-item" key={x.chave}>
                        <i className="area" style={{ borderColor: x.cor }} />
                        <span>{x.rotulo}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {camadas.embargos && (
                <section>
                  <h4>Embargos</h4>
                  <div className="m-item">
                    <i className="area" style={{ borderColor: COR_EMBARGO, background: `${COR_EMBARGO}AA` }} />
                    <span>
                      <b>área embargada</b>
                      <small>IBAMA ou secretaria, sem desembargo registrado</small>
                    </span>
                  </div>
                </section>
              )}
              {camadas.previsia && previsia && (
                <section>
                  <h4>Risco previsto de desmatamento</h4>
                  <div className="m-grade">
                    {previsia.classes.map((c) => (
                      <div className="m-item" key={c.rotulo}>
                        <i className={amostraClara(c.cor) ? 'area clara' : 'area'} style={{ borderColor: c.cor, background: c.classe === 1 ? 'transparent' : c.cor }} />
                        <span>{c.classe === 1 ? `${c.rotulo} (sem cor)` : c.rotulo}</span>
                      </div>
                    ))}
                  </div>
                  <small className="m-nota">
                    Previsão por quadrado de 1 km, não é detecção. A ficha do alerta diz em qual classe ele cai.
                    {previsia.classes_provisorias && ' Classes provisórias, a confirmar com o Imazon.'} PrevisIA{' '}
                    {previsia.ano}, Imazon.
                  </small>
                </section>
              )}
              <section>
                <div className="m-item">
                  <i className="linha" />
                  <span>limite do município (IBGE)</span>
                </div>
              </section>
            </div>
          )}
        </div>
        <p className="procedencia-imagem">{PROCEDENCIA_DA_IMAGEM}</p>
      </div>
    </>
  )
}
