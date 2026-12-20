// Ponto (0,0) é localização vazia do Android, não lugar.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ehPontoNulo, pontoDe } from './ponto.ts'

test('ponto de verdade passa', () => {
  assert.deepEqual(pontoDe({ type: 'Point', coordinates: [-47.0851, -2.8509] }), [-47.0851, -2.8509])
  assert.equal(ehPontoNulo({ type: 'Point', coordinates: [-47.0851, -2.8509] }), false)
})

test('0,0 vira sem coordenada', () => {
  assert.equal(pontoDe({ type: 'Point', coordinates: [0, 0] }), null)
  assert.equal(ehPontoNulo({ type: 'Point', coordinates: [0, 0] }), true)
})

test('só um eixo zerado é lugar (linha do equador ou meridiano)', () => {
  assert.deepEqual(pontoDe({ type: 'Point', coordinates: [-49.5, 0] }), [-49.5, 0])
})

test('sem geometria', () => {
  assert.equal(pontoDe(null), null)
  assert.equal(ehPontoNulo(undefined), false)
})
