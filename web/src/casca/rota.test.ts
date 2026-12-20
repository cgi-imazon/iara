// Testes do endereço da web (rota.ts): ida e volta, lixo e o link antigo.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caminhoDaRota, ehAncestral, escreverRota, lerRota, rotaSemFicha, rotaVazia, type Rota } from './rota.ts'

const OC = '3f2b7c1e-8a4d-4f6e-9b21-0c5d7e8f9a10'
const REG = 'a1b2c3d4-0000-4000-8000-123456789abc'
const REL = '9e8d7c6b-1111-4222-8333-444455556666'

const ida = (h: string) => lerRota(h).rota

test('ida e volta: cada formato de endereço sai igual ao que entrou', () => {
  for (const h of [
    '#/',
    '#/mapa',
    '#/mapa/alerta/321',
    `#/mapa/ocorrencia/${OC}`,
    '#/mapa?lista=achado&meses=2&ordem=area',
    '#/mapa/alerta/321?lista=risco&meses=tudo',
    '#/mapa?lista=prioritarios',
    '#/ocorrencias',
    `#/ocorrencias/${OC}`,
    `#/ocorrencias/${OC}/foto/${REG}`,
    `#/ocorrencias/${OC}/mapa`,
    `#/ocorrencias/${OC}?situacao=arquivadas&periodo=30&fiscal=${REL}&tipo=DESMATAMENTO_CR`,
    '#/ocorrencias?periodo=2026-09-01..2026-09-30',
    '#/ocorrencias?periodo=..2026-09-30',
    '#/relatorios',
    `#/relatorios/${REL}`,
    `#/relatorios/novo?modelo=${REL}`,
    '#/ajustes',
    '#/telemetria',
  ]) {
    assert.equal(escreverRota(ida(h)), h, h)
  }
})

test('estado para endereço e de volta dá o mesmo estado', () => {
  const r: Rota = {
    ...rotaVazia('ocorrencias'),
    ocorrencia: OC,
    camada: { tipo: 'foto', id: REG },
    filtros: { situacao: 'ativas', periodo: '7' },
  }
  assert.deepEqual(ida(escreverRota(r)), r)
  const m: Rota = { ...rotaVazia('mapa'), alerta: 42, filtros: { ordem: 'area' } }
  assert.deepEqual(ida(escreverRota(m)), m)
})

test('lerRota entende o hash sem o # e com barra no fim', () => {
  assert.equal(ida('/mapa/alerta/7/').alerta, 7)
  assert.equal(ida('').tela, 'inicio')
  assert.equal(ida('#').tela, 'inicio')
})

test('lixo vira a tela mais próxima, sem ficha e sem lançar', () => {
  assert.deepEqual(ida('#/naoexiste/123'), rotaVazia('inicio'))
  assert.deepEqual(ida('#/mapa/alerta/abc'), rotaVazia('mapa'))
  assert.deepEqual(ida('#/mapa/alerta/-1'), rotaVazia('mapa'))
  assert.deepEqual(ida('#/mapa/qualquer/1'), rotaVazia('mapa'))
  assert.deepEqual(ida("#/ocorrencias/'%3B drop table"), rotaVazia('ocorrencias'))
  assert.deepEqual(ida('#/ocorrencias/%E0%A4%A'), rotaVazia('inicio')) // URI malformada
  assert.equal(ida(`#/ocorrencias/${OC}/foto/<script>`).camada, null)
  assert.equal(ida(`#/ocorrencias/${OC}/foto/<script>`).ocorrencia, OC)
  assert.equal(ida('#/relatorios/x').relatorio, null)
})

test('filtro fora da régua, ou de outra tela, sai', () => {
  assert.deepEqual(ida('#/mapa?lista=tudo&meses=5&ordem=area&situacao=ativas').filtros, { ordem: 'area' })
  assert.deepEqual(ida('#/ocorrencias?situacao=decisao&periodo=8&fiscal=x&tipo=a;b').filtros, {})
  assert.deepEqual(ida('#/ocorrencias?periodo=2026-9-1..').filtros, {})
  assert.deepEqual(ida('#/ajustes?lista=achado').filtros, {})
  // modelo só vale para relatório novo
  assert.deepEqual(ida(`#/relatorios/${REL}?modelo=${REL}`).filtros, {})
})

test('a ordem das chaves no endereço é fixa', () => {
  const r: Rota = { ...rotaVazia('mapa'), filtros: { ordem: 'area', meses: '6', lista: 'novos' } }
  assert.equal(escreverRota(r), '#/mapa?lista=novos&meses=6&ordem=area')
})

test('link antigo ?ocorrencia=<id> abre a ficha na aba Ocorrências', () => {
  const { rota, legado } = lerRota('', `?ocorrencia=${OC}`)
  assert.equal(legado, true)
  assert.deepEqual(rota, { ...rotaVazia('ocorrencias'), ocorrencia: OC })
  assert.equal(escreverRota(rota), `#/ocorrencias/${OC}`)
  // com outros parâmetros na busca
  assert.equal(lerRota('#/', `?x=1&ocorrencia=${OC}`).rota.ocorrencia, OC)
})

test('link antigo com id lixo, ou com hash que diz outra coisa, não abre ficha', () => {
  const lixo = lerRota('', '?ocorrencia=<b>')
  assert.equal(lixo.legado, true)
  assert.deepEqual(lixo.rota, rotaVazia('inicio'))
  const comHash = lerRota('#/mapa/alerta/5', `?ocorrencia=${OC}`)
  assert.equal(comHash.legado, true)
  assert.equal(comHash.rota.tela, 'mapa')
  assert.equal(comHash.rota.alerta, 5)
  assert.equal(lerRota('#/mapa', '?outra=1').legado, false)
})

test('caminho ignora filtros; ancestral é um passo acima na mesma tela', () => {
  const lista = ida('#/ocorrencias?situacao=arquivadas')
  const ficha = ida(`#/ocorrencias/${OC}`)
  const foto = ida(`#/ocorrencias/${OC}/foto/${REG}`)
  assert.equal(caminhoDaRota(lista), '#/ocorrencias')
  assert.equal(ehAncestral(lista, ficha), true)
  assert.equal(ehAncestral(ficha, foto), true)
  assert.equal(ehAncestral(lista, foto), true)
  assert.equal(ehAncestral(foto, ficha), false)
  assert.equal(ehAncestral(ida('#/mapa'), ficha), false)
  assert.equal(ehAncestral(ida(`#/ocorrencias/${REL}`), foto), false)
  assert.equal(ehAncestral(ida('#/mapa'), ida('#/mapa/alerta/1')), true)
})

test('trocar de município tira a ficha e o fiscal do endereço', () => {
  const r = ida(`#/ocorrencias/${OC}/mapa?situacao=arquivadas&fiscal=${REL}&tipo=X`)
  assert.equal(escreverRota(rotaSemFicha(r)), '#/ocorrencias?situacao=arquivadas&tipo=X')
  assert.equal(escreverRota(rotaSemFicha(ida('#/mapa/alerta/9?lista=novos'))), '#/mapa?lista=novos')
})
