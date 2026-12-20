import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trechos, semMarcas, rotuloDoFato, ocorrenciaDoFato } from './fontes.ts'

const M = 'A equipe chegou às 09h26. [[1,4]] O proprietário não estava. [[3]]\n\nFoi lavrada a Notificação nº 01067. [[ 7 , 7 ]]'

test('cada frase sai com os fatos dela, por parágrafo', () => {
  const t = trechos(M)
  assert.equal(t.length, 2)
  assert.deepEqual(t[0].map((x) => x.fatos), [[1, 4], [3]])
  assert.deepEqual(t[1][0].fatos, [7], 'número repetido conta uma vez')
  assert.equal(t[0][0].texto, 'A equipe chegou às 09h26.')
})

test('o texto limpo é o que vai para o arquivo', () => {
  assert.equal(semMarcas(M), 'A equipe chegou às 09h26. O proprietário não estava.\n\nFoi lavrada a Notificação nº 01067.')
  assert.equal(semMarcas('Sem marca nenhuma.'), 'Sem marca nenhuma.')
})

test('frase sem marca no fim continua no papel, sem fonte', () => {
  const t = trechos('Frase citada. [[2]] Frase solta no fim.')
  assert.deepEqual(t[0].map((x) => [x.texto.trim(), x.fatos]), [['Frase citada.', [2]], ['Frase solta no fim.', []]])
})

test('rótulo e ocorrência do fato', () => {
  assert.equal(rotuloDoFato({ chave: 'ocorrencia_2_de_22/04.nota_de_campo_das_09h52', valor: 'motosserra sem registro' }), 'nota 09h52: motosserra sem registro')
  assert.equal(ocorrenciaDoFato({ chave: 'ocorrencia_2_de_22/04.nota_de_campo_das_09h52' }), '22/04')
  assert.equal(ocorrenciaDoFato({ chave: 'area_estimada_na_ficha_ha' }), null)
})
