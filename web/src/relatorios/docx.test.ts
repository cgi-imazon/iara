import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerEstrutura, adivinharCampos, preencher, type Estrutura } from './docx.ts'

const par = (...textos: string[]) =>
  `<w:p><w:r>${textos.map((t) => `<w:t xml:space="preserve">${t}</w:t>`).join('')}</w:r></w:p>`
const doc = (...ps: string[]) => `<?xml version="1.0"?><w:document><w:body>${ps.join('')}</w:body></w:document>`
const texto = (xml: string) => [...xml.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('')

test('linha a preencher vira lacuna, com o rótulo que está antes dela', () => {
  const e = lerEstrutura(doc(par('Autuado: __________')))
  assert.equal(e.lacunas.length, 1)
  assert.equal(e.lacunas[0].rotulo, 'Autuado')
})

test('rótulo e valor na mesma linha: o VALOR é a lacuna, mesmo já preenchido', () => {
  const e = lerEstrutura(doc(par('Motivação: Parecer técnico 101/2024, processo 1903002')))
  assert.equal(e.lacunas.length, 1)
  assert.equal(e.lacunas[0].rotulo, 'Motivação')
  assert.equal(e.lacunas[0].escopo, 'paragrafo')
})

test('⚠ o dado do arquivo de origem não entra na estrutura, nem no texto guardado', () => {
  const e = lerEstrutura(doc(par('Autuado: Fulano de Tal'), par('CPF: 123.456.789-00')))
  const serial = JSON.stringify(e)
  assert.ok(!serial.includes('Fulano'), 'nome do arquivo de origem vazou para a estrutura')
  assert.ok(!serial.includes('123.456'), 'CPF do arquivo de origem vazou para a estrutura')
  // O rótulo é estrutura e fica; a resposta é dado de terceiro e sai.
  assert.ok(e.paragrafos[0].startsWith('Autuado:'), 'o rótulo também sumiu')
})

test('o texto guardado preserva a prosa que não é resposta de campo', () => {
  const e = lerEstrutura(doc(par('Constatou-se supressão de vegetação nativa na área.')))
  assert.equal(e.paragrafos[0], 'Constatou-se supressão de vegetação nativa na área.')
})

test('seção numerada é reconhecida e a lacuna herda a seção', () => {
  const e = lerEstrutura(doc(par('5. DA LOCALIZAÇÃO'), par('Coordenadas: ________')))
  assert.equal(e.secoes.length, 1)
  assert.equal(e.secoes[0].id, '5')
  assert.equal(e.lacunas[0].secao, '5')
})

test('preencher troca a linha pelo valor e preserva o rótulo', () => {
  const xml = doc(par('Autuado: __________'))
  const e = adivinharCampos(lerEstrutura(xml))
  const saida = preencher(xml, e, { autuado_nome: 'Antônio Ferreira da Silva' })
  assert.equal(texto(saida), 'Autuado: Antônio Ferreira da Silva')
})

test('preencher troca o valor antigo, mesmo partido em vários nós pelo Word', () => {
  const xml = doc(par('Motivação: ', 'Parecer téc', 'nico 101/2024'))
  const e = lerEstrutura(xml)
  e.lacunas[0].campo = 'motivacao'
  const saida = preencher(xml, e, { motivacao: 'Alerta PRODES 390424' })
  assert.equal(texto(saida), 'Motivação: Alerta PRODES 390424')
})

test('lacuna sem valor fica como está: linha em branco é resposta honesta', () => {
  const xml = doc(par('Área (ha): __________'))
  const e = adivinharCampos(lerEstrutura(xml))
  const saida = preencher(xml, e, { area_ha: null })
  assert.ok(texto(saida).includes('____'), 'a linha sumiu em vez de continuar em branco')
})

test('duas lacunas no mesmo parágrafo não deslocam uma à outra', () => {
  const xml = doc(par('Início: ______ Término: ______'))
  const e = lerEstrutura(xml)
  assert.equal(e.lacunas.length, 2)
  e.lacunas[0].campo = 'a'
  e.lacunas[1].campo = 'b'
  const saida = preencher(xml, e, { a: '09h14', b: '17h30' })
  assert.equal(texto(saida), 'Início: 09h14 Término: 17h30')
})

test('valor com caractere de XML é escapado e não quebra o documento', () => {
  const xml = doc(par('Observação: ______'))
  const e = lerEstrutura(xml)
  e.lacunas[0].campo = 'obs'
  const saida = preencher(xml, e, { obs: 'área < 20 ha & "sem licença"' })
  assert.ok(saida.includes('&lt;') && saida.includes('&amp;'), 'não escapou')
  assert.ok(!/<w:t[^>]*>[^<]*<[^/w]/.test(saida), 'marcação quebrada')
})

test('o palpite de campo sai do rótulo, e rótulo desconhecido fica sem par', () => {
  const e = adivinharCampos(lerEstrutura(doc(
    par('CPF/CNPJ: ______'),
    par('Coordenadas: ______'),
    par('Cor da porteira: ______'),
  )))
  const porRotulo = Object.fromEntries(e.lacunas.map((l) => [l.rotulo, l.campo]))
  assert.equal(porRotulo['CPF/CNPJ'], 'autuado_cpf_cnpj')
  assert.equal(porRotulo['Coordenadas'], 'coordenadas')
  assert.equal(porRotulo['Cor da porteira'], null)
})
