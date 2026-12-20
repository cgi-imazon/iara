// Régua da situação do CAR (16/09), igual à do app.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { situacaoDoImovel } from './situacao.ts'

test('status decide antes da condição', () => {
  assert.equal(situacaoDoImovel('CA', 'Analisado sem pendências'), 'cancelado')
  assert.equal(situacaoDoImovel('SU', 'Aguardando análise'), 'suspenso')
  assert.equal(situacaoDoImovel('PE', 'Analisado sem pendências'), 'pendente')
})

test('ativo vira validado só com análise sem pendência ou em conformidade', () => {
  assert.equal(situacaoDoImovel('AT', 'Analisado sem pendências'), 'validado')
  assert.equal(situacaoDoImovel('AT', 'Analisado, em conformidade com a Lei nº 12.651/2012'), 'validado')
  assert.equal(situacaoDoImovel('AT', 'Aguardando análise'), 'ativo')
  assert.equal(situacaoDoImovel(null, null), 'desconhecido')
})
