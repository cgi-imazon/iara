// O PostgrestError chega como objeto simples, e a tela precisa da mensagem dele.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mensagemDeErro } from './erro.ts'

test('Error passa a mensagem', () => {
  assert.equal(mensagemDeErro(new Error('falhou')), 'falhou')
})

test('objeto do supabase-js passa a mensagem, não [object Object]', () => {
  const doBanco = { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }
  assert.equal(mensagemDeErro(doBanco), 'canceling statement due to statement timeout')
})

test('o resto vira texto', () => {
  assert.equal(mensagemDeErro('sem rede'), 'sem rede')
  assert.equal(mensagemDeErro({ code: 'x' }), '[object Object]')
})
