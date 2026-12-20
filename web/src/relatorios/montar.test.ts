import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planoDoXml, montarDocumento, imagensOrfas, registrarImagens, textoDoPar, corpoTopo, type Conteudo } from './montar.ts'
import { RELATORIO, RELS, par, documento } from './papel-sintetico.ts'

const base: Conteudo = {
  data: '05 de outubro de 2026', numero: '31',
  rotulos: { motivacao: 'Ordem de Fiscalização Nº 014/2026', demanda: 'Constatação de desmatamento' },
  prosa: { objetivo: 'Objetivo novo.', constatacoes: 'Primeiro parágrafo novo.\n\nSegundo parágrafo novo.', conclusoes: 'Conclusão nova.' },
  gabinete: {},
  fotos: [
    { relId: 'rIdSum1', largura: 1600, altura: 1200, legenda: 'Pastagem nova' },
    { relId: 'rIdSum2', largura: 1280, altura: 720, legenda: 'GPS de mão' },
    { relId: 'rIdSum3', largura: 900, altura: 1600, legenda: 'Foto em pé' },
  ],
  figurasGabinete: {},
  equipe: [{ nome: 'Fiscal Novo', matricula: '0001' }],
}
const montar = (c: Partial<Conteudo> = {}) => montarDocumento(RELATORIO, planoDoXml(RELATORIO), { ...base, ...c })
const texto = (xml: string) => corpoTopo(xml).elementos.map((e) => textoDoPar(e.xml)).join('\n')

test('⚠ nada do caso antigo sobra no texto', () => {
  const t = texto(montar())
  for (const antigo of ['caso antigo', 'proprietário antigo', 'processo antigo', 'imóvel antigo', 'Fulana', 'Beltrano', '1128452', 'PRODES/2020', 'Mapa antigo'])
    assert.ok(!t.includes(antigo), `sobrou "${antigo}"`)
})

test('o conteúdo novo entra no lugar certo, e o rótulo continua o do papel', () => {
  const t = texto(montar())
  assert.match(t, /Cidade - PA, 05 de outubro de 2026\./)
  assert.match(t, /RELATÓRIO DE CONSTATAÇÃO Nº 31\/2026/)
  assert.match(t, /Motivação: Ordem de Fiscalização Nº 014\/2026/)
  assert.match(t, /1\. OBJETIVO\nObjetivo novo\./)
  assert.match(t, /2\.3 CONSTATAÇÕES IN LOCO\nPrimeiro parágrafo novo\.\nSegundo parágrafo novo\./)
  assert.match(t, /Fiscal Novo\nAgente de Fiscalização\nMat\. 0001/)
})

test('o rótulo mantém o negrito; o valor novo, não', () => {
  const p = corpoTopo(montar()).elementos.find((e) => textoDoPar(e.xml).startsWith('Motivação'))!.xml
  assert.match(p, /<w:b\/><\/w:rPr><w:t>Motivação:<\/w:t>/)
  assert.doesNotMatch(p.split('Motivação:')[1], /<w:b\/>/)
})

test('uma figura por foto, numerada de novo, com a relação nova', () => {
  const x = montar()
  assert.equal((x.match(/<pic:pic>/g) ?? []).length, 3)
  assert.deepEqual([...x.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]), ['rIdSum1', 'rIdSum2', 'rIdSum3'])
  assert.match(texto(x), /Figura 1: Pastagem nova\.\n\nFigura 2: GPS de mão\.\n\nFigura 3: Foto em pé\./)
})

test('⚠ a proporção da foto é a da foto: nada esticado nem cortado', () => {
  const x = montar()
  const ext = [...x.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((m) => +m[2] / +m[1])
  assert.ok(Math.abs(ext[0] - 1200 / 1600) < 0.001)
  assert.ok(Math.abs(ext[1] - 720 / 1280) < 0.001)
  assert.ok(Math.abs(ext[2] - 1600 / 900) < 0.001, 'foto em pé encolhe nas duas medidas, sem distorcer')
})

test('seção de escritório: linha em branco por padrão, texto se a pessoa escrever, some se ela tirar', () => {
  const plano = planoDoXml(RELATORIO)
  const iniciais = plano.secoes.findIndex((s) => s.titulo === 'CONSTATAÇÕES INICIAIS')
  const remoto = plano.secoes.findIndex((s) => s.titulo.includes('SENSORIAMENTO'))
  const t = texto(montarDocumento(RELATORIO, plano, { ...base, gabinete: { [iniciais]: { acao: 'texto', texto: 'Escrito pela secretaria.' }, [remoto]: { acao: 'tirar' } } }))
  assert.match(t, /2\.1 CONSTATAÇÕES INICIAIS\nEscrito pela secretaria\./)
  assert.ok(!t.includes('SENSORIAMENTO'))
  assert.match(texto(montar()), /SENSORIAMENTO REMOTO\n_{10,}/)
})

test('seção sem texto gerado sai em branco, nunca com o texto antigo', () => {
  assert.match(texto(montar({ prosa: {} })), /1\. OBJETIVO\n_{10,}/)
})

test('⚠ identificador de parágrafo não se repete (o Word acusa arquivo corrompido)', () => {
  const ids = [...montar().matchAll(/w14:paraId="([^"]+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
})

test('a configuração da página (sectPr) continua no fim do corpo', () => {
  assert.match(montar(), /<w:sectPr>[\s\S]*<\/w:sectPr><\/w:body>/)
})

test('⚠ a foto do caso antigo sai do arquivo, não só do texto', () => {
  const x = montar()
  const r = registrarImagens(RELS, '<Types><Default Extension="xml" ContentType="x"/></Types>',
    base.fotos.map((f, i) => ({ relId: f.relId, alvo: `media/sumauma-${i + 1}.jpeg` })))
  const o = imagensOrfas(x, r.rels)
  assert.deepEqual(o.alvos.sort(), ['media/image1.jpeg', 'media/image2.jpeg', 'media/image3.jpeg'])
  assert.match(o.rels, /rIdSum1/)
  assert.match(o.rels, /styles\.xml/)
  assert.match(r.tipos, /Extension="jpeg" ContentType="image\/jpeg"/)
})

test('parágrafo vazio depois das assinaturas sai: era espaço do leiaute antigo', () => {
  const comSobra = RELATORIO.replace('<w:sectPr>', par('') + par('') + par('') + '<w:sectPr>')
  const x = montarDocumento(comSobra, planoDoXml(comSobra), base)
  const els = corpoTopo(x).elementos
  const ultimoTexto = els.map((e) => textoDoPar(e.xml)).lastIndexOf('Mat. 0001')
  assert.deepEqual(els.slice(ultimoTexto + 1).map((e) => e.tipo), ['outro'])
})

test('papel sem figura nenhuma ainda recebe as fotos de campo', () => {
  const semFig = RELATORIO.replace(/<w:p [^>]*>(?:(?!<\/w:p>)[\s\S])*?<w:drawing>[\s\S]*?<\/w:p>/g, '')
  const plano = planoDoXml(semFig)
  assert.equal(plano.figuras.length, 0)
  const doc = montarDocumento(semFig, plano, base)
  assert.equal((doc.match(/r:embed="rIdSum\d"/g) ?? []).length, 3)
  assert.match(texto(doc), /Figura 1: Pastagem nova\./)
})

test('as linhas de cada assinatura ficam juntas na página', async () => {
  const { comKeepNext } = await import('./montar.ts')
  const doc = montar({ equipe: [{ nome: 'Fiscal Novo', matricula: '0001' }] })
  const nome = corpoTopo(doc).elementos.find((e) => textoDoPar(e.xml) === 'Fiscal Novo')!.xml
  const mat = corpoTopo(doc).elementos.find((e) => textoDoPar(e.xml) === 'Mat. 0001')!.xml
  assert.match(nome, /<w:keepNext\/>/)
  assert.doesNotMatch(mat, /<w:keepNext\/>/)
  assert.equal(comKeepNext('<w:p><w:pPr><w:pStyle w:val="X"/><w:jc w:val="center"/></w:pPr></w:p>'),
    '<w:p><w:pPr><w:pStyle w:val="X"/><w:keepNext/><w:jc w:val="center"/></w:pPr></w:p>')
  assert.equal(comKeepNext('<w:p><w:r/></w:p>'), '<w:p><w:pPr><w:keepNext/></w:pPr><w:r/></w:p>')
})

// A forma da notificação de Paragominas lida de uma foto: quadros em tabela,
// duas seções numeradas e o quadro de assinaturas em tabela no fim.
const celula = (t: string) => `<w:tc><w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p></w:tc>`
const tabela = (...linhas: string[][]) => `<w:tbl>${linhas.map((l) => `<w:tr>${l.map(celula).join('')}</w:tr>`).join('')}</w:tbl>`
const NOTIFICACAO = documento([
  tabela(['NOTIFICAÇÃO', 'Número: 01067']),
  tabela(['03. NOME DO NOTIFICADO:', '04. CPF/CNPJ'], ['Nome Antigo', '000.000.000-00']),
  par('10. DESCRIÇÃO DA OCORRÊNCIA:', { negrito: true }),
  par('Texto do caso antigo descrevendo a ocorrência antiga com bastante detalhe para ser corpo.'),
  par('11. LOCAL DA OCORRÊNCIA (ENDEREÇO COM COORDENADAS)', { negrito: true }),
  par('Fazenda antiga, coordenadas antigas.'),
  tabela(['12. PESSOA RESPONSÁVEL', '14. ASSINATURA DO AGENTE'], ['NOME COMPLETO: Responsável Antigo', 'Agente Antiga']),
  par('1ª via do Bloco - 2ª via do Notificado'),
])

test('notificação: seção termina na tabela, e o quadro de assinaturas fica', () => {
  const plano = planoDoXml(NOTIFICACAO)
  assert.deepEqual(plano.secoes.map((s) => [s.chave, s.ate - s.de]), [['constatacoes', 1], ['localizacao', 1]])
  const doc = montarDocumento(NOTIFICACAO, plano, { ...base, prosa: { constatacoes: 'Descrição nova.', localizacao: 'Local novo.' } })
  const t = texto(doc)
  assert.match(t, /DESCRIÇÃO DA OCORRÊNCIA:\nDescrição nova\./)
  assert.match(t, /LOCAL DA OCORRÊNCIA \(ENDEREÇO COM COORDENADAS\)\nLocal novo\./)
  assert.equal((doc.match(/<w:tbl>/g) ?? []).length, 3, 'as três tabelas continuam')
  assert.ok(!t.includes('caso antigo') && !t.includes('Fazenda antiga'))
  assert.match(doc, /14\. ASSINATURA DO AGENTE/)
})

test('texto fixo editado no papel sai no arquivo, inclusive dentro de tabela', () => {
  const plano = planoDoXml(NOTIFICACAO)
  const ultimo = plano.papeis.length - 1
  const doc = montarDocumento(NOTIFICACAO, plano, { ...base, edicoes: { [`p:${ultimo}`]: '', 't:1:2': 'Nome Novo', 't:1:3': '' } })
  assert.ok(!doc.includes('1ª via do Bloco'), 'parágrafo apagado sai')
  assert.match(doc, /Nome Novo/)
  assert.ok(!doc.includes('Nome Antigo') && !doc.includes('000.000.000-00'))
  assert.equal((doc.match(/<w:tbl>/g) ?? []).length, 3, 'célula esvaziada não derruba a tabela')
})

test('"manter o texto do modelo" deixa a seção de escritório como estava', () => {
  const plano = planoDoXml(RELATORIO)
  const i = plano.secoes.findIndex((s) => s.gabinete)
  const doc = montarDocumento(RELATORIO, plano, { ...base, gabinete: { [i]: { acao: 'manter' } } })
  assert.match(texto(doc), /Histórico do processo antigo, com pareceres e despachos\./)
})
