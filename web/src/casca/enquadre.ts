// Contas do enquadre dos mapas que mostram UM lugar (08/10/2026): o mini-mapa
// da ficha da ocorrência, o mapa expandido dela e a ficha do alerta na aba
// Mapa. Função pura, fora do .tsx, para o teste em node conferir o código de
// produção (o MapLibre não sobe em node).
//
// O que motivou: o mini-mapa enquadrava com zoom máximo 13 e 36 pixels de
// margem numa caixa de 200 de altura. Um alerta de 1 a 5 ha (100 a 250 m de
// lado) virava um risco de 10 pixels, e os pontos dos registros, que ficam a
// poucos metros uns dos outros, um borrão no meio da mata.
import type { FeatureCollection, Geometry, Position } from 'geojson'
import type { Map as MapaLibre } from 'maplibre-gl'

// [[oeste, sul], [leste, norte]], a mesma ordem que o fitBounds aceita.
export type Caixa = [[number, number], [number, number]]

// Zoom de um ponto só, ou de uma área menor que isso. O Sentinel-2 acaba no
// 14 e daí para cima o satélite é ampliado (fica macio), mas a 16,5 a área de
// um campo de futebol ocupa a tela, que é o que se quer ver de um registro.
export const ZOOM_MAXIMO = 16.5

// Margem em volta do que se enquadra, como fração do lado do mapa: pequena,
// para o contorno do alerta ocupar o mapa e não um canto dele.
export const FOLGA = 0.12

// Pedido de "Ver no Mapa" do expandido: a aba Mapa enquadra a caixa (alerta
// e pontos juntos) e abre a ficha do alerta, quando houver um.
export type PedidoVerNoMapa = {
  alertaId: number | null
  lon: number
  lat: number
  caixa: Caixa | null
}

function estender(caixa: Caixa | null, p: Position): Caixa | null {
  const [lon, lat] = p
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return caixa
  if (!caixa) return [
    [lon, lat],
    [lon, lat],
  ]
  return [
    [Math.min(caixa[0][0], lon), Math.min(caixa[0][1], lat)],
    [Math.max(caixa[1][0], lon), Math.max(caixa[1][1], lat)],
  ]
}

export function caixaDePontos(pontos: readonly Position[]): Caixa | null {
  let caixa: Caixa | null = null
  for (const p of pontos) caixa = estender(caixa, p)
  return caixa
}

function posicoesDe(g: Geometry | null | undefined): Position[] {
  if (!g) return []
  switch (g.type) {
    case 'Point':
      return [g.coordinates]
    case 'MultiPoint':
    case 'LineString':
      return g.coordinates
    case 'MultiLineString':
    case 'Polygon':
      return g.coordinates.flat()
    case 'MultiPolygon':
      return g.coordinates.flat(2)
    case 'GeometryCollection':
      return g.geometries.flatMap(posicoesDe)
  }
}

// A RPC alerta_geojson devolve nulo (e não coleção vazia) quando o alerta não
// está em alerta_prioritario, e a feição pode vir com geometria nula.
export function caixaDeGeojson(fc: FeatureCollection | null | undefined): Caixa | null {
  const feicoes = fc?.features ?? []
  return caixaDePontos(feicoes.flatMap((f) => posicoesDe(f?.geometry)))
}

export function unirCaixas(...caixas: (Caixa | null | undefined)[]): Caixa | null {
  let saida: Caixa | null = null
  for (const c of caixas) {
    if (!c) continue
    saida = estender(estender(saida, c[0]), c[1])
  }
  return saida
}

export function centroDe(caixa: Caixa): [number, number] {
  return [(caixa[0][0] + caixa[1][0]) / 2, (caixa[0][1] + caixa[1][1]) / 2]
}

// Margem em pixels de cada lado, proporcional ao tamanho do mapa, com um
// mínimo para o ponto da borda não encostar no canto. `esquerda` deixa quem
// chama somar a largura da ficha que cobre o mapa.
export function folgaEmPixels(
  largura: number,
  altura: number,
  esquerda?: number,
): { top: number; bottom: number; left: number; right: number } {
  const lado = Math.max(12, Math.round(largura * FOLGA))
  const alto = Math.max(12, Math.round(altura * FOLGA))
  return { top: alto, bottom: alto, left: Math.max(lado, esquerda ?? 0), right: lado }
}

// Enquadra a caixa com a folga pequena daqui. Caixa sem extensão (um ponto
// só) também vai pelo fitBounds: a escala dá infinito e o zoom para no
// máximo, centrado no ponto e descontando a folga. O easeTo com `padding`
// faria o mesmo, mas deixa a folga gravada no mapa para os movimentos
// seguintes. `esquerda` é a parte do mapa coberta por uma ficha, se houver.
export function enquadrarCaixa(
  mapa: MapaLibre,
  caixa: Caixa,
  { esquerda, duracao = 0 }: { esquerda?: number; duracao?: number } = {},
) {
  const { clientWidth: largura, clientHeight: altura } = mapa.getContainer()
  const padding = folgaEmPixels(largura, altura, esquerda)
  // Janela estreita com a ficha aberta: margem maior que o mapa faz o
  // fitBounds desistir calado. Sobra ao menos uma faixa de 40 pixels.
  if (padding.left + padding.right > largura - 40) padding.left = Math.max(0, largura - 40 - padding.right)
  mapa.fitBounds(caixa, { padding, maxZoom: ZOOM_MAXIMO, duration: duracao })
}
