// O rascunho de demonstração do tour da aba Relatórios.
//
// O tour (TourRelatorios.tsx) passa pela Bancada DE VERDADE, com os mesmos
// botões e o mesmo papel, mas alimentada por isto aqui: ocorrências, fotos,
// áudio, nota, papel, modelo e texto redigido, todos fictícios e todos na
// memória do navegador. Pedido do Flávio (08/10): o tour é só demonstração, a
// pessoa não cria nada e não grava nada.
//
// Por que a Bancada real com dados de mentira, e não uma réplica desenhada só
// para o tour: a réplica envelhece calada. No dia em que um botão mudar de
// lugar na Bancada, o tour continuaria apontando o lugar antigo, e ninguém
// perceberia (é o risco que o próprio simulador anotou na opção A).
//
// ⚠ O que impede a gravação é estrutural, não disciplina:
//  1. A Bancada escolhe UMA vez, ao montar, de onde vêm as idas ao servidor
//     (`ApiDaBancada`). Na demonstração, a fonte é `apiDaDemonstracao`, que
//     não importa o Supabase: não há caminho daqui até o banco, o storage ou a
//     `relatorio-ia`. Há teste que confere os imports deste arquivo.
//  2. Se algum dia um caminho escapar disso, as funções que gravam em `api.ts`
//     recusam enquanto o tour estiver aberto (`abrirDemonstracao`).
//
// ⚠ Este arquivo não pode importar valor de `api.ts` nem de `../supabase.ts`:
// só tipo. Os testes rodam no Node sem as variáveis do Supabase, e é isso que
// também prova que a demonstração não alcança o cliente.

import JSZip from 'jszip'
import type * as Servidor from './api.ts'
import type { Peca, ResumoOc } from './api.ts'
import type { Ocorrencia } from '../dados.ts'
import type { Campo, ModeloRelatorio, Relatorio } from './tipos.ts'
import type { FatoCitado } from './fontes.ts'
import type { Pacote, LinhaRegistro } from './razao.ts'
import { semMarcas } from './fontes.ts'
import { gms } from './razao.ts'
import type { Modelo } from './modelos/tipos.ts'

/** Tudo o que a Bancada pede ao servidor. A tipagem obriga a demonstração a
 *  responder por cada uma: se a Bancada passar a chamar uma função nova de
 *  `api.ts`, o `tsc` acusa aqui antes de a demonstração cair no banco. */
export type ApiDaBancada = Pick<typeof Servidor,
  | 'campos' | 'baixarModelo' | 'carregarPacote' | 'fotosDasOcorrencias' | 'miniaturas' | 'conteudoDaOcorrencia'
  | 'leiturasFeitas' | 'definirOcorrencias' | 'salvarCampo' | 'salvarCampos' | 'criarRelatorio' | 'atualizarRelatorio' | 'semearCampos'
  | 'marcarExportado' | 'lembrarNoModelo' | 'guardarMapaNoModelo' | 'chamarIA' | 'gerarRelatorio' | 'baixar'
  | 'converterModelo' | 'relerModelo' | 'arquivoDoModelo' | 'criarModelo' | 'estruturaDoDocx'>

/** Em que ponto do caminho o rascunho de demonstração está. Cada passo do
 *  tour mostra a Bancada num destes estados. */
export type Etapa = 'sem-modelo' | 'com-modelo' | 'marcada' | 'processada'

// ------------------------------------------------------------ os dados --
// Tudo fictício: nome, CAR, número de documento, matrícula e lugar. Nada
// aqui veio de processo de verdade.
export const ID_DEMONSTRACAO = 'demonstracao'
const OC1 = 'demonstracao-oc-1', OC2 = 'demonstracao-oc-2', OC3 = 'demonstracao-oc-3'
const PONTO: [number, number] = [-47.35, -2.99]
const AUTOR = { nome: 'Fiscal de Exemplo', matricula: '000000' }

export const MODELO_DEMONSTRACAO: ModeloRelatorio = {
  id: 'demonstracao-modelo', nome: 'Relatório de constatação (exemplo)', formato: 'docx',
  caminho_arquivo: 'demonstracao/relatorio-de-exemplo.docx', estrutura: { secoes: [], lacunas: [] }, versao: 1,
}

const oc = (id: string, titulo: string, quando: string, car: string, ordem: string): Ocorrencia => ({
  id, titulo, alerta_id: null, cod_imovel: car, ordem_fiscalizacao: ordem, status: 'concluida',
  criado_em_dispositivo: quando, recebido_em: quando, autor: AUTOR,
})
export const OCORRENCIAS_DEMONSTRACAO: Ocorrencia[] = [
  oc(OC1, 'Desmatamento', '2026-09-16T12:26:00Z', 'PA-0000000-EXEMPLO000001', '012/2026'),
  oc(OC2, 'Queimada', '2026-09-22T14:10:00Z', 'PA-0000000-EXEMPLO000002', '014/2026'),
  oc(OC3, 'Exploração madeireira', '2026-10-01T13:05:00Z', 'PA-0000000-EXEMPLO000003', '015/2026'),
]

const FICHAS: Record<string, { tipo: string; endereco: string; area: number; descricao: string }> = {
  [OC1]: { tipo: 'desmatamento', endereco: 'Vicinal 12, Fazenda Boa Esperança (fictícia)', area: 4.8, descricao: 'Área aberta recente, com restos de queimada.' },
  [OC2]: { tipo: 'queimada', endereco: 'Vicinal 7, Sítio Igarapé Claro (fictício)', area: 2.1, descricao: 'Fogo em pasto, perto da mata.' },
  [OC3]: { tipo: 'exploracao_madeireira', endereco: 'Ramal do Km 40 (fictício)', area: 1.3, descricao: 'Toras empilhadas à beira do ramal.' },
}

// Uma "foto" desenhada aqui mesmo: nenhuma imagem é buscada fora do navegador.
const svg = (corpo: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${corpo}</svg>`)}`
const foto = (ceu: string, chao: string, faixa: string) => svg(
  `<rect width="400" height="300" fill="${ceu}"/><path d="M0 170 Q100 140 200 165 T400 155 V300 H0Z" fill="${faixa}"/>` +
  `<path d="M0 210 Q120 190 230 215 T400 205 V300 H0Z" fill="${chao}"/>` +
  `<rect x="10" y="266" width="196" height="24" rx="5" fill="rgba(0,0,0,.45)"/>` +
  `<text x="20" y="283" font-family="sans-serif" font-size="14" fill="#fff">foto de demonstração</text>`)
const PAPEL = svg(
  `<rect width="400" height="300" fill="#e9e4d6"/><rect x="70" y="18" width="260" height="270" fill="#fff"/>` +
  `<text x="200" y="48" font-family="serif" font-size="15" text-anchor="middle" fill="#233c31">TERMO DE EMBARGO</text>` +
  [70, 92, 114, 136, 158, 180, 202].map((y) => `<rect x="92" y="${y}" width="${y % 44 ? 216 : 170}" height="6" rx="3" fill="#cfd4cf"/>`).join('') +
  `<text x="200" y="262" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#8a948d">papel de demonstração</text>`)

type Reg = LinhaRegistro & { url: string | null }
const reg = (id: string, ocorrencia_id: string, tipo: Reg['tipo'], capturado_em: string, texto: string | null, url: string | null,
  extra: Partial<Reg> = {}): Reg =>
  ({ id, ocorrencia_id, tipo, texto, capturado_em, url, lonlat: tipo === 'foto' ? PONTO : null, origem_coordenada: 'camera', ...extra })

const REGISTROS: Reg[] = [
  reg('demonstracao-r1', OC1, 'foto', '2026-09-16T12:26:00Z', 'Área aberta com solo exposto', foto('#cfe0e6', '#9c7b55', '#3e6659')),
  reg('demonstracao-r2', OC1, 'foto', '2026-09-16T12:31:00Z', 'Restos de vegetação queimada', foto('#d8dccf', '#5b4a3a', '#6f7c5a')),
  reg('demonstracao-r3', OC1, 'audio', '2026-09-16T12:40:00Z', null, null),
  reg('demonstracao-r4', OC1, 'nota', '2026-09-16T12:45:00Z', 'O proprietário não estava. O vizinho relatou que o corte foi há uns dois meses.', null),
  reg('demonstracao-r5', OC1, 'documento', '2026-09-16T13:05:00Z', null, PAPEL, { tipo_documento: 'termo_embargo', numero_documento: '123/2026' }),
  reg('demonstracao-r6', OC2, 'foto', '2026-09-22T14:12:00Z', 'Pasto queimado na borda da mata', foto('#e4d9c8', '#4a3b30', '#7a6a4a')),
  reg('demonstracao-r7', OC2, 'nota', '2026-09-22T14:20:00Z', 'Fogo apagado. Sem gente no local.', null),
  reg('demonstracao-r8', OC3, 'foto', '2026-10-01T13:06:00Z', 'Toras empilhadas à beira do ramal', foto('#d6e2d8', '#8a6a44', '#4d6b4f')),
  reg('demonstracao-r9', OC3, 'audio', '2026-10-01T13:15:00Z', null, null),
]

const TRANSCRICAO = 'Chegamos ao ponto do alerta. Área aberta de uns cinco hectares, com fogo recente e toco no chão.'

const horaDe = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem', hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date(iso)).replace(':', 'h')

export const RESUMOS_DEMONSTRACAO: Map<string, ResumoOc> = new Map(OCORRENCIAS_DEMONSTRACAO.map((o) => {
  const f = FICHAS[o.id], rs = REGISTROS.filter((g) => g.ocorrencia_id === o.id)
  const n = (t: string) => rs.filter((g) => g.tipo === t).length
  return [o.id, { area: f.area, endereco: f.endereco, tipo: f.tipo, docs: n('documento'), audios: n('audio'), fotos: n('foto'), notas: n('nota') }]
}))

/** O relatório como a lista o devolveria, em cada etapa do tour. */
/** `fixo`: a secretaria tem modelo fixo (`modelos/`), e o rascunho não usa
 *  modelo subido: a Bancada abre direto no papel dela. */
export function relatorioDaDemonstracao(etapa: Etapa, fixo = false): Relatorio & { ocorrencias: string[] } {
  const agora = new Date().toISOString()
  const comModelo = !fixo && etapa !== 'sem-modelo'
  return {
    id: ID_DEMONSTRACAO, nome: 'Exemplo: Fazenda Boa Esperança, setembro', estado: 'rascunho',
    modelo_id: comModelo ? MODELO_DEMONSTRACAO.id : null, modelo_versao: comModelo ? 1 : null,
    criado_em: agora, atualizado_em: agora, processado_em: etapa === 'processada' ? agora : null,
    ocorrencias: etapa === 'marcada' || etapa === 'processada' ? [OC1] : [],
  }
}

// --------------------------------------------------- o texto redigido --
// Na forma que a `relatorio-ia` devolve (redacao-v2): o texto marcado com o
// número dos fatos ao fim de cada frase, e a lista dos fatos numerados.
const F = (n: number, chave: string, valor: string, procedencia: FatoCitado['procedencia'], de: string, registro: string | null = null): FatoCitado =>
  ({ n, chave, valor, procedencia, de, registro, ocorrencia: OC1 })
const coordenada = gms(PONTO[0], PONTO[1])
const PROSA: Record<string, { marcado: string; fatos: FatoCitado[] }> = {
  objetivo: {
    marcado: 'Atender à Ordem de Fiscalização nº 012/2026 e verificar em campo o desmatamento registrado no imóvel de CAR final EXEMPLO000001. [[1,2,4]] A vistoria foi feita em 16/09/2026. [[3]]',
    fatos: [F(1, 'ordem_de_fiscalizacao', '012/2026', 'mediu', 'ficha da ocorrência'),
      F(2, 'categoria_da_ocorrencia', 'desmatamento', 'mediu', 'categoria escolhida no aparelho'),
      F(3, 'data_da_vistoria', '16/09/2026', 'mediu', 'hora do aparelho'),
      F(4, 'car_do_imovel', 'PA-0000000-EXEMPLO000001', 'mediu', 'CAR registrado na ocorrência')],
  },
  localizacao: {
    marcado: `O ponto vistoriado fica na Vicinal 12, Fazenda Boa Esperança, nas coordenadas ${coordenada}. [[1,2]]`,
    fatos: [F(1, 'endereco_de_acesso', FICHAS[OC1].endereco, 'mediu', 'endereço da ficha'),
      F(2, 'coordenada_do_ponto', coordenada, 'mediu', 'GPS da ficha')],
  },
  constatacoes: {
    marcado: 'A equipe chegou ao local às 09h26 e fotografou a área aberta, com solo exposto e restos de vegetação queimada. [[1,2,3]] A área estimada na ficha é de 4,8 ha. [[4]]\n\n' +
      'Segundo relatado em campo, o corte teria ocorrido há cerca de dois meses, e o proprietário não estava no local. [[5,6]]',
    fatos: [F(1, 'hora_do_primeiro_registro_no_local', '09h26min', 'mediu', 'primeiro registro a menos de 1,5 km do ponto da ficha', 'demonstracao-r1'),
      F(2, 'foto_das_09h26', 'Área aberta com solo exposto', 'mediu', 'foto com hora e GPS do aparelho', 'demonstracao-r1'),
      F(3, 'foto_das_09h31', 'Restos de vegetação queimada', 'mediu', 'foto com hora e GPS do aparelho', 'demonstracao-r2'),
      F(4, 'area_estimada_na_ficha_ha', '4,8', 'mediu', 'área estimada pelo fiscal na ficha'),
      F(5, 'nota_de_campo_das_09h45', REGISTROS[3].texto!, 'relatado', 'nota digitada pelo fiscal', 'demonstracao-r4'),
      F(6, 'transcricao_do_audio_das_09h40', TRANSCRICAO, 'relatado', 'áudio gravado em campo, transcrito', 'demonstracao-r3')],
  },
  conclusoes: {
    marcado: 'Foi lavrado o termo de embargo nº 123/2026 sobre a área de 4,8 ha vistoriada. [[1,2]]',
    fatos: [F(1, 'documento_lavrado_termo_de_embargo', 'termo de embargo nº 123/2026', 'leu', 'lido da foto do papel', 'demonstracao-r5'),
      F(2, 'area_estimada_na_ficha_ha', '4,8', 'mediu', 'área estimada pelo fiscal na ficha')],
  },
}

/** Os campos do rascunho depois de processar: as quatro seções redigidas, à
 *  espera de leitura, e a transcrição do áudio. Objetos novos a cada chamada,
 *  porque a Bancada mexe nos que recebe. */
function camposProcessados(): Campo[] {
  const prosa = Object.entries(PROSA).map(([chave, p]): Campo => ({
    chave, escolhido: null, valor_manual: null, aprovado: false,
    candidatos: [{ valor: semMarcas(p.marcado), procedencia: 'redigiu', de: 'redigido pela IA com os fatos desta seção', marcado: p.marcado, fatos: p.fatos.map((f) => ({ ...f })) }],
  }))
  return [...prosa, { chave: 'transcricao', escolhido: null, valor_manual: null, aprovado: false,
    candidatos: [{ valor: TRANSCRICAO, procedencia: 'leu', de: 'áudio transcrito', fonte_id: 'demonstracao-r3' }] }]
}

/** Depois de processar, no modelo fixo: cada seção de prosa do papel da
 *  secretaria com o primeiro exemplo do guia do redator (já anonimizado por
 *  substituição), à espera de aprovação. Só demonstração: nada foi redigido. */
function camposProcessadosFixo(m: Modelo): Campo[] {
  return Object.entries(m.slots).filter(([, s]) => s.tipo === 'prosa' && !!s.guia).map(([chave, s]): Campo => {
    const texto = s.guia!.exemplos[0] ?? 'Texto de exemplo, redigido pela IA a partir dos fatos das ocorrências.'
    return { chave, escolhido: null, valor_manual: null, aprovado: false,
      candidatos: [{ valor: texto, procedencia: 'redigiu', de: 'exemplo da demonstração', marcado: `${texto} [[1]]`,
        fatos: [F(1, 'exemplo_da_demonstracao', 'texto de exemplo do papel desta secretaria', 'mediu', 'demonstração')] }] }
  })
}

// ---------------------------------------------------- o papel de exemplo --
// Um relatório de constatação ANTERIOR, preenchido, como o que a secretaria
// sobe (o modelo é sempre um relatório velho: ver `plano.ts`). Montado aqui
// mesmo, num .docx mínimo, para o tour não baixar arquivo de ninguém.
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const par = (texto: string, o: { negrito?: boolean; centro?: boolean; recuo?: boolean } = {}) =>
  `<w:p><w:pPr>${o.recuo ? '<w:ind w:firstLine="709"/>' : ''}<w:jc w:val="${o.centro ? 'center' : 'both'}"/></w:pPr>` +
  (texto ? `<w:r>${o.negrito ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(texto)}</w:t></w:r>` : '') + '</w:p>'
const rotulo = (r: string, v: string) =>
  `<w:p><w:pPr><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${esc(r)}:</w:t></w:r><w:r><w:t xml:space="preserve"> ${esc(v)}</w:t></w:r></w:p>`
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

function documentoDeExemplo(): string {
  const corpo = [
    par('SECRETARIA MUNICIPAL DE MEIO AMBIENTE (EXEMPLO)', { negrito: true, centro: true }), par(''),
    par('Município de Exemplo - PA, 10 de agosto de 2026.', { negrito: true }), par(''),
    par('RELATÓRIO DE CONSTATAÇÃO Nº 30/2026', { negrito: true, centro: true }), par(''),
    rotulo('Motivação', 'Ordem de Fiscalização Nº 001/2026, do caso anterior'),
    rotulo('Identificação da demanda', 'Constatação de queimada.'), par(''),
    par('1. OBJETIVO', { negrito: true }), par('Texto do relatório anterior sobre o objetivo da vistoria.', { recuo: true }), par(''),
    par('2. LOCALIZAÇÃO E ACESSO', { negrito: true }), par('Texto do relatório anterior sobre o acesso à área.', { recuo: true }), par(''),
    par('3. CONSTATAÇÕES IN LOCO', { negrito: true }), par('Texto do relatório anterior sobre o que a equipe viu em campo.', { recuo: true }), par(''),
    par('4. CONSIDERAÇÕES FINAIS', { negrito: true }), par('Texto do relatório anterior com o encaminhamento do caso.', { recuo: true }), par(''),
    par('Fiscal Anterior', { negrito: true, centro: true }), par('Agente de Fiscalização', { centro: true }), par('Mat. 000001', { centro: true }),
  ]
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${corpo.join('')}` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>'
}

let docx: Promise<ArrayBuffer> | null = null
/** O .docx do modelo de exemplo, gerado uma vez por visita. */
export function docxDeExemplo(): Promise<ArrayBuffer> {
  docx ??= (async () => {
    const z = new JSZip()
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
    z.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
      '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>')
    z.file('word/document.xml', documentoDeExemplo())
    return z.generateAsync({ type: 'arraybuffer' })
  })()
  return docx
}
/** Só o XML do corpo, para o teste conferir que o plano entende o papel. */
export const xmlDeExemplo = documentoDeExemplo

// ------------------------------------------------------- a fonte da Bancada --
const nada = async () => {}
const recusar = (oQue: string) => async (): Promise<never> => {
  throw new Error(`Na demonstração, ${oQue}: nada sai do navegador.`)
}
const pecaDe = (g: Reg): Peca => ({ id: g.id, ocorrencia_id: g.ocorrencia_id, tipo: g.tipo as Peca['tipo'], hora: horaDe(g.capturado_em), quando: g.capturado_em,
  texto: g.texto ?? null, url: g.url, tipo_documento: g.tipo_documento ?? null, numero: g.numero_documento ?? null })

/**
 * A fonte da Bancada no tour: lê da memória e "grava" em lugar nenhum.
 *
 * As gravações respondem como se tivessem dado certo, de propósito: a Bancada
 * grava a seleção ao abrir um rascunho, e um "não salvo: tente de novo" no
 * meio do tour assustaria quem só está olhando. O que a pessoa vê de "salvo
 * às" é o relógio da demonstração, que some junto com ela.
 */
export function apiDaDemonstracao(etapa: Etapa, fixo: Modelo | null = null): ApiDaBancada {
  return {
    campos: async () => (etapa === 'processada' ? (fixo ? camposProcessadosFixo(fixo) : camposProcessados()) : []),
    baixarModelo: () => docxDeExemplo(),
    carregarPacote: async (ids) => ({
      ocorrencias: OCORRENCIAS_DEMONSTRACAO.filter((o) => ids.includes(o.id))
        .map((o) => ({ id: o.id, titulo: o.titulo, ordem_fiscalizacao: o.ordem_fiscalizacao, alerta_id: null, cod_imovel: o.cod_imovel, criado_em_dispositivo: o.criado_em_dispositivo, autor: AUTOR })),
      constatacoes: ids.filter((id) => FICHAS[id]).map((id) => ({ ocorrencia_id: id, descricao: FICHAS[id].descricao, tipo_dano: FICHAS[id].tipo,
        area_estimada_ha: FICHAS[id].area, endereco: FICHAS[id].endereco, bairro: null, cep: null, lonlat: PONTO,
        criado_em_dispositivo: OCORRENCIAS_DEMONSTRACAO.find((o) => o.id === id)!.criado_em_dispositivo })),
      registros: REGISTROS.filter((g) => ids.includes(g.ocorrencia_id)).map(({ url: _u, ...g }) => g),
      autuados: [],
    } satisfies Pacote),
    fotosDasOcorrencias: async (ids) => REGISTROS.filter((g) => g.tipo === 'foto' && ids.includes(g.ocorrencia_id))
      .map((g) => ({ id: g.id, ocorrencia_id: g.ocorrencia_id, texto: g.texto ?? null, hora: horaDe(g.capturado_em), quando: g.capturado_em, url: g.url!, caminho: g.id })),
    miniaturas: async (ids) => new Map(ids.map((id) => [id, REGISTROS.filter((g) => g.tipo === 'foto' && g.ocorrencia_id === id).map((g) => g.url!)])),
    conteudoDaOcorrencia: async (id) => REGISTROS.filter((g) => g.ocorrencia_id === id).map(pecaDe),
    leiturasFeitas: async () => new Set<string>(),
    definirOcorrencias: nada,
    salvarCampo: nada,
    salvarCampos: nada,
    atualizarRelatorio: nada,
    semearCampos: nada,
    marcarExportado: nada,
    lembrarNoModelo: nada,
    guardarMapaNoModelo: nada,
    criarRelatorio: async () => ID_DEMONSTRACAO,
    chamarIA: async () => ({ ok: true, simulado: true, custo_centavos: 0 }),
    baixar: () => {},
    gerarRelatorio: recusar('exportar não baixa arquivo'),
    converterModelo: recusar('nenhum modelo é guardado'),
    relerModelo: recusar('nenhum modelo é lido de novo'),
    arquivoDoModelo: recusar('nenhum arquivo é baixado'),
    criarModelo: recusar('nenhum modelo é guardado'),
    estruturaDoDocx: recusar('nenhum arquivo é lido'),
  }
}
