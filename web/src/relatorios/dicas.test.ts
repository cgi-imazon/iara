// Dicas: as regras (que movem a nota) e o filtro da revisão com IA.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplicarSugestao, sugestoesValidas } from './dicas.ts'

test('revisão com IA: só passa sugestão com trecho que existe e fato que existe', () => {
  const textos = { descritivo: 'Por volta das 09h21min, os agentes chegaram ao local.\nFoi constatada supressão recente.' }
  const r = sugestoesValidas({ sugestoes: [
    { secao: 'descritivo', titulo: 'Citar a área', texto: 'A área dá a dimensão.', trecho: 'os agentes chegaram ao local. Foi constatada', novo: '', fatos: [2], peso: 3 },
    { secao: 'descritivo', titulo: 'Inventada', texto: 'x', trecho: 'trecho que não existe no texto', fatos: [1] },
    { secao: 'descritivo', titulo: 'Sem fato', texto: 'x', trecho: 'os agentes chegaram ao local', fatos: [9] },
    { secao: 'outra', titulo: 'Seção errada', texto: 'x', trecho: 'os agentes chegaram ao local', fatos: [1] },
  ] }, textos, 3)
  assert.equal(r.length, 1)
  assert.equal(r[0].peso, 3)
  assert.match(r[0].id, /^ia:/)
  assert.deepEqual(sugestoesValidas('lixo', textos, 3), [])
  assert.equal(aplicarSugestao(textos.descritivo, { trecho: 'os agentes chegaram ao local. Foi constatada', novo: 'a equipe chegou. Foi constatada' }),
    'Por volta das 09h21min, a equipe chegou. Foi constatada supressão recente.')
  assert.equal(aplicarSugestao(textos.descritivo, { trecho: 'x', novo: '' }), null)
})
