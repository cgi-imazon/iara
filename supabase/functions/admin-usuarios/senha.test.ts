// Roda com: node --test supabase/functions/admin-usuarios/senha.test.ts
// (Node 24 lê TypeScript sem compilar). O gerador roda no Deno da função;
// aqui só se confere a lista e a regra, que não dependem do runtime.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PALAVRAS_3,
  PALAVRAS_4,
  PROIBIDAS,
  contemProibida,
  gerarSenhaProvisoria,
  senhaDefinitivaValida,
} from './senha.ts'

test('as listas não têm palavra proibida, acento, repetição nem letra que confunde', () => {
  for (const [lista, tamanho] of [[PALAVRAS_4, 4], [PALAVRAS_3, 3]] as const) {
    assert.equal(new Set(lista).size, lista.length, 'palavra repetida')
    for (const p of lista) {
      assert.equal(p.length, tamanho, p)
      assert.match(p, /^[a-z]+$/, `${p}: só letras sem acento`)
      assert.ok(!/^[ilo]/.test(p), `${p}: começa por letra que confunde em maiúscula`)
      assert.ok(!contemProibida(p), `${p}: está na lista de proibidas`)
    }
  }
})

test('palavra proibida formada ENTRE as duas palavras também é pega', () => {
  // "Mata7rio" sem o algarismo vira "matario", que contém "matar".
  assert.ok(contemProibida('Mata7rio'))
})

test('a lista de proibidas pega o que precisa pegar', () => {
  for (const ruim of ['Puta4sol', 'Sol4pica', 'Cu7mata', 'Rio3lula', 'Pau5mel', 'Mar2vaca']) {
    assert.ok(contemProibida(ruim), ruim)
  }
  assert.ok(PROIBIDAS.length > 50)
})

test('toda senha sorteada tem 8 caracteres, palavra + algarismo + palavra, e nada proibido', () => {
  for (let i = 0; i < 5000; i++) {
    const s = gerarSenhaProvisoria()
    assert.equal(s.length, 8, s)
    assert.match(s, /^[A-Z][a-z]{2,3}[2-9][a-z]{3,4}$/, s)
    assert.ok(!contemProibida(s), s)
    assert.equal(senhaDefinitivaValida(s), null, `${s} passaria na regra de 8 com maiúscula, minúscula e número`)
  }
})

test('sorteio fixo dá senha previsível (para o teste não depender do acaso)', () => {
  const seq = [0, 20, 19, 5]
  let i = 0
  const s = gerarSenhaProvisoria(() => seq[i++])
  assert.equal(s, 'Flor7rio')
})

test('regra da senha definitiva', () => {
  assert.match(senhaDefinitivaValida('abc12') ?? '', /8 caracteres/)
  assert.match(senhaDefinitivaValida('abcdefgh') ?? '', /maiúscula/)
  assert.match(senhaDefinitivaValida('mata1234') ?? '', /maiúscula/)
  assert.match(senhaDefinitivaValida('MATA1234') ?? '', /minúscula/)
  assert.equal(senhaDefinitivaValida('Mata1234'), null)
})
