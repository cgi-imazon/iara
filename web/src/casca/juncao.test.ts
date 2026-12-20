// Junção de ocorrências: pares de sugestão viram grupos, e o cabeçalho
// escolhido de saída fica com a principal quando ela tem o valor.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agruparSugestoes, escolhasIniciais } from './juncao.ts'

const par = (a: string, b: string, motivos: string[], distancia_m: number | null = null) => ({
  a,
  b,
  motivos,
  distancia_m,
})

test('pares encadeados viram um grupo só, com os motivos somados', () => {
  const g = agruparSugestoes(
    [par('A', 'B', ['perto'], 80), par('B', 'C', ['mesmo alerta'], 120), par('D', 'E', ['mesmo CAR'])],
    new Set(['A', 'B', 'C', 'D', 'E']),
  )
  assert.equal(g.length, 2)
  const abc = g.find((x) => x.ids.includes('A'))!
  assert.deepEqual([...abc.ids].sort(), ['A', 'B', 'C'])
  assert.deepEqual([...abc.motivos].sort(), ['mesmo alerta', 'perto'])
  assert.equal(abc.distanciaM, 120)
})

test('par com uma ponta fora da lista não entra', () => {
  assert.deepEqual(agruparSugestoes([par('A', 'B', ['perto'], 50)], new Set(['A'])), [])
})

test('cabeçalho de saída: da principal quando tem, senão da primeira que tem', () => {
  const valores: Record<string, Record<string, string | null>> = {
    tipo: { P: 'Desmatamento', O: 'Queimada' },
    car: { P: null, O: 'PA-1' },
    area: { P: null, O: null },
    nota: { P: 'nota P', O: null },
  }
  const e = escolhasIniciais(['O', 'P'], 'P', (campo, id) => valores[campo][id] ?? null)
  assert.deepEqual(e, { tipo: 'P', car: 'O', nota: 'P' })
})

test('notas diferentes vêm marcadas como "todas"; nota repetida, não', () => {
  const valores: Record<string, Record<string, string | null>> = {
    tipo: { O: 'x', P: 'x' },
    car: { O: null, P: null },
    area: { O: '3 ha', P: '4 ha' },
    nota: { O: 'nota O', P: 'nota P' },
  }
  const v = (campo: string, id: string) => valores[campo][id] ?? null
  assert.deepEqual(escolhasIniciais(['O', 'P'], 'P', v), { tipo: 'P', area: 'P', nota: 'todas' })
  valores.nota = { O: 'igual', P: 'igual' }
  assert.equal(escolhasIniciais(['O', 'P'], 'P', v).nota, 'P')
})
