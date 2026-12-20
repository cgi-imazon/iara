import { zip as zipShapefile } from '@mapbox/shp-write'
import type { FeatureCollection } from 'geojson'
import type { Prioritario } from './dados'

// Download dos polígonos dos alertas para o PC (pedido de Tailândia, 04/09:
// "descarregar as poligonias dos alertas para confecção de mapas").
// GeoJSON abre no QGIS e no ArcGIS; KML no Google Earth e no Avenza. Gerados à
// mão como a planilha: sem lib, mesmo mecanismo de Blob + âncora.

function baixar(conteudo: string, tipo: string, nome: string) {
  const blob = new Blob([conteudo], { type: tipo })
  const url = URL.createObjectURL(blob)
  const ancora = document.createElement('a')
  ancora.href = url
  ancora.download = nome
  ancora.click()
  URL.revokeObjectURL(url)
}

function nomeDoArquivo(nomeTenant: string, extensao: string) {
  const dia = new Date().toISOString().slice(0, 10)
  return `alertas-${nomeTenant.toLowerCase().replace(/\s+/g, '-')}-${dia}.${extensao}`
}

// Os polígonos vêm do mapa (alertas_no_recorte); as colunas de cruzamento vêm
// da lista (prioritarios_no_recorte). O join por alerta_id junta as duas
// metades para o arquivo sair com a mesma informação da planilha.
function enriquecer(fc: FeatureCollection, itens: Prioritario[]): FeatureCollection {
  const porId = new Map(itens.map((i) => [i.alerta_id, i]))
  return {
    type: 'FeatureCollection',
    features: fc.features.map((f) => {
      const id = (f.properties as { alerta_id?: number } | null)?.alerta_id
      const item = id != null ? porId.get(id) : undefined
      return {
        ...f,
        properties: {
          ...f.properties,
          ...(item && {
            motivos: item.motivos.join(' | '),
            dentro_de_embargo: item.tem_embargo,
            autos_anteriores: item.qtd_autos,
            autorizacao_vigente: item.tem_autorizacao_vigente,
            cod_imovel: item.cod_imovel,
            condicao_imovel: item.condicao_imovel,
          }),
        },
      }
    }),
  }
}

export function baixarGeojson(fc: FeatureCollection, itens: Prioritario[], nomeTenant: string) {
  baixar(
    JSON.stringify(enriquecer(fc, itens)),
    'application/geo+json',
    nomeDoArquivo(nomeTenant, 'geojson'),
  )
}

// Shapefile é o formato que Tailândia pediu (04/09): é o que o ArcGIS deles
// abre direto. O DBF limita nome de coluna a 10 caracteres, então as
// propriedades saem com nomes curtos próprios, documentados aqui e não
// truncados em silêncio pela lib.
export async function baixarShapefile(
  fc: FeatureCollection,
  itens: Prioritario[],
  nomeTenant: string,
) {
  const porId = new Map(itens.map((i) => [i.alerta_id, i]))
  const plano: FeatureCollection = {
    type: 'FeatureCollection',
    features: fc.features.map((f) => {
      const props = (f.properties ?? {}) as {
        alerta_id?: number
        classe?: string
        data_alerta?: string
        area_ha?: number
      }
      const item = props.alerta_id != null ? porId.get(props.alerta_id) : undefined
      return {
        ...f,
        properties: {
          alerta_id: props.alerta_id ?? null,
          classe: props.classe ?? null,
          data: props.data_alerta ?? null,
          area_ha: props.area_ha ?? null,
          motivos: item?.motivos.join(' | ') ?? null,
          embargo: item ? (item.tem_embargo ? 'sim' : 'nao') : null,
          autos: item?.qtd_autos ?? null,
          autoriz: item ? (item.tem_autorizacao_vigente ? 'sim' : 'nao') : null,
          cod_imovel: item?.cod_imovel ?? null,
          condicao: item?.condicao_imovel ?? null,
        },
      }
    }),
  }
  const conteudo = (await zipShapefile(plano, {
    outputType: 'blob',
    compression: 'DEFLATE',
    types: { polygon: 'alertas' },
  })) as Blob
  const url = URL.createObjectURL(conteudo)
  const ancora = document.createElement('a')
  ancora.href = url
  ancora.download = nomeDoArquivo(nomeTenant, 'shp.zip')
  ancora.click()
  URL.revokeObjectURL(url)
}

function escapar(texto: string) {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function aneisKml(aneis: number[][][]): string {
  // Primeiro anel é o contorno; os demais são buracos.
  return aneis
    .map((anel, i) => {
      const coordenadas = anel.map(([lon, lat]) => `${lon},${lat},0`).join(' ')
      const tag = i === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs'
      return `<${tag}><LinearRing><coordinates>${coordenadas}</coordinates></LinearRing></${tag}>`
    })
    .join('')
}

export function baixarKml(fc: FeatureCollection, itens: Prioritario[], nomeTenant: string) {
  const porId = new Map(itens.map((i) => [i.alerta_id, i]))
  const marcadores = fc.features
    .map((f) => {
      const g = f.geometry
      const poligonos =
        g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
      if (poligonos.length === 0) return null
      const props = (f.properties ?? {}) as { alerta_id?: number; classe?: string; data_alerta?: string }
      const item = props.alerta_id != null ? porId.get(props.alerta_id) : undefined
      const corpo = poligonos.map((p) => `<Polygon>${aneisKml(p)}</Polygon>`).join('')
      const geometria = poligonos.length > 1 ? `<MultiGeometry>${corpo}</MultiGeometry>` : corpo
      const descricao = [
        props.classe && `classe: ${props.classe}`,
        props.data_alerta && `detectado em: ${props.data_alerta}`,
        item?.motivos.length ? `motivos: ${item.motivos.join(' | ')}` : null,
      ]
        .filter(Boolean)
        .join('\n')
      return (
        `<Placemark><name>${escapar(`Alerta ${props.alerta_id ?? ''}`)}</name>` +
        `<description>${escapar(descricao)}</description>${geometria}</Placemark>`
      )
    })
    .filter(Boolean)
    .join('\n')

  const kml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>` +
    `<name>${escapar(`Alertas ${nomeTenant}`)}</name>\n${marcadores}\n</Document></kml>`
  baixar(kml, 'application/vnd.google-earth.kml+xml', nomeDoArquivo(nomeTenant, 'kml'))
}
