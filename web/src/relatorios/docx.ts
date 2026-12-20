// Ler a ESTRUTURA de um .docx e preencher as lacunas dele.
//
// Por que isto existe: o modelo de relatório passa a ser o arquivo da própria
// secretaria. Nós não conhecemos o papel de ninguém; lemos o que está lá, o
// fiscal confere o que entendemos, e na hora de gerar devolvemos o MESMO
// arquivo com as lacunas preenchidas. A fidelidade é de graça, porque o leiaute
// é o deles.
//
// ⚠ ISTO NÃO USA DOMParser DE PROPÓSITO. O parser do navegador seria mais
// robusto, mas não existe no Node, e sem ele estes dois caminhos ficariam sem
// teste automatizado. O XML de .docx é gerado por máquina e tem forma estável,
// então varredura por marcação resolve. A limitação está declarada: campo cujo
// texto o Word partiu em vários `w:t` (acontece com correção ortográfica no
// meio da palavra) é lido como pedaços, e por isso a conferência existe.
//
// ⚠ O DADO DO ARQUIVO É IGNORADO. Só saem daqui rótulos e posições. Se a
// secretaria subir um relatório antigo preenchido, nome, CPF e valor dele não
// entram em `Estrutura` nem são gravados em lugar nenhum.

export interface Lacuna {
  id: string
  rotulo: string
  secao: string | null
  /** Índice do parágrafo e do nó de texto, mais o trecho a substituir. */
  par: number
  /** 'no': o trecho vive num nó de texto. 'paragrafo': vai do `de` até o fim
   *  do parágrafo, atravessando quantos nós houver. A segunda forma é a de
   *  "Rótulo: valor", onde o Word costuma partir o valor em vários nós. */
  escopo: 'no' | 'paragrafo'
  no: number
  de: number
  ate: number
  /** Qual campo alimenta esta lacuna. Nulo quer dizer: sai em branco. */
  campo: string | null
  /** Onde a lacuna começa e termina no TEXTO do parágrafo, não no XML. É o que
   *  a tela usa para desenhar o papel com a etiqueta no lugar certo. */
  inicioNoPar: number
  fimNoPar: number
}

export interface Secao {
  id: string
  titulo: string
  par: number
}

export interface Estrutura {
  secoes: Secao[]
  lacunas: Lacuna[]
  /** O texto de cada parágrafo, na ordem, COM AS LACUNAS APAGADAS. A tela
   *  desenha o papel a partir daqui e põe a etiqueta onde a lacuna estava.
   *
   *  ⚠ APAGAR A LACUNA NÃO É DETALHE: se a secretaria subir um relatório real
   *  já preenchido, o valor de cada campo é dado de terceiro. O rótulo é
   *  estrutura e fica; a resposta é dado e sai. Sem isso, a promessa de que
   *  "os dados do arquivo são ignorados" seria falsa no momento em que a
   *  estrutura fosse gravada no banco. Há teste para isso. */
  paragrafos: string[]
}

const RE_PARAGRAFO = /<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g
const RE_TEXTO = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
// Três ou mais sublinhados, ou três ou mais pontos: as duas formas de lacuna
// que os quatro municípios usam nos papéis que vimos.
const RE_LACUNA = /(_{3,}|\.{4,})/g
// "1. ALGUMA COISA", "I - OUTRA", "04. DESCRITIVO": o formato de seção dos RFA.
const RE_SECAO = /^\s*((?:\d{1,2}|[IVXLC]{1,5})(?:\.\d+)?)\s*[.)-]\s*(\S.*)$/

const limpar = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
   .replace(/&quot;/g, '"').replace(/&apos;/g, "'")

const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Os nós de texto de um parágrafo, com onde cada um começa no XML dele. */
function nosDeTexto(xmlDoPar: string): { texto: string; inicio: number; fim: number }[] {
  const nos: { texto: string; inicio: number; fim: number }[] = []
  RE_TEXTO.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_TEXTO.exec(xmlDoPar))) {
    const abre = m[0].indexOf('>') + 1
    nos.push({
      texto: m[1],
      inicio: m.index + abre,
      fim: m.index + m[0].length - '</w:t>'.length,
    })
  }
  return nos
}

/** Quantos caracteres de texto vêm antes do nó `ate` dentro do parágrafo. */
const antesDeste = (nos: { texto: string }[], ate: number) =>
  nos.slice(0, ate).reduce((a, n) => a + limpar(n.texto).length, 0)

function paragrafos(xml: string): { xml: string; inicio: number }[] {
  const ps: { xml: string; inicio: number }[] = []
  RE_PARAGRAFO.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_PARAGRAFO.exec(xml))) ps.push({ xml: m[0], inicio: m.index })
  return ps
}

/**
 * O rótulo é o pedaço de texto imediatamente ANTES da lacuna, cortado no último
 * separador. Pegar o parágrafo inteiro traz prosa junto ("so, tire fotos
 * mostrando o local e o GPS com..."), e rótulo ruim vira palpite ruim.
 */
function rotuloDe(antes: string, anterior: string): string {
  const corta = (t: string) => {
    const limpo = t.replace(/[:\s-]+$/, '').trim()
    // O último trecho depois de um separador forte é o rótulo do campo.
    const partes = limpo.split(/[;|\t]|\s{3,}|(?<=[a-zà-ú)])\.\s+(?=[A-ZÀ-Ú])/)
    const ultimo = (partes[partes.length - 1] ?? '').trim()
    const r = ultimo.length >= 2 ? ultimo : limpo
    return r.length > 60 ? r.slice(-60).trim() : r
  }
  const mesmo = corta(antes)
  if (mesmo.length >= 2) return mesmo
  const ant = corta(anterior)
  return ant.length >= 2 ? ant : 'sem rótulo'
}

/** As faixas do XML que estão dentro de célula de tabela. */
function celulas(xml: string): [number, number][] {
  const faixas: [number, number][] = []
  const re = /<w:tc[ >][\s\S]*?<\/w:tc>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) faixas.push([m.index, m.index + m[0].length])
  return faixas
}

const dentroDeCelula = (faixas: [number, number][], pos: number) =>
  faixas.some(([a, b]) => pos >= a && pos < b)

// "Rótulo: valor" na mesma linha. O VALOR é a lacuna, mesmo que já esteja
// preenchido: é assim que um relatório antigo vira modelo sem que o dado dele
// seja aproveitado. O rótulo tem que parecer rótulo (curto, sem ponto final).
const RE_ROTULO_VALOR = /^([A-Za-zÀ-ÿ][^:<>]{1,58}):[ \t]*([\s\S]*)$/

const rotuloSolto = (t: string) =>
  t.trim().length >= 2 && t.trim().length <= 60 && !/[.!?]$/.test(t.trim())

export function lerEstrutura(documentXml: string): Estrutura {
  const secoes: Secao[] = []
  const lacunas: Lacuna[] = []
  const textos: string[] = []
  const ps = paragrafos(documentXml)
  const faixas = celulas(documentXml)
  let secaoAtual: string | null = null
  let textoAnterior = ''

  ps.forEach((p, iPar) => {
    const nos = nosDeTexto(p.xml)
    const inteiro = limpar(nos.map((n) => n.texto).join(''))

    const mSec = RE_SECAO.exec(inteiro)
    if (mSec && inteiro.length < 120 && !RE_LACUNA.test(inteiro)) {
      secaoAtual = mSec[1]
      secoes.push({ id: mSec[1], titulo: mSec[2].trim(), par: iPar })
    }
    RE_LACUNA.lastIndex = 0

    const emCelula = dentroDeCelula(faixas, p.inicio)
    let achouNesteParagrafo = false

    nos.forEach((no, iNo) => {
      const bruto = limpar(no.texto)
      // Estratégia 1: linha a preencher, que é como vem o formulário em branco.
      RE_LACUNA.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = RE_LACUNA.exec(bruto))) {
        achouNesteParagrafo = true
        lacunas.push({
          id: `l${iPar}_${iNo}_${m.index}`,
          rotulo: rotuloDe(bruto.slice(0, m.index), textoAnterior),
          secao: secaoAtual,
          par: iPar, escopo: 'no', no: iNo, de: m.index, ate: m.index + m[0].length,
          inicioNoPar: antesDeste(nos, iNo) + m.index,
          fimNoPar: antesDeste(nos, iNo) + m.index + m[0].length,
          campo: null,
        })
      }
    })

    // Estratégia 2: "Rótulo: valor". Vale para o papel já preenchido, onde não
    // existe linha nenhuma, e para a grade de tabela dos RFA. Só entra se o
    // parágrafo for curto ou estiver em célula: em prosa corrida, dois-pontos
    // é pontuação, não campo.
    if (!achouNesteParagrafo && nos.length > 0) {
      const mr = RE_ROTULO_VALOR.exec(inteiro)
      if (mr && !/[.!?]$/.test(mr[1].trim()) && (emCelula || mr[1].length <= 58)) {
        const corte = mr[1].length + 1
        const de = corte + (inteiro[corte] === ' ' ? 1 : 0)
        lacunas.push({
          id: `l${iPar}_p`,
          rotulo: rotuloDe(mr[1] + ':', textoAnterior),
          secao: secaoAtual,
          par: iPar, escopo: 'paragrafo', no: 0, de, ate: inteiro.length,
          inicioNoPar: de, fimNoPar: inteiro.length,
          campo: null,
        })
        achouNesteParagrafo = true
      }
    }

    // Estratégia 3: célula vazia logo depois de uma que só tem rótulo. É a
    // forma da grade do RFA: rótulo numa coluna, resposta na outra.
    if (!achouNesteParagrafo && emCelula && inteiro.trim() === '' && nos.length > 0 && rotuloSolto(textoAnterior)) {
      lacunas.push({
        id: `l${iPar}_0_v`,
        rotulo: rotuloDe(textoAnterior, ''),
        secao: secaoAtual,
        par: iPar, escopo: 'no', no: 0, de: 0, ate: 0,
        inicioNoPar: 0, fimNoPar: 0,
        campo: null,
      })
    }

    textos.push(inteiro)
    if (inteiro.trim()) textoAnterior = inteiro
  })

  // As lacunas saem do texto guardado, de trás para a frente dentro de cada
  // parágrafo, para uma não deslocar a outra.
  const porPar = new Map<number, Lacuna[]>()
  for (const l of lacunas) {
    if (!porPar.has(l.par)) porPar.set(l.par, [])
    porPar.get(l.par)!.push(l)
  }
  const limpos = textos.map((t, i) => {
    const lista = (porPar.get(i) ?? []).slice().sort((a, b) => b.inicioNoPar - a.inicioNoPar)
    let saida = t
    for (const l of lista) saida = saida.slice(0, l.inicioNoPar) + saida.slice(l.fimNoPar)
    return saida
  })

  return { secoes, lacunas, paragrafos: limpos }
}

/**
 * Devolve o `document.xml` com as lacunas preenchidas.
 *
 * ⚠ Preenche de trás para a frente, dentro de cada nó: substituir da frente
 * desloca os índices das lacunas seguintes do mesmo nó, e aí a segunda cai no
 * lugar errado em silêncio.
 */
export function preencher(
  documentXml: string,
  estrutura: Estrutura,
  valores: Record<string, string | null>,
): string {
  const ps = paragrafos(documentXml)
  const porPar = new Map<number, Lacuna[]>()
  for (const l of estrutura.lacunas) {
    if (!porPar.has(l.par)) porPar.set(l.par, [])
    porPar.get(l.par)!.push(l)
  }

  let saida = documentXml
  // Também de trás para a frente entre parágrafos, pelo mesmo motivo.
  const pares = [...porPar.entries()].sort((a, b) => b[0] - a[0])

  for (const [iPar, lista] of pares) {
    const p = ps[iPar]
    if (!p) continue
    const nos = nosDeTexto(p.xml)
    let novoPar = p.xml

    const ordenadas = [...lista].sort((a, b) => (b.no - a.no) || (b.de - a.de))
    for (const l of ordenadas) {
      const valor = l.campo ? valores[l.campo] : null
      // Lacuna sem valor fica como está no papel: linha em branco é resposta
      // honesta, e o papel é impresso e assinado por gente.
      if (valor == null || valor === '') continue

      if (l.escopo === 'paragrafo') {
        // Reescreve os nós do parágrafo: o primeiro guarda "rótulo: valor" e os
        // seguintes esvaziam. É o que mantém o rótulo e troca só a resposta,
        // mesmo quando o Word partiu o valor em cinco pedaços.
        const atuais = nosDeTexto(novoPar)
        let visto = 0
        for (let i = atuais.length - 1; i >= 0; i--) {
          const n = atuais[i]
          const bruto = limpar(n.texto)
          const inicioDeste = atuais.slice(0, i).reduce((a, x) => a + limpar(x.texto).length, 0)
          const fimDeste = inicioDeste + bruto.length
          let novoTexto: string
          if (fimDeste <= l.de) novoTexto = bruto
          else if (inicioDeste >= l.de) novoTexto = ''
          else novoTexto = bruto.slice(0, l.de - inicioDeste)
          if (inicioDeste <= l.de && fimDeste > l.de) novoTexto += valor
          else if (fimDeste <= l.de && i === atuais.length - 1) novoTexto += valor
          visto++
          novoPar = novoPar.slice(0, n.inicio) + escapar(novoTexto) + novoPar.slice(n.fim)
        }
        if (visto === 0) continue
        continue
      }

      const no = nos[l.no]
      if (!no) continue
      const antes = novoPar.slice(0, no.inicio)
      const miolo = novoPar.slice(no.inicio, no.fim)
      const depois = novoPar.slice(no.fim)
      novoPar = antes + miolo.slice(0, l.de) + escapar(valor) + miolo.slice(l.ate) + depois
    }
    saida = saida.slice(0, p.inicio) + novoPar + saida.slice(p.inicio + p.xml.length)
  }
  return saida
}

/** Palpite de qual campo alimenta cada lacuna, a partir do rótulo do papel. */
const DICIONARIO: [RegExp, string][] = [
  [/autua[çc][ãa]o|data d[ao] (auto|vistoria|inspe)/i, 'data'],
  [/^data|per[íi]odo/i, 'data'],
  [/cpf|cnpj|documento do autuado/i, 'autuado_cpf_cnpj'],
  [/autuado|infrator|respons[áa]vel|propriet[áa]rio|raz[ãa]o social/i, 'autuado_nome'],
  [/coordenada|gms|latitude|longitude/i, 'coordenadas'],
  [/[áa]rea/i, 'area_ha'],
  [/valor|multa/i, 'valor_multa'],
  [/auto de infra[çc][ãa]o|n[úu]mero do auto/i, 'numero'],
  [/embargo/i, 'embargo_numero'],
  [/equipe|fiscal|agente|servidor/i, 'equipe'],
  [/motiva[çc][ãa]o|origem|demanda/i, 'motivacao'],
  [/munic[íi]pio|localidade|endere[çc]o|local/i, 'local'],
  [/artigo|enquadramento|dispositivo/i, 'artigo'],
  [/s[ée]rie/i, 'serie'],
]

export function adivinharCampos(e: Estrutura): Estrutura {
  return {
    ...e,
    lacunas: e.lacunas.map((l) => ({
      ...l,
      campo: l.campo ?? (DICIONARIO.find(([re]) => re.test(l.rotulo))?.[1] ?? null),
    })),
  }
}
