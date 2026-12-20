// A integração de várias ocorrências feita com IA: o lado que VALIDA e APLICA.
//
// Quatro sistemas em comparação:
// - atual: regra fixa (`plano.ts` decide a seção pela palavra-chave do
//   título, `razao.ts` decide que fato vai para cada seção);
// - híbrido: a IA só mapeia as seções que a palavra-chave não reconheceu;
// - simples: a IA mapeia todas as seções e pode redistribuir tipos de fato;
// - completa: um orquestrador planeja o documento inteiro (um caso ou vários,
//   fatos por seção, fotos, alertas).
//
// A IA responde JSON. Este módulo é o código que confere a resposta antes de
// ela tocar no papel, e que a transforma no que `planejar` e a redação
// entendem.
//
// ⚠ Função pura, sem DOM e sem Supabase, pelo mesmo motivo de `razao.ts`: é
// a parte que precisa estar certa sempre, e só assim tem teste de verdade.
//
// ⚠ Toda recusa e todo ajuste é frase em português: a tela mostra o motivo a
// quem compara os sistemas. Recusa é resposta que não dá para usar; ajuste é
// resposta usável depois de um corte que fica anotado.

import { planejar, type ChaveProsa, type MapaDeSecoes, type PapelDaSecao, type ParInfo } from './plano.ts'
import type { Fato, SecaoDeProsa } from './razao.ts'

export type { MapaDeSecoes, PapelDaSecao }

export type Integracao = 'atual' | 'hibrido' | 'simples' | 'completa'

export const TIPOS_DE_FATO = [
  'ordem_de_fiscalizacao', 'categoria', 'data', 'car', 'endereco', 'coordenada', 'chegada', 'area',
  'nota', 'foto', 'audio', 'documento_lavrado', 'lido_no_documento', 'autuado',
] as const
export type TipoDeFato = typeof TIPOS_DE_FATO[number]

/** A frase que vai no prompt para a IA saber o que cada tipo é. */
export const DESCRICAO_DO_TIPO: Record<TipoDeFato, string> = {
  ordem_de_fiscalizacao: 'número da ordem de fiscalização registrada na ficha',
  categoria: 'categoria da ocorrência escolhida no aparelho (desmatamento, queimada...)',
  data: 'data da ida a campo, pela hora do aparelho',
  car: 'código do CAR do imóvel registrado na ocorrência',
  endereco: 'endereço ou acesso ao local, escrito na ficha',
  coordenada: 'coordenada do ponto, pelo GPS da ficha',
  chegada: 'hora do primeiro registro da equipe no local',
  area: 'área estimada pelo fiscal na ficha, em hectares',
  nota: 'nota de campo digitada pelo fiscal',
  foto: 'foto tirada em campo, com a descrição do fiscal ou da IA',
  audio: 'transcrição de áudio gravado em campo',
  documento_lavrado: 'documento lavrado em campo (auto de infração, termo de embargo...)',
  lido_no_documento: 'campo lido da foto do documento lavrado',
  autuado: 'nome do autuado ou notificado, digitado no aparelho',
}

const PAPEIS: readonly PapelDaSecao[] = ['objetivo', 'localizacao', 'constatacoes', 'conclusoes', 'escritorio']
const PROSAS: readonly SecaoDeProsa[] = ['objetivo', 'localizacao', 'constatacoes', 'conclusoes']
/** O que o aparelho mediu em campo: precisa cair em alguma seção que o
 *  relatório redige, senão a ida a campo some do documento. */
const TIPOS_DE_CAMPO: readonly TipoDeFato[] = ['chegada', 'nota', 'foto', 'audio']

// "ocorrencia_2_de_10/06." é o prefixo que `fatosPorSecao` põe quando o
// relatório cobre mais de uma ocorrência.
const RE_PREFIXO = /^ocorrencia_\d+_de_\d{2}\/\d{2}\./

const EXATOS: Record<string, TipoDeFato> = {
  ordem_de_fiscalizacao: 'ordem_de_fiscalizacao',
  categoria_da_ocorrencia: 'categoria',
  data_da_diligencia: 'data',
  car_do_imovel: 'car',
  endereco_de_acesso: 'endereco',
  coordenada_do_ponto: 'coordenada',
  hora_do_primeiro_registro_no_local: 'chegada',
  area_estimada_na_ficha_ha: 'area',
  nota_de_campo_da_ficha: 'nota',
  nome_do_autuado_ou_notificado: 'autuado',
}

/** O tipo de um fato pela chave que `fatosPorSecao` produz.
 *  ⚠ Nota ou áudio que a pessoa arrastou para uma seção (`comExtras`) dá
 *  nulo de propósito: fica onde a pessoa pôs, nenhuma redistribuição mexe. */
export function tipoDoFato(chave: string): TipoDeFato | null {
  const c = chave.replace(RE_PREFIXO, '')
  if (c.endsWith('_posta_nesta_secao_pelo_fiscal')) return null
  if (EXATOS[c]) return EXATOS[c]
  if (c.startsWith('nota_de_campo_das_')) return 'nota'
  if (c.startsWith('foto_das_')) return 'foto'
  if (c.startsWith('transcricao_do_audio_das_')) return 'audio'
  if (c.startsWith('documento_lavrado_')) return 'documento_lavrado'
  if (c.includes('_lido_no_')) return 'lido_no_documento'
  return null
}

const ehTipo = (t: unknown): t is TipoDeFato => typeof t === 'string' && (TIPOS_DE_FATO as readonly string[]).includes(t)
const ehPapel = (p: unknown): p is PapelDaSecao => typeof p === 'string' && (PAPEIS as readonly string[]).includes(p)
const ehProsa = (p: PapelDaSecao): p is SecaoDeProsa => p !== 'escritorio'
const normal = (t: string) => t.trim().toLowerCase()
const texto = (v: unknown, max: number) => (v == null ? '' : String(v)).trim().slice(0, max)
const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v != null && !Array.isArray(v)

// ------------------------------------------------------ seções do modelo --

export interface SecaoParaMapear { titulo: string; trecho: string; chave_regra: ChaveProsa | null; gabinete: boolean }

/** As seções com corpo, como a regra fixa as vê, com o começo do texto do
 *  caso antigo: é o que a IA lê para decidir o papel de cada uma. */
export function secoesParaMapear(pars: ParInfo[]): SecaoParaMapear[] {
  return planejar(pars).secoes.filter((s) => s.chave || s.gabinete).map((s) => ({
    titulo: s.titulo,
    trecho: pars.slice(s.de, s.ate).map((p) => p.texto).join(' ').replace(/\s+/g, ' ').trim().slice(0, 500),
    chave_regra: s.chave,
    gabinete: s.gabinete,
  }))
}

export type ResultadoValidacao<T> = { ok: true; valor: T; ajustes: string[] } | { ok: false; motivo: string }

const recusa = (motivo: string): { ok: false; motivo: string } => ({ ok: false, motivo })

/**
 * Confere o mapa de seções devolvido pela IA nos sistemas híbrido e simples.
 *
 * ⚠ No híbrido a regra já decidiu parte do papel, e a IA só completa: seção
 * que a regra reconheceu e aparece na resposta é ignorada (com ajuste), e a
 * IA não pode dar a outra seção uma prosa que a regra já deu.
 * ⚠ No simples a IA decide tudo, e por isso precisa dizer tudo: seção que
 * falta recusa, e o que foi medido em campo precisa ter onde cair.
 */
export function validarMapa(resp: unknown, secoes: SecaoParaMapear[], sistema: 'hibrido' | 'simples'): ResultadoValidacao<MapaDeSecoes> {
  if (!ehObjeto(resp) || !Array.isArray(resp.secoes)) return recusa('A resposta não trouxe a lista de seções.')
  const ajustes: string[] = []
  const mapa: MapaDeSecoes = {}
  const prosaEm = new Map<SecaoDeProsa, string>()

  for (const item of resp.secoes as unknown[]) {
    if (!ehObjeto(item) || typeof item.titulo !== 'string') return recusa('Uma das seções veio sem título.')
    const sec = secoes.find((s) => normal(s.titulo) === normal(item.titulo as string))
    if (!sec) return recusa(`A seção "${item.titulo}" não existe no modelo.`)
    if (mapa[sec.titulo]) return recusa(`A seção "${sec.titulo}" aparece duas vezes na resposta.`)
    if (sistema === 'hibrido' && sec.chave_regra) {
      ajustes.push(`"${sec.titulo}" já foi decidida pela regra e ficou como estava.`)
      continue
    }
    if (!ehPapel(item.papel)) return recusa(`O papel "${String(item.papel)}" da seção "${sec.titulo}" não é um dos cinco.`)
    const papel = item.papel
    let recebe: string[] | undefined
    if (item.recebe != null) {
      if (!Array.isArray(item.recebe)) return recusa(`O "recebe" da seção "${sec.titulo}" não é uma lista.`)
      const fora = item.recebe.filter((t) => !ehTipo(t))
      if (fora.length) return recusa(`A seção "${sec.titulo}" pede tipo de fato que não existe: ${fora.map(String).join(', ')}.`)
      recebe = [...new Set(item.recebe as string[])]
    }
    if (ehProsa(papel)) {
      const outra = prosaEm.get(papel)
      if (outra) return recusa(`O papel "${papel}" foi dado a duas seções: "${outra}" e "${sec.titulo}".`)
      if (sistema === 'hibrido') {
        const daRegra = secoes.find((s) => s.chave_regra === papel)
        if (daRegra) return recusa(`O papel "${papel}" já é da seção "${daRegra.titulo}" pela regra.`)
      }
      prosaEm.set(papel, sec.titulo)
    } else if (recebe) {
      // Escritório não recebe fato do aparelho: o "recebe" não teria efeito.
      ajustes.push(`"${sec.titulo}" é de escritório e não recebe fato; o "recebe" saiu.`)
      recebe = undefined
    }
    mapa[sec.titulo] = { papel, ...(recebe ? { recebe } : {}), ...(item.porque != null ? { porque: texto(item.porque, 300) } : {}) }
  }

  if (sistema === 'simples') {
    const faltam = secoes.filter((s) => !mapa[s.titulo]).map((s) => `"${s.titulo}"`)
    if (faltam.length) return recusa(`Faltou dizer o papel de ${faltam.join(', ')}.`)
    // Seção de prosa sem "recebe" fica com a distribuição do código, e a do
    // código põe chegada, nota, foto e áudio nas constatações.
    const padrao = Object.values(mapa).some((m) => m.papel === 'constatacoes' && !m.recebe)
    if (!padrao) {
      const cobertos = new Set(Object.values(mapa).flatMap((m) => (m.papel !== 'escritorio' ? m.recebe ?? [] : [])))
      const sem = TIPOS_DE_CAMPO.filter((t) => !cobertos.has(t))
      if (sem.length) return recusa(`O que foi medido em campo ficou sem seção: ${sem.join(', ')}.`)
    }
  }
  return { ok: true, valor: mapa, ajustes }
}

// ----------------------------------------------------- fatos por seção --

const idDoFato = (f: Fato) => [f.chave, f.valor, f.registro ?? '', f.ocorrencia ?? ''].join('\u0000')

function uniao(porSecao: Record<SecaoDeProsa, Fato[]>): Fato[] {
  const vistos = new Set<string>()
  const r: Fato[] = []
  for (const s of PROSAS) for (const f of porSecao[s] ?? []) {
    const id = idDoFato(f)
    if (!vistos.has(id)) { vistos.add(id); r.push(f) }
  }
  return r
}

/**
 * Aplica o `recebe` do mapa: a seção passa a receber, de TODOS os fatos, os
 * dos tipos pedidos. Os que a pessoa arrastou para a seção (tipo nulo) ficam.
 * Seção sem `recebe`, ou fora do mapa, fica como o código distribuiu.
 */
export function redistribuir(fatos: Record<SecaoDeProsa, Fato[]>, mapa: MapaDeSecoes): Record<SecaoDeProsa, Fato[]> {
  const todos = uniao(fatos)
  const r = { ...fatos }
  for (const m of Object.values(mapa)) {
    if (m.papel === 'escritorio' || !m.recebe) continue
    const quer = new Set(m.recebe)
    r[m.papel] = [
      ...todos.filter((f) => { const t = tipoDoFato(f.chave); return t != null && quer.has(t) }),
      ...(fatos[m.papel] ?? []).filter((f) => tipoDoFato(f.chave) == null),
    ]
  }
  return r
}

// ------------------------------------------------------ sistema completo --

export interface PlanoIA {
  caso: 'um' | 'varios'; porque: string
  secoes: { titulo: string; papel: PapelDaSecao; fatos: number[]; orientacao: string }[]
  fotos: { id: string; legenda: string }[]
  alertas: { texto: string; fatos: number[] }[]
}

export const TETO_PADRAO_CENTAVOS = 150 // US$ 1,50 por processamento no sistema completo
export const MAX_FOTOS_DESCRITAS = 24
const MAX_FOTOS_NO_PAPEL = 12
const LEGENDA_PADRAO = 'Registro fotográfico'

/**
 * A lista numerada que o orquestrador lê: todos os fatos sem repetição, e
 * logo depois de cada foto a descrição que a IA fez dela. O número de cada
 * fato é a posição + 1, e é por ele que o plano cita.
 */
export function uniaoDeFatos(porSecao: Record<SecaoDeProsa, Fato[]>, descricoes: Record<string, string>): Fato[] {
  const r: Fato[] = []
  for (const f of uniao(porSecao)) {
    r.push(f)
    const d = f.registro ? descricoes[f.registro]?.trim() : ''
    if (d && tipoDoFato(f.chave) === 'foto' && !f.chave.endsWith('_vista_pela_ia')) {
      r.push({ chave: `${f.chave}_vista_pela_ia`, valor: d, procedencia: 'leu', de: 'descrição da foto feita pela IA',
        registro: f.registro, ocorrencia: f.ocorrencia })
    }
  }
  return r
}

const numeros = (v: unknown, n: number): { validos: number[]; fora: number } => {
  const lista = Array.isArray(v) ? v : []
  const validos = [...new Set(lista.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= n))]
  return { validos, fora: lista.length - lista.filter((x) => Number.isInteger(x) && x >= 1 && x <= n).length }
}

/**
 * Confere o plano do orquestrador.
 *
 * ⚠ Recusa só o que impede montar o documento (papel que não existe, prosa
 * dobrada, nenhuma prosa). O resto se ajusta e fica anotado: jogar fora um
 * plano inteiro por uma foto com id errado custa outra chamada paga.
 * ⚠ Fato medido em campo que nenhuma seção citou vai para as constatações:
 * a ida a campo não pode sumir do relatório por esquecimento do modelo.
 */
export function validarPlanoIA(
  resp: unknown, ctx: { titulos: string[]; nFatos: number; fotos: string[]; fatosDeCampo: number[] },
): ResultadoValidacao<PlanoIA> {
  if (!ehObjeto(resp) || !Array.isArray(resp.secoes)) return recusa('O plano não trouxe a lista de seções.')
  const ajustes: string[] = []

  const secoes: PlanoIA['secoes'] = []
  const prosaEm = new Map<SecaoDeProsa, string>()
  for (const item of resp.secoes as unknown[]) {
    const bruto = ehObjeto(item) ? item : {}
    const titulo = ctx.titulos.find((t) => typeof bruto.titulo === 'string' && normal(t) === normal(bruto.titulo))
    if (!titulo) { ajustes.push(`A seção "${texto(bruto.titulo, 80)}" não existe no modelo e saiu.`); continue }
    if (secoes.some((s) => s.titulo === titulo)) { ajustes.push(`A seção "${titulo}" veio repetida; ficou a primeira.`); continue }
    if (!ehPapel(bruto.papel)) return recusa(`O papel "${String(bruto.papel)}" da seção "${titulo}" não é um dos cinco.`)
    const papel = bruto.papel
    if (ehProsa(papel)) {
      const outra = prosaEm.get(papel)
      if (outra) return recusa(`O papel "${papel}" foi dado a duas seções: "${outra}" e "${titulo}".`)
      prosaEm.set(papel, titulo)
    }
    const { validos, fora } = numeros(bruto.fatos, ctx.nFatos)
    if (fora) ajustes.push(`${fora} número(s) de fato inválido(s) saíram de "${titulo}".`)
    secoes.push({ titulo, papel, fatos: validos, orientacao: texto(bruto.orientacao, 600) })
  }
  if (!prosaEm.size) return recusa('O plano não deu papel de prosa a nenhuma seção.')

  // O que foi medido em campo e ninguém citou entra no fim das constatações.
  const citados = new Set(secoes.filter((s) => s.papel !== 'escritorio').flatMap((s) => s.fatos))
  const esquecidos = [...new Set(ctx.fatosDeCampo)].filter((n) => !citados.has(n))
  if (esquecidos.length) {
    const campo = secoes.find((s) => s.papel === 'constatacoes')
    if (campo) {
      campo.fatos.push(...esquecidos)
      ajustes.push(`${esquecidos.length} fato(s) de campo sem seção entraram nas constatações: ${esquecidos.join(', ')}.`)
    } else {
      ajustes.push(`${esquecidos.length} fato(s) de campo ficaram sem seção (o plano não tem constatações): ${esquecidos.join(', ')}.`)
    }
  }

  const fotos: PlanoIA['fotos'] = []
  for (const f of Array.isArray(resp.fotos) ? resp.fotos as unknown[] : []) {
    const bruto = ehObjeto(f) ? f : {}
    const id = typeof bruto.id === 'string' ? bruto.id : ''
    if (!ctx.fotos.includes(id)) { ajustes.push(`A foto "${texto(id, 40)}" não é deste relatório e saiu.`); continue }
    if (fotos.some((x) => x.id === id)) { ajustes.push(`A foto "${id}" veio repetida; ficou a primeira.`); continue }
    let legenda = texto(bruto.legenda, 600)
    if (!legenda) { legenda = LEGENDA_PADRAO; ajustes.push(`A foto "${id}" veio sem legenda e ganhou "${LEGENDA_PADRAO}".`) }
    fotos.push({ id, legenda })
  }
  if (fotos.length > MAX_FOTOS_NO_PAPEL) {
    ajustes.push(`O plano escolheu ${fotos.length} fotos; ficaram as ${MAX_FOTOS_NO_PAPEL} primeiras.`)
    fotos.length = MAX_FOTOS_NO_PAPEL
  }

  const alertas: PlanoIA['alertas'] = []
  for (const a of Array.isArray(resp.alertas) ? resp.alertas as unknown[] : []) {
    const bruto = ehObjeto(a) ? a : {}
    const t = texto(bruto.texto, 600)
    if (!t) { ajustes.push('Um alerta veio sem texto e saiu.'); continue }
    const { validos, fora } = numeros(bruto.fatos, ctx.nFatos)
    if (fora) ajustes.push(`${fora} número(s) de fato inválido(s) saíram de um alerta.`)
    alertas.push({ texto: t, fatos: validos })
  }

  let caso: PlanoIA['caso'] = 'um'
  if (resp.caso === 'um' || resp.caso === 'varios') caso = resp.caso
  else ajustes.push(`O caso "${texto(resp.caso, 40)}" não é "um" nem "varios"; ficou "um".`)

  return { ok: true, valor: { caso, porque: texto(resp.porque, 600), secoes, fotos, alertas }, ajustes }
}

/** O plano como mapa de seções, para `planejar`. */
export function mapaDoPlano(p: PlanoIA): MapaDeSecoes {
  const r: MapaDeSecoes = {}
  for (const s of p.secoes) r[s.titulo] = { papel: s.papel, porque: s.orientacao }
  return r
}

/** Os fatos que a seção daquele papel citou, na ordem em que citou. */
export function fatosDoPlano(p: PlanoIA, papel: SecaoDeProsa, uniao: Fato[]): Fato[] {
  const s = p.secoes.find((x) => x.papel === papel)
  return (s?.fatos ?? []).map((n) => uniao[n - 1]).filter((f): f is Fato => f != null)
}
