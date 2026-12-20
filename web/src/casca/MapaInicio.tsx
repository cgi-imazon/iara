import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Map as MapaLibre, Marker, NavigationControl, Popup, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'
import { alertasNoRecorte, embargoAreasGeojson, limiteDoMunicipio, type Prioritario } from '../dados'
import { ESTILO } from '../Mapa'
import { CORES_DO_ALERTA, COR_EMBARGO, estadoDoAlerta, nomeDaClasse } from './camadas'
import { ddmm, diaUTC, hectares } from './painel'

// O mapa do Início (Versão 2 do entregas-sumauma/1-site/simulador-inicio-repensado.html): só leitura,
// 60 dias de dado, os cinco primeiros de "Para onde ir" numerados e a legenda
// das cores sempre à vista. Não é o Mapa da aba: sem chips de camada, sem
// registros de campo, sem CAR. Quem quer trabalhar no mapa clica em "abrir o
// mapa inteiro". Um componente à parte porque o Mapa da aba carrega a mesa de
// trabalho inteira (evidências, contexto, ficha) e, no Início, isso era peso
// e ruído.
//
// As cores são as de camadas.ts (CORES_DO_ALERTA, COR_EMBARGO), as mesmas da
// aba Mapa: nenhuma cor nova nasce aqui.

const VAZIO: FeatureCollection = { type: 'FeatureCollection', features: [] }
const COR = Object.fromEntries(CORES_DO_ALERTA.map((c) => [c.estado, c.cor])) as Record<string, string>

function escapar(t: string) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Os anéis externos do limite viram buracos num retângulo grande: o que fica
// fora do município escurece, como no simulador.
function mascara(limite: FeatureCollection): Feature | null {
  const aneis: Position[][] = []
  const andar = (g: Geometry | null) => {
    if (!g) return
    if (g.type === 'Polygon') aneis.push(g.coordinates[0])
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => aneis.push(p[0]))
    else if (g.type === 'GeometryCollection') g.geometries.forEach(andar)
  }
  limite.features.forEach((f) => andar(f.geometry))
  if (!aneis.length) return null
  const mundo: Position[] = [[-80, -40], [-20, -40], [-20, 20], [-80, 20], [-80, -40]]
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [mundo, ...aneis.map((a) => [...a].reverse())] } }
}

function caixaDe(colecao: FeatureCollection): LngLatBounds | null {
  const caixa = new LngLatBounds()
  const andar = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') caixa.extend(c as [number, number])
    else if (Array.isArray(c)) c.forEach(andar)
  }
  colecao.features.forEach((f) => f.geometry && 'coordinates' in f.geometry && andar(f.geometry.coordinates))
  return caixa.isEmpty() ? null : caixa
}

type Props = {
  /** Os alertas dos 60 dias de dado, com os campos de cruzamento (a cor). */
  alertas: Prioritario[]
  visitados: ReadonlySet<number>
  /** Os cinco primeiros de "Para onde ir", na ordem da lista. */
  numerados: Prioritario[]
  /** Item da lista sob o mouse: o número dele cresce no mapa. */
  realce: number | null
  /** Clique num item da lista: o mapa voa até ele (null volta ao município). */
  voo: { id: number | null; vez: number } | null
  aoSelecionar: (id: number) => void
  aoAbrirAlerta: (id: number) => void
  /** Centro do município, para quando não há limite nem alerta. */
  centro: [number, number] | null
}

export function MapaInicio({ alertas, visitados, numerados, realce, voo, aoSelecionar, aoAbrirAlerta, centro }: Props) {
  const caixaEl = useRef<HTMLDivElement>(null)
  const mapa = useRef<MapaLibre | null>(null)
  const marcas = useRef(new Map<number, Marker>())
  const enquadre = useRef<LngLatBounds | null>(null)
  const [pronto, setPronto] = useState(false)
  const porId = useRef(new Map<number, Prioritario>())
  porId.current = new Map(alertas.map((a) => [a.alerta_id, a]))
  const abrir = useRef(aoAbrirAlerta)
  const selecionar = useRef(aoSelecionar)
  useEffect(() => {
    abrir.current = aoAbrirAlerta
    selecionar.current = aoSelecionar
  }, [aoAbrirAlerta, aoSelecionar])

  // Criação: uma vez. Os dados entram pelos efeitos de baixo.
  useEffect(() => {
    if (!caixaEl.current || mapa.current) return
    const m = new MapaLibre({
      container: caixaEl.current,
      style: ESTILO,
      center: centro ?? [-51.5, -5.0],
      zoom: centro ? 8 : 5,
      attributionControl: { compact: true },
    })
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    mapa.current = m
    m.on('load', () => {
      m.addSource('mascara', { type: 'geojson', data: VAZIO })
      m.addSource('limite', { type: 'geojson', data: VAZIO })
      m.addSource('embargos', { type: 'geojson', data: VAZIO })
      m.addSource('poligonos', { type: 'geojson', data: VAZIO })
      m.addSource('pontos', { type: 'geojson', data: VAZIO })
      m.addLayer({ id: 'mascara', type: 'fill', source: 'mascara', paint: { 'fill-color': '#1E2B25', 'fill-opacity': 0.55 } })
      m.addLayer({ id: 'limite', type: 'line', source: 'limite', paint: { 'line-color': '#F7F8F6', 'line-width': 2, 'line-opacity': 0.9 } })
      m.addLayer({ id: 'embargos', type: 'fill', source: 'embargos', paint: { 'fill-color': COR_EMBARGO, 'fill-opacity': 0.22 } })
      m.addLayer({ id: 'embargos-linha', type: 'line', source: 'embargos', paint: { 'line-color': COR_EMBARGO, 'line-width': 1.4 } })
      m.addLayer({ id: 'poligonos', type: 'fill', source: 'poligonos', minzoom: 11, paint: { 'fill-color': ['get', 'cor'], 'fill-opacity': 0.45 } })
      m.addLayer({ id: 'poligonos-linha', type: 'line', source: 'poligonos', minzoom: 11, paint: { 'line-color': ['get', 'cor'], 'line-width': 2 } })
      m.addLayer({
        id: 'pontos',
        type: 'circle',
        source: 'pontos',
        maxzoom: 12.5,
        paint: {
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            7, ['+', 2.6, ['*', 0.42, ['sqrt', ['get', 'ha']]]],
            11, ['+', 4, ['*', 0.9, ['sqrt', ['get', 'ha']]]],
          ] as unknown as number,
          'circle-color': ['get', 'cor'] as unknown as string,
          'circle-opacity': 0.95,
          'circle-stroke-color': '#1E2B25',
          'circle-stroke-width': 1.2,
        },
      })
      const balao = new Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'b-mi-balao' })
      m.on('mouseenter', 'pontos', (e: MapLayerMouseEvent) => {
        const a = porId.current.get(Number(e.features?.[0]?.properties?.id))
        if (!a || a.lon == null || a.lat == null) return
        m.getCanvas().style.cursor = 'pointer'
        balao
          .setLngLat([a.lon, a.lat])
          .setHTML(
            `<b>${escapar(nomeDaClasse(a.classe))}</b><br>${hectares(a.area_ha ?? 0)}` +
              (a.data_alerta ? ` · detectado ${ddmm(diaUTC(a.data_alerta))}` : '') +
              (e.features?.[0]?.properties?.estado === 'campo' ? ' · com ida a campo' : ''),
          )
          .addTo(m)
      })
      m.on('mouseleave', 'pontos', () => {
        m.getCanvas().style.cursor = ''
        balao.remove()
      })
      const clicar = (e: MapLayerMouseEvent) => {
        const id = Number(e.features?.[0]?.properties?.id)
        if (Number.isFinite(id)) abrir.current(id)
      }
      m.on('click', 'pontos', clicar)
      m.on('click', 'poligonos', clicar)
      setPronto(true)
    })
    return () => {
      marcas.current.forEach((mk) => mk.remove())
      marcas.current.clear()
      m.remove()
      mapa.current = null
    }
    // centro só vale na criação; depois quem enquadra é o limite
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Limite e embargos: uma busca cada, quando o mapa fica pronto.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    let vivo = true
    limiteDoMunicipio()
      .then((limite) => {
        if (!vivo || !limite) return
        ;(m.getSource('limite') as GeoJSONSource | undefined)?.setData(limite)
        const masc = mascara(limite)
        if (masc) (m.getSource('mascara') as GeoJSONSource | undefined)?.setData(masc)
        const caixa = caixaDe(limite)
        if (caixa) {
          enquadre.current = caixa
          m.fitBounds(caixa, { padding: 24, duration: 0 })
        }
      })
      .catch(() => {})
    embargoAreasGeojson()
      .then((c) => {
        if (vivo) (m.getSource('embargos') as GeoJSONSource | undefined)?.setData(c)
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [pronto])

  // Pontos: saem da própria lista (lat/lon), com a cor do estado.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    const pontos: FeatureCollection = {
      type: 'FeatureCollection',
      features: alertas
        .filter((a) => a.lon != null && a.lat != null)
        .map((a) => {
          const estado = estadoDoAlerta(a, visitados as Set<number>)
          return {
            type: 'Feature',
            properties: { id: a.alerta_id, cor: COR[estado], estado, ha: a.area_ha ?? 1 },
            geometry: { type: 'Point', coordinates: [a.lon as number, a.lat as number] },
          }
        }),
    }
    ;(m.getSource('pontos') as GeoJSONSource | undefined)?.setData(pontos)
    // Sem limite carregado, enquadra pelos alertas.
    if (!enquadre.current) {
      const caixa = caixaDe(pontos)
      if (caixa) {
        enquadre.current = caixa
        m.fitBounds(caixa, { padding: 30, duration: 0, maxZoom: 10 })
      }
    }
    // Polígonos: os mesmos alertas, na geometria simplificada do mapa. A
    // função traz 2 meses de dado; ficam só os que estão na lista (60 dias).
    let vivo = true
    alertasNoRecorte(2)
      .then((c) => {
        if (!vivo) return
        const features = c.features.flatMap((f) => {
          const a = porId.current.get(Number(f.id ?? f.properties?.alerta_id))
          if (!a) return []
          const estado = estadoDoAlerta(a, visitados as Set<number>)
          return [{ ...f, properties: { ...f.properties, id: a.alerta_id, cor: COR[estado], estado } }]
        })
        ;(m.getSource('poligonos') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [pronto, alertas, visitados])

  // Números dos cinco primeiros: marcador HTML, que é o único jeito de ter
  // letra sem servidor de fontes (o estilo é raster, sem `glyphs`).
  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto) return
    marcas.current.forEach((mk) => mk.remove())
    marcas.current.clear()
    numerados.forEach((a, i) => {
      if (a.lon == null || a.lat == null) return
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'b-mi-num'
      el.textContent = String(i + 1)
      el.style.background = COR[estadoDoAlerta(a, visitados as Set<number>)]
      el.setAttribute('aria-label', `${i + 1}: ${nomeDaClasse(a.classe)}, ${hectares(a.area_ha ?? 0)}`)
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        selecionar.current(a.alerta_id)
      })
      marcas.current.set(a.alerta_id, new Marker({ element: el }).setLngLat([a.lon, a.lat]).addTo(m))
    })
  }, [pronto, numerados, visitados])

  useEffect(() => {
    marcas.current.forEach((mk, id) => mk.getElement().classList.toggle('sel', id === realce))
  }, [realce, numerados, pronto])

  useEffect(() => {
    const m = mapa.current
    if (!m || !pronto || !voo) return
    const a = voo.id != null ? porId.current.get(voo.id) : null
    if (a && a.lon != null && a.lat != null) m.flyTo({ center: [a.lon, a.lat], zoom: 11.3, duration: 900 })
    else if (enquadre.current) m.fitBounds(enquadre.current, { padding: 24, duration: 700 })
  }, [voo, pronto])

  return <div ref={caixaEl} className="b-mi-mapa" />
}
