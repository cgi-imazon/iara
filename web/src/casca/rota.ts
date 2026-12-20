// O endereço da web (08/10/2026). Até aqui o site era uma página só: trocar de
// aba e abrir ficha era estado do React, o botão Voltar do navegador saía do
// site e o F5 voltava ao Início.
//
// A rota mora no HASH (`/#/mapa/alerta/321`) de propósito: não exige regra de
// reescrita na Vercel, e o servidor nunca vê o caminho. Este módulo é puro
// (sem window, sem React) para o teste rodar no node: `lerRota` traduz o
// endereço em estado e `escreverRota` faz o caminho inverso. Quem liga isto ao
// histórico do navegador é `useRota.ts`.
//
// Formatos:
//   #/                                    Início
//   #/mapa?lista=achado&meses=2&ordem=area      (lista=prioritarios: "Para onde ir" do Início)
//   #/mapa/alerta/321                     ficha do alerta ao lado do mapa
//   #/mapa/ocorrencia/<id>                ficha da ocorrência ao lado do mapa
//   #/ocorrencias?situacao=arquivadas&periodo=30&fiscal=<id>&tipo=<classe>
//   #/ocorrencias/<id>                    ficha na aba Ocorrências
//   #/ocorrencias/<id>/foto/<registro>    visor de fotos aberto
//   #/ocorrencias/<id>/mapa               mapa do lugar ampliado
//   #/relatorios, #/relatorios/<id>, #/relatorios/novo?modelo=<id>
//   #/ajustes, #/telemetria
//
// O link antigo `?ocorrencia=<id>` (fora do hash, 17/09) vira
// `#/ocorrencias/<id>`; `legado` avisa quem chamou para limpar a busca.
//
// Camadas ligadas, zoom e posição do mapa NÃO entram: são do momento, e um
// link compartilhado que move o mapa de quem abre seria intrusivo.

export type Tela = 'inicio' | 'mapa' | 'ocorrencias' | 'relatorios' | 'equipe' | 'ajustes' | 'telemetria'

export type Camada = { tipo: 'foto'; id: string } | { tipo: 'mapa' }

export type Rota = {
  tela: Tela
  /** Ficha do alerta (só no mapa). */
  alerta: number | null
  /** Ficha da ocorrência (no mapa ou na aba Ocorrências). */
  ocorrencia: string | null
  /** Visor de foto ou mapa ampliado sobre a ficha da aba Ocorrências. */
  camada: Camada | null
  /** Bancada aberta na aba Relatórios: id do relatório ou 'novo'. */
  relatorio: string | null
  /** Filtros já saneados, só os que valem para a tela. */
  filtros: Record<string, string>
}

export const TELAS: readonly Tela[] = ['inicio', 'mapa', 'ocorrencias', 'relatorios', 'equipe', 'ajustes', 'telemetria']

// Id de ocorrência, registro e relatório: uuid gerado no aparelho ou no banco.
// A régua é larga de propósito (o aparelho antigo podia gerar outro formato),
// mas nada fora de letra, número e hífen chega a uma consulta.
const ID = /^[0-9A-Za-z-]{8,64}$/
const ALERTA = /^[0-9]{1,12}$/
const DIA = '\\d{4}-\\d{2}-\\d{2}'

// O que cada tela aceita como filtro, e o valor que vale quando ele falta.
// Valor fora da régua é descartado em silêncio: link velho ou digitado à mão
// não pode quebrar a tela.
const FILTROS: Partial<Record<Tela, Record<string, RegExp>>> = {
  mapa: {
    lista: /^(novos|achado|risco|prioritarios|todos)$/,
    meses: /^(1|2|3|6|12|tudo)$/,
    ordem: /^(data|area)$/,
  },
  ocorrencias: {
    situacao: /^(ativas|relatorio|arquivadas)$/,
    // preset (7, 30, 90, 365, tudo) ou intervalo AAAA-MM-DD..AAAA-MM-DD, com
    // uma das pontas podendo faltar
    periodo: new RegExp(`^(7|30|90|365|tudo|(${DIA})?\\.\\.(${DIA})?)$`),
    fiscal: ID,
    tipo: /^[0-9A-Za-z_]{1,60}$/,
  },
  relatorios: {
    modelo: ID,
  },
}

/** Ordem fixa das chaves no endereço: o mesmo estado dá sempre o mesmo texto. */
const ORDEM_FILTROS = ['lista', 'meses', 'ordem', 'situacao', 'periodo', 'fiscal', 'tipo', 'modelo']

export function rotaVazia(tela: Tela = 'inicio'): Rota {
  return { tela, alerta: null, ocorrencia: null, camada: null, relatorio: null, filtros: {} }
}

/** Filtros que valem para a tela, na régua; o resto sai. */
export function sanearFiltros(tela: Tela, filtros: Record<string, string | null | undefined>): Record<string, string> {
  const regua = FILTROS[tela] ?? {}
  const saida: Record<string, string> = {}
  for (const chave of ORDEM_FILTROS) {
    const valor = filtros[chave]
    if (regua[chave] && typeof valor === 'string' && regua[chave].test(valor)) saida[chave] = valor
  }
  return saida
}

/**
 * Endereço para estado. `hash` é `location.hash` (com ou sem o `#`), `busca`
 * é `location.search`. Nunca lança: o que não se entende vira a tela mais
 * próxima, sem ficha.
 */
export function lerRota(hash: string, busca = ''): { rota: Rota; legado: boolean } {
  let texto = hash.startsWith('#') ? hash.slice(1) : hash
  const q = texto.indexOf('?')
  const consulta = q >= 0 ? texto.slice(q + 1) : ''
  texto = q >= 0 ? texto.slice(0, q) : texto
  let partes: string[]
  try {
    partes = texto.split('/').filter(Boolean).map((p) => decodeURIComponent(p))
  } catch {
    partes = []
  }
  const params = new URLSearchParams(consulta)
  const filtrosBrutos: Record<string, string> = {}
  params.forEach((v, k) => {
    filtrosBrutos[k] = v
  })

  const tela = (TELAS as readonly string[]).includes(partes[0] ?? '') ? (partes[0] as Tela) : 'inicio'
  const rota = rotaVazia(tela)
  const [, a, b, c] = partes

  if (tela === 'mapa') {
    if (a === 'alerta' && b && ALERTA.test(b)) rota.alerta = Number(b)
    else if (a === 'ocorrencia' && b && ID.test(b)) rota.ocorrencia = b
  } else if (tela === 'ocorrencias') {
    if (a && ID.test(a)) {
      rota.ocorrencia = a
      if (b === 'foto' && c && ID.test(c)) rota.camada = { tipo: 'foto', id: c }
      else if (b === 'mapa') rota.camada = { tipo: 'mapa' }
    }
  } else if (tela === 'relatorios') {
    if (a === 'novo' || (a && ID.test(a))) rota.relatorio = a
  }
  rota.filtros = sanearFiltros(tela, filtrosBrutos)
  // "modelo" só faz sentido para relatório novo
  if (tela === 'relatorios' && rota.relatorio !== 'novo') delete rota.filtros.modelo

  // Link antigo: `?ocorrencia=<id>` fora do hash, que abria a ficha. Só vale
  // quando o hash não diz outra coisa.
  const antigo = new URLSearchParams(busca.startsWith('?') ? busca.slice(1) : busca).get('ocorrencia')
  if (antigo != null) {
    if (tela === 'inicio' && partes.length === 0 && ID.test(antigo)) {
      return { rota: { ...rotaVazia('ocorrencias'), ocorrencia: antigo }, legado: true }
    }
    return { rota, legado: true }
  }
  return { rota, legado: false }
}

/** O caminho, sem os filtros: é o que diz se dois estados são o mesmo passo. */
export function caminhoDaRota(r: Rota): string {
  const partes: string[] = []
  if (r.tela !== 'inicio') partes.push(r.tela)
  if (r.tela === 'mapa') {
    if (r.alerta != null) partes.push('alerta', String(r.alerta))
    else if (r.ocorrencia) partes.push('ocorrencia', r.ocorrencia)
  } else if (r.tela === 'ocorrencias' && r.ocorrencia) {
    partes.push(r.ocorrencia)
    if (r.camada?.tipo === 'foto') partes.push('foto', r.camada.id)
    else if (r.camada?.tipo === 'mapa') partes.push('mapa')
  } else if (r.tela === 'relatorios' && r.relatorio) {
    partes.push(r.relatorio)
  }
  return '#/' + partes.map(encodeURIComponent).join('/')
}

/** Estado para endereço (o hash inteiro, com `#`). */
export function escreverRota(r: Rota): string {
  const filtros = sanearFiltros(r.tela, r.filtros)
  if (r.tela === 'relatorios' && r.relatorio !== 'novo') delete filtros.modelo
  const consulta = new URLSearchParams(filtros).toString()
  return caminhoDaRota(r) + (consulta ? `?${consulta}` : '')
}

/** Profundidade do passo: tela, ficha, camada sobre a ficha. */
export function profundidade(r: Rota): number {
  if (r.camada) return 2
  if (r.alerta != null || r.ocorrencia || r.relatorio) return 1
  return 0
}

/**
 * `pai` é um passo acima de `filho` na mesma tela (fechar a ficha, fechar a
 * foto): fechar deve desfazer o passo, não empilhar outro.
 */
export function ehAncestral(pai: Rota, filho: Rota): boolean {
  if (pai.tela !== filho.tela || profundidade(pai) >= profundidade(filho)) return false
  const p = caminhoDaRota(pai)
  return caminhoDaRota(filho).startsWith(p === '#/' ? p : p + '/')
}

/** O endereço depois de trocar de município: a ficha de outro tenant sai, e o fiscal também. */
export function rotaSemFicha(r: Rota): Rota {
  const filtros = { ...r.filtros }
  delete filtros.fiscal
  delete filtros.modelo
  return { ...rotaVazia(r.tela), filtros }
}
