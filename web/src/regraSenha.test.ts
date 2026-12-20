import assert from 'node:assert/strict'
import { test } from 'node:test'
import { erroDoAuth, problemaDaSenha } from './regraSenha.ts'

test('a senha cobra 8 caracteres, maiúscula, minúscula e número, e as duas iguais', () => {
  assert.match(problemaDaSenha('abc123', 'abc123') ?? '', /8 caracteres/)
  assert.match(problemaDaSenha('abcdefgh', 'abcdefgh') ?? '', /maiúscula/)
  assert.match(problemaDaSenha('12345678', '12345678') ?? '', /maiúscula/)
  assert.match(problemaDaSenha('mata2026', 'mata2026') ?? '', /maiúscula/)
  assert.match(problemaDaSenha('MATA2026', 'MATA2026') ?? '', /minúscula/)
  assert.match(problemaDaSenha('Mata2026', 'Mata2027') ?? '', /não são iguais/)
  assert.equal(problemaDaSenha('Mata2026', 'Mata2026'), null)
})

test('as recusas do Auth viram frase em português', () => {
  assert.match(erroDoAuth('New password should be different from the old password.'), /diferente/)
  assert.match(erroDoAuth('Password is known to be weak and easy to guess, please choose a different one.'), /vazadas/)
  assert.match(erroDoAuth('Password should be at least 8 characters.'), /fraca/)
  assert.match(erroDoAuth('qualquer outra'), /Tente de novo/)
})
