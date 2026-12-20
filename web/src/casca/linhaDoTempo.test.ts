// Testes das contas da ficha de ocorrência (linhaDoTempo.ts). O componente
// não sobe em node (Supabase e MapLibre), e por isso as regras que decidem o
// que aparece na tela moram num módulo puro e são conferidas aqui.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  categoriaLegivel,
  dataHoraBelem,
  grausMinutosSegundos,
  iniciais,
  montarLinhaDoTempo,
  nomeDoDocumento,
  nomeParaBaixar,
  pontosDe,
  quando,
  resumir,
  sequenciasDoVisor,
  type ConstatacaoCampo,
  type RegistroCampo,
} from './linhaDoTempo.ts'

let seq = 0
function reg(tipo: string, em: string, extra: Partial<RegistroCampo> = {}): RegistroCampo {
  seq++
  return {
    id: `r${seq}`,
    tipo,
    texto: null,
    caminho_armazenamento: `t/${seq}.bin`,
    hash_sha256: null,
    precisao_m: null,
    capturado_em: em,
    ...extra,
  }
}

function ficha(extra: Partial<ConstatacaoCampo> = {}): ConstatacaoCampo {
  return {
    id: 'c1',
    descricao: null,
    tipo_dano: null,
    area_estimada_ha: null,
    precisao_m: null,
    lonlat: null,
    criado_em_dispositivo: '2026-10-07T20:00:00Z',
    ...extra,
  }
}

test('grausMinutosSegundos: hemisférios sul e oeste em letra', () => {
  assert.equal(grausMinutosSegundos(-2.951667, -47.616111), `2°57'06"S 47°36'58"O`)
})

test('grausMinutosSegundos: segundo arredondado para 60 sobe para o minuto', () => {
  assert.equal(grausMinutosSegundos(-2.9999999, 1.5), `3°00'00"S 1°30'00"L`)
})

test('quando: hoje e ontem pelo dia de Belém, não pelo UTC', () => {
  const agora = Date.parse('2026-10-08T15:00:00Z')
  // 23h de 07/10 em Belém já é 08/10 em UTC: continua sendo ontem.
  assert.equal(quando('2026-10-08T02:00:00Z', agora), 'ontem, 23:00')
  assert.equal(quando('2026-10-08T12:30:00Z', agora), 'hoje, 09:30')
  assert.equal(quando('2026-10-01T12:30:00Z', agora), '01/10, 09:30')
  assert.equal(quando('2025-10-01T12:30:00Z', agora), '01/10/2025, 09:30')
})

test('nomeDoDocumento: enum, nome livre de "outro" e número', () => {
  assert.equal(nomeDoDocumento(reg('documento', 'x', { tipo_documento: 'auto_infracao' })), 'Auto de infração')
  assert.equal(
    nomeDoDocumento(reg('documento', 'x', { tipo_documento: 'outro', serie: 'Laudo de vistoria' })),
    'Laudo de vistoria',
  )
  assert.equal(
    nomeDoDocumento(reg('documento', 'x', { tipo_documento: 'termo_embargo', numero_documento: '123' })),
    'Termo de embargo nº 123',
  )
  assert.equal(nomeDoDocumento(reg('documento', 'x')), 'Documento')
})

test('resumir: documento conta papéis, não páginas; constatação vazia não é nota', () => {
  const r = resumir(
    [
      reg('foto', '2026-10-07T20:01:00Z'),
      reg('foto', '2026-10-07T20:02:00Z'),
      reg('documento', '2026-10-07T20:03:00Z', { documento_id: 'd1', pagina: 1 }),
      reg('documento', '2026-10-07T20:04:00Z', { documento_id: 'd1', pagina: 2 }),
      reg('audio', '2026-10-07T20:05:00Z'),
      reg('ponto', '2026-10-07T20:06:00Z'),
    ],
    [ficha({ tipo_dano: 'desmatamento' })],
  )
  assert.deepEqual({ ...r, capa: r.capa?.tipo }, { fotos: 2, audios: 1, notas: 1, docs: 1, capa: 'foto' })
  assert.equal(resumir([], [ficha({ descricao: 'Toras no pátio' })]).notas, 1)
})

test('resumir: sem foto, a capa é a primeira página; sem nada, não há capa', () => {
  assert.equal(resumir([reg('documento', 'x')], []).capa?.tipo, 'documento')
  assert.equal(resumir([reg('audio', 'x')], []).capa, null)
})

test('montarLinhaDoTempo: fotos seguidas viram um evento, páginas ficam juntas', () => {
  const eventos = montarLinhaDoTempo(
    [
      reg('foto', '2026-10-07T20:01:00Z'),
      reg('foto', '2026-10-07T20:02:00Z'),
      reg('documento', '2026-10-07T20:03:00Z', { documento_id: 'd1', pagina: 2, tipo_documento: 'auto_infracao' }),
      reg('audio', '2026-10-07T20:04:00Z', { texto: 'transcrição' }),
      reg('documento', '2026-10-07T20:05:00Z', { documento_id: 'd1', pagina: 1, tipo_documento: 'auto_infracao' }),
      reg('foto', '2026-10-07T20:06:00Z'),
    ],
    [ficha({ descricao: 'nota', criado_em_dispositivo: '2026-10-07T20:03:30Z' })],
    { em: '2026-10-07T20:00:00Z', alertaId: 390424 },
  )
  assert.deepEqual(
    eventos.map((e) => e.tipo),
    ['origem', 'fotos', 'documento', 'ficha', 'audio', 'fotos'],
  )
  const doc = eventos[2]
  assert.ok(doc.tipo === 'documento')
  assert.deepEqual(
    doc.paginas.map((p) => p.pagina),
    [1, 2],
  )
  assert.equal(doc.nome, 'Auto de infração')
  assert.ok(eventos[1].tipo === 'fotos' && eventos[1].itens.length === 2)
})

test('montarLinhaDoTempo: constatação só com categoria aparece; vazia não', () => {
  const com = montarLinhaDoTempo([], [ficha({ tipo_dano: 'queimada' })], { em: 'x', alertaId: null })
  assert.equal(com.length, 2)
  const sem = montarLinhaDoTempo([], [ficha()], { em: 'x', alertaId: null })
  assert.equal(sem.length, 1)
})

test('pontosDe: ponto da constatação vem antes do de registro', () => {
  const p = pontosDe(
    [reg('foto', 'x', { geom: { type: 'Point', coordinates: [-47, -3] } }), reg('foto', 'y')],
    [ficha({ lonlat: [-47.5, -2.9] })],
  )
  assert.deepEqual(p, [
    [-47.5, -2.9],
    [-47, -3],
  ])
})

test('iniciais: primeiro e último nome', () => {
  assert.equal(iniciais('Clara de Matos'), 'CM')
  assert.equal(iniciais('Raimundo'), 'R')
  assert.equal(iniciais(null), '?')
})

test('categoriaLegivel: enum com acento, texto livre e classe do DETER', () => {
  assert.equal(categoriaLegivel('mineracao'), 'Mineração')
  assert.equal(categoriaLegivel('exploracao_madeireira'), 'Exploração madeireira')
  assert.equal(categoriaLegivel('Transporte de madeira sem documento'), 'Transporte de madeira sem documento')
  assert.equal(categoriaLegivel('DESMATAMENTO_CR'), 'Desmatamento cr')
})

test('dataHoraBelem: data inteira no dia de Belém, não no do UTC', () => {
  // 01h de 09/10 em UTC ainda é 22h de 08/10 no Pará.
  assert.equal(dataHoraBelem('2026-10-09T01:05:00Z'), '08/10/2026 22:05')
})

test('sequenciasDoVisor: todas as fotos da ocorrência, páginas à parte', () => {
  const eventos = montarLinhaDoTempo(
    [
      reg('foto', '2026-10-07T20:01:00Z'),
      reg('foto', '2026-10-07T20:02:00Z'),
      reg('documento', '2026-10-07T20:03:00Z', { tipo_documento: 'auto_infracao', numero_documento: '7', pagina: 2 }),
      reg('documento', '2026-10-07T20:04:00Z', { tipo_documento: 'auto_infracao', numero_documento: '7', pagina: 1 }),
      reg('audio', '2026-10-07T20:05:00Z'),
      reg('foto', '2026-10-07T20:06:00Z', { caminho_armazenamento: null }),
    ],
    [],
    { em: '2026-10-07T19:00:00Z', alertaId: null },
  )
  const { fotos, paginas } = sequenciasDoVisor(eventos)
  // Os dois grupos de fotos viram uma sequência só, e a que ainda não subiu
  // entra também, para a contagem bater com a da ficha.
  assert.equal(fotos.length, 3)
  assert.equal(fotos[2].registro.caminho_armazenamento, null)
  assert.deepEqual(
    paginas.map((p) => [p.documento, p.pagina]),
    [
      ['Auto de infração nº 7', 1],
      ['Auto de infração nº 7', 2],
    ],
  )
})

test('nomeParaBaixar: nome legível com a extensão do caminho', () => {
  const foto = { registro: reg('foto', 'x', { caminho_armazenamento: 't/abc.JPG' }), documento: null, pagina: null }
  assert.equal(nomeParaBaixar(foto, 3), 'foto-03.jpg')
  const pagina = {
    registro: reg('documento', 'x', { caminho_armazenamento: 't/abc.png' }),
    documento: 'Auto de infração nº 12',
    pagina: 2,
  }
  assert.equal(nomeParaBaixar(pagina, 5), 'auto-de-infracao-n-12-pagina-02.png')
  const semExtensao = { registro: reg('foto', 'x', { caminho_armazenamento: 't/abc' }), documento: null, pagina: null }
  assert.equal(nomeParaBaixar(semExtensao, 1), 'foto-01')
})
