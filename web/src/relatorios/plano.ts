// O plano do papel: o que cada parágrafo do modelo da secretaria É.
//
// O modelo que as secretarias têm de verdade é um relatório ANTERIOR,
// preenchido (Flávio, 05/10: Paragominas não tem formulário em branco). Então
// não basta achar "____" para preencher: o corpo de cada seção é do caso
// antigo e precisa ser TROCADO, as figuras são fotos de outro imóvel e as
// assinaturas são de outra equipe. Este módulo diz onde está cada coisa.
//
// ⚠ Função pura sobre uma lista de parágrafos ({texto, imagens}). A mesma
// classificação roda sobre o XML do .docx (para gerar o arquivo) e sobre o que
// o docx-preview desenhou na tela (para revisar). Se as duas listas são iguais,
// os dois lados concordam sobre o que é seção, figura e assinatura sem
// combinar índice nenhum. Há teste que confere isso no XML.
//
// ⚠ Nada aqui conhece município. Se um papel novo não for entendido, o
// conserto é uma regra GERAL nova com teste, nunca "se for Paragominas".

export interface ParInfo {
  texto: string
  /** Quantas imagens de verdade há no parágrafo (fotos, mapas). Caixa de
   *  texto não conta: o "A" e o "B" sobre as fotos de Paragominas são caixas. */
  imagens: number
  /** Uma tabela vem logo antes deste parágrafo. Tabela é estrutura do papel
   *  (formulário, quadro de assinaturas), não corpo de seção: a seção termina
   *  nela. Sem isto, o quadro de assinaturas de uma notificação sumia junto com
   *  o texto da última seção. */
  aposTabela?: boolean
}

export type ChaveProsa = 'objetivo' | 'localizacao' | 'constatacoes' | 'conclusoes'

/** O papel que uma seção do modelo cumpre: uma das quatro prosas que o
 *  aparelho alimenta, ou análise de escritório (o aparelho não tem o dado). */
export type PapelDaSecao = ChaveProsa | 'escritorio'

/** O que a IA (ou quem for) decidiu sobre cada seção, pelo TÍTULO exato que
 *  `planejar` devolve em `SecaoPlano.titulo`. `recebe` diz que tipos de fato a
 *  seção ganha (ver `integracao.ts`); sem ele, vale a distribuição do código. */
export type MapaDeSecoes = Record<string, { papel: PapelDaSecao; recebe?: string[]; porque?: string }>

export type PapelDoPar =
  | 'vazio' | 'data' | 'titulo' | 'rotulo' | 'continuacao'
  | 'secao' | 'corpo' | 'figura' | 'legenda' | 'assinatura' | 'outro'

export interface SecaoPlano {
  titulo: string
  par: number
  /** O corpo é [de, ate): os parágrafos entre o título e o próximo título. */
  de: number
  ate: number
  chave: ChaveProsa | null
  /** Seção com corpo e sem chave: análise de escritório (processo, pareceres,
   *  satélite). O aparelho não tem esse dado, e o papel mostra a lacuna. */
  gabinete: boolean
}

export interface FiguraPlano {
  par: number
  imagens: number
  legenda: number | null
  secao: number | null
  /** Figura da seção de campo: lugar das fotos da ocorrência. */
  campo: boolean
}

export interface RotuloPlano {
  par: number
  rotulo: string
  chave: string
  continuacao: number[]
}

export interface Plano {
  papeis: PapelDoPar[]
  data: number | null
  titulo: number | null
  rotulos: RotuloPlano[]
  secoes: SecaoPlano[]
  figuras: FiguraPlano[]
  /** O bloco de assinaturas no fim e quantas linhas tem cada pessoa. */
  assinatura: { de: number; ate: number; grupo: number } | null
}

const limpo = (t: string) => t.replace(/\s+/g, ' ').trim()
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '')

// "1. OBJETIVO", "2.3 CONSTATAÇÕES IN LOCO", "IV - CONCLUSÃO". O título tem que
// ser quase todo maiúsculo: em prosa, "2. Em seguida, a equipe..." não é seção.
const RE_SECAO = /^((?:\d{1,2}(?:\.\d{1,2})*)|[IVXLC]{1,5})\s*[.)\-–]?\s+(.{3,})$/
const RE_DATA = /^[^,]{2,60},\s*(\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})\.?$/i
const RE_NUMERO = /\bN[º°o]\.?\s*\d+\s*\/\s*\d{4}/i
// "Motivação: ...", e também numerado, "5. Data: 11/02/2023" (Altamira põe o
// cabeçalho inteiro em itens numerados).
const RE_ROTULO = /^(?:\d{1,2}\s*[.)]\s*)?([A-Za-zÀ-ÿ][^:]{1,40}):\s*(.*)$/
const RE_LEGENDA = /^(figura|foto(grafia)?|imagem|mapa)\s*\d+/i
const RE_MATRICULA = /\b(mat(r[ií]cula)?\.?|siape|portaria)\s*[nº°.:\s]*\d/i

function ehTituloDeSecao(p: ParInfo): RegExpExecArray | null {
  const t = limpo(p.texto)
  if (p.imagens > 0 || t.length > 90 || t.endsWith('.') && t.length > 40) return null
  const m = RE_SECAO.exec(t)
  if (!m) return null
  // Em caixa mista vale só o título numerado que TERMINA em dois-pontos, sem
  // nada depois: "8. Metodologia e Descrição das atividades:". Com texto
  // depois dos dois-pontos é rótulo ("1. Solicitante: SEMMA").
  if (/^\d/.test(m[1]) && /^[^:]{3,70}:$/.test(m[2])) return m
  const letras = m[2].replace(/[^A-Za-zÀ-ÿ]/g, '')
  const maiusculas = m[2].replace(/[^A-ZÀ-Ý]/g, '')
  return letras.length >= 3 && maiusculas.length / letras.length >= 0.8 ? m : null
}

/** A chave de prosa que um título de seção pede. */
export function chaveDoTitulo(titulo: string): ChaveProsa | 'constatacao-geral' | null {
  const t = semAcento(titulo).toUpperCase()
  if (/OBJETIVO|FINALIDADE/.test(t)) return 'objetivo'
  if (/LOCALIZA|ACESSO A AREA|DA AREA/.test(t)) return 'localizacao'
  if (/CONSIDERACOES FINAIS|CONCLUS|ENCAMINHAMENTO|PROCEDIMENTOS ADOTADOS/.test(t)) return 'conclusoes'
  if (/LOCAL DA OCORRENCIA|ENDERECO DA OCORRENCIA/.test(t)) return 'localizacao'
  if (/IN LOCO|VISTORIA|DILIGENCIA|EM CAMPO|DE CAMPO|METODOLOGIA|DESCRICAO DAS ATIVIDADES|ATIVIDADES REALIZADAS|DESCRICAO DA OCORRENCIA/.test(t)) return 'constatacoes'
  if (/CONSTATA|DESCRICAO DOS FATOS|RELATO|HISTORICO/.test(t)) return 'constatacao-geral'
  return null
}

const CHAVE_ROTULO: [RegExp, string][] = [
  [/motiva/i, 'motivacao'],
  [/identifica|demanda|origem/i, 'demanda'],
  [/processo/i, 'processo'],
  [/interessad|autuad|propriet|requerente/i, 'autuado_nome'],
  [/^data\b/i, 'data'],
  [/^equipe|servidores/i, 'equipe'],
  [/coordenada/i, 'coordenadas'],
  [/^local|endere[cç]o/i, 'local'],
  [/^[áa]rea\b/i, 'area_ha'],
]

export function planejar(pars: ParInfo[], mapa?: MapaDeSecoes | null): Plano {
  const papeis: PapelDoPar[] = pars.map((p) => (limpo(p.texto) || p.imagens ? 'outro' : 'vazio'))
  const titulos: { par: number; titulo: string; nivel: number }[] = []
  pars.forEach((p, i) => {
    const m = ehTituloDeSecao(p)
    if (m) titulos.push({ par: i, titulo: limpo(p.texto), nivel: m[1].split('.').filter(Boolean).length })
  })
  for (const t of titulos) papeis[t.par] = 'secao'

  // --- assinaturas: a corrida de linhas curtas no fim, com matrícula
  let assinatura: Plano['assinatura'] = null
  {
    let fim = pars.length
    while (fim > 0 && papeis[fim - 1] === 'vazio') fim--
    let ini = fim
    while (ini > 0) {
      const p = pars[ini - 1]
      const t = limpo(p.texto)
      if (p.imagens > 0 || papeis[ini - 1] === 'secao') break
      if (t && (t.length > 80 || (/[.!?]$/.test(t) && !RE_MATRICULA.test(t)))) break
      ini--
    }
    while (ini < fim && papeis[ini] === 'vazio') ini++
    const linhas = pars.slice(ini, fim).map((p) => limpo(p.texto))
    const primeiraMat = linhas.findIndex((t) => RE_MATRICULA.test(t))
    if (ini < fim && primeiraMat >= 0) {
      // O grupo é o que vai do começo até a primeira matrícula, contando as
      // linhas com texto (as vazias entre pessoas não fazem parte da pessoa).
      const grupo = linhas.slice(0, primeiraMat + 1).filter(Boolean).length
      assinatura = { de: ini, ate: fim, grupo }
      for (let i = ini; i < fim; i++) if (papeis[i] !== 'vazio') papeis[i] = 'assinatura'
    }
  }

  // --- cabeçalho: tudo antes da primeira seção
  const inicioSecoes = titulos[0]?.par ?? pars.length
  let data: number | null = null, titulo: number | null = null
  const rotulos: RotuloPlano[] = []
  for (let i = 0; i < inicioSecoes; i++) {
    const t = limpo(pars[i].texto)
    if (!t) continue
    if (data == null && RE_DATA.test(t)) { data = i; papeis[i] = 'data'; continue }
    if (titulo == null && (RE_NUMERO.test(t) || /^RELAT[OÓ]RIO\b/i.test(t))) { titulo = i; papeis[i] = 'titulo'; continue }
    const m = RE_ROTULO.exec(t)
    if (m && !/[.!?]$/.test(m[1])) {
      const r: RotuloPlano = { par: i, rotulo: m[1].trim(),
        chave: CHAVE_ROTULO.find(([re]) => re.test(m[1]))?.[1] ?? semAcento(m[1]).toLowerCase().replace(/[^a-z]+/g, '_'),
        continuacao: [] }
      papeis[i] = 'rotulo'
      // As linhas logo abaixo, até a primeira em branco, são o VALOR do
      // rótulo (Motivação em Paragominas ocupa cinco linhas). São do caso
      // antigo e saem junto.
      for (let j = i + 1; j < inicioSecoes && limpo(pars[j].texto) && !RE_ROTULO.test(limpo(pars[j].texto)); j++) {
        r.continuacao.push(j); papeis[j] = 'continuacao'
      }
      rotulos.push(r)
    }
  }

  // --- seções e corpo
  const fimDoCorpo = assinatura?.de ?? pars.length
  const secoes: SecaoPlano[] = titulos.map((t, k) => {
    let ate = Math.min(titulos[k + 1]?.par ?? fimDoCorpo, fimDoCorpo)
    for (let j = t.par + 1; j < ate; j++) if (pars[j].aposTabela) { ate = j; break }
    return { titulo: t.titulo.replace(RE_SECAO, '$2').trim().replace(/:$/, ''), par: t.par, de: t.par + 1, ate: Math.max(ate, t.par + 1), chave: null, gabinete: false }
  })
  const temCorpo = (s: SecaoPlano) => pars.slice(s.de, s.ate).some((p) => limpo(p.texto).length > 3 || p.imagens > 0)

  // Cada chave de prosa vai para UMA seção. Para as constatações, a de campo
  // ganha da geral: "2.3 CONSTATAÇÕES IN LOCO" e não "2.1 CONSTATAÇÕES
  // INICIAIS", que é histórico do processo.
  const usar = (s: SecaoPlano | undefined, c: ChaveProsa) => { if (s && !secoes.some((x) => x.chave === c)) s.chave = c }
  const comChave = secoes.map((s) => ({ s, c: chaveDoTitulo(s.titulo) }))
  usar(comChave.find((x) => x.c === 'objetivo' && temCorpo(x.s))?.s, 'objetivo')
  usar(comChave.find((x) => x.c === 'localizacao' && temCorpo(x.s))?.s, 'localizacao')
  usar(comChave.find((x) => x.c === 'constatacoes' && temCorpo(x.s))?.s, 'constatacoes')
  usar(comChave.find((x) => x.c === 'constatacao-geral' && temCorpo(x.s))?.s, 'constatacoes')
  usar([...comChave].reverse().find((x) => x.c === 'conclusoes' && temCorpo(x.s))?.s, 'conclusoes')

  // O mapa vem DEPOIS da palavra-chave e vence dela: a palavra-chave acerta o
  // caso comum e erra o parecer técnico ("METODOLOGIA E FONTES DE DADOS" é
  // escritório, não campo). Quem recebe uma chave de prosa pelo mapa a tira
  // de qualquer outra seção, porque cada chave vai para UMA seção só.
  // ⚠ Seção sem corpo continua sem chave de prosa, mesmo que o mapa peça: não
  // há texto antigo a trocar, e a prosa não teria onde entrar.
  if (mapa) {
    for (const s of secoes) {
      const m = mapa[s.titulo]
      if (!m) continue
      if (m.papel === 'escritorio') { s.chave = null; continue }
      if (!temCorpo(s)) continue
      for (const x of secoes) if (x !== s && x.chave === m.papel) x.chave = null
      s.chave = m.papel
    }
  }
  for (const s of secoes) s.gabinete = !s.chave && temCorpo(s)

  for (const s of secoes) for (let i = s.de; i < s.ate; i++) if (papeis[i] === 'outro') papeis[i] = 'corpo'

  // --- figuras e legendas
  const figuras: FiguraPlano[] = []
  pars.forEach((p, i) => {
    if (!p.imagens || i < inicioSecoes || (assinatura && i >= assinatura.de)) return
    let legenda: number | null = null
    for (let j = i + 1; j <= i + 2 && j < pars.length; j++) {
      if (RE_LEGENDA.test(limpo(pars[j].texto))) { legenda = j; break }
      if (limpo(pars[j].texto).length > 3 && !pars[j].imagens) break
    }
    const secao = secoes.findIndex((s) => i >= s.de && i < s.ate)
    figuras.push({ par: i, imagens: p.imagens, legenda, secao: secao >= 0 ? secao : null,
      campo: secao >= 0 && secoes[secao].chave === 'constatacoes' })
    papeis[i] = 'figura'
    if (legenda != null) papeis[legenda] = 'legenda'
  })
  // Legenda solta (a de duas fotos lado a lado vem depois de um parágrafo
  // com as caixas "A" e "B") também é do modelo antigo.
  pars.forEach((p, i) => { if (papeis[i] === 'corpo' && RE_LEGENDA.test(limpo(p.texto))) papeis[i] = 'legenda' })

  return { papeis, data, titulo, rotulos, secoes, figuras, assinatura }
}
