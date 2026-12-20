// As idas ao servidor do relatório. Nada de regra aqui: regra está em
// `razao.ts` e `docx.ts`, que são puros e têm teste.

import JSZip from 'jszip'
import { supabase } from '../supabase.ts'
import { pontoDe, type Geo } from '../ponto.ts'
import type { Campo, ModeloRelatorio, Relatorio } from './tipos.ts'
import type { Pacote } from './razao.ts'
import { lerEstrutura, adivinharCampos, preencher, type Estrutura } from './docx.ts'
import { planoDoXml, montarDocumento, registrarImagens, imagensOrfas, type Conteudo, type FotoNoPapel } from './montar.ts'
import type { FotoDoRelatorio, Decisao } from './PapelReal.tsx'
import type { Plano } from './plano.ts'
import { docxDoPapel, type PapelLido, type ImagemRecortada } from './converter.ts'
import { iaEscolhida, type EscolhaIA } from './ia.ts'
import type { MapaDeSecoes } from './plano.ts'
import { juntarCandidatos } from './juntar.ts'

const ponto = pontoDe

// ------------------------------------------------------------ demonstração --
// ⚠ Enquanto o tour da aba estiver aberto, NADA grava. O tour passa pela
// Bancada de verdade alimentada por `demonstracao.ts`, que nem importa o
// Supabase; isto aqui é a segunda trava, no ponto mais baixo que o relatório
// tem: se algum dia um caminho da Bancada escapar da fonte de demonstração,
// a gravação é recusada aqui, antes de virar requisição. Pedido do Flávio
// (08/10): o tour é só demonstração.
//
// Contador, e não booleano: o StrictMode monta, desmonta e monta de novo, e
// cada abertura só fecha a si mesma. Quem abre é o `TourRelatorios`, ao
// montar, e quem fecha é a limpeza do mesmo efeito: fechar o tour, por
// qualquer caminho, tira a trava.
let demonstracoesAbertas = 0

/** Liga a trava de demonstração; devolve a função que a desliga (uma vez só). */
export function abrirDemonstracao(): () => void {
  demonstracoesAbertas++
  let aberta = true
  return () => { if (aberta) { aberta = false; demonstracoesAbertas-- } }
}
export const emDemonstracao = () => demonstracoesAbertas > 0

/** Primeira linha de toda função que grava no banco, no storage ou chama a IA.
 *  Há teste que confere que nenhuma delas ficou sem. */
function semGravarNaDemonstracao(oQue: string) {
  if (demonstracoesAbertas > 0) throw new Error(`Demonstração aberta: ${oQue} não grava nada.`)
}

// ---------------------------------------------------------------- modelos --
export async function listarModelos(): Promise<ModeloRelatorio[]> {
  const { data } = await supabase.from('modelo_relatorio')
    .select('id, nome, formato, caminho_arquivo, estrutura, versao')
    .order('criado_em', { ascending: false })
  return (data ?? []) as ModeloRelatorio[]
}

const EXTENSAO: Record<string, 'docx' | 'pdf' | 'imagem'> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/pdf': 'pdf',
  'image/jpeg': 'imagem', 'image/png': 'imagem', 'image/webp': 'imagem',
}
/** O que o seletor de arquivo aceita. HEIC fica de fora: o navegador não
 *  desenha, e sem desenhar não há como recortar o brasão e as fotos. */
export const ACEITA = '.docx,.pdf,.jpg,.jpeg,.png,.webp'

export const formatoDe = (arquivo: File): 'docx' | 'pdf' | 'imagem' | null => {
  if (EXTENSAO[arquivo.type]) return EXTENSAO[arquivo.type]
  const n = arquivo.name.toLowerCase()
  return n.endsWith('.docx') ? 'docx' : n.endsWith('.pdf') ? 'pdf' : /\.(jpe?g|png|webp)$/.test(n) ? 'imagem' : null
}

/** Lê a estrutura de um .docx no próprio navegador.
 *
 *  ⚠ ISTO NÃO SAI DA MÁQUINA. O arquivo da secretaria pode ser um relatório
 *  real, preenchido, com nome e CPF de terceiros. Ler aqui é o que permite
 *  prometer que o conteúdo dele não vai para lugar nenhum. PDF e imagem não
 *  têm esse caminho: eles precisam de modelo de visão, e por isso o aviso é
 *  diferente para eles. */
export async function estruturaDoDocx(arquivo: File): Promise<{ estrutura: Estrutura; xml: string }> {
  const zip = await JSZip.loadAsync(await arquivo.arrayBuffer())
  const parte = zip.file('word/document.xml')
  if (!parte) throw new Error('este .docx não tem word/document.xml: o arquivo está corrompido ou não é Word')
  const xml = await parte.async('string')
  return { estrutura: adivinharCampos(lerEstrutura(xml)), xml }
}

/** Word com página da web dentro (altChunk) não entra como modelo: o
 *  `docx-preview` desenharia esse HTML, e HTML de fora roda na página do
 *  Iara com a sessão de quem abriu (revisão de 20/10/2026, WEB-01). Relatório
 *  de secretaria não usa isso; se um dia usar, salvar de novo como .docx comum
 *  resolve. */
async function recusarHtmlEmbutido(arquivo: File) {
  const zip = await JSZip.loadAsync(await arquivo.arrayBuffer())
  const rels = await zip.file('word/_rels/document.xml.rels')?.async('string') ?? ''
  const corpo = await zip.file('word/document.xml')?.async('string') ?? ''
  if (/relationships\/aFChunk/i.test(rels) || /<w:altChunk\b/.test(corpo)) {
    throw new Error('este Word tem uma página da web embutida e não pode ser usado como modelo; abra no Word e salve de novo como .docx comum')
  }
}

/** O Storage recusa chave com acento, "º" e afins ("Invalid key"), e nome de
 *  relatório de secretaria tem os dois. O nome legível fica no banco. */
export const chaveSegura = (nome: string) =>
  nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-120)

export async function criarModelo(
  tenantId: string, nome: string, arquivo: File, estrutura: Estrutura,
): Promise<ModeloRelatorio> {
  semGravarNaDemonstracao('criar modelo')
  const formato = formatoDe(arquivo) ?? 'pdf'
  if (formato === 'docx') await recusarHtmlEmbutido(arquivo)
  const caminho = `${tenantId}/${crypto.randomUUID()}-${chaveSegura(arquivo.name)}`
  const { error: erroUp } = await supabase.storage.from('modelos').upload(caminho, arquivo)
  if (erroUp) throw new Error(`não consegui guardar o arquivo: ${erroUp.message}`)

  const { data, error } = await supabase.from('modelo_relatorio')
    .insert({ tenant_id: tenantId, nome, formato, caminho_arquivo: caminho, estrutura })
    .select('id, nome, formato, caminho_arquivo, estrutura, versao').single()
  if (error) throw new Error(error.message)
  return data as ModeloRelatorio
}

/**
 * PDF ou foto do papel vira modelo Word, e daí em diante é igual a quem subiu
 * Word (ver `converter.ts`). O original fica guardado ao lado, para auditoria.
 *
 * `existente`: modelo antigo, guardado como PDF ou foto antes de a conversão
 * existir. A linha é a mesma; passa a apontar para o Word.
 */
export async function converterModelo(
  tenantId: string, arquivo: File, nome: string, existente?: ModeloRelatorio,
): Promise<{ modelo: ModeloRelatorio; custo_centavos: number; simulado: boolean }> {
  semGravarNaDemonstracao('converter modelo')
  const formato = formatoDe(arquivo)
  if (formato !== 'pdf' && formato !== 'imagem') throw new Error('só PDF e foto passam pela conversão')
  if (formato === 'pdf') {
    // ⚠ Conferido ANTES de pagar a leitura (revisão de 20/10/2026). A leitura
    // transcreve o papel inteiro, e o teto de saída da IA (20 mil tokens) cobre
    // umas 16 páginas; acima disso a resposta vinha cortada e a leitura, paga,
    // não servia. O modelo é o papel da secretaria, não o processo inteiro.
    const paginas = await paginasDoPdf(arquivo)
    if (paginas > MAX_PAGINAS_MODELO) {
      throw new Error(`este PDF tem ${paginas} páginas; o modelo aceita até ${MAX_PAGINAS_MODELO}. Envie só as páginas do relatório que serve de modelo`)
    }
  }
  let original = existente?.caminho_arquivo ?? null
  if (!original) {
    original = `${tenantId}/${crypto.randomUUID()}-original-${chaveSegura(arquivo.name)}`
    const { error } = await supabase.storage.from('modelos').upload(original, arquivo)
    if (error) throw new Error(`não consegui guardar o arquivo: ${error.message}`)
  }
  const r = await chamarIA({ acao: 'modelo', caminho: original }) as { erro?: string; papel?: PapelLido; custo_centavos?: number; simulado?: boolean; modelo?: string }
  if (r.erro || !r.papel) throw new Error(r.erro ?? 'a leitura do papel voltou vazia')
  const imagens = await recortar(arquivo, formato, r.papel)
  const bytes = await docxDoPapel(r.papel, imagens)
  const base = nome.replace(/\.(pdf|jpe?g|png|webp)$/i, '')
  const docx = new File([bytes as BlobPart], `${base}.docx`, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
  const { estrutura } = await estruturaDoDocx(docx)
  // Quem leu e quando: com o seletor de teste, duas leituras do mesmo papel
  // podem ter saído de modelos diferentes.
  const origem = { formato, caminho: original, custo_centavos: r.custo_centavos ?? 0, simulado: !!r.simulado,
    modelo_ia: r.modelo ?? null, lido_em: new Date().toISOString() }
  const comOrigem = { ...estrutura, origem } as unknown as Estrutura
  if (!existente) {
    const modelo = await criarModelo(tenantId, base, docx, comOrigem)
    return { modelo, custo_centavos: origem.custo_centavos, simulado: origem.simulado }
  }
  const caminho = `${tenantId}/${crypto.randomUUID()}-${chaveSegura(docx.name)}`
  const { error: erroUp } = await supabase.storage.from('modelos').upload(caminho, docx)
  if (erroUp) throw new Error(`não consegui guardar o Word: ${erroUp.message}`)
  const { data, error } = await supabase.from('modelo_relatorio')
    .update({ formato: 'docx', caminho_arquivo: caminho, estrutura: comOrigem, versao: existente.versao + 1, atualizado_em: new Date().toISOString() })
    .eq('id', existente.id).select('id, nome, formato, caminho_arquivo, estrutura, versao').single()
  if (error) throw new Error(error.message)
  return { modelo: data as ModeloRelatorio, custo_centavos: origem.custo_centavos, simulado: origem.simulado }
}

const MAX_PAGINAS_MODELO = 15

async function paginasDoPdf(arquivo: File): Promise<number> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise
  return doc.numPages
}

/** Lê de novo o papel ORIGINAL de um modelo que veio de PDF ou foto, com a IA
 *  escolhida agora (seletor de teste). Reaproveita o original guardado em
 *  `estrutura.origem`, sem novo upload; a linha do modelo passa a apontar
 *  para o Word novo. */
export async function relerModelo(
  tenantId: string, m: ModeloRelatorio,
): Promise<{ modelo: ModeloRelatorio; custo_centavos: number; simulado: boolean }> {
  semGravarNaDemonstracao('ler o modelo de novo')
  const origem = (m.estrutura as { origem?: { caminho?: string } }).origem
  if (!origem?.caminho) throw new Error('este modelo não veio de PDF nem de foto: não há papel original para ler de novo')
  const { data, error } = await supabase.storage.from('modelos').download(origem.caminho)
  if (error || !data) throw new Error(`não baixei o papel original: ${error?.message}`)
  const nome = origem.caminho.split('/').pop() ?? m.nome
  const tipo = /\.pdf$/i.test(nome) ? 'application/pdf' : /\.png$/i.test(nome) ? 'image/png' : /\.webp$/i.test(nome) ? 'image/webp' : 'image/jpeg'
  return converterModelo(tenantId, new File([data], nome, { type: tipo }), m.nome, { ...m, caminho_arquivo: origem.caminho })
}

/** Baixa o arquivo guardado de um modelo antigo (PDF ou foto). */
export async function arquivoDoModelo(m: ModeloRelatorio): Promise<File> {
  if (!m.caminho_arquivo) throw new Error('este modelo não tem arquivo guardado')
  const { data, error } = await supabase.storage.from('modelos').download(m.caminho_arquivo)
  if (error || !data) throw new Error(`não baixei o modelo: ${error?.message}`)
  return new File([data], m.caminho_arquivo.split('/').pop() ?? m.nome, { type: data.type })
}

/** Recorta do próprio arquivo cada imagem que a leitura achou (brasão, fotos,
 *  mapas). A página do PDF é desenhada pelo pdf.js a 2x, ~150 dpi. */
async function recortar(arquivo: File, formato: 'pdf' | 'imagem', papel: PapelLido): Promise<(ImagemRecortada | null)[]> {
  const paginas = new Map<number, CanvasImageSource & { width: number; height: number }>()
  const pagina = async (n: number) => {
    if (paginas.has(n)) return paginas.get(n)!
    let fonte: CanvasImageSource & { width: number; height: number }
    if (formato === 'imagem') fonte = await createImageBitmap(arquivo)
    else {
      const pdfjs = await import('pdfjs-dist')
      pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise
      const pg = await doc.getPage(Math.min(Math.max(1, n), doc.numPages))
      const vista = pg.getViewport({ scale: 2 })
      const c = document.createElement('canvas')
      c.width = Math.ceil(vista.width); c.height = Math.ceil(vista.height)
      await pg.render({ canvas: c, viewport: vista }).promise
      fonte = c
    }
    paginas.set(n, fonte)
    return fonte
  }
  const saida: (ImagemRecortada | null)[] = []
  for (const b of papel.blocos) {
    if (b.tipo !== 'imagem' || !b.caixa) { saida.push(null); continue }
    try {
      const fonte = await pagina(formato === 'imagem' ? 1 : b.pagina ?? 1)
      const [x0, y0, x1, y1] = b.caixa.map((v) => Math.min(1, Math.max(0, v)))
      const x = Math.floor(x0 * fonte.width), y = Math.floor(y0 * fonte.height)
      const w = Math.ceil((x1 - x0) * fonte.width), h = Math.ceil((y1 - y0) * fonte.height)
      if (w < 8 || h < 8) { saida.push(null); continue }
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      c.getContext('2d')!.drawImage(fonte, x, y, w, h, 0, 0, w, h)
      // brasão e logotipo têm traço fino e fundo chapado: PNG; foto, JPEG
      const png = /bras|logo|selo|carimbo|timbre/i.test(b.o_que ?? '')
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.9))
      saida.push(blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), ext: png ? 'png' : 'jpeg', largura: w, altura: h } : null)
    } catch { saida.push(null) }
  }
  return saida
}

export async function salvarEstrutura(modeloId: string, estrutura: Estrutura, versao: number) {
  semGravarNaDemonstracao('salvar a estrutura do modelo')
  await supabase.from('modelo_relatorio')
    .update({ estrutura, versao: versao + 1, atualizado_em: new Date().toISOString() })
    .eq('id', modeloId)
}

// ------------------------------------------------------------- relatórios --
export async function listarRelatorios(): Promise<(Relatorio & { ocorrencias: string[] })[]> {
  const { data } = await supabase.from('relatorio')
    .select('id, nome, modelo_id, modelo_versao, estado, criado_em, atualizado_em, processado_em, relatorio_ocorrencia(ocorrencia_id)')
    .order('atualizado_em', { ascending: false })
  return (data ?? []).map((r) => ({
    ...(r as unknown as Relatorio),
    ocorrencias: ((r as { relatorio_ocorrencia?: { ocorrencia_id: string }[] }).relatorio_ocorrencia ?? [])
      .map((x) => x.ocorrencia_id),
  }))
}

export async function criarRelatorio(
  tenantId: string, nome: string, modeloId: string | null, modeloVersao: number | null, ocorrencias: string[],
): Promise<string> {
  semGravarNaDemonstracao('criar relatório')
  const { data, error } = await supabase.from('relatorio')
    .insert({ tenant_id: tenantId, nome, modelo_id: modeloId, modelo_versao: modeloVersao })
    .select('id').single()
  if (error) throw new Error(error.message)
  const id = (data as { id: string }).id
  if (ocorrencias.length) {
    await supabase.from('relatorio_ocorrencia')
      .insert(ocorrencias.map((ocorrencia_id) => ({ relatorio_id: id, ocorrencia_id })))
  }
  await auditarRelatorio('criacao', id, { ocorrencias: ocorrencias.length })
  return id
}

export async function atualizarRelatorio(id: string, m: { nome?: string; modelo_id?: string | null; modelo_versao?: number | null }) {
  semGravarNaDemonstracao('atualizar relatório')
  const { error } = await supabase.from('relatorio').update({ ...m, atualizado_em: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** As ocorrências do relatório passam a ser exatamente estas. */
export async function definirOcorrencias(id: string, ocorrencias: string[]) {
  semGravarNaDemonstracao('definir as ocorrências')
  const { data } = await supabase.from('relatorio_ocorrencia').select('ocorrencia_id').eq('relatorio_id', id)
  const tem = new Set((data ?? []).map((x) => x.ocorrencia_id as string))
  const sai = [...tem].filter((o) => !ocorrencias.includes(o))
  const entra = ocorrencias.filter((o) => !tem.has(o))
  if (sai.length) { const { error } = await supabase.from('relatorio_ocorrencia').delete().eq('relatorio_id', id).in('ocorrencia_id', sai); if (error) throw new Error(error.message) }
  if (entra.length) { const { error } = await supabase.from('relatorio_ocorrencia').insert(entra.map((ocorrencia_id) => ({ relatorio_id: id, ocorrencia_id }))); if (error) throw new Error(error.message) }
}

/** Papéis e áudios que este relatório já leu: processar de novo não paga a
 *  leitura deles outra vez (só a do que entrou depois). */
export async function leiturasFeitas(relatorioId: string): Promise<Set<string>> {
  const { data } = await supabase.from('relatorio_leitura').select('registro_id, tipo')
    .eq('relatorio_id', relatorioId).in('tipo', ['documento', 'audio']).not('registro_id', 'is', null)
  return new Set((data ?? []).map((x) => x.registro_id as string))
}

export async function campos(relatorioId: string): Promise<Campo[]> {
  const { data } = await supabase.from('relatorio_campo')
    .select('chave, candidatos, escolhido, valor_manual, aprovado').eq('relatorio_id', relatorioId)
  return (data ?? []) as Campo[]
}

const linhaDoCampo = (relatorioId: string, c: Campo, servidor?: Campo['candidatos'] | null) => ({
  relatorio_id: relatorioId, chave: c.chave, candidatos: juntarCandidatos(c.candidatos, servidor),
  escolhido: c.escolhido, valor_manual: c.valor_manual, aprovado: c.aprovado,
  atualizado_em: new Date().toISOString(),
})

export async function salvarCampo(relatorioId: string, c: Campo) {
  await salvarCampos(relatorioId, [c])
}

/** Grava vários campos com UMA leitura e UMA escrita (o Salvar da bancada
 *  gravava campo a campo). */
export async function salvarCampos(relatorioId: string, lista: Campo[]) {
  semGravarNaDemonstracao('salvar campo')
  if (!lista.length) return
  // ⚠ O erro sobe: o indicador "Salvo às..." da bancada só pode dizer salvo
  // se o banco aceitou.
  const { data: atuais, error: erroLer } = await supabase.from('relatorio_campo')
    .select('chave, candidatos').eq('relatorio_id', relatorioId).in('chave', lista.map((c) => c.chave))
  if (erroLer) throw new Error(`não salvei "${lista[0].chave}": ${erroLer.message}`)
  const doServidor = new Map((atuais ?? []).map((x) => [x.chave as string, x.candidatos as Campo['candidatos']]))
  const { error } = await supabase.from('relatorio_campo').upsert(
    lista.map((c) => linhaDoCampo(relatorioId, c, doServidor.get(c.chave))),
    { onConflict: 'relatorio_id,chave' })
  if (error) throw new Error(`não salvei "${lista.length === 1 ? lista[0].chave : `${lista.length} campos`}": ${error.message}`)
}

/** Apaga o relatório e, em cascata, vínculos, campos e leituras (0113). */
export async function apagarRelatorio(id: string) {
  semGravarNaDemonstracao('apagar relatório')
  const { error } = await supabase.from('relatorio').delete().eq('id', id)
  if (error) throw new Error(error.message)
  await auditarRelatorio('exclusao', id, {})
}

export async function semearCampos(relatorioId: string, fatos: Record<string, Campo['candidatos']>) {
  semGravarNaDemonstracao('semear campos')
  const linhas = Object.entries(fatos).map(([chave, candidatos]) => ({
    relatorio_id: relatorioId, chave, candidatos,
    // Um candidato só e medido pelo aparelho já vem escolhido: perguntar o que
    // não tem alternativa é fazer o fiscal clicar para confirmar o óbvio.
    escolhido: candidatos.length === 1 ? 0 : null,
  }))
  if (linhas.length) await supabase.from('relatorio_campo').upsert(linhas, { onConflict: 'relatorio_id,chave' })
}

export async function marcarExportado(relatorioId: string, completo: boolean) {
  semGravarNaDemonstracao('marcar exportado')
  await supabase.from('relatorio').update({
    estado: completo ? 'exportado' : 'rascunho', atualizado_em: new Date().toISOString(),
  }).eq('id', relatorioId)
  await auditarRelatorio('exportacao', relatorioId, { completo })
}

/** Auditoria do relatório (TdR §12 e política de privacidade: criação, edição,
 *  exportação e exclusão; revisão de 20/10/2026, DOC-01). Vai DEPOIS de a ação
 *  dar certo, e a falha dela não desfaz nem bloqueia o que a pessoa fez: o
 *  arquivo exportado já está no disco dela. Fica o aviso no console. */
async function auditarRelatorio(acao: 'criacao' | 'exportacao' | 'exclusao', relatorioId: string, detalhe: Record<string, unknown>) {
  semGravarNaDemonstracao('auditar relatório')
  const { error } = await supabase.rpc('registrar_auditoria', {
    p_acao: acao, p_entidade: 'relatorio', p_entidade_id: relatorioId, p_detalhe: detalhe,
  })
  if (error) console.warn(`auditoria do relatório (${acao}) não gravou: ${error.message}`)
}

// ------------------------------------------------------------- o que medir --
export async function carregarPacote(ocorrencias: string[]): Promise<Pacote> {
  if (!ocorrencias.length) return { ocorrencias: [], constatacoes: [], registros: [], autuados: [] }
  const [o, c, g, a] = await Promise.all([
    supabase.from('ocorrencia')
      .select('id, titulo, alerta_id, cod_imovel, ordem_fiscalizacao, criado_em_dispositivo, autor:perfil!autor_id (nome, matricula), alerta:alerta!alerta_id (data_alerta, area_ha, fonte, id_fonte, classe)')
      .in('id', ocorrencias),
    supabase.from('constatacao')
      .select('ocorrencia_id, descricao, tipo_dano, area_estimada_ha, endereco, bairro, cep, geom, criado_em_dispositivo')
      .in('ocorrencia_id', ocorrencias),
    supabase.from('registro')
      .select('id, ocorrencia_id, tipo, texto, tipo_documento, numero_documento, capturado_em, geom, origem_coordenada, caminho_armazenamento')
      .in('ocorrencia_id', ocorrencias),
    supabase.from('autuado')
      .select('ocorrencia_id, nome, cpf_cnpj, logradouro, numero, bairro, municipio, cep, telefone, email').in('ocorrencia_id', ocorrencias),
  ])
  return {
    // O join embutido do PostgREST volta como lista mesmo sendo um para um, e
    // o tipo gerado reflete isso. Normalizar aqui evita espalhar o `[0]` pelo
    // resto do código.
    ocorrencias: (o.data ?? []).map((x) => {
      const a = (x as { autor?: unknown }).autor
      const autor = Array.isArray(a) ? (a[0] ?? null) : (a ?? null)
      const al = (x as { alerta?: unknown }).alerta
      const alerta = Array.isArray(al) ? (al[0] ?? null) : (al ?? null)
      return { ...x, autor, alerta }
    }) as unknown as Pacote['ocorrencias'],
    constatacoes: (c.data ?? []).map((x) => ({ ...x, lonlat: ponto(x.geom as Geo) })) as unknown as Pacote['constatacoes'],
    registros: (g.data ?? []).map((x) => ({ ...x, lonlat: ponto(x.geom as Geo) })) as unknown as Pacote['registros'],
    autuados: (a.data ?? []) as unknown as Pacote['autuados'],
  }
}

/** O que cada ocorrência tem dentro, para a linha da lista dizer hora, área e
 *  quanto trabalho ela dá. Sem isto a lista mostra só o tipo, e aí escolher
 *  três ocorrências vira adivinhação. */
export interface ResumoOc { area: number | null; endereco: string | null; tipo: string | null; docs: number; audios: number; fotos: number; notas: number }

export async function resumoDasOcorrencias(ids: string[]): Promise<Map<string, ResumoOc>> {
  const mapa = new Map<string, ResumoOc>()
  if (!ids.length) return mapa
  const [c, g] = await Promise.all([
    supabase.from('constatacao').select('ocorrencia_id, area_estimada_ha, endereco, tipo_dano').in('ocorrencia_id', ids),
    supabase.from('registro').select('ocorrencia_id, tipo').in('ocorrencia_id', ids),
  ])
  const pegar = (id: string) => {
    if (!mapa.has(id)) mapa.set(id, { area: null, endereco: null, tipo: null, docs: 0, audios: 0, fotos: 0, notas: 0 })
    return mapa.get(id)!
  }
  for (const x of c.data ?? []) {
    const r = pegar(x.ocorrencia_id as string)
    r.area = (x.area_estimada_ha as number | null) ?? r.area
    r.endereco = (x.endereco as string | null) ?? r.endereco
    r.tipo = (x.tipo_dano as string | null) ?? r.tipo
  }
  for (const x of g.data ?? []) {
    const r = pegar(x.ocorrencia_id as string)
    if (x.tipo === 'documento') r.docs++
    else if (x.tipo === 'audio') r.audios++
    else if (x.tipo === 'foto') r.fotos++
    else if (x.tipo === 'nota') r.notas++
  }
  return mapa
}

/** Tudo o que uma ocorrência tem dentro, para a gaveta da bancada: fotos,
 *  áudios e papéis com endereço assinado por uma hora, notas em texto. */
export interface Peca { id: string; ocorrencia_id: string; tipo: 'foto' | 'audio' | 'nota' | 'documento'; hora: string; quando: string; texto: string | null; url: string | null; tipo_documento: string | null; numero: string | null }

export async function conteudoDaOcorrencia(id: string): Promise<Peca[]> {
  const { data } = await supabase.from('registro')
    .select('id, ocorrencia_id, tipo, texto, tipo_documento, numero_documento, capturado_em, caminho_armazenamento')
    .eq('ocorrencia_id', id).in('tipo', ['foto', 'audio', 'nota', 'documento']).order('capturado_em')
  const linhas = (data ?? []) as { id: string; ocorrencia_id: string; tipo: Peca['tipo']; texto: string | null; tipo_documento: string | null; numero_documento: string | null; capturado_em: string; caminho_armazenamento: string | null }[]
  const comArquivo = linhas.filter((l) => l.caminho_armazenamento)
  const { data: urls } = comArquivo.length
    ? await supabase.storage.from('evidencias').createSignedUrls(comArquivo.map((l) => l.caminho_armazenamento!), 3600)
    : { data: [] }
  const url = new Map(comArquivo.map((l, i) => [l.id, urls?.[i]?.signedUrl ?? null]))
  return linhas.map((l) => ({ id: l.id, ocorrencia_id: l.ocorrencia_id, tipo: l.tipo, hora: horaDe(l.capturado_em), quando: l.capturado_em,
    texto: l.texto, url: url.get(l.id) ?? null, tipo_documento: l.tipo_documento, numero: l.numero_documento }))
}

/** Até quatro fotos por ocorrência, para o mosaico do cartão. */
export async function miniaturas(ids: string[]): Promise<Map<string, string[]>> {
  const mapa = new Map<string, string[]>()
  if (!ids.length) return mapa
  const { data } = await supabase.from('registro').select('ocorrencia_id, caminho_armazenamento')
    .in('ocorrencia_id', ids).eq('tipo', 'foto').not('caminho_armazenamento', 'is', null).order('capturado_em')
  const escolhidas: { oc: string; caminho: string }[] = []
  const conta = new Map<string, number>()
  for (const x of (data ?? []) as { ocorrencia_id: string; caminho_armazenamento: string }[]) {
    const n = conta.get(x.ocorrencia_id) ?? 0
    if (n < 4) escolhidas.push({ oc: x.ocorrencia_id, caminho: x.caminho_armazenamento })
    conta.set(x.ocorrencia_id, n + 1)
  }
  if (!escolhidas.length) return mapa
  const { data: urls } = await supabase.storage.from('evidencias').createSignedUrls(escolhidas.map((e) => e.caminho), 3600)
  escolhidas.forEach((e, i) => { const u = urls?.[i]?.signedUrl; if (u) mapa.set(e.oc, [...(mapa.get(e.oc) ?? []), u]) })
  return mapa
}

// ------------------------------------------------------------ processamento --
export interface Passo { rotulo: string; acao: 'documento' | 'audio' | 'redigir'; registro_id?: string; secao?: string }

export async function chamarIA(corpo: Record<string, unknown>, ia?: EscolhaIA): Promise<{
  ok?: boolean; simulado?: boolean; custo_centavos?: number; erro?: string
  candidatos?: Campo['candidatos']; modelo?: string
  /** Ações de integração (mapear, planejar, conferir): o JSON da IA, cru. */
  resposta?: unknown
  /** descrever_foto */
  descricao?: string
}> {
  semGravarNaDemonstracao('chamar a IA')
  // A IA do seletor de teste vai em toda chamada; a função valida a lista. Os
  // papéis da integração completa escolhem o próprio modelo (`ia`).
  const { data, error } = await supabase.functions.invoke('relatorio-ia', { body: { ...corpo, ia: ia ?? iaEscolhida() } })
  if (error) {
    // ⚠ O `error.message` do supabase-js é sempre "Edge Function returned a
    // non-2xx status code". O motivo de verdade, que a função devolve nomeado
    // em `erro`, vem no corpo da resposta, guardado em `error.context`.
    let erro = error.message
    try {
      const corpoErro = await (error as { context?: Response }).context?.json()
      if (corpoErro?.erro) erro = corpoErro.erro
    } catch { /* corpo que não é JSON: fica a mensagem genérica */ }
    return { erro }
  }
  return data as { ok: boolean }
}

// ----------------------------------------------------------------- exportar --
export function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = nome; a.click()
  URL.revokeObjectURL(url)
}

// ------------------------------------------------------- o papel de verdade --
const cacheModelo = new Map<string, ArrayBuffer>()
/** Os bytes do .docx do modelo. Guardados enquanto a aba vive: o arquivo de
 *  um modelo não muda (versão nova é arquivo novo). */
export async function baixarModelo(modelo: ModeloRelatorio): Promise<ArrayBuffer> {
  if (!modelo.caminho_arquivo) throw new Error('este modelo não tem arquivo guardado')
  const em = cacheModelo.get(modelo.caminho_arquivo)
  if (em) return em
  const { data, error } = await supabase.storage.from('modelos').download(modelo.caminho_arquivo)
  if (error || !data) throw new Error(`não baixei o modelo: ${error?.message}`)
  const b = await data.arrayBuffer()
  cacheModelo.set(modelo.caminho_arquivo, b)
  return b
}

const horaDe = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem', hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date(iso)).replace(':', 'h')

/** As fotos das ocorrências do relatório, em ordem de hora, com endereço
 *  assinado por uma hora (o bucket é privado e cortado por órgão). */
export async function fotosDasOcorrencias(ocorrencias: string[]): Promise<(FotoDoRelatorio & { caminho: string })[]> {
  if (!ocorrencias.length) return []
  const { data } = await supabase.from('registro')
    .select('id, ocorrencia_id, texto, capturado_em, caminho_armazenamento')
    .in('ocorrencia_id', ocorrencias).eq('tipo', 'foto').not('caminho_armazenamento', 'is', null)
    .order('capturado_em')
  const linhas = (data ?? []) as { id: string; ocorrencia_id: string; texto: string | null; capturado_em: string; caminho_armazenamento: string }[]
  if (!linhas.length) return []
  const { data: urls } = await supabase.storage.from('evidencias').createSignedUrls(linhas.map((l) => l.caminho_armazenamento), 3600)
  return linhas.map((l, i) => ({ id: l.id, ocorrencia_id: l.ocorrencia_id, texto: l.texto, hora: horaDe(l.capturado_em),
    quando: l.capturado_em, url: urls?.[i]?.signedUrl ?? '', caminho: l.caminho_armazenamento }))
}

/** Decisões sobre as lacunas: as deste relatório valem; as lembradas no
 *  modelo valem enquanto o relatório não decidir outra coisa. */
export function decisoesDe(campos: Campo[], modelo: ModeloRelatorio | null): Record<string, Decisao> {
  const doModelo = ((modelo?.estrutura as { decisoes?: Record<string, Decisao> } | undefined)?.decisoes) ?? {}
  const deste: Record<string, Decisao> = {}
  for (const c of campos) {
    if (!c.chave.startsWith('lacuna:') || !c.valor_manual) continue
    try { deste[c.chave.slice(7)] = JSON.parse(c.valor_manual) } catch { /* decisão ilegível: ignora */ }
  }
  return { ...doModelo, ...deste }
}

export async function lembrarNoModelo(modelo: ModeloRelatorio, chave: string, d: Decisao | null) {
  semGravarNaDemonstracao('lembrar no modelo')
  const e = { ...(modelo.estrutura as Record<string, unknown>) }
  const dec = { ...((e.decisoes as Record<string, Decisao>) ?? {}) }
  if (d && (d.acao === 'branco' || d.acao === 'tirar' || d.acao === 'manter')) dec[chave] = d
  else delete dec[chave]
  e.decisoes = dec
  await supabase.from('modelo_relatorio').update({ estrutura: e, atualizado_em: new Date().toISOString() }).eq('id', modelo.id)
  modelo.estrutura = e as ModeloRelatorio['estrutura']
}

/** O mapa de seções que a IA fez para este modelo, num sistema de teste
 *  (híbrido ou simples). Guardado no próprio modelo, como as lacunas
 *  lembradas: vale para todo relatório dele, e mapear de novo é escolha. */
export interface MapaGuardado {
  secoes: MapaDeSecoes
  modelo_ia: string
  custo_centavos: number
  em: string
  /** Quantas chamadas a cascata gastou (1: o Sonnet acertou; 2: precisou do Opus). */
  tentativas: number
  /** A IA errou duas vezes e vale a regra fixa; o motivo da última recusa. */
  recusado?: string | null
  ajustes?: string[]
}

export const mapaDoModelo = (modelo: ModeloRelatorio | null, sistema: 'hibrido' | 'simples'): MapaGuardado | null =>
  ((modelo?.estrutura as { mapas_ia?: Record<string, MapaGuardado> } | undefined)?.mapas_ia?.[sistema]) ?? null

export async function guardarMapaNoModelo(modelo: ModeloRelatorio, sistema: 'hibrido' | 'simples', m: MapaGuardado | null) {
  semGravarNaDemonstracao('guardar o mapa no modelo')
  const e = { ...(modelo.estrutura as Record<string, unknown>) }
  const mapas = { ...((e.mapas_ia as Record<string, MapaGuardado>) ?? {}) }
  if (m) mapas[sistema] = m; else delete mapas[sistema]
  e.mapas_ia = mapas
  const { error } = await supabase.from('modelo_relatorio').update({ estrutura: e, atualizado_em: new Date().toISOString() }).eq('id', modelo.id)
  if (error) throw new Error(`não guardei o mapa no modelo: ${error.message}`)
  modelo.estrutura = e as ModeloRelatorio['estrutura']
}

export const hojePorExtenso = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date())

async function medidas(blob: Blob): Promise<{ largura: number; altura: number }> {
  const b = await createImageBitmap(blob)
  const r = { largura: b.width, altura: b.height }
  b.close()
  return r
}
const extensao = (mime: string) => (mime.includes('png') ? 'png' : 'jpeg')

/**
 * O .docx final, no arquivo da secretaria.
 *
 * Ordem: primeiro o preenchimento antigo das lacunas "____" (formulário em
 * branco, como o de Tailândia), que só troca texto e não muda a contagem de
 * parágrafos; depois o plano e a montagem, que trocam corpo, figuras e
 * assinaturas do relatório anterior.
 */
export async function gerarRelatorio(args: {
  modelo: ModeloRelatorio; campos: Campo[]; valores: Record<string, string | null>
  fotos: (FotoDoRelatorio & { caminho: string })[]; equipe: { nome: string; matricula: string | null }[]
  decisoes: Record<string, Decisao>; numero: string | null
  edicoes?: Record<string, string>
  /** Papel das seções decidido pela IA (sistemas de teste); o mesmo da tela. */
  mapa?: MapaDeSecoes | null
}): Promise<Blob> {
  const zip = await JSZip.loadAsync(await baixarModelo(args.modelo))
  const original = await zip.file('word/document.xml')!.async('string')
  const xml = preencher(original, adivinharCampos(lerEstrutura(original)), args.valores)
  const plano: Plano = planoDoXml(xml, args.mapa ?? null)

  const novas: { relId: string; alvo: string }[] = []
  const guardar = (blob: Blob, mime: string, legenda: string, m: { largura: number; altura: number }): FotoNoPapel => {
    const n = novas.length + 1
    const alvo = `media/sumauma-${n}.${extensao(mime)}`
    zip.file(`word/${alvo}`, blob)
    novas.push({ relId: `rIdSumauma${n}`, alvo })
    return { relId: `rIdSumauma${n}`, legenda, ...m }
  }
  const fotos: FotoNoPapel[] = []
  for (const f of args.fotos) {
    const { data, error } = await supabase.storage.from('evidencias').download(f.caminho)
    if (error || !data) throw new Error(`não baixei a foto das ${f.hora}: ${error?.message}`)
    fotos.push(guardar(data, data.type, f.texto || 'Registro fotográfico', await medidas(data)))
  }
  const gabinete: Conteudo['gabinete'] = {}
  const figurasGabinete: Conteudo['figurasGabinete'] = {}
  for (const [i, s] of plano.secoes.entries()) {
    const d = args.decisoes[`secao:${s.titulo}`]
    if (d && d.acao !== 'imagem') gabinete[i] = { acao: d.acao, texto: d.texto }
    const figs = plano.figuras.map((f, j) => ({ f, j })).filter((x) => x.f.secao === i)
    for (const [k, { j }] of figs.entries()) {
      const df = args.decisoes[`figura:${s.titulo}:${k}`]
      if (df?.acao === 'imagem' && df.imagem) {
        const blob = await (await fetch(df.imagem)).blob()
        figurasGabinete[j] = guardar(blob, blob.type, 'Imagem', await medidas(blob))
      }
    }
  }
  const prosa: Conteudo['prosa'] = {}
  for (const k of ['objetivo', 'localizacao', 'constatacoes', 'conclusoes'] as const) prosa[k] = args.valores[k] ?? null
  const rotulos: Record<string, string | null> = {}
  for (const r of plano.rotulos) rotulos[r.chave] = args.valores[r.chave] ?? null

  const doc = montarDocumento(xml, plano, {
    data: hojePorExtenso(), numero: args.numero, rotulos, prosa, gabinete, edicoes: args.edicoes,
    fotos, figurasGabinete, equipe: args.equipe,
  })
  const r = registrarImagens(await zip.file('word/_rels/document.xml.rels')!.async('string'),
    await zip.file('[Content_Types].xml')!.async('string'), novas)
  const o = imagensOrfas(doc, r.rels)
  // ⚠ A foto do caso antigo sai do ARQUIVO. Só fica o que outra parte do
  // documento (o timbre no cabeçalho, por exemplo) ainda usa.
  const outras = await Promise.all(Object.keys(zip.files)
    .filter((n) => n.endsWith('.rels') && n !== 'word/_rels/document.xml.rels').map((n) => zip.file(n)!.async('string')))
  for (const alvo of o.alvos) if (!outras.some((x) => x.includes(`"${alvo}"`))) zip.remove(`word/${alvo}`)
  zip.file('word/document.xml', doc)
  zip.file('word/_rels/document.xml.rels', o.rels)
  zip.file('[Content_Types].xml', r.tipos)
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

// ------------------------------------------------ modelos fixos (14/10) --
// O relatório num modelo fixo (`modelos/`) guarda o que a pessoa escreve nos
// slots em `relatorio_campo`, com prefixo para não cruzar com as chaves do
// caminho genérico: `slot:<id>` (texto), `lista:<id>` (itens, JSON) e
// `figura:<id>` (imagem do escritório, JSON com o caminho no bucket). A prosa
// da IA fica na chave do próprio slot, como a `redigir` grava.

/** Os bytes de uma foto das ocorrências, para o .docx. */
export async function bytesDaFoto(caminho: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from('evidencias').download(caminho)
  if (error || !data) throw new Error(`não baixei a foto: ${error?.message}`)
  return new Uint8Array(await data.arrayBuffer())
}

export interface FiguraGuardada { caminho: string; largura: number; altura: number; nome: string }

/** Imagem do escritório (mapa, análise de satélite) para um slot de figura.
 *  Fica no bucket dos modelos, na pasta do órgão (a política de 0114). */
export async function subirFigura(tenantId: string, relatorioId: string, slot: string, arquivo: File): Promise<FiguraGuardada> {
  semGravarNaDemonstracao('subir figura')
  if (!/^image\/(png|jpeg)$/.test(arquivo.type)) throw new Error('A figura precisa ser PNG ou JPEG.')
  const caminho = `${tenantId}/figuras/${relatorioId}/${slot}-${crypto.randomUUID()}.${arquivo.type === 'image/png' ? 'png' : 'jpg'}`
  const { error } = await supabase.storage.from('modelos').upload(caminho, arquivo)
  if (error) throw new Error(`não consegui guardar a figura: ${error.message}`)
  return { caminho, ...(await medidas(arquivo)), nome: arquivo.name }
}

export async function urlDaFigura(caminho: string): Promise<string> {
  const { data } = await supabase.storage.from('modelos').createSignedUrl(caminho, 3600)
  return data?.signedUrl ?? ''
}

export async function bytesDaFigura(caminho: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from('modelos').download(caminho)
  if (error || !data) throw new Error(`não baixei a figura: ${error?.message}`)
  return new Uint8Array(await data.arrayBuffer())
}
