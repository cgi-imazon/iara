// Como cada papel ESCREVE o dado que o aplicativo tem.
//
// O mesmo instante vira "03/06/2026" num papel e "3 de junho de 2026" noutro;
// a mesma hora vira "09h:15min" em Tailândia e "9:15" noutro lugar. O slot diz
// o nome do formatador; aqui fica o jeito de escrever. Município novo com
// jeito novo acrescenta formatador aqui, com teste, e não mexe no resto.
//
// ⚠ Hora e data sempre no fuso de Belém: o aparelho grava UTC.

/** Um membro da equipe, com o cargo do perfil quando houver (Altamira). */
export interface Membro { nome: string; cargo?: string | null; matricula?: string | null }
/** `[number, number][]`: vários pontos [lon, lat] (as coordenadas de Paragominas). */
export type ValorApp = string | number | string[] | [number, number] | Membro[] | [number, number][]

/** Pedaço de texto com formato próprio DENTRO do valor de um slot: o nome em
 *  negrito e o cargo regular ("**Joana Prates** (Agente ...)"), o dia e o mês
 *  em negrito na data. `lacuna` marca o pedaço que falta ("[cargo]"). O
 *  formatador que devolve pedaços vale igual na tela e no .docx. */
export interface Pedaco {
  texto: string
  /** true liga e false desliga o negrito do lugar; ausente, herda. */
  b?: boolean
  /** O mesmo para o itálico (a citação da lei em Paragominas). */
  i?: boolean
  lacuna?: boolean
  /** Quebra de linha ANTES do pedaço (um membro da equipe por linha, em
   *  Paragominas). No .docx, `<w:br/>`. */
  quebra?: boolean
}

const FUSO = 'America/Belem'
const partes = (iso: string) => {
  const d = new Date(iso)
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { dia: p.day, mes: p.month, ano: p.year, hora: p.hour === '24' ? '00' : p.hour, min: p.minute }
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** Grau, minuto e segundo com duas casas e PONTO decimal, sem hemisfério (o
 *  rótulo do papel já diz "Latitude - S"): 03° 12' 40.93". */
function gms(v: number, digitosGrau: number, espacoAposGrau = true): string {
  const a = Math.abs(v)
  let g = Math.floor(a)
  let m = Math.floor((a - g) * 60)
  let s = Math.round(((a - g) * 60 - m) * 60 * 100) / 100
  if (s >= 60) { s = 0; m += 1 }
  if (m >= 60) { m = 0; g += 1 }
  return `${String(g).padStart(digitosGrau, '0')}°${espacoAposGrau ? ' ' : ''}${String(m).padStart(2, '0')}' ${s.toFixed(2).padStart(5, '0')}"`
}

const ehMembro = (x: unknown): x is Membro => typeof x === 'object' && x !== null && 'nome' in x
const lista = (v: ValorApp): string[] => (Array.isArray(v)
  ? (v as unknown[]).map((x) => ehMembro(x) ? (x.cargo ? `${x.nome} (${x.cargo})` : x.nome) : String(x))
  : [String(v)]).filter((x) => x.trim())
/** Os membros, de lista de nomes ou de membros. */
const membros = (v: ValorApp): Membro[] => Array.isArray(v)
  ? (v as unknown[]).map((x) => ehMembro(x) ? x : { nome: String(x) }).filter((x) => x.nome.trim())
  : String(v).trim() ? [{ nome: String(v).trim() }] : []
/** Prenome e último sobrenome ("Rafael Augusto Moreira de Lima" vira
 *  "Rafael Lima"), como a equipe de Altamira se escreve. */
export const nomeCurto = (nome: string) => {
  const ws = nome.trim().split(/\s+/)
  return ws.length <= 2 ? ws.join(' ') : `${ws[0]} ${ws[ws.length - 1]}`
}
/** Os pedaços de "A, B e C" (os itens com o formato dado, as vírgulas e o "e" regulares). */
const listaComEPedacos = (itens: Pedaco[][]): Pedaco[] => itens.flatMap((it, i) =>
  i === 0 ? it : [{ texto: i === itens.length - 1 ? ' e ' : ', ', b: false }, ...it])

/** "A", "A e B", "A, B e C". */
export const listaComE = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`

// ------------------------------------------------- dinheiro e extenso --
// (a multa de Ulianópolis: o escritório digita o valor, o papel escreve o
// valor e o extenso; nada aqui arredonda)

/** Número escrito à brasileira ou não: "256.200,00", "256200", "8,1990",
 *  "256200.5", "R$ 1.000". Sem número, null. */
export function numeroBR(s: string): number | null {
  let t = String(s).replace(/R\$|\s|ha$/gi, '')
  if (!/^[\d.,-]+$/.test(t) || !/\d/.test(t)) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{3}(\.|$)/.test(t)) t = t.replace(/\./g, '')
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
/** O mesmo, em centavos inteiros (dinheiro não passa por ponto flutuante na soma). */
export const centavos = (s: string): number | null => { const n = numeroBR(s); return n == null ? null : Math.round(n * 100) }
/** 25620000 centavos: "256.200,00". */
export const reais = (c: number) => {
  const int = Math.floor(Math.abs(c) / 100), cen = Math.abs(c) % 100
  return `${String(int).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(cen).padStart(2, '0')}`
}
const UNID = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze',
  'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove']
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const CEM = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos']
function ate999(n: number, fem = false): string {
  if (n === 100) return 'cem'
  const c = Math.floor(n / 100), r = n % 100
  const u = (x: number) => fem && x === 1 ? 'uma' : fem && x === 2 ? 'duas' : UNID[x]
  const dezena = r === 0 ? '' : r < 20 ? u(r) : DEZ[Math.floor(r / 10)] + (r % 10 ? ` e ${u(r % 10)}` : '')
  const cent = c ? (fem && c > 1 ? CEM[c].replace(/os$/, 'as') : CEM[c]) : ''
  return [cent, dezena].filter(Boolean).join(' e ')
}
/** Número inteiro por extenso, como se escreve em documento: "seis mil
 *  quatrocentos e trinta", "duzentos e cinquenta e seis mil e duzentos" (o
 *  "e" entre grupos só antes do último, quando ele é menor que cem ou
 *  centena redonda). */
export function porExtenso(n: number, fem = false): string {
  if (n === 0) return 'zero'
  const grupos: string[] = []
  const g = [Math.floor(n / 1e9) % 1000, Math.floor(n / 1e6) % 1000, Math.floor(n / 1000) % 1000, n % 1000]
  const nomes: [string, string][] = [['bilhão', 'bilhões'], ['milhão', 'milhões'], ['mil', 'mil'], ['', '']]
  g.forEach((v, i) => {
    if (!v) return
    if (i === 2) grupos.push(v === 1 ? 'mil' : `${ate999(v, fem)} mil`)
    else if (i === 3) grupos.push(ate999(v, fem))
    else grupos.push(`${v === 1 ? 'um' : ate999(v)} ${nomes[i][v === 1 ? 0 : 1]}`)
  })
  const ult = g.findLastIndex((v) => v > 0)
  const ultimo = g[ult]
  return grupos.map((x, i) => i === 0 ? x : (i === grupos.length - 1 && (ultimo < 100 || ultimo % 100 === 0) ? ` e ${x}` : ` ${x}`)).join('')
}
/** "duzentos e cinquenta e seis mil e duzentos reais", "um real", "um milhão
 *  de reais", "dez reais e cinquenta centavos". */
export function reaisPorExtenso(c: number): string {
  const int = Math.floor(c / 100), cen = c % 100
  const partes: string[] = []
  if (int) partes.push(`${porExtenso(int)} ${int === 1 ? 'real' : int % 1e6 === 0 ? 'de reais' : 'reais'}`)
  if (cen) partes.push(`${porExtenso(cen)} ${cen === 1 ? 'centavo' : 'centavos'}`)
  return partes.join(' e ') || 'zero real'
}
/** As datas por extenso dos decretos que o papel de Ulianópolis cita. */
const DECRETOS: Record<string, string> = { '6.514': '6.514 de 22 de julho de 2008', '12.189': '12.189 de 20 de setembro de 2024' }
/** Os artigos da tabela da multa agrupados por decreto, como a seção 04 de
 *  Ulianópolis escreve: "Art. 66 e Art. 52 do Decreto Federal 6.514 de 22 de
 *  julho de 2008, e Art. 58 do Decreto Federal 12.189 de 20 de setembro de
 *  2024". Artigo que não se lê vira null (lacuna). */
export function artigosPorDecreto(xs: string[]): string | null {
  const grupos = new Map<string, string[]>()
  for (const x of xs) {
    const m = /art(?:igo|\.)?\s*(\d+(?:-[A-Z])?)\D+?(\d{1,2}\.\d{3})/i.exec(x)
    if (!m) return null
    if (!grupos.has(m[2])) grupos.set(m[2], [])
    if (!grupos.get(m[2])!.includes(m[1])) grupos.get(m[2])!.push(m[1])
  }
  if (!grupos.size) return null
  return [...grupos].map(([d, arts]) => `${listaComE(arts.map((a) => `Art. ${a}`))} do Decreto Federal ${DECRETOS[d] ?? d}`).join(', e ')
}
/** Turno do dia pela hora de Belém: manhã até 12h, tarde até 18h, noite. */
export const turno = (iso: string) => {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem', hour: '2-digit', hour12: false }).format(new Date(iso))) % 24
  return h < 12 ? 'manhã' : h < 18 ? 'tarde' : 'noite'
}

export const FORMATOS: Record<string, (v: ValorApp) => string | Pedaco[] | null> = {
  texto: (v) => lista(v).join('; ') || null,
  /** O texto sem ponto final, para o papel que põe o ponto depois do campo
   *  ("**3. Local ...:** {local}."). */
  texto_sem_ponto: (v) => lista(v).join('; ').replace(/[\s.]+$/, '') || null,
  /** 03/06/2026 */
  data_curta: (v) => { const p = partes(String(v)); return `${p.dia}/${p.mes}/${p.ano}` },
  /** 10 de junho de 2026 */
  data_extenso: (v) => { const p = partes(String(v)); return `${Number(p.dia)} de ${MESES[Number(p.mes) - 1]} de ${p.ano}` },
  /** 09h:15min (como o RFA de Tailândia escreve) */
  hora_h_min: (v) => { const p = partes(String(v)); return `${p.hora}h:${p.min}min` },
  /** 09h15min */
  hora_hmin: (v) => { const p = partes(String(v)); return `${p.hora}h${p.min}min` },
  // ---- Ulianópolis
  /** 9:30hr (hora sem zero à esquerda, como o RFA de Ulianópolis escreve) */
  hora_hr: (v) => { const p = partes(String(v)); return `${Number(p.hora)}:${p.min}hr` },
  /** 03°41'12,07" S: grau com dois dígitos, vírgula decimal, hemisfério depois de um espaço */
  latitude_gms_virgula: (v) => Array.isArray(v) && typeof v[1] === 'number' ? `${gms(v[1], 2, false).replace(/' /, "'").replace('.', ',')} ${v[1] < 0 ? 'S' : 'N'}` : null,
  /** 47°22'38,15" O */
  longitude_gms_virgula: (v) => Array.isArray(v) && typeof v[0] === 'number' ? `${gms(v[0], 2, false).replace(/' /, "'").replace('.', ',')} ${v[0] < 0 ? 'O' : 'L'}` : null,
  /** CAIXA ALTA */
  maiusculas: (v) => lista(v).join('; ').toLocaleUpperCase('pt-BR') || null,
  /** "manhã", "manhã e tarde" (a lista de turnos já vem sem repetir) */
  turnos: (v) => listaComE(lista(v)) || null,
  /** Só os CPF (11 dígitos) de uma lista de CPF ou CNPJ; o quadro de
   *  Ulianópolis tem um campo para cada. */
  cpf: (v) => listaComE(lista(v).filter((x) => x.replace(/\D/g, '').length === 11)) || null,
  /** Só os CNPJ (14 dígitos). */
  cnpj: (v) => listaComE(lista(v).filter((x) => x.replace(/\D/g, '').length === 14)) || null,
  /** Pela lista de imóveis (CAR): "01 (uma) propriedade, sendo ela" ou
   *  "02 (duas) propriedades, sendo elas" */
  qtd_propriedades: (v) => {
    const n = lista(v).length
    if (!n) return null
    return `${String(n).padStart(2, '0')} (${porExtenso(n, true)}) ${n === 1 ? 'propriedade, sendo ela' : 'propriedades, sendo elas'}`
  },
  /** [ X ] marcada, [   ] vazia, oito espaços entre as duas: "[   ] SIM        [ X ] NÃO" */
  caixas_sim_nao: (v) => {
    const s = String(v).trim().toLowerCase()
    const sim = s === 'sim' || s === 's', nao = s === 'não' || s === 'nao' || s === 'n'
    if (!sim && !nao) return null
    return `[${sim ? ' X ' : '   '}] SIM        [${nao ? ' X ' : '   '}] NÃO`
  },
  /** "o alerta nº 4471203", "os alertas nº 4471203 e nº 4471588" */
  motivo_alerta: (v) => { const xs = lista(v); return xs.length ? `${xs.length > 1 ? 'os alertas' : 'o alerta'} ${listaComE(xs.map((x) => `nº ${x}`))}` : null },
  /** 256.200,00 (sem "R$": o papel põe o "R$" ora colado, ora com espaço) */
  reais: (v) => { const c = centavos(String(v)); return c == null ? null : reais(c) },
  /** A soma de uma coluna de valores: 564.790,00. Valor ilegível: null. */
  soma_reais: (v) => {
    const cs = lista(v).map(centavos)
    return cs.length && cs.every((c) => c != null) ? reais(cs.reduce((a, b) => a! + b!, 0)!) : null
  },
  /** duzentos e cinquenta e seis mil e duzentos reais */
  extenso_reais: (v) => { const c = centavos(String(v)); return c == null ? null : reaisPorExtenso(c) },
  /** A tipificação dentro da frase da multa: primeira letra em minúscula e
   *  sem o ponto final ("Desmatar, ... competente." vira "desmatar, ... competente"). */
  tipificacao_frase: (v) => { const s = String(v).trim().replace(/[.;]+$/, ''); return s ? s[0].toLocaleLowerCase('pt-BR') + s.slice(1) : null },
  /** Valor por hectare x área: ["1.000,00", "8,1990"] dá 8.199,00. */
  produto_reais: (v) => {
    const [u, a] = lista(v)
    const c = centavos(u ?? ''), n = numeroBR(a ?? '')
    return c == null || n == null ? null : reais(Math.round(c * n))
  },
  /** Os artigos da multa agrupados por decreto (ver `artigosPorDecreto`). */
  artigos_por_decreto: (v) => artigosPorDecreto(lista(v)),
  /** Latitude sem hemisfério: 03° 12' 40.93" */
  latitude_gms: (v) => Array.isArray(v) && typeof v[1] === 'number' ? gms(v[1], 2) : null,
  /** Longitude sem hemisfério e sem espaço depois do grau, como o RFA de
   *  Tailândia escreve (a célula é estreita): 48°58' 14.85" */
  longitude_gms: (v) => Array.isArray(v) && typeof v[0] === 'number' ? gms(v[0], 2, false) : null,
  /** Clara Matos e Edson Lima */
  lista_e: (v) => listaComE(lista(v)) || null,
  /** Tailândia-Pará */
  municipio_para: (v) => `${String(v)}-Pará`,
  /** RFA-025/2026: o número do relatório com três dígitos e o ano. Aceita
   *  "25/2026" ou "25" (ano corrente de Belém). */
  rfa: (v) => {
    const [n, ano] = String(v).split('/')
    const num = Number(n)
    if (!Number.isFinite(num) || num <= 0) return null
    return `RFA-${String(num).padStart(3, '0')}/${ano ?? partes(new Date().toISOString()).ano}`
  },
  /** 18,9862 (área como veio, vírgula decimal) */
  area: (v) => String(v).replace('.', ','),
  /** Caixa de marcar SIM/NÃO como o RFA de Tailândia escreve:
   *  "[   ] SIM      [X] NÃO". Aceita "sim", "SIM", "não", "nao". */
  sim_nao: (v) => {
    const s = String(v).trim().toLowerCase()
    const sim = s === 'sim' || s === 's', nao = s === 'não' || s === 'nao' || s === 'n'
    if (!sim && !nao) return null
    return `[${sim ? 'X' : '   '}] SIM      [${nao ? 'X' : '   '}] NÃO`
  },
  /** nº 0717/2024, nº 0718/2024 */
  numeros: (v) => listaComE(lista(v).map((x) => `nº ${x}`)) || null,
  /** 027/2026: o número do relatório com três dígitos e o ano. Aceita
   *  "27/2026" ou "27" (ano corrente de Belém). */
  numero_ano: (v) => {
    const [n, ano] = String(v).split('/')
    const num = Number(n)
    if (!Number.isFinite(num) || num <= 0) return null
    return `${String(num).padStart(3, '0')}/${ano ?? partes(new Date().toISOString()).ano}`
  },
  /** 08h 52mi (como o relatório de Altamira escreve: espaço e "mi") */
  hora_h_espaco_mi: (v) => { const p = partes(String(v)); return `${p.hora}h ${p.min}mi` },
  /** **3** de **fevereiro** de 2026: dia e mês em negrito, como o fecho
   *  "Altamira, ..." (o nome da cidade e o ponto final são texto do modelo). */
  data_extenso_negrito: (v) => {
    const p = partes(String(v))
    return [{ texto: String(Number(p.dia)), b: true }, { texto: ' de ', b: false }, { texto: MESES[Number(p.mes) - 1], b: true }, { texto: ` de ${p.ano}`, b: false }]
  },
  /** **Joana Prates** (Agente de Fiscalização Ambiental), ... e **Sérgio
   *  Batista** (Coordenador ...): nome curto em negrito, cargo regular entre
   *  parênteses; sem cargo no perfil, "([cargo])" como lacuna. */
  equipe_negrito_cargo: (v) => {
    const ms = membros(v)
    if (!ms.length) return null
    return listaComEPedacos(ms.map((m) => [{ texto: nomeCurto(m.nome), b: true }, { texto: ' (', b: false },
      m.cargo?.trim() ? { texto: m.cargo.trim(), b: false } : { texto: '[cargo]', b: false, lacuna: true }, { texto: ')', b: false }]))
  },
  /** **00412/2026** e **00413/2026**: cada item em negrito, o "e" regular.
   *  Aceita lista ou texto separado por vírgula, ponto e vírgula ou " e ". */
  lista_e_negrito: (v) => {
    const xs = (Array.isArray(v) ? lista(v) : String(v).split(/\s*[;,]\s*|\s+e\s+/)).map((x) => x.trim()).filter(Boolean)
    return xs.length ? listaComEPedacos(xs.map((x) => [{ texto: x, b: true }])) : null
  },

  // ------------------------------------------------------- Paragominas --
  /** 04 de abril de 2024 (dia com dois dígitos, o fecho de Paragominas). */
  data_extenso_2d: (v) => { const p = partes(String(v)); return `${p.dia} de ${MESES[Number(p.mes) - 1]} de ${p.ano}` },
  /** 02 abril. 2024 (o "Acesso em" da referência ao CAR, com ponto depois do mês). */
  data_mes_ponto: (v) => { const p = partes(String(v)); return `${p.dia} ${MESES[Number(p.mes) - 1]}. ${p.ano}` },
  /** 46°51'12,408"W/03°02'37,115"S; ...; e 46°54'9,616"W/03°0'22,882"S:
   *  longitude primeiro, barra, latitude; aspas retas, vírgula decimal com
   *  três casas, hemisfério em letra (W, não O); minutos e segundos sem zero
   *  à esquerda, grau da latitude com dois dígitos. Sem ponto final (é do papel). */
  coordenadas_lon_lat_barra: (v) => {
    const pts = pontosDe(v)
    if (!pts.length) return null
    const xs = pts.map(([lon, lat]) => `${gmsSemZeros(lon, 1)}${lon < 0 ? 'W' : 'E'}/${gmsSemZeros(lat, 2)}${lat < 0 ? 'S' : 'N'}`)
    return xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join('; ')}; e ${xs[xs.length - 1]}`
  },
  /** Área como veio, vírgula decimal e sem " ha" ("92,1945"). Aceita "92.1945",
   *  "92,1945 ha", 92.1945. Sem número, null. */
  area_numero: (v) => {
    const s = String(Array.isArray(v) ? v[0] : v).replace(/\s*(ha|hectares?)\.?\s*$/i, '').trim()
    if (!/\d/.test(s)) return null
    return /^\d+(\.\d+)?$/.test(s) ? s.replace('.', ',') : s
  },
  /** Um membro por linha, "- Nome" em negrito e o resto regular:
   *  "- Nome (Fiscal de Meio Ambiente) – Matrícula: 104.5531;" e o último com
   *  ponto. Sem cargo no perfil, "Fiscal de Meio Ambiente" (é a equipe de
   *  fiscalização); sem matrícula, o trecho da matrícula não sai. */
  // Nome e matrícula vêm do perfil (`perfil.matricula`, que o fiscal preenche
  // no aplicativo); o perfil não tem cargo. O que falta sai como lacuna, nunca
  // como o cargo ou a matrícula do papel de exemplo (Flávio, 13/10/2026).
  equipe_linhas_matricula: (v) => {
    const ms = membros(v)
    if (!ms.length) return null
    return ms.flatMap((m, i): Pedaco[] => [
      { texto: `- ${m.nome}`, b: true, quebra: i > 0 },
      { texto: ' (', b: false },
      m.cargo?.trim() ? { texto: m.cargo.trim(), b: false } : { texto: '[cargo]', b: false, lacuna: true },
      { texto: ') – Matrícula: ', b: false },
      m.matricula?.trim() ? { texto: m.matricula.trim(), b: false } : { texto: '[matrícula]', b: false, lacuna: true },
      { texto: i === ms.length - 1 ? '.' : ';', b: false },
    ])
  },
  // Paragominas: a fundamentação do item 7 pelo artigo LIDO do auto de
  // infração. Só o art. 51 do Decreto 6.514/2008 tem o texto do papel
  // (verbatim, com o grifo da secretaria); outro artigo sai com o número lido
  // e o texto em lacuna, que nunca se redige.
  fundamentacao_paragominas: (v) => {
    const s = lista(v).join('; ').trim()
    if (!s) return null
    if (artigo51(s)) return [
      { texto: 'Artigo 51 do Decreto Federal Nº 6.514/2008, ', b: false, i: false },
      { texto: '"Destruir, ', i: true, b: false }, { texto: 'desmatar', i: true, b: true }, { texto: ', danificar ou explorar ', i: true, b: false },
      { texto: 'floresta', i: true, b: true },
      { texto: ' ou qualquer tipo de vegetação nativa ou de espécies nativas plantadas, em área de reserva legal ou servidão florestal, de domínio público ou privado, ', i: true, b: false },
      { texto: 'sem autorização prévia do órgão ambiental competente', i: true, b: true }, { texto: ' ou em desacordo com a concedida"', i: true, b: false },
      { texto: ', (grifo nosso)', i: false, b: false },
    ]
    return [{ texto: `${s}, `, b: false, i: false }, { texto: `[texto do ${s}, verbatim]`, b: false, i: false, lacuna: true }]
  },
  /** A multa por hectare do art. 51 ("R$ 5.000,00 (cinco mil reais)"); outro artigo, lacuna. */
  multa_por_hectare_paragominas: (v) => artigo51(lista(v).join('; ')) ? 'R$ 5.000,00 (cinco mil reais)' : null,
}

/** O artigo lido é o 51 do Decreto 6.514/2008 ("Art. 51", "art. 51 do Dec. 6.514/08")? */
function artigo51(s: string): boolean {
  const m = /\bart(?:igo)?\.?\s*(\d+)/i.exec(s)
  if (!m || m[1] !== '51') return false
  return !/\blei\b/i.test(s) || /6\.?514/.test(s)
}

/** Os pontos [lon, lat] de um valor: um ponto só ou uma lista. */
function pontosDe(v: ValorApp): [number, number][] {
  if (!Array.isArray(v) || !v.length) return []
  if (typeof v[0] === 'number' && typeof v[1] === 'number') return [[v[0], v[1] as number]]
  return (v as unknown[]).filter((x): x is [number, number] => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'number')
}

/** 46°51'12,408": minutos e segundos sem zero à esquerda, três casas com
 *  vírgula; o grau com `digitosGrau` dígitos. */
function gmsSemZeros(v: number, digitosGrau: number): string {
  const a = Math.abs(v)
  let g = Math.floor(a)
  let m = Math.floor((a - g) * 60)
  let s = Math.round(((a - g) * 60 - m) * 60 * 1000) / 1000
  if (s >= 60) { s = 0; m += 1 }
  if (m >= 60) { m = 0; g += 1 }
  return `${String(g).padStart(digitosGrau, '0')}°${m}'${s.toFixed(3).replace('.', ',')}"`
}

/** O valor em pedaços com formato (texto simples vira um pedaço só). */
export function formatarPedacos(nome: string | undefined, v: ValorApp): Pedaco[] | null {
  const f = FORMATOS[nome ?? 'texto']
  if (!f) throw new Error(`formatador desconhecido: ${nome}`)
  const r = f(v)
  const ps = r == null ? [] : typeof r === 'string' ? [{ texto: r }] : r
  return ps.map((x) => x.texto).join('').trim() ? ps : null
}

export function formatar(nome: string | undefined, v: ValorApp): string | null {
  const f = FORMATOS[nome ?? 'texto']
  if (!f) throw new Error(`formatador desconhecido: ${nome}`)
  const r = f(v)
  const texto = r == null ? null : typeof r === 'string' ? r : r.map((x) => x.texto).join('')
  return texto == null || !texto.trim() ? null : texto
}
