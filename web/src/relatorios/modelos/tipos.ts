// O formato declarativo dos modelos fixos de relatório, um por município.
//
// Decisão do Flávio (08/10/2026): a aba Relatórios deixa de tentar entender
// papel arbitrário. Cada secretaria tem o SEU papel, recriado à mão e fiel, e
// o que a tela mostra é idêntico em estrutura ao papel. A descrição de um
// modelo é dado (este arquivo diz a forma); quem desenha são dois
// renderizadores que leem a MESMA descrição:
//   - `Papel.tsx`, que desenha as páginas A4 na tela (o que a secretaria revisa);
//   - `gerar-docx.ts`, que escreve o .docx (o que a secretaria baixa).
// A tela e o arquivo concordam porque os dois passam por `resolver.ts`, que
// decide o texto de cada lugar (slot) uma vez só.
//
// ⚠ UNIDADE ÚNICA: PONTO TIPOGRÁFICO (pt, 1/72 de polegada). No .docx vira
// twip (pt x 20), EMU (pt x 12700) ou meio-ponto (pt x 2); no CSS, `pt` mesmo.
// Medida tirada do XML do original se converte na hora de escrever o modelo
// (1417 twips = 70,85 pt) e fica comentada ao lado.

import type { SecaoDeProsa } from '../razao.ts'

export type Alinhamento = 'esquerda' | 'centro' | 'direita' | 'justificado'

/** Formato de um trecho de texto. Tudo opcional: o que falta vem do estilo. */
export interface FormatoTexto {
  fonte?: string
  tam?: number
  b?: boolean
  i?: boolean
  u?: boolean
  /** Hexadecimal sem #, como no Word ("1F3864"). */
  cor?: string
  /** Fundo do trecho (sombreamento), hexadecimal sem #. */
  fundo?: string
  caixaAlta?: boolean
}

export interface Tab { pos: number; tipo?: 'esquerda' | 'direita' | 'centro'; guia?: 'pontos' | 'nenhuma' }

export interface Traco {
  estilo: 'simples' | 'dupla' | 'tracejada' | 'nenhuma'
  /** Espessura em pt (0,5 é o fio padrão do Word). */
  espessura: number
  cor?: string
}
export interface Bordas {
  topo?: Traco; base?: Traco; esquerda?: Traco; direita?: Traco
  /** Só em tabela: as linhas de dentro. */
  dentroH?: Traco; dentroV?: Traco
}

/** Formato de parágrafo. Espaços em pt; entrelinha é múltiplo da linha simples. */
export interface FormatoParagrafo {
  alinhar?: Alinhamento
  recuo?: { esquerda?: number; direita?: number; primeira?: number; deslocamento?: number }
  antes?: number
  depois?: number
  /** 1 = simples, 1,5 = uma e meia. No Word: `w:line` = 240 x entrelinha. */
  entrelinha?: number
  /** Entrelinha exata em pt (o Word chama de "Exatamente"). Ganha de `entrelinha`. */
  entrelinhaExata?: number
  tabs?: Tab[]
  manterComProximo?: boolean
  /** Sombreamento do parágrafo inteiro (faixa de título em Ulianópolis). */
  fundo?: string
  bordas?: Bordas
}

/** Estilo nomeado: formato de parágrafo mais o formato do texto. */
export interface Estilo extends FormatoParagrafo { texto?: FormatoTexto }

// ------------------------------------------------------------- trechos --

/** Texto fixo do papel, verbatim. */
export interface TrechoTexto extends FormatoTexto { t: string; link?: string }
/** Um lugar a preencher, embutido no meio do texto. */
export interface TrechoSlot extends FormatoTexto { slot: string }
/** Número da página ou total de páginas ("Página X de Y"). */
export interface TrechoCampo extends FormatoTexto { campo: 'pagina' | 'paginas' }
export interface TrechoTab { tab: true }
export interface TrechoQuebra { quebraLinha: true }
/** Lista do escritório repetida DENTRO da linha (o enquadramento de
 *  Altamira: "Art. 241, Inciso I, da Lei ..., e disposto no Art. 240, ...").
 *  Os trechos citam o item como `slot('lista.campo')`; `separador` vai entre
 *  os itens e `ultimo` antes do último (padrão: o separador). Lista vazia
 *  mostra uma vez só, com as lacunas. */
export interface TrechoLista {
  lista: string
  trechos: Trecho[]
  separador: string
  ultimo?: string
  /** Campos pelos quais ordenar os itens (número e romano em ordem numérica). */
  ordenar?: string[]
}
/** Trechos que só existem quando a condição vale, dentro da linha (a frase
 *  do embargo em Paragominas, só quando há termo de embargo). */
export interface TrechoSe { se: Condicao; trechos: Trecho[] }
export type Trecho = TrechoTexto | TrechoSlot | TrechoCampo | TrechoTab | TrechoQuebra | TrechoLista | TrechoSe

// -------------------------------------------------------------- blocos --

interface BaseParagrafo extends FormatoParagrafo {
  /** Nome em `Modelo.estilos`. O que o bloco declara ganha do estilo. */
  estilo?: string
  /** Formato base dos trechos deste parágrafo. */
  texto?: FormatoTexto
  /** O parágrafo só existe quando a condição vale (o bloco de validação
   *  remota de Paragominas, só sem vistoria em campo). */
  condicao?: Condicao
}

/** Condição sobre o valor resolvido de um slot. `tem_texto`: o slot tem
 *  valor OU está em lacuna (o papel ainda mostra a forma); `em_branco`: o
 *  slot saiu vazio (`emBranco` sem valor, ou deixado em branco na revisão);
 *  `tem_valor`: o slot tem valor de verdade (lacuna não conta). */
export interface Condicao { slot: string; quando: 'tem_texto' | 'em_branco' | 'tem_valor' }

/** Parágrafo com trechos fixos e slots embutidos. `titulo` e `data_local` são
 *  o mesmo desenho com nome de função, para quem lê o modelo e para os testes. */
export interface Paragrafo extends BaseParagrafo {
  tipo: 'paragrafo' | 'titulo' | 'data_local'
  trechos: Trecho[]
}

/** Linha em branco do papel. Ela ocupa altura, e a altura depende do tamanho
 *  da fonte da marca de parágrafo: por isso tem `texto`. */
export interface Vazio extends BaseParagrafo { tipo: 'vazio' }

/** Título de seção, com número e título VERBATIM do papel ("4." e
 *  "HISTÓRICO:"). `ate` é onde o título começa, medido do recuo esquerdo (o
 *  Word põe uma tabulação depois do número). `depois` são trechos que seguem
 *  o título na mesma linha ("LOCAL DA INSPEÇÃO: " + slot). */
export interface Secao extends BaseParagrafo {
  tipo: 'secao'
  id: string
  numero?: string
  titulo: string
  nivel: 1 | 2
  ate?: number
  trechosDepois?: Trecho[]
  /** Fora do índice (o padrão é entrar). */
  foraDoIndice?: boolean
}

/** Prosa redigida pela IA: cada parágrafo do texto vira um parágrafo com este
 *  formato. Vazia, aparece como lacuna com o mesmo formato. */
export interface Prosa extends BaseParagrafo { tipo: 'prosa'; slot: string }

export interface Celula {
  span?: number
  mesclarV?: 'inicio' | 'continua'
  fundo?: string
  bordas?: Bordas
  valign?: 'topo' | 'centro' | 'base'
  /** Hachura sobre o fundo (amostras da legenda do mapa de Ulianópolis). */
  hachura?: { tipo: 'diagonal' | 'diagonalInversa' | 'cruzada'; cor: string }
  blocos: BlocoDeCelula[]
}
export interface LinhaTabela {
  /** Altura mínima em pt (o Word chama de "Pelo menos"). */
  altura?: number
  exata?: boolean
  /** Linha que se repete uma vez por item do slot de lista (a tabela da
   *  multa). As células citam `slot('lista.campo')`. */
  repetir?: string
  celulas: Celula[]
}
/** Tabela ou quadro. `colunas` é a grade (larguras em pt, como `w:tblGrid`);
 *  cada célula ocupa `span` colunas da grade. */
export interface Tabela {
  tipo: 'tabela'
  colunas: number[]
  alinhar?: 'esquerda' | 'centro' | 'direita'
  /** Deslocamento da tabela a partir da margem esquerda (Word: tblInd). */
  recuo?: number
  bordas?: Bordas
  margemCelula?: { esquerda: number; direita: number; topo?: number; base?: number }
  /** Estilo base dos parágrafos dentro das células. */
  estilo?: string
  /** A tabela não se parte entre páginas (o quadro de Resultados de
   *  Paragominas): no Word, "manter com o próximo" em todas as linhas menos a
   *  última; na tela, vai inteira para a página seguinte. */
  inteira?: boolean
  linhas: LinhaTabela[]
}

/** Imagem fixa do modelo (logo, brasão), no fluxo ou flutuando na página. */
export interface Imagem {
  tipo: 'imagem'
  /** Caminho em `web/public` ("modelos/tailandia/brasao.png"). */
  src: string
  largura: number
  altura: number
  alt: string
  alinhar?: Alinhamento
  /** Posição absoluta a partir do canto superior esquerdo da PÁGINA. */
  flutuante?: { x: number; y: number; atras?: boolean; opacidade?: number }
}

/** Como a legenda numerada de foto, figura e mapa se escreve neste papel. */
export interface Legenda {
  /** "Imagem", "Figura", "Foto", "Mapa". */
  prefixo: string
  /** Quantos dígitos o número tem ("01" = 2). */
  digitos: number
  /** O que vem entre o número e o texto, verbatim (" – ", ": ", " - "). */
  separador: string
  /** O que fecha a legenda (".", ""). */
  final?: string
  /** Formato do "Imagem 01 –" (no papel de Tailândia, negrito). */
  numero?: FormatoTexto
  /** Texto da foto que chega sem descrição, quando o papel tem uma fórmula
   *  fixa ("Área da propriedade objeto de infração." em Altamira). Sem ele,
   *  a legenda vira lacuna. */
  padrao?: string
  estilo?: string
  formato?: Estilo
}

/** Grade de fotos com legenda numerada. Cada foto cabe numa caixa
 *  `largura` x `altura` sem deformar (a maior que couber, centrada). */
export interface Fotos {
  tipo: 'fotos'
  slot: string
  colunas: number
  /** A caixa de cada foto, em pt. */
  largura: number
  altura: number
  /** 'conter' (padrão): a maior que couber, sem cortar. 'cobrir': enche a
   *  caixa e corta o que sobra, sem deformar (a grade de Altamira). */
  ajuste?: 'conter' | 'cobrir'
  /** Só as fotos deitadas ou só as em pé (Ulianópolis põe as paisagens 2 por
   *  linha e as retratos 3 por linha, em grades separadas do mesmo slot). */
  orientacao?: 'paisagem' | 'retrato'
  /** Espaço entre colunas e entre linhas da grade, em pt. */
  espacoH?: number
  espacoV?: number
  /** A grade encostada na margem ou centrada (padrão: centrada). */
  alinhar?: 'esquerda' | 'centro'
  /** Sem legenda, a grade não numera (Ulianópolis). */
  legenda?: Legenda
  /** O primeiro número da legenda (Altamira começa em 2: a Figura 1 é o mapa). */
  numeroInicial?: number
  /** Grade com bordas (Altamira): a foto e a legenda moram na mesma célula. */
  grade?: Bordas
  /** Altura fixa de cada linha da grade, em pt (com `grade`). */
  alturaLinha?: number
  bordaFoto?: Traco
}

/** Mapa ou figura única com legenda (o mapa de localização, a análise de
 *  satélite). Vem do escritório como imagem. */
export interface Figura {
  tipo: 'figura'
  slot: string
  /** Texto da legenda: slot (o escritório escreve) ou texto fixo. */
  legendaSlot?: string
  legendaFixa?: string
  /** Sem `legenda` (o mapa de Ulianópolis, numa página sem título nem
   *  legenda), sem número. */
  numero?: number
  largura: number
  altura: number
  legenda?: Legenda
  /** Legenda EM CIMA da imagem (a Figura 1 de Paragominas). Padrão: embaixo. */
  legendaAcima?: boolean
  espacoAntes?: number
}

/** Bloco de assinaturas: linha, nome e cargo, uma ou mais colunas. */
export interface Assinaturas {
  tipo: 'assinaturas'
  colunas: number
  /** Linhas em branco antes de cada assinatura (o espaço de assinar). */
  espacoAntes: Vazio[]
  itens: { linha: string; rotulos: Trecho[][] }[]
  estilo?: string
  /** Formato dos parágrafos de linha e rótulo. */
  formato?: Estilo
  /** Linhas em branco entre uma assinatura e a próxima (uma coluna só). */
  entre?: Vazio[]
}

export interface Quebra { tipo: 'quebra' }

/** Forma desenhada, posicionada na PÁGINA: a moldura de cantos arredondados
 *  do cabeçalho de Ulianópolis, a faixa azul e vermelha do rodapé dela, o
 *  filete em degradê de Altamira. Pode levar texto dentro (caixa de texto). */
export interface Forma {
  tipo: 'forma'
  x: number; y: number; largura: number; altura: number
  /** Raio dos cantos, em pt. */
  raio?: number
  traco?: Traco
  /** Cor chapada, faixas verticais com divisa dura (a faixa de Ulianópolis:
   *  `ate` é a fração da largura onde a cor termina) ou degradê da esquerda
   *  para a direita. */
  fundo?: string | { faixas: { cor: string; ate: number }[] } | { degrade: [string, string] }
  paragrafos?: Paragrafo[]
  /** Folga entre a borda e o texto, em pt. */
  margem?: number
  valign?: 'topo' | 'centro' | 'base'
  atras?: boolean
}

/** Caixa de bordas em volta de um grupo de blocos, que ATRAVESSA página
 *  (Paragominas): no Word é borda de parágrafo agrupada; na tela, uma moldura
 *  por página, aberta onde a página quebra. Dentro, só o que no Word é
 *  parágrafo (nada de tabela). Os parágrafos de dentro precisam ter os mesmos
 *  recuos esquerdo e direito, senão o Word parte a caixa. */
export interface Caixa {
  tipo: 'caixa'
  bordas: Bordas
  /** Distância entre o texto e a borda, em pt (o Word usa 4). */
  afastamento: number
  /** Distância em cima e embaixo, quando difere das laterais (a caixa do
   *  Word tem 4 pt dos lados e 1 pt em cima e embaixo). Padrão: `afastamento`. */
  afastamentoV?: number
  blocos: Exclude<Bloco, Tabela | Caixa | Repetir>[]
}

/** Repete os blocos uma vez por item de um slot de LISTA (as infrações da
 *  multa de Ulianópolis). Dentro, os trechos citam o campo do item como
 *  `slot('multa.valor')`. Lista vazia mostra uma repetição só, com lacunas. */
export interface Repetir {
  tipo: 'repetir'
  slot: string
  blocos: Bloco[]
  /** Campos pelos quais ordenar os itens (a citação da lei de Altamira sai
   *  em ordem crescente de artigo). Número e romano em ordem numérica. */
  ordenar?: string[]
  /** Blocos do PRIMEIRO item, quando ele sai diferente (Ulianópolis: a
   *  primeira tipificação vem na mesma linha da abertura, as outras em
   *  parágrafo próprio). Sem ele, todos usam `blocos`. */
  primeiro?: Bloco[]
}

/** Índice (sumário) com guia de pontos e número de página. */
export interface Indice {
  tipo: 'indice'
  niveis: 1 | 2
  /** Tabulação direita onde sai o número da página. */
  tab: number
  estilo?: string
  formato?: Estilo
}

export type BlocoDeCelula = Paragrafo | Vazio | Secao | Prosa | Imagem
export type Bloco = Paragrafo | Vazio | Secao | Prosa | Tabela | Imagem | Fotos | Figura | Assinaturas | Quebra | Indice | Forma | Caixa | Repetir
export type BlocoDeMargem = Paragrafo | Vazio | Tabela | Imagem | Forma

// --------------------------------------------------------------- slots --

/**
 * O que cada lugar do papel é, e de onde vem o que entra nele.
 *
 * - `campo_app`: dado que o aplicativo tem. Preenchido por CÓDIGO, sem IA
 *   (`dados.ts`), no formato do papel (`formatos.ts`).
 * - `prosa`: redigida pela IA a partir dos fatos, com o guia do redator.
 * - `fotos`: as fotos das ocorrências.
 * - `escritorio`: dado que o aplicativo NÃO tem (processo, parecer, multa,
 *   análise de satélite). Aparece como lacuna visível e editável.
 * - `fixo`: texto padrão do papel que a secretaria pode mudar, mas quase
 *   nunca muda, por natureza institucional. Valor que mora num campo do
 *   formulário (função, celular, bacia) NÃO é fixo, mesmo que se repita: é
 *   `escritorio` com `sugestoes` (Flávio, 13/10/2026).
 */
export type TipoSlot = 'campo_app' | 'prosa' | 'fotos' | 'escritorio' | 'fixo'

/** As chaves do que o aplicativo sabe. A lista é contrato: `dados.ts` produz
 *  cada uma com a origem, e o teste confere que todo slot aponta para uma que
 *  existe. */
export const CHAVES_APP = [
  'numero_relatorio', 'data_inicio', 'data_fim', 'hora_inicio', 'hora_termino', 'equipe',
  'local', 'municipio', 'coordenada', 'car', 'area_ha', 'categoria', 'ordem_fiscalizacao',
  'alerta', 'autuado_nome', 'autuado_cpf_cnpj', 'autuado_endereco', 'autos_de_infracao',
  'termos_de_embargo', 'documentos_lavrados', 'data_emissao',
  // Quem assina como autor (nome completo do perfil de quem gera o
  // relatório) e a equipe com o cargo de cada um (Altamira).
  'autor', 'equipe_cargo',
  // O turno da vistoria, do primeiro ao último registro ("manhã e tarde"; Ulianópolis).
  'turnos',
  // O autuado separado em pessoa física e jurídica pelo documento digitado
  // (o quadro de Ulianópolis tem "Pessoa Física"/"CPF" e "Razão Social"/"CNPJ").
  'autuado_pf', 'autuado_pj',
  // Paragominas: equipe com matrícula; se houve vistoria em campo (foto da
  // câmera); os pontos (fichas e fotos); e o que se LÊ do auto de infração e
  // do termo de embargo fotografados (data, série, valor, áreas, artigo).
  'equipe_matricula', 'vistoria_em_campo', 'pontos', 'data_autuacao', 'auto_serie', 'auto_valor',
  'termo_serie', 'area_autuada', 'area_embargada', 'auto_artigo',
  // O endereço do autuado em partes e o contato (tela Autuado do app, 0098;
  // Flávio, 14/10: a busca passa a trazê-los). Ulianópolis e Tailândia.
  'autuado_logradouro', 'autuado_numero', 'autuado_bairro', 'autuado_cidade', 'autuado_cep',
  'autuado_telefone', 'autuado_email',
  // Do alerta que originou a ocorrência (tabela `alerta`, 14/10): a data da
  // detecção e a área que o satélite mediu. Vão como fato para a redação e
  // para as Dicas ("data do alerta").
  'alerta_data', 'alerta_area',
] as const
export type ChaveApp = typeof CHAVES_APP[number]

/** O guia do redator: o que a IA precisa saber para escrever ESTA seção do
 *  jeito DESTA secretaria. Vira prompt em `prompt.ts`. */
export interface GuiaDoRedator {
  /** O que vai na seção, em uma ou duas frases. */
  oQue: string
  /** Quantos parágrafos, mínimo e máximo. */
  paragrafos: [number, number]
  /** Palavras por parágrafo, mínimo e máximo. */
  palavras: [number, number]
  tom: string
  /** Frases de abertura típicas do papel, com [colchetes] onde entra fato. */
  aberturas: string[]
  /** Como os fatos aparecem no texto (hora, data, coordenada, documento). */
  citar: string
  /** O que nunca se escreve nesta seção. */
  nunca: string[]
  /** Trechos do papel original, ANONIMIZADOS POR SUBSTITUIÇÃO (nomes, lugares
   *  e números trocados por fictícios plausíveis; nunca tarjados). Mostram a
   *  forma e o tom, e nunca são fonte de fato. */
  exemplos: string[]
}

/** Um campo de cada item de um slot de lista. */
export interface CampoDeLista {
  rotulo: string
  formato?: string
  /** Campo que sai de um CATÁLOGO verbatim pela chave formada por outros
   *  campos do item (o texto da lei pelo artigo e inciso, em Altamira). Chave
   *  fora do catálogo vira lacuna com `falta` ("texto do Art. {art}, Inc.
   *  {inc}"); nunca se redige. O que a pessoa escrever no campo ganha. */
  catalogo?: { chave: string[]; textos: Record<string, string>; falta?: string }
  /** Campo CALCULADO de outros campos do item, quando a pessoa não escreve
   *  nele: o formatador recebe os valores de `campos`, na ordem (o valor da
   *  multa = valor por hectare x área, o extenso pelo valor). Falta um, lacuna. */
  calculado?: { campos: string[]; formato: string; de: string }
}

export interface Slot {
  tipo: TipoSlot
  /** Como a lacuna se chama na tela e no arquivo: "[Recurso hídrico]". */
  rotulo: string
  /** campo_app: a chave do que o aplicativo sabe. */
  fonte?: ChaveApp
  /** campo_app e fixo: o nome do formatador em `formatos.ts`. */
  formato?: string
  /** fixo: o texto que vem preenchido. */
  padrao?: string
  /** O papel original deixa este campo em branco quando não há o que dizer
   *  (o telefone do quadro de Tailândia): sem valor, sai em branco, e não
   *  como lacuna. A tela continua deixando escrever. */
  emBranco?: boolean
  /** Respostas de um clique que a tela oferece na lacuna ("Não se aplica."). */
  sugestoes?: string[]
  /** O que estava no papel original, anonimizado: mostra a forma da resposta. */
  exemplo?: string
  /** Slot de LISTA (escritório): os campos de cada item. O valor vem em
   *  `Entrada.listas` e os blocos o citam dentro de `repetir`. */
  lista?: Record<string, CampoDeLista>
  /** Slot calculado de um campo de TODOS os itens de um slot de lista, quando
   *  a pessoa não escreve nele (o TOTAL da multa, a soma da coluna de valores;
   *  os artigos agrupados por decreto). Item em lacuna deixa este em lacuna. */
  calculado?: { lista: string; campo: string; formato: string; de: string }
  /** prosa: o guia e os fatos que a seção recebe. */
  guia?: GuiaDoRedator
  fatos?: { secoes: SecaoDeProsa[]; app?: ChaveApp[] }
  /** prosa e fotos: título verbatim da seção, para o prompt e para a tela. */
  secao?: string
  /** O slot só tem texto quando a condição vale; senão sai vazio, sem
   *  lacuna (a frase "Os procedimentos foram realizados com base nas
   *  informações remotas ..." de Paragominas, só sem vistoria). */
  condicao?: Condicao
}

// -------------------------------------------------------------- modelo --

export interface Pagina {
  largura: number
  altura: number
  margens: { topo: number; direita: number; base: number; esquerda: number }
  /** Distância do cabeçalho ao topo e do rodapé à base da folha. */
  cabecalho: number
  rodape: number
  /** Moldura da página (Paragominas), a `distancia` pt da borda da folha. */
  borda?: Bordas & { distancia: number }
}

export interface Modelo {
  id: string
  municipio: string
  /** Nome do órgão como o papel escreve. */
  orgao: string
  /** Nome do documento ("Relatório de Fiscalização Ambiental - RFA"). */
  nome: string
  /** O papel de onde o modelo saiu, em `docs/templates-relatorio-alvo/`. */
  original: string
  versao: number
  pagina: Pagina
  /** `padrao` é obrigatório e vale como o estilo Normal do Word. */
  estilos: { padrao: Estilo & { texto: FormatoTexto & { fonte: string; tam: number } } } & Record<string, Estilo>
  cabecalho: BlocoDeMargem[]
  rodape: BlocoDeMargem[]
  /** Imagem atrás do texto em toda página (o brasão de Altamira). */
  marcaDagua?: Imagem
  corpo: Bloco[]
  slots: Record<string, Slot>
}

/** Altura da linha simples, em múltiplos do tamanho da fonte. É a métrica da
 *  própria fonte (ascendente + descendente + espaço entre linhas), que é o que
 *  o Word e o LibreOffice usam. A tela precisa dela para a entrelinha bater. */
export const ALTURA_DE_LINHA: Record<string, number> = {
  Arial: 1.149, 'Times New Roman': 1.15, Calibri: 1.22, 'Century Gothic': 1.225, Cambria: 1.172,
  Verdana: 1.215, Tahoma: 1.207, Georgia: 1.136, 'Bookman Old Style': 1.17, Garamond: 1.12,
  'Arial Narrow': 1.149,
}

/** A pilha de fontes da tela: a do papel primeiro, depois a de mesma métrica
 *  que o Linux e o LibreOffice têm. */
export const PILHA_DE_FONTES: Record<string, string> = {
  Arial: 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif',
  'Times New Roman': '"Times New Roman", "Liberation Serif", Tinos, Times, serif',
  Calibri: 'Calibri, Carlito, "Liberation Sans", sans-serif',
  Cambria: 'Cambria, Caladea, "Liberation Serif", serif',
  'Century Gothic': '"Century Gothic", "URW Gothic", "Liberation Sans", sans-serif',
  'Arial Narrow': '"Arial Narrow", "Liberation Sans Narrow", "Nimbus Sans Narrow", sans-serif-condensed, sans-serif',
  Tahoma: 'Tahoma, "DejaVu Sans", Verdana, sans-serif',
  'Bookman Old Style': '"Bookman Old Style", "URW Bookman", "TeX Gyre Bonum", serif',
  Georgia: 'Georgia, "Gelasio", serif',
}
