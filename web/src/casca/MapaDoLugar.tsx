import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Map as MapaLibre,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import urlDoWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection } from 'geojson'
import { alertaGeojson } from '../dados'
import {
  caixaDeGeojson,
  caixaDePontos,
  centroDe,
  enquadrarCaixa,
  unirCaixas,
  type PedidoVerNoMapa,
} from './enquadre'
import './visor.css'

// O lugar da ocorrência num mapa (08/10/2026): o mini-mapa da ficha, parado,
// e o mesmo mapa expandido sobre a tela, navegável, com "Ver no Mapa" para a
// aba Mapa. Saiu da FichaOcorrencia quando ganhou o expandido; o desenho
// (satélite, contorno verde-limão, pontos brancos) é o mesmo de antes.

// Mesmo worker que o Mapa.tsx registra (ver o comentário de lá): sem ele o
// GeoJSON do ponto não vira tile e o mapa mostraria só o satélite.
// Registrar duas vezes a mesma URL é inofensivo.
setWorkerUrl(urlDoWorker)

// Cópia do estilo do Mapa.tsx, e não importação: o Mapa.tsx é a tela do mapa
// e não exporta estilo para ninguém. Sentinel-2 cloudless da EOX, mosaico de
// 2020, sem mensalidade.
const ESTILO: StyleSpecification = {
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
  layers: [
    {
      id: 'satelite',
      type: 'raster',
      source: 'satelite',
      // O tom do simulador: um pouco menos saturado, para o ponto branco e o
      // contorno verde-limão lerem por cima da mata.
      paint: { 'raster-saturation': -0.2, 'raster-brightness-max': 0.9 },
    },
  ],
}

const CONTORNO = '#C6DE3A' // verde-limão do colete (B3): salta sobre a mata
const VAZIO: FeatureCollection = { type: 'FeatureCollection', features: [] }
// Abaixo disto (em pixels) o contorno do alerta vira um risco que ninguém
// acha, e um anel em volta dele passa a marcar o lugar.
const MENOR_CONTORNO = 14

function MapaDoLugar({
  pontos,
  alerta,
  interativo,
}: {
  pontos: [number, number][]
  // undefined: ainda buscando; null: sem alerta, ou a busca falhou.
  alerta: FeatureCollection | null | undefined
  interativo: boolean
}) {
  const caixa = useRef<HTMLDivElement>(null)
  const mapa = useRef<MapaLibre | null>(null)
  const [pronto, setPronto] = useState(false)
  // A lista de pontos muda de identidade a cada render; o mapa só se refaz
  // quando os números mudam.
  const chave = JSON.stringify(pontos)
  // Ponto de partida da câmera, lido só na criação: abre já perto do lugar,
  // e o enquadre de verdade vem quando o contorno do alerta chega.
  const inicio = useRef(caixaDePontos(pontos) ?? caixaDeGeojson(alerta))

  useEffect(() => {
    if (!caixa.current) return
    const partida = inicio.current
    const m = new MapaLibre({
      container: caixa.current,
      style: ESTILO,
      // O mini-mapa é parado de propósito, como no simulador: é o retrato do
      // lugar, e o clique nele abre este mesmo mapa navegável.
      interactive: interativo,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: false },
      ...(partida ? { center: centroDe(partida), zoom: 15 } : { center: [-47.5, -3.0] as [number, number], zoom: 8 }),
    })
    if (interativo) {
      m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      m.addControl(new ScaleControl({ unit: 'metric' }))
      m.touchZoomRotate.disableRotation()
    }
    mapa.current = m
    m.on('load', () => {
      m.addSource('alerta', { type: 'geojson', data: VAZIO })
      m.addLayer({
        id: 'alerta-preenchido',
        type: 'fill',
        source: 'alerta',
        paint: { 'fill-color': CONTORNO, 'fill-opacity': 0.12 },
      })
      m.addLayer({
        id: 'alerta-contorno',
        type: 'line',
        source: 'alerta',
        paint: { 'line-color': CONTORNO, 'line-width': 2 },
      })
      // Anel no centro do alerta, só nos zooms em que o contorno é pequeno
      // demais para ser visto (o enquadre ajusta o limite, ver abaixo).
      m.addSource('alerta-marca', { type: 'geojson', data: VAZIO })
      m.addLayer({
        id: 'alerta-marca',
        type: 'circle',
        source: 'alerta-marca',
        maxzoom: 0,
        paint: {
          'circle-radius': 11,
          'circle-opacity': 0,
          'circle-stroke-color': CONTORNO,
          'circle-stroke-width': 2.5,
        },
      })
      m.addSource('pontos', { type: 'geojson', data: VAZIO })
      // O primeiro ponto é o da constatação (o lugar que o fiscal marcou) ou,
      // sem ela, o do primeiro registro: maior. Os demais registros, menores.
      m.addLayer({
        id: 'pontos',
        type: 'circle',
        source: 'pontos',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'principal'], 1], 7, 4.5],
          'circle-color': '#ffffff',
          'circle-stroke-color': CONTORNO,
          'circle-stroke-width': ['case', ['==', ['get', 'principal'], 1], 3.5, 2.5],
        },
      })
      setPronto(true)
    })
    return () => {
      setPronto(false)
      mapa.current = null
      m.remove()
    }
  }, [interativo])

  // Desenha e enquadra. Com alerta, espera o contorno chegar (ou falhar)
  // antes de enquadrar: enquadrar só pelos pontos e depois pular para o
  // alerta era o "às vezes o polígono mal aparece".
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || alerta === undefined) return
    const lista = JSON.parse(chave) as [number, number][]
    ;(m.getSource('pontos') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: lista.map((p, i) => ({
        type: 'Feature',
        properties: { principal: i === 0 ? 1 : 0 },
        geometry: { type: 'Point', coordinates: p },
      })),
    })
    const doAlerta = caixaDeGeojson(alerta)
    ;(m.getSource('alerta') as GeoJSONSource | undefined)?.setData(alerta ?? VAZIO)
    ;(m.getSource('alerta-marca') as GeoJSONSource | undefined)?.setData(
      doAlerta
        ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: centroDe(doAlerta) } }
        : VAZIO,
    )
    const tudo = unirCaixas(doAlerta, caixaDePontos(lista))
    if (!tudo) return
    enquadrarCaixa(m, tudo)
    // Tamanho do contorno na tela, medido e não calculado por fórmula: cada
    // nível de zoom dobra o tamanho, então daqui sai o zoom em que ele passa
    // de MENOR_CONTORNO pixels. Abaixo dele, o anel aparece.
    if (doAlerta) {
      const a = m.project(doAlerta[0])
      const b = m.project(doAlerta[1])
      const lado = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 0.5)
      const limite = m.getZoom() + Math.log2(MENOR_CONTORNO / lado)
      m.setLayerZoomRange('alerta-marca', 0, Math.min(24, Math.max(0, limite)))
    }
  }, [pronto, alerta, chave])

  return <div className="lugar-mapa" ref={caixa} />
}

// Mini-mapa da ficha: o retrato parado do lugar. Clicar abre o expandido.
// Um mapa por vez: o componente é desmontado a cada troca de ocorrência (a
// lista põe key no id), e o efeito destrói o mapa na saída. Contexto WebGL
// esquecido aberto é o que trava a aba depois de umas dezenas de cliques.
export function MiniMapa({
  pontos,
  alertaId,
  titulo,
  aoVerNoMapa,
  aberto: abertoFora,
  aoAbrirMapa,
}: {
  pontos: [number, number][]
  alertaId: number | null
  titulo: string
  aoVerNoMapa?: (pedido: PedidoVerNoMapa) => void
  // Aberto ou não pelo endereço (#/ocorrencias/<id>/mapa), para o Voltar do
  // navegador fechar o ampliado. Sem isto, o estado é só daqui.
  aberto?: boolean
  aoAbrirMapa?: (aberto: boolean) => void
}) {
  // O contorno do alerta de origem diz se o fiscal esteve dentro do polígono.
  // Falhou (ou o alerta saiu de alerta_prioritario), o mapa fica só com os
  // pontos. Buscado aqui, uma vez, e entregue aos dois mapas.
  const [alerta, setAlerta] = useState<FeatureCollection | null | undefined>(alertaId == null ? null : undefined)
  const [abertoAqui, setAbertoAqui] = useState(false)
  const aberto = abertoFora ?? abertoAqui
  const setAberto = aoAbrirMapa ?? setAbertoAqui
  const caixa = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (alertaId == null) {
      setAlerta(null)
      return
    }
    let vivo = true
    setAlerta(undefined)
    alertaGeojson(alertaId)
      .then((fc) => vivo && setAlerta(fc?.features?.length ? fc : null))
      .catch(() => vivo && setAlerta(null))
    return () => {
      vivo = false
    }
  }, [alertaId])

  if (pontos.length === 0 && alertaId == null) {
    return (
      <div className="oc-f-mini vazio">
        <span>Nenhum registro desta ocorrência tem coordenada.</span>
      </div>
    )
  }
  return (
    <>
      <div
        ref={caixa}
        className="oc-f-mini clicavel"
        role="button"
        tabIndex={0}
        aria-label="Imagem de satélite com o lugar da ocorrência. Abrir o mapa ampliado"
        title="Abrir o mapa ampliado"
        onClick={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setAberto(true)
          }
        }}
      >
        {/* Sem o expandido aberto: dois mapas vivos ao mesmo tempo dobram o
            contexto WebGL por nada. O mini volta a ser montado ao fechar. */}
        {!aberto && <MapaDoLugar pontos={pontos} alerta={alerta} interativo={false} />}
        <span className="oc-f-mini-expandir" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
          </svg>
        </span>
      </div>
      {aberto && (
        <MapaExpandido
          pontos={pontos}
          alerta={alerta}
          alertaId={alertaId}
          titulo={titulo}
          aoFechar={() => {
            setAberto(false)
            caixa.current?.focus()
          }}
          aoVerNoMapa={
            aoVerNoMapa &&
            (() => {
              const tudo = unirCaixas(caixaDeGeojson(alerta), caixaDePontos(pontos))
              if (!tudo) return
              const [lon, lat] = centroDe(tudo)
              // Com o endereço guardando o ampliado, ir ao mapa é um passo à
              // frente: fechar aqui seria um Voltar no meio do caminho, e o
              // Voltar de lá deve reabrir o ampliado.
              if (!aoAbrirMapa) setAberto(false)
              aoVerNoMapa({ alertaId, lon, lat, caixa: tudo })
            })
          }
        />
      )}
    </>
  )
}

const XIS = <path d="M6 6l12 12M18 6 6 18" />

// O mesmo lugar, grande e navegável: arrastar, roda do mouse e os botões de
// zoom. Fecha com Esc, com o X e com clique fora do mapa. Vai num portal no
// <body>, como o visor de fotos, e pelo mesmo motivo: a coluna da ficha rola
// e corta o que passa dela.
function MapaExpandido({
  pontos,
  alerta,
  alertaId,
  titulo,
  aoFechar,
  aoVerNoMapa,
}: {
  pontos: [number, number][]
  alerta: FeatureCollection | null | undefined
  alertaId: number | null
  titulo: string
  aoFechar: () => void
  aoVerNoMapa?: () => void
}) {
  const raiz = useRef<HTMLDivElement>(null)
  const fecharBtn = useRef<HTMLButtonElement>(null)
  const idTitulo = useId()
  const fecharRef = useRef(aoFechar)
  fecharRef.current = aoFechar

  useEffect(() => {
    fecharBtn.current?.focus()
  }, [])
  // Teclado na CAPTURA da janela: a ficha também fecha com Esc, e sem parar
  // aqui o Esc do mapa fechava a ficha inteira junto (como no visor de fotos).
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        fecharRef.current()
      } else if (e.key === 'Tab') {
        const caixa = raiz.current
        if (!caixa) return
        const focaveis = Array.from(
          caixa.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
        )
        if (focaveis.length === 0) return
        const primeiro = focaveis[0]
        const ultimo = focaveis[focaveis.length - 1]
        const ativo = document.activeElement
        if (!caixa.contains(ativo)) {
          e.preventDefault()
          primeiro.focus()
        } else if (e.shiftKey && ativo === primeiro) {
          e.preventDefault()
          ultimo.focus()
        } else if (!e.shiftKey && ativo === ultimo) {
          e.preventDefault()
          primeiro.focus()
        }
      }
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
  }, [])

  const n = pontos.length
  const legenda = [
    alertaId != null ? (alerta ? `contorno do alerta ${alertaId}` : `alerta ${alertaId} sem contorno disponível`) : null,
    n > 0 ? `${n} ${n === 1 ? 'ponto' : 'pontos'} de registro` : 'nenhum registro com coordenada',
  ]
    .filter(Boolean)
    .join(' · ')

  return createPortal(
    <div
      ref={raiz}
      className="visor-mapa"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      data-fora=""
      onClick={(e) => {
        if ((e.target as HTMLElement).dataset.fora !== undefined) aoFechar()
      }}
    >
      <div className="visor-mapa-topo" data-fora="">
        <div className="visor-mapa-nome" data-fora="">
          <span id={idTitulo} className="visor-titulo">
            {titulo}
          </span>
          <span className="visor-mapa-legenda">{legenda}</span>
        </div>
        <span className="visor-mapa-acoes">
          {aoVerNoMapa && (
            <button type="button" className="visor-mapa-ir" onClick={aoVerNoMapa}>
              Ver no Mapa
            </button>
          )}
          <button
            ref={fecharBtn}
            type="button"
            className="visor-mapa-fechar"
            onClick={aoFechar}
            aria-label="Fechar o mapa (Esc)"
            title="Fechar (Esc)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {XIS}
            </svg>
          </button>
        </span>
      </div>
      <div className="visor-mapa-palco">
        <MapaDoLugar pontos={pontos} alerta={alerta} interativo />
      </div>
    </div>,
    document.body,
  )
}
