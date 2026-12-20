// Peças de .docx para teste: XML mínimo na forma que o Word grava.
//
// ⚠ Os testes NÃO usam o relatório real de Paragominas: ele tem nome, CPF e
// coordenada de um processo de verdade, e este repositório vira código aberto.

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export const par = (texto: string, opts: { negrito?: boolean; id?: string } = {}) =>
  `<w:p w14:paraId="${opts.id ?? Math.random().toString(16).slice(2, 10).toUpperCase()}"><w:pPr><w:ind w:firstLine="709"/><w:jc w:val="both"/></w:pPr>` +
  `<w:r>${opts.negrito ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`

export const rotulo = (r: string, valor: string) =>
  `<w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${esc(r)}:</w:t></w:r><w:r><w:t xml:space="preserve"> ${esc(valor)}</w:t></w:r></w:p>`

export const legenda = (n: number, texto: string) =>
  `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Figura ${n}:</w:t></w:r>` +
  `<w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>${esc(texto)}</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p>`

const desenho = (rid: string, id: number) =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="4800000" cy="3600000"/><wp:docPr id="${id}" name="Imagem ${id}"/>` +
  `<a:graphic><a:graphicData><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Imagem ${id}"/></pic:nvPicPr>` +
  `<pic:blipFill><a:blip r:embed="${rid}"><a:extLst><a:ext uri="{X}"/></a:extLst></a:blip></pic:blipFill>` +
  `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4800000" cy="3600000"/></a:xfrm></pic:spPr></pic:pic>` +
  `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`

let id = 10
export const figura = (rid: string) => `<w:p w14:paraId="F1G0000${id}"><w:pPr><w:jc w:val="center"/></w:pPr>${desenho(rid, id++)}</w:p>`

/** O parágrafo das duas fotos lado a lado: caixa de texto e imagem juntas. */
export const figuraComCaixa = (rid: string, texto: string) =>
  `<w:p><w:r><w:drawing><wp:anchor><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>${esc(texto)}</w:t></w:r></w:p>` +
  `</w:txbxContent></wps:txbx></wps:wsp></wp:anchor></w:drawing></w:r>${desenho(rid, id++)}</w:p>`

export const documento = (corpo: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="w" xmlns:r="r" xmlns:wp="wp" xmlns:a="a" xmlns:pic="pic" xmlns:w14="w14">` +
  `<w:body>${corpo.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`

/** O relatório de constatação inteiro, na forma do de Paragominas. */
export const RELATORIO = documento([
  par('Cidade - PA, 16 de junho de 2026.', { negrito: true }), par(''),
  par('RELATÓRIO DE CONSTATAÇÃO Nº 30/2026', { negrito: true }), par(''),
  rotulo('Motivação', 'Parecer técnico nº 1/2024 do processo antigo'), par('Despacho fl. 9 do processo antigo'),
  par('Ordem de Fiscalização Nº 008/2026'), par(''),
  rotulo('Identificação da demanda', 'Constatação de desmatamento PRODES/2020.'), par(''),
  par('1. OBJETIVO', { negrito: true }), par('Texto do caso antigo sobre o objetivo, com o nome do proprietário antigo.'), par(''),
  par('2. DAS CONSTATAÇÕES', { negrito: true }), par(''),
  par('2.1 CONSTATAÇÕES INICIAIS'), par('Histórico do processo antigo, com pareceres e despachos.'),
  par('2.2 CONSTATAÇÕES POR SENSORIAMENTO REMOTO'), par('Análise de satélite do caso antigo.'), figura('rId8'), legenda(1, 'Mapa antigo'),
  par('2.3 CONSTATAÇÕES IN LOCO'), par('A equipe chegou ao imóvel antigo e viu pastagem.'),
  figura('rId9'), legenda(2, 'Pastagem antiga'), figura('rId10'), legenda(3, 'Outra foto antiga'),
  par('4. CONSIDERAÇÕES FINAIS', { negrito: true }), par('Conclusão do caso antigo, com encaminhamento ao gabinete.'), par(''),
  par('Fulana de Tal', { negrito: true }), par('Agente de Fiscalização'), par('Mat. 1128452'), par(''),
  par('Beltrano de Tal', { negrito: true }), par('Agente de Fiscalização'), par('Mat. 1131345'),
])

export const RELS = `<?xml version="1.0"?><Relationships xmlns="x">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  ['rId8', 'rId9', 'rId10'].map((r, i) => `<Relationship Id="${r}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.jpeg"/>`).join('') +
  `</Relationships>`
