import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { docxDoPapel, documentoDoPapel, type PapelLido, type ImagemRecortada } from './converter.ts'
import { planoDoXml, montarDocumento, corpoTopo, textoDoPar } from './montar.ts'

// O que a leitura de um PDF de relatório devolve, na forma do prompt modelo-v1.
const T = (t: string, b = false, o: object = {}) => ({ tipo: 'texto' as const, partes: [{ t, b }], ...o })
const PAPEL: PapelLido = {
  fonte: 'Arial', tamanho: 11,
  blocos: [
    { tipo: 'imagem', pagina: 1, caixa: [0.42, 0.03, 0.58, 0.1], o_que: 'brasão' },
    T('SECRETARIA MUNICIPAL DE MEIO AMBIENTE', true, { alinhar: 'centro' }),
    T('Cidade - PA, 09 de maio de 2026.', false, { alinhar: 'direita' }),
    T('RELATÓRIO DE CONSTATAÇÃO Nº 12/2026', true, { alinhar: 'centro' }),
    { tipo: 'texto', partes: [{ t: 'Motivação:', b: true }, { t: ' denúncia do caso antigo.' }] },
    T('1. OBJETIVO', true),
    T('Texto do objetivo do caso antigo, com mais de quarenta letras para ser corpo.', false, { recuo: true, alinhar: 'justificado' }),
    T('2. CONSTATAÇÕES IN LOCO', true),
    T('A equipe do caso antigo chegou ao local e viu o que viu, com bastante texto aqui.', false, { recuo: true }),
    { tipo: 'imagem', pagina: 2, caixa: [0.1, 0.3, 0.48, 0.55], o_que: 'foto' },
    { tipo: 'imagem', pagina: 2, caixa: [0.52, 0.31, 0.9, 0.56], o_que: 'foto' },
    { tipo: 'texto', partes: [{ t: 'Figura 1:', b: true }, { t: ' Pasto antigo', i: true }, { t: '.' }], alinhar: 'centro' },
    { tipo: 'imagem', pagina: 2, caixa: [0.2, 0.6, 0.8, 0.9], o_que: 'foto' },
    { tipo: 'texto', partes: [{ t: 'Figura 2:', b: true }, { t: ' Esteira antiga', i: true }, { t: '.' }], alinhar: 'centro' },
    { tipo: 'tabela', linhas: [['Coordenada', 'Área'], ['2°S 47°O', '9 ha']] },
    T('3. CONSIDERAÇÕES FINAIS', true),
    T('Conclusão do caso antigo, que também precisa ter um tamanho razoável aqui.', false, { recuo: true }),
    { tipo: 'vazio' },
    T('Fulana Antiga', true, { alinhar: 'centro' }),
    T('Agente de Fiscalização', false, { alinhar: 'centro' }),
    T('Mat. 1234567', false, { alinhar: 'centro' }),
  ],
}
const img = (largura: number, altura: number): ImagemRecortada => ({ bytes: new Uint8Array([1, 2, 3]), ext: 'jpeg', largura, altura })
const IMAGENS = PAPEL.blocos.map((b) => (b.tipo === 'imagem' ? img(800, 600) : null))

test('o plano entende o Word que sai de um PDF lido', () => {
  const { xml } = documentoDoPapel(PAPEL, IMAGENS)
  const p = planoDoXml(xml)
  assert.deepEqual(p.secoes.map((s) => s.chave), ['objetivo', 'constatacoes', 'conclusoes'])
  assert.ok(p.data != null && p.titulo != null)
  assert.deepEqual(p.rotulos.map((r) => r.chave), ['motivacao'])
  assert.ok(p.assinatura, 'achou o bloco de assinaturas')
  // duas fotos na mesma faixa viram UMA figura com duas imagens; o brasão do
  // topo fica fora das figuras
  assert.deepEqual(p.figuras.map((f) => [f.imagens, f.campo, f.legenda != null]), [[2, true, true], [1, true, true]])
})

test('formatação por trecho: rótulo em negrito, legenda em itálico', () => {
  const { xml } = documentoDoPapel(PAPEL, IMAGENS)
  assert.match(xml, /<w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">Motivação:<\/w:t>/)
  assert.match(xml, /<w:i\/><w:iCs\/><\/w:rPr><w:t xml:space="preserve"> Pasto antigo<\/w:t>/)
  assert.match(xml, /<w:tbl>/)
})

test('imagem sem recorte não deixa figura vazia nem relação sem arquivo', () => {
  const { xml, midias } = documentoDoPapel(PAPEL, PAPEL.blocos.map(() => null))
  assert.equal(midias.length, 0)
  assert.ok(!/r:embed/.test(xml))
})

test('o .docx empacotado abre e o caminho de montagem troca o caso antigo', async () => {
  const bytes = await docxDoPapel(PAPEL, IMAGENS)
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  assert.ok(zip.file('word/media/papel-1.jpeg'))
  assert.match(await zip.file('word/styles.xml')!.async('string'), /w:ascii="Arial"/)
  const doc = montarDocumento(xml, planoDoXml(xml), {
    data: '05 de outubro de 2026', numero: '31', rotulos: { motivacao: 'Ordem 014/2026' },
    prosa: { objetivo: 'Objetivo novo.', constatacoes: 'Constatação nova.', conclusoes: 'Conclusão nova.' },
    gabinete: {}, figurasGabinete: {}, fotos: [{ relId: 'rIdX', largura: 4, altura: 3, legenda: 'Foto nova' }],
    equipe: [{ nome: 'Fiscal Novo', matricula: '1' }],
  })
  const t = corpoTopo(doc).elementos.map((e) => textoDoPar(e.xml)).join('\n')
  for (const antigo of ['caso antigo', 'Pasto antigo', 'Esteira antiga', 'Fulana Antiga', '1234567']) assert.ok(!t.includes(antigo), `sobrou "${antigo}"`)
  assert.match(t, /Figura 1: Foto nova\./)
  assert.match(t, /Fiscal Novo/)
})
