import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nomeCurto } from './nomes.ts'

test('primeiro e último nome; longo vira inicial; ligação não conta', () => {
  assert.equal(nomeCurto('Ana Souza'), 'Ana Souza')
  assert.equal(nomeCurto('Maria das Graças Conceição da Silva'), 'Maria Silva')
  assert.equal(nomeCurto('Raimundo Nonato Albuquerque'), 'Raimundo A.')
  assert.equal(nomeCurto('Flávio'), 'Flávio')
  assert.equal(nomeCurto(null), '')
})
