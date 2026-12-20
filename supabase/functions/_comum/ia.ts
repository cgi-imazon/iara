// O adaptador de IA: uma porta, duas implementações.
//
// ⚠ O MODO PADRÃO É `falso`, e isso é decisão de segurança, não de conveniência.
// Chamada a provedor externo custa dinheiro e manda dado para fora do país. Com
// o padrão em `falso`, esquecer de configurar não vira fatura nem vazamento:
// vira resposta gravada, marcada como tal em todo lugar onde aparece. Para valer
// de verdade é preciso declarar `IA_MODO=real` E ter a chave.
//
// As três capacidades têm a mesma forma: recebem o insumo, devolvem `bruto`
// (a resposta do provedor, intocada), `candidatos` (o que vira proposta na tela)
// e `custo_centavos` (medido, não estimado).

export type Procedencia = 'mediu' | 'leu' | 'redigiu'

export interface Candidato {
  chave: string
  valor: string
  procedencia: Procedencia
  de: string
  confianca?: number | null
  /** Só na redação: o texto com a marca dos fatos ao fim de cada frase
   *  ("[[1,4]]") e a lista numerada dos fatos que o modelo recebeu. É o que a
   *  tela usa para mostrar de onde saiu cada frase. */
  marcado?: string
  fatos?: FatoNumerado[]
}

export interface FatoDaSecao {
  chave: string; valor: string; procedencia: string; de: string
  registro?: string | null; ocorrencia?: string | null
}
export type FatoNumerado = FatoDaSecao & { n: number }

export interface Resultado {
  bruto: unknown
  candidatos: Candidato[]
  custo_centavos: number
  provedor: string
  modelo: string
  versao_prompt: string
  simulado: boolean
}

export const MODO = (Deno.env.get('IA_MODO') ?? 'falso').toLowerCase()

// Quanto uma chamada a provedor pode durar antes de a função desistir. A
// plataforma mata a execução aos 400 s (plano Pro); com folga para baixar o
// arquivo antes e gravar a leitura depois. A resposta à web não cai nos 150 s
// porque a `relatorio-ia` manda sinal de vida (ver o cabeçalho de lá).
export const TEMPO_MAXIMO_MS = 330_000
export const REAL = MODO === 'real'

const MODELO_TEXTO = 'claude-opus-5-5'
const MODELO_AUDIO = 'whisper-large-v3-turbo'
// Groq cobra por hora de áudio; em 2026 a faixa do turbo fica perto disto.
const PRECO_AUDIO_HORA = 0.04
const DOLAR = 100 // centavos de dólar, não de real: a fatura vem em dólar

// Preço por milhão de tokens, em dólares. Fonte: tabela da API em 2026-09-25
// (o Haiku 5.5, na de 2026-10-06).
// ⚠ Por modelo, e não um só: com o fallback ligado, quem responde pode ser
// outro modelo, e o custo gravado tem que ser o de quem respondeu.
// ⚠ O preço do Haiku 5.5 só vale até 100 mil tokens de prompt (`ate`). Acima
// disso a tabela não diz quanto é, e a chamada é cobrada como modelo
// desconhecido, pela mesma régua de não subestimar.
const PRECO: Record<string, { entrada: number; saida: number; ate?: number }> = {
  'claude-fable-5-1': { entrada: 10.0, saida: 50.0 },
  'claude-opus-5-5': { entrada: 4.0, saida: 20.0 },
  'claude-sonnet-5-5': { entrada: 2.0, saida: 10.0 },
  'claude-haiku-5-5': { entrada: 0.10, saida: 0.50, ate: 100_000 },
  'claude-haiku-4-5': { entrada: 1.0, saida: 5.0 },
  'claude-opus-4-8': { entrada: 5.0, saida: 25.0 },
}

// O que a tela de teste pode pedir (seletor provisório da bancada, 07/10).
// Fora desta lista a chamada usa o padrão: o corpo do pedido vem do navegador
// e não escolhe modelo arbitrário.
export const MODELOS_PERMITIDOS = ['claude-fable-5-1', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-haiku-4-5']
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max']
export interface OpcoesIA { modelo?: string; esforco?: string }
// Modelo fora da tabela é cobrado pelo mais caro dela: custo subestimado
// engana quem confere a fatura, superestimado só assusta.
const PRECO_DESCONHECIDO = { entrada: 5.0, saida: 25.0 }

const custoTexto = (modelo: string, entrada: number, saida: number) => {
  const tabela = PRECO[modelo]
  const p = tabela && (tabela.ate === undefined || entrada <= tabela.ate) ? tabela : PRECO_DESCONHECIDO
  return ((entrada / 1e6) * p.entrada + (saida / 1e6) * p.saida) * DOLAR
}

function chave(nome: string): string {
  const v = Deno.env.get(nome)
  if (!v) throw new Error(`IA_MODO=real mas ${nome} não está definida`)
  return v
}

// ---------------------------------------------------------------------------
// A única porta para a Anthropic
//
// ⚠ Versão do SDK FIXA. `npm:` sem versão pega a última a cada deploy, e uma
// mudança de forma da resposta apareceria em produção sem ninguém ter mexido
// no código.
//
// ⚠ `max_tokens` conta o raciocínio do modelo junto com a resposta. Com 4000 e
// effort `high`, o raciocínio podia comer o teto e o JSON chegar cortado, o que
// virava "não devolveu JSON legível" em vez do motivo real.
//
// O fallback de recusa (`fallbacks: "default"`) faz o próprio servidor refazer
// a chamada noutro modelo quando o classificador de segurança recusa. Foto de
// auto com CPF e nome de autuado é o tipo de insumo que pode cair num falso
// positivo, e sem isso o passo simplesmente falharia.
// ---------------------------------------------------------------------------
//
// ⚠ O Haiku 4.5 não aceita `effort` nem o fallback no servidor: mandar
// qualquer um dos dois devolve 400. Para ele saem os três.
// ⚠ O Haiku 5.5 ACEITA `effort` (low a max), mas também não tem o fallback no
// servidor: para ele saem só `betas` e `fallbacks`, e o esforço fica. Os dois
// Haiku vão pela API comum (`messages.create`), não pela beta, porque o único
// motivo da beta aqui é o fallback.
// ---------------------------------------------------------------------------
async function chamarClaude(
  parametros: Record<string, unknown>,
  opcoes: OpcoesIA = {},
): Promise<{ texto: string; uso: unknown; modelo: string; custo: number }> {
  const { default: Anthropic } = await import('npm:@anthropic-ai/sdk@0.131.0')
  // ⚠ Sem nova tentativa automática e com teto de tempo: o SDK repetia até 2
  // vezes por padrão, e cada repetição é tempo e, em parte, custo. Ver
  // TEMPO_MAXIMO_MS.
  const cliente = new Anthropic({ apiKey: chave('ANTHROPIC_API_KEY'), timeout: TEMPO_MAXIMO_MS, maxRetries: 0 })

  const model = opcoes.modelo && MODELOS_PERMITIDOS.includes(opcoes.modelo) ? opcoes.modelo : MODELO_TEXTO
  const semEsforco = model.startsWith('claude-haiku-4')
  const semFallback = model.startsWith('claude-haiku')
  const pedido: Record<string, unknown> = {
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    ...parametros,
  }
  const saida = { ...(pedido.output_config as Record<string, unknown> | undefined) }
  if (opcoes.esforco && ESFORCOS.includes(opcoes.esforco)) saida.effort = opcoes.esforco
  if (semEsforco) delete saida.effort
  if (semFallback) { delete pedido.betas; delete pedido.fallbacks }
  if (Object.keys(saida).length) pedido.output_config = saida
  else delete pedido.output_config

  // deno-lint-ignore no-explicit-any
  const r: any = semFallback
    // deno-lint-ignore no-explicit-any
    ? await cliente.messages.create(pedido as any)
    // deno-lint-ignore no-explicit-any
    : await cliente.beta.messages.create(pedido as any)

  // ⚠ `refusal` chega com HTTP 200. Ler `content` sem conferir o motivo de
  // parada entrega resposta vazia como se fosse leitura em branco. Aqui ela
  // quer dizer que o fallback também recusou.
  if (r.stop_reason === 'refusal') {
    throw new Error(`o provedor recusou: ${r.stop_details?.category ?? 'sem categoria'}`)
  }
  if (r.stop_reason === 'max_tokens') {
    throw new Error('a resposta passou do teto de tokens e veio cortada')
  }

  const texto = (r.content as { type: string; text?: string }[])
    .filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const modelo = String(r.model ?? model)
  return {
    texto,
    uso: r.usage,
    modelo,
    custo: custoTexto(modelo, r.usage.input_tokens, r.usage.output_tokens),
  }
}

// ---------------------------------------------------------------------------
// 1. Ler documento fotografado (visão)
// ---------------------------------------------------------------------------
const CAMPOS_DO_PAPEL = [
  'numero', 'serie', 'data', 'autuado_nome', 'autuado_cpf_cnpj',
  'area_ha', 'valor_multa', 'artigo', 'coordenadas', 'local',
]

const PROMPT_DOCUMENTO = `Você lê a FOTOGRAFIA de um documento de fiscalização ambiental brasileiro, \
preenchido à mão ou digitado, e devolve os campos que conseguir ler.

Regras que não se negociam:
1. Transcreva EXATAMENTE o que está escrito, inclusive erro de grafia e rasura. Não corrija, não normalize, não complete.
2. Campo que você não consegue ler fica FORA da resposta. Não invente, não deduza do contexto e não preencha com o que seria plausível.
3. Para cada campo, devolva a confiança de 0 a 1, onde abaixo de 0,7 quer dizer que um humano precisa conferir.
4. Letra de mão confunde 1 com 7, 5 com 6 e 0 com 8. Quando a forma for ambígua, baixe a confiança em vez de escolher.

Responda só com JSON: {"campos":[{"chave":"...","valor":"...","confianca":0.0}]}
Chaves possíveis: ${CAMPOS_DO_PAPEL.join(', ')}.`

export async function lerDocumento(
  imagemBase64: string,
  tipoMime: string,
  opcoes: OpcoesIA = {},
): Promise<Resultado> {
  const versao_prompt = 'documento-v1'
  if (!REAL) return falsoDocumento(versao_prompt)

  const { texto, uso, modelo, custo } = await chamarClaude({
    output_config: { effort: 'high' },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: tipoMime, data: imagemBase64 } },
        { type: 'text', text: PROMPT_DOCUMENTO },
      ],
    }],
  }, opcoes)

  const lido = extrairJson(texto) as { campos?: { chave: string; valor: string; confianca?: number }[] }

  return {
    bruto: { texto, uso },
    candidatos: (lido.campos ?? []).map((c) => ({
      chave: c.chave,
      valor: String(c.valor),
      procedencia: 'leu' as const,
      de: 'lido da foto do papel',
      confianca: c.confianca ?? null,
    })),
    custo_centavos: custo,
    provedor: 'anthropic',
    modelo,
    versao_prompt,
    simulado: false,
  }
}

// ---------------------------------------------------------------------------
// 2. Transcrever áudio de campo
// ---------------------------------------------------------------------------
export async function transcrever(audio: Blob, nome: string): Promise<Resultado> {
  const versao_prompt = 'audio-v1'
  if (!REAL) return falsoAudio(versao_prompt)

  const form = new FormData()
  form.append('file', audio, nome)
  form.append('model', MODELO_AUDIO)
  form.append('language', 'pt')
  form.append('response_format', 'verbose_json')

  const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave('GROQ_API_KEY')}` },
    body: form,
    signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
  })
  if (!resp.ok) throw new Error(`groq respondeu ${resp.status}: ${await resp.text()}`)
  const bruto = await resp.json() as { text?: string; duration?: number }

  return {
    bruto,
    candidatos: [{
      chave: 'transcricao',
      valor: bruto.text ?? '',
      procedencia: 'leu',
      de: 'transcrição do áudio de campo',
      // ⚠ A confiança fica NULA de propósito: o provedor devolve
      // log-probabilidade por janela, que não é confiança por entidade. Número
      // inventado aqui viraria régua de decisão na tela.
      confianca: null,
    }],
    custo_centavos: ((bruto.duration ?? 0) / 3600) * PRECO_AUDIO_HORA * DOLAR,
    provedor: 'groq',
    modelo: MODELO_AUDIO,
    versao_prompt,
    simulado: false,
  }
}

// ---------------------------------------------------------------------------
// 3. Redigir uma seção de prosa do relatório
// ---------------------------------------------------------------------------
const REGRAS_REDACAO = `Você escreve UMA seção de um relatório de fiscalização ambiental municipal brasileiro.

Você recebe uma lista de FATOS numerados (F1, F2, ...), cada um com a procedência. Escreva a seção usando apenas eles.

Regras que não se negociam:
1. Não escreva nenhum número que não esteja nos fatos. Nem área, nem data, nem coordenada, nem valor, nem número de documento.
2. Não conclua, não qualifique a conduta e não atribua responsabilidade. Isso é do fiscal.
3. Fato que veio de relato (áudio, nota) entra marcado como relatado: "segundo a equipe", "conforme registrado em campo".
4. Fato ausente fica ausente. Não escreva "não foi possível verificar" nem equivalente: o papel já tem lugar para lacuna.
5. Português formal de documento público, sem adjetivo de efeito.
6. Ao fim de CADA frase, depois do ponto, escreva entre colchetes duplos os números dos fatos que sustentam a frase, separados por vírgula: "A equipe chegou ao local às 09h26. [[1,4]]". Frase sem fato que a sustente não pode existir. Não cite número que não está na lista.`
const FIM_REDACAO = `Responda só com o texto da seção, sem título e sem comentário.`
// ⚠ Sem orientação o system tem que sair IDÊNTICO ao da redacao-v2: é ele que
// o sistema atual usa, e mudar uma vírgula invalida a comparação entre os
// quatro sistemas de integração. A regra 7 só entra quando há orientação.
const PROMPT_REDACAO = `${REGRAS_REDACAO}\n\n${FIM_REDACAO}`
const PROMPT_REDACAO_ORIENTADA = `${REGRAS_REDACAO}
7. Siga a orientação do planejamento, se houver, sem violar as regras 1 a 6.

${FIM_REDACAO}`

// Com o guia do modelo fixo do município (campo `guia` do pedido). As regras
// 1 a 6 continuam valendo e ganham do guia: o guia diz o JEITO de escrever
// desta secretaria, os fatos dizem O QUE escrever. Com guia e orientação ao
// mesmo tempo, as duas regras entram.
const REGRA_GUIA = `Siga o guia do modelo da secretaria (o que vai na seção, extensão, tom, frases de abertura, como citar), sem violar as regras 1 a 6. Os exemplos do guia mostram a forma e o tom do papel desta secretaria; nenhum nome, lugar, data ou número dos exemplos pode aparecer no seu texto se não estiver nos fatos.`
const PROMPT_REDACAO_GUIADA = `${REGRAS_REDACAO}
7. ${REGRA_GUIA}

${FIM_REDACAO}`
const PROMPT_REDACAO_GUIADA_ORIENTADA = `${REGRAS_REDACAO}
7. ${REGRA_GUIA}
8. Siga a orientação do planejamento, se houver, sem violar as regras 1 a 7.

${FIM_REDACAO}`

/**
 * Tira as marcas de fonte do texto redigido.
 *
 * `marcado` volta normalizado ("[[1,4]]", sem espaço dentro, sem número fora de
 * 1..n, marca vazia removida); `valor` é o texto limpo, que é o que vai para o
 * papel: sem a marca, sem o espaço antes dela, sem espaço duplo e sem espaço
 * antes de pontuação. O formato "[[n,m]]" é contrato com a web
 * (`web/src/relatorios/fontes.ts`).
 */
export function separarMarcas(texto: string, n: number): { valor: string; marcado: string } {
  const marcado = texto.replace(/\[\[\s*([^\]]*?)\s*\]\]/g, (_, dentro: string) => {
    const nums = [...new Set(dentro.split(/[,;\s]+/).map((x) => Number(x.replace(/^F/i, ''))))]
      .filter((x) => Number.isInteger(x) && x >= 1 && x <= n)
    return nums.length ? `[[${nums.join(',')}]]` : ''
  }).replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim()
  const valor = marcado
    .replace(/[ \t]*\[\[[\d,]+\]\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?)])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { valor, marcado }
}

const numerar = (fatos: FatoDaSecao[]): FatoNumerado[] => fatos.map((f, i) => ({
  n: i + 1, chave: f.chave, valor: f.valor, procedencia: f.procedencia, de: f.de,
  registro: f.registro ?? null, ocorrencia: f.ocorrencia ?? null,
}))

export async function redigir(
  secao: string,
  paragrafos: number,
  fatos: FatoDaSecao[],
  opcoes: OpcoesIA = {},
  // Vem do `planejar`, passando pelo navegador: quem chama já cortou o tamanho.
  orientacao?: string,
  // Guia do redator do modelo fixo do município; quem chama já cortou.
  guia?: string,
): Promise<Resultado> {
  const versao_prompt = guia
    ? (orientacao ? 'redacao-v2-guiada-orientada' : 'redacao-v2-guiada')
    : (orientacao ? 'redacao-v2-orientada' : 'redacao-v2')
  const numerados = numerar(fatos)
  if (!REAL) return falsaRedacao(secao, versao_prompt, numerados)

  const lista = numerados.map((f) => `F${f.n}: ${f.chave}: ${f.valor} (${f.procedencia}, ${f.de})`).join('\n')
  const linhaOrientacao = orientacao ? `\nOrientação do planejamento: ${orientacao}` : ''
  const blocoGuia = guia ? `\n\nGuia do modelo da secretaria:\n${guia}` : ''
  const r = await chamarClaude({
    output_config: { effort: 'medium' },
    system: guia
      ? (orientacao ? PROMPT_REDACAO_GUIADA_ORIENTADA : PROMPT_REDACAO_GUIADA)
      : (orientacao ? PROMPT_REDACAO_ORIENTADA : PROMPT_REDACAO),
    messages: [{
      role: 'user',
      content: `Seção: ${secao}\nTamanho: ${paragrafos} parágrafo(s).${linhaOrientacao}${blocoGuia}\n\nFatos:\n${lista}`,
    }],
  }, opcoes)

  const texto = r.texto.trim()
  const { valor, marcado } = separarMarcas(texto, numerados.length)
  return {
    bruto: { texto, uso: r.uso },
    candidatos: [{ chave: secao, valor, procedencia: 'redigiu', de: 'gerado a partir dos fatos', confianca: null, marcado, fatos: numerados }],
    custo_centavos: r.custo,
    provedor: 'anthropic',
    modelo: r.modelo,
    versao_prompt,
    simulado: false,
  }
}

// ---------------------------------------------------------------------------
// 4. Ler o PAPEL de um modelo que chegou em PDF ou foto
//
// O resto do sistema só entende Word: o plano diz o que cada parágrafo é, a
// tela desenha o .docx e a exportação devolve o mesmo arquivo. Para PDF e foto
// entrarem pelo MESMO caminho (Flávio, 05/10), eles viram Word antes: aqui se
// lê o papel em blocos, na ordem de leitura e com a formatação, e o navegador
// monta o .docx a partir disso (`web/src/relatorios/converter.ts`). As
// imagens não passam por aqui: vem só a caixa de cada uma, e o navegador
// recorta do próprio arquivo.
// ---------------------------------------------------------------------------
export interface BlocoDoPapel {
  tipo: 'texto' | 'imagem' | 'tabela' | 'vazio' | 'quebra'
  partes?: { t: string; b?: boolean; i?: boolean; u?: boolean }[]
  alinhar?: 'esquerda' | 'centro' | 'direita' | 'justificado'
  tamanho?: number
  recuo?: boolean
  pagina?: number
  caixa?: [number, number, number, number]
  o_que?: string
  linhas?: string[][]
}
export interface PapelLido { fonte?: string; tamanho?: number; blocos: BlocoDoPapel[] }

const PROMPT_MODELO = `Você recebe um relatório de fiscalização ambiental de uma secretaria municipal brasileira, \
em PDF ou fotografado, e o descreve em BLOCOS para que ele seja remontado como documento Word idêntico.

Regras que não se negociam:
1. Transcreva TODO o texto, exatamente como está, inclusive erro de grafia, na ordem de leitura. Não resuma, não corrija, não pule nada.
2. Um bloco por PARÁGRAFO. Linhas quebradas só pela largura da página se juntam num bloco; linhas que o papel separa de propósito (título, rótulo, linha de assinatura, nome, cargo, matrícula, legenda) são blocos separados.
3. Títulos de seção mantêm a numeração e a caixa do papel ("1. OBJETIVO", "2.3 CONSTATAÇÕES IN LOCO").
4. Formatação por trecho em "partes": "b" negrito, "i" itálico, "u" sublinhado. Ex.: "Motivação:" em negrito seguido do valor normal são duas partes do mesmo bloco.
5. Toda imagem (brasão, logotipo, foto, mapa, carimbo) vira bloco "imagem" no lugar em que aparece, com "pagina" (começa em 1) e "caixa" [x0, y0, x1, y1] em fração da página (0 a 1, origem no canto superior esquerdo), justa em volta da imagem. Duas fotos lado a lado são dois blocos seguidos.
6. Cabeçalho e rodapé que se repetem em toda página entram UMA vez, no lugar da primeira página. Número de página não entra.
7. Linha em branco que separa blocos de propósito (antes das assinaturas, entre pessoas) vira bloco "vazio".
8. Tabela vira bloco "tabela" com "linhas" (lista de células em texto).

Responda só com JSON, sem comentário:
{"fonte":"Times New Roman","tamanho":12,"blocos":[
 {"tipo":"texto","partes":[{"t":"...","b":true}],"alinhar":"esquerda|centro|direita|justificado","tamanho":12,"recuo":false},
 {"tipo":"imagem","pagina":1,"caixa":[0.1,0.05,0.3,0.15],"o_que":"brasão"},
 {"tipo":"tabela","linhas":[["...","..."]]},
 {"tipo":"vazio"}, {"tipo":"quebra"}]}
"tamanho" é o corpo em pontos; "recuo" diz se a primeira linha do parágrafo tem recuo; "quebra" é quebra de página que o papel força.`

export async function lerModelo(base64: string, tipoMime: string, opcoes: OpcoesIA = {}): Promise<Resultado & { papel: PapelLido }> {
  const versao_prompt = 'modelo-v1'
  if (!REAL) return falsoModelo(versao_prompt)

  const insumo = tipoMime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: tipoMime, data: base64 } }
    : { type: 'image', source: { type: 'base64', media_type: tipoMime, data: base64 } }
  // ⚠ Relatório de oito páginas transcrito inteiro chega perto de 10 mil
  // tokens de saída, e o raciocínio conta no mesmo teto. Acima de ~21 mil o
  // SDK recusa chamada sem streaming (estimativa de mais de 10 minutos).
  const { texto, uso, modelo, custo } = await chamarClaude({
    max_tokens: 20000,
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: [insumo, { type: 'text', text: PROMPT_MODELO }] }],
  }, opcoes)
  const papel = extrairJson(texto) as PapelLido
  if (!Array.isArray(papel?.blocos) || !papel.blocos.length) throw new Error('a leitura do modelo voltou sem blocos')
  return {
    papel, bruto: { uso }, candidatos: [], custo_centavos: custo,
    provedor: 'anthropic', modelo, versao_prompt, simulado: false,
  }
}

// ---------------------------------------------------------------------------
// 5. Integrar as ocorrências (os sistemas híbrido, simples e completo)
//
// Quatro sistemas de integração estão em comparação (08/10): o atual (regra
// fixa no navegador), o híbrido (regra mais IA nas seções que ela não
// reconhece), o simples (IA dá o papel de todas as seções) e o completo (um
// orquestrador planeja o documento inteiro antes da redação). As capacidades
// abaixo são as peças que os três últimos chamam.
//
// ⚠ AQUI NÃO SE VALIDA A RESPOSTA. Elas devolvem o JSON do modelo como veio
// (`resposta`), e quem confere papel, número de fato e id de foto é o
// navegador, que é quem conhece o modelo de relatório e os fatos de verdade.
// Validar dos dois lados seria duas réguas para a mesma coisa.
//
// ⚠ O trecho de cada seção é do caso ANTIGO. Ele vai no prompt só para o
// modelo entender o que a seção pede, e todos os prompts dizem isso: sem o
// aviso, nome e área do processo anterior viram fato do caso novo.
// ---------------------------------------------------------------------------
export interface SecaoDoModelo { titulo: string; trecho: string; chave_regra: string | null; gabinete: boolean }
export interface TipoDeFato { tipo: string; descricao: string }
export interface OcorrenciaDoCaso { n: number; data: string; categoria: string; endereco: string }
export interface FatoDoCaso { n: number; chave: string; valor: string; procedencia: string; de: string }
export interface FotoDoCaso { id: string; hora: string; ocorrencia: string; descricao: string }
export interface SecaoRedigida { chave: string; titulo: string; texto_marcado: string }

export type ResultadoJson = Resultado & { resposta: unknown }

const PAPEIS_EXPLICADOS = `- objetivo: por que a equipe foi a campo (a motivação e a finalidade da ação).
- localizacao: onde fica a área fiscalizada (imóvel, acesso, coordenadas).
- constatacoes: o que a equipe viu em campo.
- conclusoes: os documentos lavrados, as providências e os encaminhamentos.
- escritorio: análise de gabinete, imagem de satélite, processo administrativo, qualificação de pessoas, método ou fontes de bases de dados. O aparelho de campo não tem esse dado.`

const listaFatos = (fatos: FatoDoCaso[]) =>
  fatos.map((f) => `F${f.n}: ${f.chave}: ${f.valor} (${f.procedencia}, ${f.de})`).join('\n') || '(nenhum fato)'

// As três capacidades de JSON têm a mesma forma: system fixo, um texto do
// usuário, esforço padrão da ação (o do pedido sobrescreve, em `chamarClaude`).
async function pedirJson(
  system: string, conteudo: string, esforco: string, versao_prompt: string, opcoes: OpcoesIA,
  max_tokens = 16000,
): Promise<ResultadoJson> {
  const r = await chamarClaude({
    max_tokens,
    output_config: { effort: esforco },
    system,
    messages: [{ role: 'user', content: conteudo }],
  }, opcoes)
  const resposta = extrairJson(r.texto)
  return {
    resposta, bruto: { texto: r.texto, uso: r.uso }, candidatos: [], custo_centavos: r.custo,
    provedor: 'anthropic', modelo: r.modelo, versao_prompt, simulado: false,
  }
}

// --- 5a. Mapear: que papel cada seção do modelo tem ------------------------
const PROMPT_MAPA = `Você recebe as seções do modelo de relatório de fiscalização ambiental de uma secretaria municipal brasileira \
e diz que PAPEL cada seção tem no relatório novo.

Papéis possíveis:
${PAPEIS_EXPLICADOS}

Regras que não se negociam:
1. Cada um dos quatro papéis de prosa (objetivo, localizacao, constatacoes, conclusoes) vai para no MÁXIMO UMA seção. Se duas seções parecem pedir o mesmo papel, escolha a que melhor o serve; a outra fica como escritorio.
2. Seção que descreve método ou fontes de dados de escritório é escritorio, mesmo que o título tenha a palavra "metodologia".
3. O trecho de cada seção é do caso ANTIGO, um relatório anterior já preenchido. Ele serve só para entender o que a seção pede: não é fato do caso novo.
4. Em "recebe", liste só tipos de fato da lista dada que a seção usa de verdade. Pode ficar vazio.
5. "porque" é uma frase curta.
6. Repita o título da seção exatamente como veio.

Responda só com JSON, sem comentário:
{"secoes":[{"titulo":"...","papel":"...","recebe":["tipo"],"porque":"..."}]}`

export async function mapear(
  sistema: 'hibrido' | 'simples',
  secoes: SecaoDoModelo[],
  tipos: TipoDeFato[],
  opcoes: OpcoesIA = {},
): Promise<ResultadoJson> {
  const versao_prompt = 'mapa-v1'
  if (!REAL) return falsoMapa(sistema, secoes, versao_prompt)

  const hibrido = sistema === 'hibrido'
  const linhas = secoes.map((s, i) => {
    const estado = hibrido
      ? (s.chave_regra ? `DECIDIDA, papel ${s.chave_regra}` : 'A DECIDIR')
      : 'A DECIDIR'
    return `Seção ${i + 1}: "${s.titulo}" [${estado}]${s.gabinete ? ' (a regra do sistema suspeita que é de gabinete)' : ''}\n` +
      `Trecho do caso antigo: ${s.trecho || '(vazio)'}`
  }).join('\n\n')
  const instrucao = hibrido
    ? 'As seções marcadas DECIDIDA já têm papel dado pela regra do sistema: NÃO responda por elas. Elas estão aqui como contexto, e o papel delas conta como ocupado na regra 1. Responda só pelas seções marcadas A DECIDIR.'
    : 'Responda por TODAS as seções, na ordem em que vieram.'
  const listaTipos = tipos.map((t) => `- ${t.tipo}: ${t.descricao}`).join('\n') || '(nenhum)'

  return pedirJson(
    PROMPT_MAPA,
    `${instrucao}\n\nSeções do modelo:\n\n${linhas}\n\nTipos de fato disponíveis:\n${listaTipos}`,
    'medium', versao_prompt, opcoes,
  )
}

// --- 5b. Descrever uma foto de campo ---------------------------------------
const PROMPT_FOTO = `Descreva em uma ou duas frases objetivas o que esta foto mostra, para um relatório de fiscalização ambiental: \
vegetação, solo exposto, fogo ou cinza, máquinas, madeira, estrada, construção, papel ou documento fotografado.

Regras que não se negociam:
1. Se a foto é de um papel ou documento, diga isso. Se está escura, borrada ou ilegível, diga isso.
2. Não identifique pessoas e não qualifique a conduta de ninguém.
3. Não escreva número que não esteja visível na imagem.
4. Não deduza o lugar.

Responda só com o texto da descrição, sem aspas e sem prefixo.`

export async function descreverFoto(
  imagemBase64: string, tipoMime: string, opcoes: OpcoesIA = {},
): Promise<Resultado & { descricao: string }> {
  const versao_prompt = 'foto-v1'
  if (!REAL) return falsaFoto(versao_prompt)

  const { texto, uso, modelo, custo } = await chamarClaude({
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: tipoMime, data: imagemBase64 } },
        { type: 'text', text: PROMPT_FOTO },
      ],
    }],
  }, opcoes)
  // Mesmo mandado não fazer, o modelo às vezes abre com "Descrição:" ou põe
  // a frase entre aspas. A legenda vai para o papel, e não pode levar isso.
  const descricao = texto.trim()
    .replace(/^(descri[cç][aã]o|legenda)\s*:\s*/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim()
  return {
    descricao, bruto: { texto, uso }, candidatos: [], custo_centavos: custo,
    provedor: 'anthropic', modelo, versao_prompt, simulado: false,
  }
}

// --- 5c. Planejar o documento inteiro (o orquestrador) ---------------------
const PROMPT_PLANO = `Você planeja um relatório de fiscalização ambiental municipal brasileiro ANTES da redação. \
Outro modelo vai redigir cada seção depois, seguindo o seu plano e usando só os fatos que você indicar.

Você recebe as seções do modelo de relatório da secretaria, as ocorrências de campo que entram no relatório, \
os FATOS numerados (F1, F2, ...) com a procedência de cada um, e as fotos com uma descrição curta.

Papéis possíveis para cada seção:
${PAPEIS_EXPLICADOS}

O que você faz:
1. Decida se as ocorrências são UM caso (o mesmo imóvel ou a mesma ação) ou VÁRIOS, com uma frase de porquê.
2. Para cada seção do modelo, dê o papel, os números dos fatos que ela usa e uma orientação curta para o redator. Exemplos de orientação: "tratar as duas ocorrências em parágrafos separados, pela ordem das datas"; "não repetir área e autuado, que já estão nas constatações".
3. Cada um dos quatro papéis de prosa (objetivo, localizacao, constatacoes, conclusoes) vai para no MÁXIMO UMA seção. Um fato só vai para mais de uma seção se for indispensável nas duas.
4. Escolha as fotos que entram no relatório e a ordem, no máximo 12, com legenda curta e factual baseada só na descrição. Foto escura, repetida ou de papel fica de fora.
5. Aponte as contradições entre fatos (área do auto contra a da ficha, nome digitado contra o lido, datas que não batem), citando os números.

Regras que não se negociam:
- Não invente fato e não conclua sobre a conduta de ninguém.
- O trecho de cada seção é do caso ANTIGO, um relatório anterior já preenchido. Ele serve só para entender o que a seção pede: não é fato do caso novo.
- A sugestão da regra do sistema, quando vier, é só sugestão: você pode discordar.
- Repita o título de cada seção exatamente como veio. Use só números de fato e ids de foto que estão na lista.

Responda só com JSON, sem comentário:
{"caso":"um|varios","porque":"...","secoes":[{"titulo":"...","papel":"...","fatos":[1,2],"orientacao":"..."}],"fotos":[{"id":"...","legenda":"..."}],"alertas":[{"texto":"...","fatos":[3,7]}]}`

export async function planejar(
  secoes: SecaoDoModelo[],
  ocorrencias: OcorrenciaDoCaso[],
  fatos: FatoDoCaso[],
  fotos: FotoDoCaso[],
  opcoes: OpcoesIA = {},
): Promise<ResultadoJson> {
  const versao_prompt = 'plano-v1'
  if (!REAL) return falsoPlano(secoes, fatos, fotos, versao_prompt)

  const linhasSecoes = secoes.map((s, i) => {
    const dicas = [
      s.chave_regra ? `a regra do sistema sugere o papel ${s.chave_regra}` : '',
      s.gabinete ? 'a regra do sistema suspeita que é de gabinete' : '',
    ].filter(Boolean).join('; ')
    return `Seção ${i + 1}: "${s.titulo}"${dicas ? ` (${dicas})` : ''}\nTrecho do caso antigo: ${s.trecho || '(vazio)'}`
  }).join('\n\n')
  const linhasOcorrencias = ocorrencias
    .map((o) => `Ocorrência ${o.n}: ${o.data}; ${o.categoria || 'sem categoria'}; ${o.endereco || 'sem endereço'}`)
    .join('\n') || '(nenhuma)'
  const linhasFotos = fotos
    .map((f) => `${f.id} | ${f.hora} | ocorrência ${f.ocorrencia} | ${f.descricao || 'sem descrição'}`)
    .join('\n') || '(nenhuma)'

  // ⚠ O orquestrador lê o caso inteiro e devolve o plano de todas as seções:
  // é a chamada mais longa do relatório. 16 mil de teto (raciocínio mais
  // resposta) é o mesmo que já se usa por padrão, escrito aqui de propósito
  // para ninguém baixar achando que é só uma lista curta.
  return pedirJson(
    PROMPT_PLANO,
    `Seções do modelo:\n\n${linhasSecoes}\n\nOcorrências:\n${linhasOcorrencias}\n\n` +
      `Fatos:\n${listaFatos(fatos)}\n\nFotos (id | hora | ocorrência | descrição):\n${linhasFotos}`,
    'high', versao_prompt, opcoes, 16000,
  )
}

// --- 5d. Conferir o documento redigido -------------------------------------
const PROMPT_CONFERENCIA = `Você confere um relatório de fiscalização ambiental municipal brasileiro já redigido, contra a lista de FATOS numerados (F1, F2, ...) que o sustentam.

Cada frase do texto termina com os números dos fatos que a sustentam entre colchetes duplos, como [[1,4]].

Aponte, e só aponte:
1. Frase com número (área, data, coordenada, valor, número de documento) que não está no fato que ela cita.
2. Contradição entre seções.
3. A mesma informação repetida em seções diferentes sem necessidade.
4. Fato relatado (áudio, nota) escrito como se tivesse sido constatado pela equipe.

Regras que não se negociam:
- Não reescreva nada e não sugira texto novo.
- Cite as chaves das seções e os números dos fatos envolvidos.
- Se não houver nada a apontar, devolva a lista vazia.

Responda só com JSON, sem comentário:
{"alertas":[{"texto":"...","secoes":["constatacoes"],"fatos":[2]}]}`

export async function conferir(
  secoes: SecaoRedigida[],
  fatos: FatoDoCaso[],
  opcoes: OpcoesIA = {},
): Promise<ResultadoJson> {
  const versao_prompt = 'conferencia-v1'
  if (!REAL) return falsaConferencia(secoes, fatos, versao_prompt)

  const texto = secoes.map((s) => `Seção [${s.chave}] "${s.titulo}":\n${s.texto_marcado || '(vazia)'}`).join('\n\n')
  return pedirJson(
    PROMPT_CONFERENCIA,
    `Documento redigido:\n\n${texto}\n\nFatos:\n${listaFatos(fatos)}`,
    'medium', versao_prompt, opcoes,
  )
}

// --- 5e. Revisar: dicas de redação para o relatório num modelo fixo ---------
// A "Revisão do texto com IA" do painel de Dicas (Flávio, 14/10). Base interna:
// as diretrizes de checagem do MP (modelo de parecer técnico), mas nada disso
// aparece para quem usa: a resposta é sugestão em tom de oferta, nunca
// cobrança. A lista de regras (o que o código já confere) vai junto, para a
// IA NÃO repetir o que a lista já diz. Cada sugestão precisa de um trecho
// copiado do papel e de fatos: o navegador joga fora a que vier sem eles.
export interface SecaoParaRevisar { chave: string; titulo: string; texto: string }

const PROMPT_REVISAO = `Você ajuda a secretaria municipal de meio ambiente a deixar um relatório de fiscalização ambiental mais claro e completo. O relatório está no papel da própria secretaria; você lê as seções de texto e os FATOS numerados (F1, F2, ...) que o aplicativo registrou em campo.

Procure só o que uma regra fixa não vê:
1. Número, data, área ou nome no texto que não bate com um fato (ou que aparece diferente em duas seções).
2. Trecho vago que um fato disponível deixaria preciso (por exemplo, área sem hectares quando o fato traz a área).
3. Ligação fraca entre a pessoa e a área ou o dano, quando os fatos têm algo que a fortalece.
4. Contexto que os fatos têm e o texto não diz (um relato gravado, uma foto com hora e lugar, um documento lavrado).

Regras que não se negociam:
- Tom de oferta e de colega, nunca de cobrança: "dá para...", "se fizer sentido...". Nada de "está faltando", "errado", "obrigatório". Não mencione Ministério Público, promotor, parecer nem processo judicial.
- Cada sugestão copia em "trecho" um pedaço EXATO do texto da seção (de 3 a 20 palavras), e cita em "fatos" os números dos fatos em que se apoia. Sem trecho exato ou sem fato, não sugira.
- Nunca invente fato. Se propuser texto novo em "novo", ele substitui o trecho e só usa o que os fatos dizem; se não der para propor texto, deixe "novo" vazio.
- O texto pode ter marcas de destaque do papel: **negrito** e *itálico*. Copie o trecho com as marcas, e mantenha no "novo" as marcas do que continuar igual.
- Não repita o que já está na lista de pontos que o código confere (abaixo de "Já conferido por regra").
- "titulo" tem até 6 palavras. "texto" tem até 30 palavras e diz o que se ganha.
- "peso": 3 se faz mais diferença, 2 se ajuda, 1 se é detalhe.
- No máximo 6 sugestões. Se não houver nada útil, devolva a lista vazia.

Responda só com JSON, sem comentário:
{"sugestoes":[{"secao":"chave","titulo":"...","texto":"...","trecho":"...","novo":"...","fatos":[1],"peso":2}]}`

export async function revisar(
  secoes: SecaoParaRevisar[],
  fatos: FatoDoCaso[],
  conferido: string[],
  opcoes: OpcoesIA = {},
): Promise<ResultadoJson> {
  // v2 (15/10): manter as marcas **negrito** no texto novo (o Sonnet as tirava).
  const versao_prompt = 'revisao-v2'
  if (!REAL) return falsaRevisao(secoes, fatos, versao_prompt)
  const texto = secoes.map((s) => `Seção [${s.chave}] "${s.titulo}":\n${s.texto || '(vazia)'}`).join('\n\n')
  return pedirJson(
    PROMPT_REVISAO,
    `Seções do relatório:\n\n${texto}\n\nFatos:\n${listaFatos(fatos)}\n\nJá conferido por regra:\n${conferido.map((x) => `- ${x}`).join('\n') || '(nada)'}`,
    'medium', versao_prompt, opcoes,
  )
}

// ---------------------------------------------------------------------------
// O modo falso. Respostas gravadas, com defeito de propósito.
//
// ⚠ ELAS TRAZEM ERRO DE LEITURA PLANTADO, e isso é o ponto: um simulador que
// devolve tudo certo faz a tela de conferência parecer dispensável. Aqui o CPF
// não fecha o dígito e o número do auto diverge entre dois papéis, que são
// exatamente os dois casos que a tela existe para resolver.
// ---------------------------------------------------------------------------
const marca = (c: Candidato[]): Candidato[] =>
  c.map((x) => ({ ...x, de: `${x.de} (simulado)` }))

function falsoDocumento(versao_prompt: string): Resultado {
  return {
    bruto: { simulado: true, aviso: 'resposta gravada, nenhum provedor foi chamado' },
    candidatos: marca([
      { chave: 'numero', valor: '00134', procedencia: 'leu', de: 'cabeçalho do auto', confianca: 0.91 },
      { chave: 'serie', valor: 'B', procedencia: 'leu', de: 'cabeçalho do auto', confianca: 0.88 },
      { chave: 'autuado_nome', valor: 'Antônio Ferreira da Silva', procedencia: 'leu', de: 'campo do autuado', confianca: 0.82 },
      { chave: 'autuado_cpf_cnpj', valor: '123.456.789-00', procedencia: 'leu', de: 'campo do autuado', confianca: 0.54 },
      { chave: 'area_ha', valor: '18,98', procedencia: 'leu', de: 'campo da área', confianca: 0.77 },
      { chave: 'artigo', valor: 'Art. 51', procedencia: 'leu', de: 'enquadramento', confianca: 0.93 },
    ]),
    custo_centavos: 0,
    provedor: 'simulado',
    modelo: 'simulado',
    versao_prompt,
    simulado: true,
  }
}

function falsoAudio(versao_prompt: string): Resultado {
  return {
    bruto: { simulado: true, text: 'aqui a gente tem uma area de mais ou menos dezoito hectares, o pessoal passou a esteira ja faz tempo' },
    candidatos: marca([{
      chave: 'transcricao',
      valor: 'aqui a gente tem uma area de mais ou menos dezoito hectares, o pessoal passou a esteira ja faz tempo',
      procedencia: 'leu',
      de: 'transcrição do áudio de campo',
      confianca: null,
    }]),
    custo_centavos: 0,
    provedor: 'simulado',
    modelo: 'simulado',
    versao_prompt,
    simulado: true,
  }
}

const TEXTOS: Record<string, string> = {
  objetivo: 'Atender ao alerta de desmatamento identificado na área, verificar em campo a supressão de vegetação nativa e lavrar os documentos cabíveis.',
  localizacao: 'A área inspecionada situa-se no imóvel indicado pelo cadastro ambiental rural, com acesso por estrada vicinal, conforme coordenadas registradas pela equipe em campo.',
  constatacoes: 'Constatou-se supressão de vegetação nativa em área contígua à sede da propriedade, com solo exposto e vestígios de uso de máquina de esteira. Segundo a equipe, foi localizada na mesma diligência uma segunda derrubada, mais recente, fora de qualquer alerta dos sistemas de monitoramento. No pátio havia madeira serrada empilhada, sem documentação apresentada no momento da fiscalização.',
  conclusoes: 'Diante do constatado, foram lavrados os documentos de fiscalização cabíveis, com ciência do autuado no local. Recomenda-se o encaminhamento ao setor competente para instrução do processo administrativo.',
}

// Com fatos, o simulado escreve uma frase por fato dos três primeiros, citando
// o número, para a tela de origem ser testável sem custo. Sem fatos, o texto
// gravado de sempre.
function falsaRedacao(secao: string, versao_prompt: string, fatos: FatoNumerado[] = []): Resultado {
  const texto = fatos.length
    ? fatos.slice(0, 3).map((f) => `Conforme ${f.de}, ${f.chave.replace(/^ocorrencia_\d+_de_[\d/]+\./, '').replace(/_/g, ' ')}: ${f.valor}. [[${f.n}]]`).join(' ')
    : (TEXTOS[secao] ?? `Texto simulado para a seção ${secao}, gerado sem chamar provedor nenhum.`)
  const { valor, marcado } = separarMarcas(texto, fatos.length)
  return {
    bruto: { simulado: true, texto },
    candidatos: marca([{ chave: secao, valor, procedencia: 'redigiu', de: 'gerado a partir dos fatos', confianca: null,
      ...(fatos.length ? { marcado, fatos } : {}) }]),
    custo_centavos: 0,
    provedor: 'simulado',
    modelo: 'simulado',
    versao_prompt,
    simulado: true,
  }
}

// Sem provedor não há como ler o papel de ninguém: o simulado devolve um
// relatório genérico, com as partes que o plano reconhece, e a tela diz que é
// esqueleto e não a leitura do arquivo.
function falsoModelo(versao_prompt: string): Resultado & { papel: PapelLido } {
  const T = (t: string, o: Partial<BlocoDoPapel> = {}, b = false): BlocoDoPapel => ({ tipo: 'texto', partes: [{ t, b }], ...o })
  const papel: PapelLido = {
    fonte: 'Times New Roman', tamanho: 12,
    blocos: [
      T('SECRETARIA MUNICIPAL DE MEIO AMBIENTE', { alinhar: 'centro' }, true),
      T('Município - PA, 10 de junho de 2026.', { alinhar: 'direita' }),
      { tipo: 'vazio' },
      T('RELATÓRIO DE CONSTATAÇÃO Nº 01/2026', { alinhar: 'centro' }, true),
      { tipo: 'texto', partes: [{ t: 'Motivação:', b: true }, { t: ' denúncia registrada na ouvidoria.' }] },
      T('1. OBJETIVO', {}, true),
      T('A presente ação teve por objetivo verificar em campo a ocorrência registrada, no imóvel indicado pelo cadastro ambiental rural.', { alinhar: 'justificado', recuo: true }),
      T('2. CONSTATAÇÕES IN LOCO', {}, true),
      T('A equipe chegou ao local e registrou a área de pastagem formada sobre o polígono do alerta, com as coordenadas obtidas por GPS.', { alinhar: 'justificado', recuo: true }),
      { tipo: 'imagem', pagina: 1, caixa: [0.2, 0.55, 0.8, 0.8], o_que: 'foto' },
      { tipo: 'texto', partes: [{ t: 'Figura 1:', b: true }, { t: ' Área de pastagem identificada', i: true }, { t: '.' }], alinhar: 'centro' },
      T('3. CONSIDERAÇÕES FINAIS', {}, true),
      T('Foi lavrada notificação para apresentação de autorização de supressão de vegetação.', { alinhar: 'justificado', recuo: true }),
      { tipo: 'vazio' },
      T('Fulano de Tal', { alinhar: 'centro' }, true),
      T('Fiscal Ambiental', { alinhar: 'centro' }),
      T('Mat. 0000000', { alinhar: 'centro' }),
    ],
  }
  return {
    papel, bruto: { simulado: true, aviso: 'esqueleto genérico, nenhum provedor foi chamado' }, candidatos: [],
    custo_centavos: 0, provedor: 'simulado', modelo: 'simulado', versao_prompt, simulado: true,
  }
}

// As quatro peças da integração, simuladas. Determinísticas de propósito: a
// comparação entre sistemas sem custo só serve se a mesma entrada der sempre a
// mesma saída. E cada uma traz algo que a tela precisa mostrar (um alerta, uma
// seção de escritório), para o caminho ser exercitado inteiro.
const simuladoJson = (resposta: unknown, versao_prompt: string): ResultadoJson => ({
  resposta,
  bruto: { simulado: true, aviso: 'resposta gravada, nenhum provedor foi chamado', resposta },
  candidatos: [], custo_centavos: 0, provedor: 'simulado', modelo: 'simulado', versao_prompt, simulado: true,
})

function falsoMapa(sistema: 'hibrido' | 'simples', secoes: SecaoDoModelo[], versao_prompt: string): ResultadoJson {
  // No híbrido a regra já respondeu pelas seções com chave; o simulado só
  // responde pelas outras, e as manda para o escritório.
  const alvo = sistema === 'hibrido' ? secoes.filter((s) => !s.chave_regra) : secoes
  return simuladoJson({
    secoes: alvo.map((s) => ({
      titulo: s.titulo,
      papel: sistema === 'hibrido' ? 'escritorio' : (s.chave_regra ?? 'escritorio'),
      porque: 'resposta simulada',
    })),
  }, versao_prompt)
}

function falsaFoto(versao_prompt: string): Resultado & { descricao: string } {
  const descricao = 'Área com solo exposto e restos de vegetação cortada (descrição simulada).'
  return {
    descricao, bruto: { simulado: true, texto: descricao }, candidatos: [], custo_centavos: 0,
    provedor: 'simulado', modelo: 'simulado', versao_prompt, simulado: true,
  }
}

// Critério simples: os três primeiros fatos vão para o objetivo, se houver
// seção de objetivo, e todos os demais (ou todos, sem objetivo) para as
// constatações. As outras seções com regra entram sem fato.
function falsoPlano(secoes: SecaoDoModelo[], fatos: FatoDoCaso[], fotos: FotoDoCaso[], versao_prompt: string): ResultadoJson {
  const comRegra = secoes.filter((s) => s.chave_regra)
  const temObjetivo = comRegra.some((s) => s.chave_regra === 'objetivo')
  const nums = fatos.map((f) => f.n)
  const doObjetivo = temObjetivo ? nums.slice(0, 3) : []
  const dasConstatacoes = temObjetivo ? nums.slice(3) : nums
  return simuladoJson({
    caso: 'um',
    porque: 'resposta simulada',
    secoes: comRegra.map((s) => ({
      titulo: s.titulo,
      papel: s.chave_regra,
      fatos: s.chave_regra === 'objetivo' ? doObjetivo : s.chave_regra === 'constatacoes' ? dasConstatacoes : [],
      orientacao: 'orientação simulada',
    })),
    fotos: fotos.slice(0, 6).map((f) => ({ id: f.id, legenda: f.descricao || 'Registro fotográfico' })),
    alertas: [{ texto: 'Alerta simulado: confira a área do auto contra a da ficha.', fatos: nums.slice(0, 1) }],
  }, versao_prompt)
}

function falsaConferencia(secoes: SecaoRedigida[], fatos: FatoDoCaso[], versao_prompt: string): ResultadoJson {
  return simuladoJson({
    alertas: [{
      texto: 'Alerta simulado: a mesma informação aparece em mais de uma seção.',
      secoes: secoes.slice(0, 1).map((s) => s.chave),
      fatos: fatos.slice(0, 1).map((f) => f.n),
    }],
  }, versao_prompt)
}

// Uma sugestão boa (trecho que existe) e uma sem trecho exato, que o navegador
// tem de jogar fora: é o filtro que o simulado exercita.
function falsaRevisao(secoes: SecaoParaRevisar[], fatos: FatoDoCaso[], versao_prompt: string): ResultadoJson {
  const s = secoes.find((x) => x.texto.split(/\s+/).length >= 6)
  const sugestoes = s ? [
    { secao: s.chave, titulo: 'Citar o que foi gravado (simulado)', texto: 'Dizer que o relato foi gravado em áudio dá mais peso a ele.',
      trecho: s.texto.split(/\s+/).slice(0, 6).join(' '), novo: '', fatos: fatos.slice(0, 1).map((f) => f.n), peso: 2 },
    { secao: s.chave, titulo: 'Sugestão sem trecho (simulado)', texto: 'Esta deve ser descartada pelo filtro.',
      trecho: 'trecho que não existe no papel', novo: '', fatos: [1], peso: 1 },
  ] : []
  return simuladoJson({ sugestoes }, versao_prompt)
}

// O modelo às vezes embrulha o JSON em cerca de código, mesmo mandado não fazer.
function extrairJson(texto: string): unknown {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(limpo)
  } catch {
    const i = limpo.indexOf('{'), j = limpo.lastIndexOf('}')
    if (i >= 0 && j > i) return JSON.parse(limpo.slice(i, j + 1))
    throw new Error('o provedor não devolveu JSON legível')
  }
}
