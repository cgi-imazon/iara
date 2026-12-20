// Testes do enquadre dos mapas de um lugar só (enquadre.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FeatureCollection } from 'geojson'
import { caixaDeGeojson, caixaDePontos, centroDe, folgaEmPixels, unirCaixas } from './enquadre.ts'

const ALERTA: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-47.5, -3.0],
              [-47.49, -3.0],
              [-47.49, -2.99],
              [-47.5, -3.0],
            ],
          ],
        ],
      },
    },
  ],
}

test('caixa do alerta sai do multipolígono', () => {
  assert.deepEqual(caixaDeGeojson(ALERTA), [
    [-47.5, -3.0],
    [-47.49, -2.99],
  ])
})

test('alerta fora de alerta_prioritario (RPC devolve nulo) não tem caixa', () => {
  assert.equal(caixaDeGeojson(null), null)
  assert.equal(caixaDeGeojson({ type: 'FeatureCollection', features: [] }), null)
  // Feição com geometria nula: o jsonb_build_array da RPC monta assim
  // quando a geometria falta.
  assert.equal(
    caixaDeGeojson({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: null as never }],
    }),
    null,
  )
})

test('enquadre padrão cabe o alerta E os pontos, mesmo os de fora', () => {
  const pontos = caixaDePontos([
    [-47.495, -2.995],
    [-47.48, -2.98],
  ])
  assert.deepEqual(unirCaixas(caixaDeGeojson(ALERTA), pontos), [
    [-47.5, -3.0],
    [-47.48, -2.98],
  ])
})

test('um ponto só vira caixa sem extensão, e coordenada inválida é ignorada', () => {
  const c = caixaDePontos([[-47.4, -3.1], [Number.NaN, 0]])
  assert.deepEqual(c, [
    [-47.4, -3.1],
    [-47.4, -3.1],
  ])
  assert.deepEqual(centroDe(c!), [-47.4, -3.1])
  assert.equal(unirCaixas(null, undefined), null)
})

test('folga é pequena e proporcional, e a ficha empurra só a esquerda', () => {
  assert.deepEqual(folgaEmPixels(700, 200), { top: 24, bottom: 24, left: 84, right: 84 })
  assert.deepEqual(folgaEmPixels(1000, 800, 450), { top: 96, bottom: 96, left: 450, right: 120 })
  // Mapa minúsculo: a margem não some.
  assert.deepEqual(folgaEmPixels(50, 50), { top: 12, bottom: 12, left: 12, right: 12 })
})
