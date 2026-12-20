import assert from 'node:assert/strict'
import { test } from 'node:test'
import { umaVez } from './emVoo.ts'

function adiado<T>() {
  let resolver!: (v: T) => void
  let rejeitar!: (e: unknown) => void
  const promessa = new Promise<T>((ok, erro) => {
    resolver = ok
    rejeitar = erro
  })
  return { promessa, resolver, rejeitar }
}

test('pedidos simultâneos da mesma chave vão ao banco uma vez só', async () => {
  const d = adiado<number[]>()
  let idas = 0
  const buscar = () => (idas++, d.promessa)
  const a = umaVez('k1', buscar)
  const b = umaVez('k1', buscar)
  d.resolver([1, 2])
  assert.deepEqual(await a, [1, 2])
  assert.equal(await a, await b)
  assert.equal(idas, 1)
})

test('chaves diferentes não se misturam', async () => {
  let idas = 0
  const a = umaVez('k2a', async () => (idas++, 'a'))
  const b = umaVez('k2b', async () => (idas++, 'b'))
  assert.deepEqual(await Promise.all([a, b]), ['a', 'b'])
  assert.equal(idas, 2)
})

test('depois de resolvido, o próximo pedido busca de novo', async () => {
  let idas = 0
  const buscar = async () => ++idas
  assert.equal(await umaVez('k3', buscar), 1)
  assert.equal(await umaVez('k3', buscar), 2)
})

test('erro chega a todos os que esperavam e não fica guardado', async () => {
  const d = adiado<string>()
  let idas = 0
  const a = umaVez('k4', () => (idas++, d.promessa))
  const b = umaVez('k4', () => (idas++, d.promessa))
  d.rejeitar(new Error('caiu'))
  await assert.rejects(a, /caiu/)
  await assert.rejects(b, /caiu/)
  assert.equal(idas, 1)
  assert.equal(await umaVez('k4', async () => 'voltou'), 'voltou')
})
