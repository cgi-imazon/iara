import { test } from 'node:test'
import assert from 'node:assert/strict'
import { juntarCandidatos } from './juntar.ts'
import type { Campo } from './tipos.ts'

const k = (valor: string) => ({ valor, procedencia: 'leu', de: 'papel' }) as Campo['candidatos'][number]

test('a IA acrescentou depois que a aba leu: vale a lista do servidor', () => {
  const aba = [k('12/10')]
  const servidor = [k('12/10'), k('13/10')]
  assert.deepEqual(juntarCandidatos(aba, servidor), servidor)
})

test('aba aberta antes de qualquer leitura (lista vazia) não apaga o que a IA leu', () => {
  assert.deepEqual(juntarCandidatos([], [k('A')]), [k('A')])
})

test('a aba mudou a lista: vale a da aba, como antes', () => {
  const aba = [k('B')]
  assert.deepEqual(juntarCandidatos(aba, [k('A'), k('C')]), aba)
})

test('servidor sem a linha ou com lista menor: vale a da aba', () => {
  const aba = [k('A'), k('B')]
  assert.deepEqual(juntarCandidatos(aba, undefined), aba)
  assert.deepEqual(juntarCandidatos(aba, [k('A')]), aba)
})
