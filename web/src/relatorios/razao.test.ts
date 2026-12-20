import { test } from 'node:test'
import assert from 'node:assert/strict'
import { razaoDeFatos, gms, dataBR, custoDoProcessamento, type Pacote } from './razao.ts'

const oc = (id: string, quando: string, extra: Partial<Pacote['ocorrencias'][0]> = {}) => ({
  id, titulo: null, alerta_id: null, cod_imovel: null,
  criado_em_dispositivo: quando, autor: { nome: 'Fiscal Um', matricula: '123' }, ...extra,
})
const ficha = (ocorrencia_id: string, area: number | null, extra = {}) => ({
  ocorrencia_id, descricao: null, area_estimada_ha: area, endereco: null, bairro: null, cep: null,
  lonlat: null, criado_em_dispositivo: '2026-06-10T12:14:00Z', ...extra,
})
const vazio: Pacote = { ocorrencias: [], constatacoes: [], registros: [], autuados: [] }

test('coordenada sai em graus, minutos e segundos com hemisfério em letra', () => {
  assert.equal(gms(-46.892620, -2.981648), `46°53'33,432"W / 2°58'53,933"S`)
})

test('data sai no fuso de Belém, não no do navegador', () => {
  // 03:00 UTC do dia 11 ainda é dia 10 em Belém, que é UTC-3
  assert.equal(dataBR('2026-06-11T02:00:00Z'), '10/06/2026')
})

test('sem ocorrência nenhuma, não inventa fato', () => {
  assert.deepEqual(razaoDeFatos(vazio), {})
})

test('a data vem da ocorrência mais antiga, não da primeira da lista', () => {
  const r = razaoDeFatos({ ...vazio, ocorrencias: [
    oc('b', '2026-06-12T12:00:00Z'), oc('a', '2026-06-10T12:00:00Z')] })
  assert.equal(r.data[0].valor, '10/06/2026')
})

test('uma ficha: a área é um candidato só', () => {
  const r = razaoDeFatos({ ...vazio, ocorrencias: [oc('a', '2026-06-10T12:00:00Z')],
    constatacoes: [ficha('a', 18.9862)] })
  assert.equal(r.area_ha.length, 1)
  assert.equal(r.area_ha[0].valor, '18,9862')
})

test('⚠ três fichas: a área vira DOIS candidatos, a primeira e a soma', () => {
  const r = razaoDeFatos({ ...vazio,
    ocorrencias: [oc('a', '2026-06-10T09:00:00Z'), oc('b', '2026-06-10T11:00:00Z'), oc('c', '2026-06-10T14:00:00Z')],
    constatacoes: [ficha('a', 18.9862), ficha('b', 4.13), ficha('c', 0)] })
  assert.equal(r.area_ha.length, 2)
  assert.deepEqual(r.area_ha.map((c) => c.valor), ['18,9862', '23,1162'])
})

test('⚠ fichas fora de ordem: "a primeira" e a coordenada são da ocorrência mais antiga', () => {
  // O banco devolveu a ficha de 10/06 antes da de 13/05; foi assim que o teste
  // de 05/10 mostrou 4,13 ha e a coordenada de outra ocorrência.
  const r = razaoDeFatos({ ...vazio,
    ocorrencias: [oc('nova', '2026-06-10T14:02:00Z'), oc('velha', '2026-05-13T12:49:00Z')],
    constatacoes: [ficha('nova', 4.13, { lonlat: [-46.89, -2.98] }), ficha('velha', 9.13, { lonlat: [-47.97, -3.26] })] })
  assert.equal(r.area_ha[0].valor, '9,13')
  assert.match(r.coordenadas[0].valor, /^47°/)
})

test('a equipe não repete o mesmo fiscal em três ocorrências', () => {
  const r = razaoDeFatos({ ...vazio, ocorrencias: [
    oc('a', '2026-06-10T09:00:00Z'), oc('b', '2026-06-10T11:00:00Z')] })
  assert.equal(r.equipe[0].valor, 'Fiscal Um, matrícula 123')
})

test('candidatos de valor igual viram um, com as duas origens', () => {
  const r = razaoDeFatos({ ...vazio, ocorrencias: [oc('a', '2026-06-10T09:00:00Z')],
    autuados: [
      { ocorrencia_id: 'a', nome: 'Fulano', cpf_cnpj: null, logradouro: null, municipio: null },
      { ocorrencia_id: 'a', nome: 'Fulano', cpf_cnpj: null, logradouro: null, municipio: null }] })
  assert.equal(r.autuado_nome.length, 1)
  assert.match(r.autuado_nome[0].de, /;/)
})

test('ocorrência de fora da seleção não entra na conta', () => {
  const r = razaoDeFatos({ ...vazio, ocorrencias: [oc('a', '2026-06-10T09:00:00Z')],
    constatacoes: [ficha('a', 10), ficha('zzz', 999)] })
  assert.equal(r.area_ha.length, 1)
  assert.equal(r.area_ha[0].valor, '10,00')
})

test('⚠ a área não ganha casas decimais que o dado não tem', () => {
  // O banco guarda numeric(12,2): quatro casas aqui seria precisão inventada.
  const r = razaoDeFatos({ ...vazio, ocorrencias: [oc('a', '2026-06-10T09:00:00Z')],
    constatacoes: [ficha('a', 18.99)] })
  assert.equal(r.area_ha[0].valor, '18,99')
})

test('a prévia de custo conta documento e áudio, que é o que se paga', () => {
  const g = (tipo: string) => ({ id: tipo, ocorrencia_id: 'a', tipo, capturado_em: '', lonlat: null, origem_coordenada: null })
  const c = custoDoProcessamento({ ...vazio, registros: [g('documento'), g('documento'), g('audio'), g('foto')] })
  assert.deepEqual(c, { docs: 2, audios: 1, fotos: 1 })
})

// ---------------------------------------------------------- fatos por seção
import { fatosPorSecao } from './razao.ts'

const reg = (id: string, oc: string, tipo: string, quando: string, extra = {}) =>
  ({ id, ocorrencia_id: oc, tipo, capturado_em: quando, lonlat: null, origem_coordenada: 'camera', ...extra })
const pacote: Pacote = {
  ocorrencias: [oc('a', '2026-05-13T12:49:00Z', { ordem_fiscalizacao: '008/2026', cod_imovel: 'PA-123' })],
  constatacoes: [ficha('a', 9.13, { descricao: 'Pasto onde era mata.', tipo_dano: 'desmatamento', endereco: 'PA 256, km 204', lonlat: [-47.97, -3.26] })],
  registros: [
    reg('f1', 'a', 'foto', '2026-05-13T13:35:00Z', { texto: 'Área de pastagem' }),
    reg('n1', 'a', 'nota', '2026-05-13T13:50:00Z', { texto: 'filho do detentor acompanhou' }),
    reg('a1', 'a', 'audio', '2026-05-13T13:40:00Z'),
    reg('d1', 'a', 'documento', '2026-05-13T14:20:00Z', { tipo_documento: 'notificacao', numero_documento: null }),
  ],
  autuados: [],
}
const leituras = { lidos: [{ chave: 'numero', valor: '01067/2026', registro: 'd1' }], transcricoes: [{ registro: 'a1', texto: 'derrubada nova ao sul' }] }

test('⚠ cada seção recebe só os seus fatos: o objetivo não leva foto nem nota', () => {
  const r = fatosPorSecao(pacote, leituras)
  const chaves = (s: keyof typeof r) => r[s].map((f) => f.chave)
  assert.deepEqual(chaves('objetivo'), ['ordem_de_fiscalizacao', 'categoria_da_ocorrencia', 'data_da_diligencia', 'car_do_imovel', 'endereco_de_acesso'])
  assert.ok(!chaves('objetivo').some((c) => /foto|nota|audio|coordenada/.test(c)))
  assert.ok(chaves('constatacoes').includes('foto_das_10h35'))
  assert.ok(chaves('constatacoes').includes('nota_de_campo_da_ficha'))
})

test('a transcrição entra pela hora do áudio dela, e como relato', () => {
  const f = fatosPorSecao(pacote, leituras).constatacoes.find((x) => x.chave === 'transcricao_do_audio_das_10h40')!
  assert.equal(f.valor, 'derrubada nova ao sul')
  assert.equal(f.procedencia, 'relatado')
})

test('o documento lavrado vai para as conclusões com o número LIDO do papel', () => {
  const f = fatosPorSecao(pacote, leituras).conclusoes.find((x) => x.chave.startsWith('documento_lavrado'))!
  assert.equal(f.valor, 'notificação nº 01067/2026')
  assert.equal(f.procedencia, 'leu')
})

test('⚠ a chave diz o que o número é: área ESTIMADA NA FICHA, não "área total"', () => {
  const f = fatosPorSecao(pacote, leituras).constatacoes.find((x) => x.valor === '9,13')!
  assert.equal(f.chave, 'area_estimada_na_ficha_ha')
})

test('duas ocorrências: cada fato diz de qual ocorrência é', () => {
  const dois = { ...pacote, ocorrencias: [...pacote.ocorrencias, oc('b', '2026-05-12T12:26:00Z', { ordem_fiscalizacao: '014/2026' })] }
  const ordens = fatosPorSecao(dois).objetivo.filter((f) => f.chave.endsWith('ordem_de_fiscalizacao')).map((f) => [f.chave, f.valor])
  assert.deepEqual(ordens, [['ocorrencia_1_de_12/05.ordem_de_fiscalizacao', '014/2026'], ['ocorrencia_2_de_13/05.ordem_de_fiscalizacao', '008/2026']])
})

test('nota arrastada para uma seção vira fato relatado dela; áudio sem transcrição espera', async () => {
  const { comExtras } = await import('./razao.ts')
  const p = {
    ocorrencias: [], constatacoes: [], autuados: [],
    registros: [
      { id: 'n1', ocorrencia_id: 'o', tipo: 'nota', texto: 'máquina já tinha saído', capturado_em: '2026-05-12T13:40:00Z', lonlat: null, origem_coordenada: null },
      { id: 'a1', ocorrencia_id: 'o', tipo: 'audio', capturado_em: '2026-05-12T13:41:00Z', lonlat: null, origem_coordenada: null },
    ],
  }
  const vazio = { objetivo: [], localizacao: [], constatacoes: [], conclusoes: [] }
  const r = comExtras(vazio, p, { lidos: [], transcricoes: [] }, { conclusoes: ['n1', 'a1'] })
  assert.equal(r.conclusoes.length, 1)
  assert.equal(r.conclusoes[0].procedencia, 'relatado')
  assert.equal(r.conclusoes[0].valor, 'máquina já tinha saído')
  assert.equal(vazio.conclusoes.length, 0, 'não muda o que recebeu')
  const r2 = comExtras(vazio, p, { lidos: [], transcricoes: [{ registro: 'a1', texto: 'dez e quarenta' }] }, { conclusoes: ['a1'] })
  assert.equal(r2.conclusoes[0].valor, 'dez e quarenta')
})

test('cada fato diz o registro de onde saiu: nota, foto, áudio transcrito e papel lido', () => {
  const r = fatosPorSecao(pacote, leituras)
  const de = (s: keyof typeof r, prefixo: string) => r[s].find((f) => f.chave.startsWith(prefixo))!
  assert.equal(de('constatacoes', 'nota_de_campo_das_').registro, 'n1')
  assert.equal(de('constatacoes', 'foto_das_').registro, 'f1')
  assert.equal(de('constatacoes', 'transcricao_do_audio_das_').registro, 'a1')
  assert.equal(de('conclusoes', 'documento_lavrado').registro, 'd1')
  // o que vem da ficha ou da ocorrência não tem registro, mas tem ocorrência
  const ordem = de('objetivo', 'ordem_de_fiscalizacao')
  assert.equal(ordem.registro, null)
  assert.equal(ordem.ocorrencia, 'a')
  assert.ok(Object.values(r).flat().every((f) => f.ocorrencia === 'a'))
})

test('nota arrastada para uma seção leva o registro e a ocorrência dela', async () => {
  const { comExtras } = await import('./razao.ts')
  const vazio2 = { objetivo: [], localizacao: [], constatacoes: [], conclusoes: [] }
  const f = comExtras(vazio2, pacote, leituras, { objetivo: ['n1'] }).objetivo[0]
  assert.equal(f.registro, 'n1')
  assert.equal(f.ocorrencia, 'a')
})

test('"primeiro registro no local" ignora o áudio gravado na sede, longe do ponto', async () => {
  const { fatosPorSecao } = await import('./razao.ts')
  const p = {
    ocorrencias: [{ id: 'o', titulo: null, alerta_id: null, cod_imovel: null, criado_em_dispositivo: '2026-04-22T12:14:00Z', autor: null }],
    constatacoes: [{ ocorrencia_id: 'o', descricao: null, area_estimada_ha: null, endereco: null, bairro: null, cep: null,
      lonlat: [-48.8556, -3.0744] as [number, number], criado_em_dispositivo: '2026-04-22T12:14:00Z' }],
    registros: [
      { id: 'sede', ocorrencia_id: 'o', tipo: 'audio', capturado_em: '2026-04-22T09:54:00Z', lonlat: [-48.9511, -2.9533] as [number, number], origem_coordenada: 'camera' },
      { id: 'local', ocorrencia_id: 'o', tipo: 'audio', capturado_em: '2026-04-22T12:14:00Z', lonlat: [-48.8556, -3.0745] as [number, number], origem_coordenada: 'camera' },
    ],
    autuados: [],
  }
  const f = fatosPorSecao(p).constatacoes.find((x) => x.chave === 'hora_do_primeiro_registro_no_local')!
  assert.equal(f.valor, '09h14min')
  assert.equal(f.registro, 'local')
})

test('sem ponto na ficha, a coordenada é a da primeira foto, não a do áudio da sede', () => {
  const p: Pacote = {
    ocorrencias: [oc('o', '2026-04-22T12:14:00Z')],
    constatacoes: [],
    registros: [
      { id: 'sede', ocorrencia_id: 'o', tipo: 'audio', capturado_em: '2026-04-22T09:54:00Z', lonlat: [-48.9511, -2.9533], origem_coordenada: 'camera' },
      { id: 'f1', ocorrencia_id: 'o', tipo: 'foto', capturado_em: '2026-04-22T12:31:00Z', lonlat: [-48.8556, -3.0744], origem_coordenada: 'camera' },
    ],
    autuados: [],
  }
  const c = razaoDeFatos(p).coordenadas
  assert.equal(c.length, 1)
  assert.equal(c[0].valor, gms(-48.8556, -3.0744))
  assert.match(c[0].de, /primeira foto/)
})
