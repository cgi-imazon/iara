import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planejar, chaveDoTitulo, type ParInfo } from './plano.ts'
import { paragrafosDoXml } from './montar.ts'
import { documento, par, figuraComCaixa } from './papel-sintetico.ts'

// A forma do relatório de constatação de Paragominas, com texto inventado:
// cabeçalho com data e número, Motivação em várias linhas, seções numeradas
// (duas delas de escritório), figuras de mapa e de campo, e três assinaturas.
const P = (texto: string, imagens = 0): ParInfo => ({ texto, imagens })
const PAPEL: ParInfo[] = [
  P('Cidade - PA, 16 de junho de 2026.'), P(''),
  P('RELATÓRIO DE CONSTATAÇÃO Nº 30/2026'), P(''),
  P('Motivação: Parecer técnico nº 1/2024'), P('Despacho fl. 9'), P('Ordem de Fiscalização Nº 008/2026'), P(''),
  P('Identificação da demanda: Constatação de desmatamento.'), P(''),
  P('1. OBJETIVO'), P('Texto do caso antigo sobre o objetivo, longo o bastante para ser corpo.'), P(''),
  P('2. DAS CONSTATAÇÕES'), P(''),
  P('2.1 CONSTATAÇÕES INICIAIS'), P('Histórico do processo antigo, com pareceres e despachos.'),
  P('2.2 CONSTATAÇÕES POR SENSORIAMENTO REMOTO'), P('Análise de satélite do caso antigo.'), P('', 1), P('Figura 1: Mapa antigo.'),
  P('2.3 CONSTATAÇÕES IN LOCO'), P('A equipe chegou ao imóvel antigo e viu pastagem.'), P('BA', 2), P('Figura 2: (A) equipe e (B) pasto.'),
  P('', 1), P('Figura 3: Pastagem.'),
  P('4. CONSIDERAÇÕES FINAIS'), P('Conclusão do caso antigo, com encaminhamento ao gabinete.'), P(''), P(''),
  P('Fulana de Tal'), P('Agente de Fiscalização'), P('Mat. 1128452'), P(''),
  P('Beltrano de Tal'), P('Agente de Fiscalização'), P('Mat. 1131345'),
]

test('cabeçalho: data, número e rótulo com as linhas de continuação dele', () => {
  const p = planejar(PAPEL)
  assert.equal(p.data, 0)
  assert.equal(p.titulo, 2)
  assert.deepEqual(p.rotulos.map((r) => [r.chave, r.continuacao]), [['motivacao', [5, 6]], ['demanda', []]])
})

test('⚠ a seção de campo é a "in loco", não a primeira que fala em constatação', () => {
  const p = planejar(PAPEL)
  const por = Object.fromEntries(p.secoes.map((s) => [s.titulo, s]))
  assert.equal(por['OBJETIVO'].chave, 'objetivo')
  assert.equal(por['CONSTATAÇÕES IN LOCO'].chave, 'constatacoes')
  assert.equal(por['CONSIDERAÇÕES FINAIS'].chave, 'conclusoes')
  assert.equal(por['CONSTATAÇÕES INICIAIS'].gabinete, true)
  assert.equal(por['CONSTATAÇÕES POR SENSORIAMENTO REMOTO'].gabinete, true)
  // a seção-mãe, sem corpo, não é escritório nem campo
  assert.equal(por['DAS CONSTATAÇÕES'].chave, null)
  assert.equal(por['DAS CONSTATAÇÕES'].gabinete, false)
})

test('figuras: as da seção de campo recebem foto; a de mapa, não', () => {
  const p = planejar(PAPEL)
  assert.deepEqual(p.figuras.map((f) => [f.par, f.campo, f.legenda]), [[19, false, 20], [23, true, 24], [25, true, 26]])
})

test('assinaturas: o bloco do fim, três linhas por pessoa, fora do corpo da última seção', () => {
  const p = planejar(PAPEL)
  assert.deepEqual(p.assinatura, { de: 31, ate: 38, grupo: 3 })
  assert.equal(p.secoes.at(-1)!.ate, 31)
})

test('prosa com número na frente não vira seção', () => {
  const p = planejar([P('1. OBJETIVO'), P('2. Em seguida, a equipe seguiu pela vicinal até o ponto.')])
  assert.equal(p.secoes.length, 1)
})

test('chave pelo título, sem depender de acento', () => {
  assert.equal(chaveDoTitulo('CONSIDERACOES FINAIS'), 'conclusoes')
  assert.equal(chaveDoTitulo('DA VISTORIA'), 'constatacoes')
  assert.equal(chaveDoTitulo('SENSORIAMENTO REMOTO'), null)
})

test('⚠ caixa de texto ancorada não vira parágrafo a mais, e não conta como imagem', () => {
  // O "A" e o "B" sobre as fotos são caixas de texto com <w:p> DENTRO do
  // parágrafo. Se o leitor de XML contasse esses parágrafos, o plano do XML e
  // o da tela deixariam de concordar.
  const xml = documento([par('1. OBJETIVO'), par('corpo'), figuraComCaixa('rId9', 'A')])
  const { pars } = paragrafosDoXml(xml)
  assert.equal(pars.length, 3)
  assert.equal(pars[2].imagens, 1)
})

// A forma do relatório de fiscalização de Altamira, com texto inventado:
// cabeçalho em itens numerados "N. Rótulo: valor" e uma seção só, em caixa
// mista, terminada em dois-pontos.
test('cabeçalho numerado vira rótulos; título em caixa mista com dois-pontos vira seção de campo', () => {
  const p = planejar([
    P('Secretaria Municipal de Meio Ambiente'), P('RELATÓRIO DE FISCALIZAÇÃO Nº 009/2023'),
    P('1. Solicitante: Secretaria do caso antigo'), P('2. Autor: Fulano Antigo - Agente.'),
    P('Local e Abrangência da Ação: Região antiga, Coordenadas:'), P('3°00\'00"S 52°00\'00"O, Cidade - PA.'),
    P('5. Data: 11/02/2023.'), P('7. Equipe: Fulano Antigo (Agente); Beltrano Antigo'), P('(Agente) e Ciclano (Motorista).'),
    P('8. Metodologia e Descrição das atividades:'),
    P('No dia do caso antigo, a equipe percorreu a região antiga e encontrou madeira serrada.'),
    P('Durante a abordagem, o responsável antigo se apresentou como dono da área.'),
  ])
  assert.deepEqual(p.rotulos.map((r) => r.chave), ['solicitante', 'autor', 'local', 'data', 'equipe'])
  assert.deepEqual(p.rotulos.find((r) => r.chave === 'local')!.continuacao, [5])
  assert.deepEqual(p.rotulos.find((r) => r.chave === 'equipe')!.continuacao, [8])
  assert.equal(p.secoes.length, 1)
  assert.equal(p.secoes[0].titulo, 'Metodologia e Descrição das atividades')
  assert.equal(p.secoes[0].chave, 'constatacoes')
  assert.equal(p.titulo, 1)
})

test('rótulo numerado com texto depois dos dois-pontos não vira seção', () => {
  const p = planejar([P('1. Solicitante: SEMMA'), P('2. OBJETIVO'), P('Texto longo do objetivo do caso antigo, para ser corpo.')])
  assert.deepEqual(p.secoes.map((s) => s.titulo), ['OBJETIVO'])
})

// O parecer técnico: "METODOLOGIA E FONTES DE DADOS" fala em metodologia e a
// palavra-chave a toma por seção de campo, mas o texto é de escritório
// (bases de satélite, PRODES, CAR). É o caso que o mapa de seções conserta.
const PARECER: ParInfo[] = [
  P('PARECER TÉCNICO Nº 12/2026'), P(''),
  P('1. OBJETIVO'), P('Analisar o desmatamento do imóvel antigo a pedido do gabinete.'),
  P('5. METODOLOGIA E FONTES DE DADOS'), P('Foram usadas as bases PRODES, DETER e o CAR do imóvel antigo.'),
  P('6. CONCLUSÃO TÉCNICA'), P('O desmatamento do caso antigo ocorreu após 2008, sem autorização.'),
  P('7. ANEXOS'),
]

test('sem mapa, nada muda; a metodologia do parecer vira campo pela palavra-chave', () => {
  const a = planejar(PARECER), b = planejar(PARECER, null), c = planejar(PARECER, {})
  assert.deepEqual(b, a)
  assert.deepEqual(c, a)
  const por = Object.fromEntries(a.secoes.map((s) => [s.titulo, s]))
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].chave, 'constatacoes')
  assert.equal(por['CONCLUSÃO TÉCNICA'].chave, 'conclusoes')
})

test('⚠ mapa com escritório: a metodologia vira gabinete e ninguém fica com constatações', () => {
  const p = planejar(PARECER, { 'METODOLOGIA E FONTES DE DADOS': { papel: 'escritorio' } })
  const por = Object.fromEntries(p.secoes.map((s) => [s.titulo, s]))
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].chave, null)
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].gabinete, true)
  assert.equal(p.secoes.filter((s) => s.chave === 'constatacoes').length, 0)
  assert.equal(por['CONCLUSÃO TÉCNICA'].chave, 'conclusoes')
})

test('⚠ a seção do mapa vence: quem perde a chave vira gabinete', () => {
  const p = planejar(PARECER, { 'CONCLUSÃO TÉCNICA': { papel: 'constatacoes' } })
  const por = Object.fromEntries(p.secoes.map((s) => [s.titulo, s]))
  assert.equal(por['CONCLUSÃO TÉCNICA'].chave, 'constatacoes')
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].chave, null)
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].gabinete, true)
})

test('seção sem corpo não recebe prosa pelo mapa, e não tira a chave de ninguém', () => {
  const p = planejar(PARECER, { 'ANEXOS': { papel: 'constatacoes' } })
  const por = Object.fromEntries(p.secoes.map((s) => [s.titulo, s]))
  assert.equal(por['ANEXOS'].chave, null)
  assert.equal(por['ANEXOS'].gabinete, false)
  assert.equal(por['METODOLOGIA E FONTES DE DADOS'].chave, 'constatacoes')
})

test('figura de campo segue o mapa, não a palavra-chave', () => {
  const pars = [P('1. METODOLOGIA'), P('Bases de satélite do caso antigo.'), P('', 1), P('Figura 1: Mapa.'),
    P('2. DA VISTORIA'), P('A equipe esteve no imóvel antigo.'), P('', 1), P('Figura 2: Pasto.')]
  assert.deepEqual(planejar(pars).figuras.map((f) => f.campo), [true, false])
  const p = planejar(pars, { 'METODOLOGIA': { papel: 'escritorio' }, 'DA VISTORIA': { papel: 'constatacoes' } })
  assert.deepEqual(p.figuras.map((f) => f.campo), [false, true])
})
