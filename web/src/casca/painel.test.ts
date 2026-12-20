// Testes das contas do Início, versão 2 (painel.ts): régua de prioritário,
// contagens e manchete.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Prioritario } from '../dados'
import {
  AREA_GRANDE_HA,
  AREA_MINIMA_HA,
  DIA,
  JANELA_PRIORITARIO_DIAS,
  coberturaDosPrioritarios,
  contarPapeis,
  deterAtrasado,
  diaUTC,
  ehPrioritario,
  etiquetasDoAlerta,
  fimDoDado,
  manchete,
  quandoComHora,
  quandoCurto,
  rotuloSemana,
  semanaDeDado,
  ultimasDoCampo,
} from './painel.ts'

const ANCORA = '2026-09-24'
const FIM = diaUTC(ANCORA)
const dia = (idade: number) => new Date(FIM - idade * DIA).toISOString().slice(0, 10)

let proximo = 1
function alerta(p: Partial<Prioritario> & { idade?: number }): Prioritario {
  const { idade = 0, ...resto } = p
  return {
    alerta_id: proximo++,
    classe: 'DESMATAMENTO_CR',
    data_alerta: dia(idade),
    dias_desde_alerta: null,
    area_ha: 10,
    cod_imovel: null,
    condicao_imovel: null,
    tem_embargo: false,
    embargo_no_alerta: false,
    qtd_autos: 0,
    tem_autorizacao_vigente: false,
    qtd_cruzamentos: 0,
    motivos: [],
    resumo: null,
    lat: -3,
    lon: -47,
    ...resto,
  }
}

test('a régua é a proposta no simulador: 5 ha com achado, 25 ha sem, 60 dias de dado', () => {
  assert.equal(AREA_MINIMA_HA, 5)
  assert.equal(AREA_GRANDE_HA, 25)
  assert.equal(JANELA_PRIORITARIO_DIAS, 60)
})

test('prioritário: 5 ha ou mais com achado', () => {
  assert.equal(ehPrioritario(alerta({ area_ha: 5, qtd_cruzamentos: 1 }), FIM), true)
  assert.equal(ehPrioritario(alerta({ area_ha: 5, embargo_no_alerta: true }), FIM), true)
  assert.equal(ehPrioritario(alerta({ area_ha: 4.9, qtd_cruzamentos: 2 }), FIM), false, 'abaixo de 5 ha não entra nem com achado')
})

test('prioritário: 25 ha ou mais entra sem achado', () => {
  assert.equal(ehPrioritario(alerta({ area_ha: 25 }), FIM), true)
  assert.equal(ehPrioritario(alerta({ area_ha: 24.9 }), FIM), false)
  assert.equal(ehPrioritario(alerta({ area_ha: null }), FIM), false)
})

test('prioritário: 60 dias contados da âncora do dado, não de hoje', () => {
  assert.equal(ehPrioritario(alerta({ area_ha: 30, idade: 59 }), FIM), true)
  assert.equal(ehPrioritario(alerta({ area_ha: 30, idade: 60 }), FIM), false)
  assert.equal(ehPrioritario(alerta({ area_ha: 30, data_alerta: null }), FIM), false, 'sem data não entra na janela')
  assert.equal(ehPrioritario(alerta({ area_ha: 30 }), null), false, 'sem âncora não há janela')
})

test('fim do dado: a âncora; sem ela, o alerta mais novo', () => {
  assert.equal(fimDoDado([], ANCORA), FIM)
  assert.equal(fimDoDado([alerta({ idade: 3 }), alerta({ idade: 1 })], null), FIM - DIA)
  assert.equal(fimDoDado([], null), null)
})

test('cobertura: visitado é ter ocorrência ligada; pendentes vêm mais recentes primeiro', () => {
  const a = alerta({ area_ha: 30, idade: 10 })
  const b = alerta({ area_ha: 6, qtd_cruzamentos: 1, idade: 2 })
  const c = alerta({ area_ha: 40, idade: 2 })
  const d = alerta({ area_ha: 50, idade: 30 })
  const fora = alerta({ area_ha: 6, idade: 1 }) // pequeno sem achado
  const r = coberturaDosPrioritarios([a, b, c, d, fora], FIM, new Set([d.alerta_id, fora.alerta_id]))
  assert.equal(r.total, 4)
  assert.equal(r.comVisita, 1)
  assert.equal(r.pct, 25)
  assert.deepEqual(
    r.pendentes.map((x) => x.alerta_id),
    [c.alerta_id, b.alerta_id, a.alerta_id],
    'mesmo dia: o maior primeiro',
  )
})

test('cobertura sem prioritário é nula, não 0%', () => {
  assert.equal(coberturaDosPrioritarios([alerta({ area_ha: 3 })], FIM, new Set()).pct, null)
})

test('semana de dado: oito semanas da âncora para trás e a média das sete anteriores', () => {
  const lista = [
    alerta({ idade: 0, area_ha: 10 }),
    alerta({ idade: 6, area_ha: 2.5 }),
    alerta({ idade: 7 }),
    alerta({ idade: 13 }),
    alerta({ idade: 55 }),
    alerta({ idade: 56 }), // fora das oito semanas
  ]
  const s = semanaDeDado(lista, FIM)
  assert.equal(s.novos, 2)
  assert.equal(s.area, 12.5)
  assert.deepEqual(s.semanas, [1, 0, 0, 0, 0, 0, 2, 2])
  assert.equal(s.media, 3 / 7)
  assert.equal(semanaDeDado([alerta({ idade: 1 })], FIM).media, null)
})

test('rótulo da semana vira o mês quando precisa', () => {
  assert.equal(rotuloSemana(FIM), '18 a 24/09')
  assert.equal(rotuloSemana(diaUTC('2026-09-03')), '28/08 a 03/09')
})

test('papéis: conta documentos, não páginas, e separa por tipo', () => {
  const p = contarPapeis([
    { ocorrencia_id: 'a', documento_id: 'd1', tipo_documento: 'auto_infracao' },
    { ocorrencia_id: 'a', documento_id: 'd1', tipo_documento: 'auto_infracao' }, // segunda página
    { ocorrencia_id: 'a', documento_id: 'd2', tipo_documento: 'termo_embargo' },
    { ocorrencia_id: 'b', documento_id: 'd3', tipo_documento: 'notificacao' },
    { ocorrencia_id: 'b', documento_id: 'd4', tipo_documento: 'termo_apreensao' },
    { ocorrencia_id: 'b', documento_id: 'd5', tipo_documento: 'outro', serie: 'Laudo' },
  ])
  assert.deepEqual(p, { total: 5, autos: 1, embargos: 1, notificacoes: 1, outros: 2 })
})

test('papéis sem documento_id agrupam pelo par tipo + número, dentro da ocorrência', () => {
  const p = contarPapeis([
    { ocorrencia_id: 'a', tipo_documento: 'termo_embargo', numero_documento: null },
    { ocorrencia_id: 'a', tipo_documento: 'termo_embargo', numero_documento: null },
    { ocorrencia_id: 'b', tipo_documento: 'termo_embargo', numero_documento: null },
    { ocorrencia_id: 'b', tipo_documento: 'termo_embargo', numero_documento: '12/2026' },
  ])
  assert.equal(p.embargos, 3)
  assert.equal(p.total, 3)
})

test('manchete: semana, alertas novos e quantos prioritários seguem sem registro de campo', () => {
  const partes = manchete({
    municipio: 'Paragominas',
    fim: FIM,
    semana: { novos: 8, area: 101.6, semanas: [], media: 9 },
    cobertura: { total: 33, pendentes: new Array(25) },
  })
  const texto = partes.map((p) => p.texto).join('')
  assert.equal(
    texto,
    'Na semana de 18 a 24/09 o DETER marcou 8 alertas novos em Paragominas, somando 102 ha. 25 alertas prioritários ainda sem registro de campo.',
  )
  assert.deepEqual(
    partes.filter((p) => p.destaque).map((p) => p.texto),
    ['8 alertas novos', '25 alertas prioritários ainda sem registro de campo'],
  )
})

test('manchete: singular, semana sem alerta e tudo visitado', () => {
  const um = manchete({ municipio: 'X', fim: FIM, semana: { novos: 1, area: 5.25, semanas: [], media: null }, cobertura: { total: 3, pendentes: [1] } })
  assert.match(um.map((p) => p.texto).join(''), /marcou 1 alerta novo em X, somando 5,3 ha\. 1 alerta prioritário ainda sem registro de campo/)
  const zero = manchete({ municipio: 'X', fim: FIM, semana: { novos: 0, area: 0, semanas: [], media: null }, cobertura: { total: 2, pendentes: [] } })
  assert.match(zero.map((p) => p.texto).join(''), /não marcou nenhum alerta novo em X\. Todos os 2 alertas prioritários já têm registro de campo\./)
  const nada = manchete({ municipio: 'X', fim: FIM, semana: { novos: 0, area: 0, semanas: [], media: null }, cobertura: { total: 0, pendentes: [] } })
  assert.match(nada.map((p) => p.texto).join(''), /Nenhum alerta prioritário nos últimos 60 dias de dado\./)
})

test('manchete sem DETER carregado diz que é falta de carga', () => {
  const p = manchete({ municipio: 'X', fim: null, semana: { novos: 0, area: 0, semanas: [], media: null }, cobertura: { total: 0, pendentes: [] } })
  assert.match(p[0].texto, /falta de carga, não ausência de desmatamento/)
})

test('etiquetas: os motivos de lugar em forma curta, com o tom do achado', () => {
  const e = etiquetasDoAlerta(
    alerta({
      qtd_cruzamentos: 2,
      embargo_no_alerta: true,
      motivos: [
        'alerta recente: 3 dias',
        'área de 12 ha',
        'o alerta está dentro de área embargada pelo IBAMA',
        'imóvel já autuado 2 vez(es) antes deste alerta',
        'fora de imóvel com CAR',
      ],
    }),
  )
  assert.deepEqual(e, [
    { texto: 'embargo IBAMA no alerta', tom: 'embargo' },
    { texto: 'imóvel autuado 2 vezes antes', tom: 'achado' },
    { texto: 'fora de imóvel com CAR', tom: 'info' },
  ])
  assert.deepEqual(etiquetasDoAlerta(alerta({ area_ha: 40, motivos: ['área grande: 40 ha'] })), [{ texto: 'grande, sem achado', tom: 'info' }])
  assert.equal(etiquetasDoAlerta(alerta({ qtd_cruzamentos: 1, motivos: ['imóvel já autuado 1 vez(es) antes deste alerta'] }))[0].texto, 'imóvel autuado 1 vez antes')
})

test('quando: hoje e ontem com hora, no dia de Belém', () => {
  const agora = Date.parse('2026-10-08T12:40:00Z') // 09:40 em Belém
  assert.equal(quandoCurto('2026-10-08T12:12:00Z', agora), 'hoje, 09:12')
  assert.equal(quandoCurto('2026-10-08T01:00:00Z', agora), 'ontem, 22:00', '01h UTC ainda é ontem no Pará')
  assert.equal(quandoCurto('2026-10-05T15:00:00Z', agora), '05/10')
  assert.equal(quandoCurto('2025-10-05T15:00:00Z', agora), '05/10/2025')
  assert.equal(quandoComHora('2026-10-04T09:30:00Z', agora), '04/10, 06:30')
})

test('DETER atrasado: só a partir de dois dias sem leitura', () => {
  const agora = Date.parse('2026-10-12T06:00:00Z')
  assert.equal(deterAtrasado('2026-10-11T09:30:00Z', agora), null)
  assert.equal(deterAtrasado('2026-10-08T00:03:00Z', agora), 4)
  assert.equal(deterAtrasado(undefined, agora), null)
})

test('do campo: só ocorrência com foto, sem arquivada, e nunca quem fez', () => {
  const agora = Date.parse('2026-10-08T12:40:00Z')
  const ocs = [
    { ocorrencia_id: 'nova', categoria: 'desmatamento', criado_em: '2026-10-08T12:12:00Z', arquivada_em: null, autor: 'Fulano' },
    { ocorrencia_id: 'sopapel', categoria: 'queimada', criado_em: '2026-10-08T11:00:00Z', arquivada_em: null },
    { ocorrencia_id: 'arq', categoria: 'queimada', criado_em: '2026-10-08T10:00:00Z', arquivada_em: '2026-10-08T10:30:00Z' },
    { ocorrencia_id: 'velha', categoria: null, criado_em: '2026-10-05T15:00:00Z', arquivada_em: null },
  ]
  const foto = (oc: string, h: string, extra = {}) => ({ ocorrencia_id: oc, tipo: 'foto', caminho_armazenamento: `${oc}/${h}.jpg`, capturado_em: `2026-10-08T${h}:00Z`, ...extra })
  const regs = [
    foto('nova', '12:20', { geom: { type: 'Point', coordinates: [-47.35, -2.99] } }),
    foto('nova', '12:15'),
    { ocorrencia_id: 'nova', tipo: 'documento', caminho_armazenamento: 'p1', capturado_em: '2026-10-08T12:30:00Z', documento_id: 'd1', tipo_documento: 'auto_infracao' },
    { ocorrencia_id: 'nova', tipo: 'documento', caminho_armazenamento: 'p2', capturado_em: '2026-10-08T12:31:00Z', documento_id: 'd1', tipo_documento: 'auto_infracao' },
    { ocorrencia_id: 'sopapel', tipo: 'documento', caminho_armazenamento: 'p3', capturado_em: '2026-10-08T11:00:00Z', tipo_documento: 'notificacao' },
    foto('arq', '10:00'),
    foto('velha', '09:00'),
  ]
  const itens = ultimasDoCampo(ocs, regs, agora)
  assert.deepEqual(
    itens.map((i) => i.ocorrencia_id),
    ['nova', 'velha'],
  )
  const [nova, velha] = itens
  assert.equal(nova.categoria, 'Desmatamento')
  assert.equal(nova.capa, 'nova/12:15.jpg', 'a capa é a primeira foto')
  assert.equal(nova.fotos, 2)
  assert.equal(nova.lugar, `2°59'24"S 47°21'00"O`)
  assert.equal(nova.quando, 'hoje, 09:12')
  assert.equal(nova.documentos, 'auto de infração', 'duas páginas, um papel')
  assert.equal(velha.categoria, 'Sem categoria')
  assert.equal(velha.lugar, null)
  assert.ok(!JSON.stringify(itens).includes('Fulano'), 'quem fez não aparece')
  assert.equal(ultimasDoCampo(ocs, regs, agora, 1).length, 1)
})
