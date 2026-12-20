// O relatório em modelo fixo lido das linhas gravadas: prosa da IA com a
// edição por cima, texto da pessoa, lista, figura e a trava da conferência.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MODELOS, modeloFixoDe, resolver } from './modelos/index.ts'
import { chaveSlot, entradaDosCampos, iaParaConferir, prosaDoCampo, slotsDeFigura, slotsDeProsa } from './fixo.ts'
import type { Campo } from './tipos.ts'

const campo = (chave: string, c: Partial<Campo> = {}): Campo => ({ chave, candidatos: [], escolhido: null, valor_manual: null, aprovado: false, ...c })
const redigido = (chave: string, valor: string, c: Partial<Campo> = {}) =>
  campo(chave, { candidatos: [{ valor, procedencia: 'redigiu', de: 'gerado a partir dos fatos', marcado: `${valor} [[1]]`, fatos: [] }], ...c })

test('prosa da IA: a edição da pessoa ganha, e continua sendo texto da IA a conferir', () => {
  assert.equal(prosaDoCampo(campo('historico', { valor_manual: 'escrito à mão' })), null, 'sem redação da IA não é prosa da IA')
  const p = prosaDoCampo(redigido('historico', 'No dia 4 de junho...', { valor_manual: 'No dia 4 de junho, corrigido.' }))
  assert.deepEqual([p?.texto, p?.marcado, p?.aprovado], ['No dia 4 de junho, corrigido.', null, false])
})


test('sem papel registrado para o município, não há modelo fixo; o exemplo nunca é escolhido sozinho', () => {
  assert.equal(modeloFixoDe({ cod_municipio_ibge: '0000000', nome: 'SEMMA Exemplo' }), null)
  assert.equal(modeloFixoDe(null), null)
})

test('exemplo: o que está gravado vira a entrada do resolver, e a IA sem conferir trava a exportação', () => {
  const m = MODELOS.exemplo
  const campos = [
    redigido('historico', 'No dia 4 de junho de 2026, os agentes dirigiram-se ao local.'),
    redigido('descritivo', 'Por volta das 09h21min, os agentes chegaram ao local.', { aprovado: true }),
    campo('conclusao', { valor_manual: 'Texto escrito pela coordenação.' }),
    campo(chaveSlot('processo'), { valor_manual: 'Processo 12/2026' }),
    campo(chaveSlot('numero'), { valor_manual: '' }),
  ]
  const r = resolver(m, entradaDosCampos(m, campos, {}, []))
  assert.equal(r.processo.texto, 'Processo 12/2026')
  assert.equal(r.processo.origem, 'manual')
  assert.deepEqual([r.numero.vazio, r.numero.texto], [false, ''], 'deixado em branco')
  assert.equal(r.historico.origem, 'ia')
  assert.equal(r.historico.conferido, false)
  assert.equal(r.descritivo.conferido, true)
  assert.equal(r.conclusao.origem, 'manual', 'escrito à mão não é IA')
  assert.deepEqual(iaParaConferir(m, r), ['historico'])
  assert.deepEqual(slotsDeProsa(m), ['historico', 'descritivo', 'conclusao'])
  assert.ok(slotsDeFigura(m).has('mapa'))
})
