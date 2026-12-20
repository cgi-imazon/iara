// Os passos de IA dos sistemas de integração em teste (Flávio, 08/10).
//
// Quem orquestra é o CÓDIGO, não um agente: cada sistema é uma sequência fixa
// de chamadas à `relatorio-ia`, uma ação por chamada, e o número de chamadas
// sai da estrutura do documento (seções, fotos), nunca da vontade do modelo.
// Cada resposta da IA passa pela validação de `integracao.ts` antes de valer.
//
//  - híbrido e simples: `garantirMapa`, uma vez por modelo, em cascata
//    (Sonnet; se o código recusar, Opus; se recusar de novo, vale a regra).
//  - completa: `descreverFotos` (Haiku, uma por foto, guardada),
//    `planejarDocumento` (Opus, uma), a redação de cada seção com a orientação
//    do plano (Sonnet, na Bancada) e `conferirDocumento` (Sonnet, uma).
//
// ⚠ O TETO EM DÓLAR é conferido ANTES de cada chamada: passou do teto, o passo
// é pulado com o motivo na tela, e o que já foi pago fica.

import type { ApiDaBancada } from './demonstracao.ts'
import type { EscolhaIA } from './ia.ts'
import type { MapaGuardado } from './api.ts'
import type { ModeloRelatorio } from './tipos.ts'
import type { Fato } from './razao.ts'
import type { FatoCitado } from './fontes.ts'
import {
  DESCRICAO_DO_TIPO, TIPOS_DE_FATO, tipoDoFato, validarMapa, validarPlanoIA,
  type PlanoIA, type SecaoParaMapear,
} from './integracao.ts'

/** O modelo e o esforço de cada papel. Fixos de propósito: o que se compara
 *  é o SISTEMA, e o seletor do topo continua valendo para ler papel. */
export const IA_DO_PAPEL = {
  mapa: { modelo: 'claude-sonnet-5-5', esforco: 'medium' },
  mapaDeNovo: { modelo: 'claude-opus-5-5', esforco: 'medium' },
  foto: { modelo: 'claude-haiku-5-5', esforco: 'low' },
  plano: { modelo: 'claude-opus-5-5', esforco: 'high' },
  redacao: { modelo: 'claude-sonnet-5-5', esforco: 'medium' },
  conferencia: { modelo: 'claude-sonnet-5-5', esforco: 'medium' },
} satisfies Record<string, EscolhaIA>

const ROTULO_IA: Record<string, string> = {
  'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5',
  'claude-haiku-4-5': 'Haiku 4.5', 'claude-fable-5-1': 'Fable 5.1', simulado: 'simulado',
}
export const rotuloIA = (id: string | null | undefined) => (id ? ROTULO_IA[id] ?? id : '')

export interface Gasto { total: number; chamadas: number; simulado: boolean }
export interface Fila {
  /** Acrescenta um passo e devolve o índice dele. */
  add: (rotulo: string) => number
  set: (i: number, estado: 'agora' | 'ok' | 'falhou', nota?: string) => void
}
export interface Ctx {
  api: Pick<ApiDaBancada, 'chamarIA' | 'guardarMapaNoModelo' | 'salvarCampo'>
  relatorioId: string
  /** Centavos de dólar; Infinity fora da completa. */
  teto: number
  gasto: Gasto
  fila: Fila
}

type Resposta = Awaited<ReturnType<ApiDaBancada['chamarIA']>>
const usd = (c: number) => (c / 100).toFixed(2).replace('.', ',')

/** Uma chamada, um passo na tela. Nulo quando falhou ou o teto barrou. */
export async function chamar(ctx: Ctx, rotulo: string, corpo: Record<string, unknown>, ia?: EscolhaIA): Promise<Resposta | null> {
  const i = ctx.fila.add(rotulo)
  if (ctx.gasto.total >= ctx.teto) {
    ctx.fila.set(i, 'falhou', `pulado: o teto de US$ ${usd(ctx.teto)} foi atingido`)
    return null
  }
  ctx.fila.set(i, 'agora')
  const r = await ctx.api.chamarIA({ ...corpo, relatorio_id: ctx.relatorioId }, ia)
  ctx.gasto.chamadas++
  if (r.erro) { ctx.fila.set(i, 'falhou', r.erro); return null }
  ctx.gasto.total += r.custo_centavos ?? 0
  if (r.simulado) ctx.gasto.simulado = true
  ctx.fila.set(i, 'ok', `${rotuloIA(r.modelo)} · US$ ${usd(r.custo_centavos ?? 0)}`)
  return r
}

export const tiposParaPrompt = () => TIPOS_DE_FATO.map((tipo) => ({ tipo, descricao: DESCRICAO_DO_TIPO[tipo] }))

// ------------------------------------------------------- híbrido e simples --
/**
 * O mapa de seções do modelo para o sistema, feito UMA vez e guardado no
 * modelo. Cascata: o Sonnet tenta; se o código recusar o JSON, o Opus refaz;
 * se recusar de novo, guarda-se a recusa e vale a regra fixa (mapa vazio).
 * No híbrido, sem seção que a palavra-chave deixou de reconhecer, nada é
 * chamado.
 */
export async function garantirMapa(
  ctx: Ctx, modelo: ModeloRelatorio, sistema: 'hibrido' | 'simples', secoes: SecaoParaMapear[],
): Promise<MapaGuardado> {
  const em = new Date().toISOString()
  const perguntar = sistema === 'hibrido' ? secoes.filter((s) => s.chave_regra == null) : secoes
  let m: MapaGuardado
  if (!perguntar.length) {
    const i = ctx.fila.add('Mapa das seções: a palavra-chave reconheceu todas, sem IA')
    ctx.fila.set(i, 'ok', 'US$ 0,00')
    m = { secoes: {}, modelo_ia: 'regra', custo_centavos: 0, em, tentativas: 0 }
  } else {
    const antes = ctx.gasto.total
    let recusa = 'não houve resposta'
    let achado: MapaGuardado | null = null
    for (const [k, ia] of [IA_DO_PAPEL.mapa, IA_DO_PAPEL.mapaDeNovo].entries()) {
      const r = await chamar(ctx, k === 0 ? `Mapeando as seções do modelo (${perguntar.length})` : 'Mapeando de novo, com o Opus, porque o código recusou',
        { acao: 'mapear', sistema, secoes, tipos: tiposParaPrompt() }, ia)
      if (!r) { recusa = 'a chamada falhou'; continue }
      const v = validarMapa(r.resposta, secoes, sistema)
      if (v.ok) { achado = { secoes: v.valor, modelo_ia: r.modelo ?? ia.modelo, custo_centavos: ctx.gasto.total - antes, em, tentativas: k + 1, ajustes: v.ajustes }; break }
      recusa = v.motivo
      const i = ctx.fila.add(`O código recusou o mapa: ${v.motivo}`)
      ctx.fila.set(i, 'falhou', k === 0 ? 'refazendo' : 'vale a regra fixa')
    }
    m = achado ?? { secoes: {}, modelo_ia: 'regra', custo_centavos: ctx.gasto.total - antes, em, tentativas: 2, recusado: recusa }
  }
  await ctx.api.guardarMapaNoModelo(modelo, sistema, m)
  return m
}

// ---------------------------------------------------------------- completa --
/** Descreve as fotos que ainda não têm descrição, uma chamada por foto. Grava
 *  a cada uma: processar de novo não paga a mesma foto duas vezes. */
export async function descreverFotos(ctx: Ctx, ids: string[], ja: Record<string, string>): Promise<Record<string, string>> {
  const d = { ...ja }
  const faltam = ids.filter((id) => !d[id])
  for (const [k, id] of faltam.entries()) {
    const r = await chamar(ctx, `Descrevendo a foto ${k + 1} de ${faltam.length}`, { acao: 'descrever_foto', registro_id: id }, IA_DO_PAPEL.foto)
    if (!r?.descricao) continue
    d[id] = r.descricao.trim()
    await ctx.api.salvarCampo(ctx.relatorioId, campoJson('descricoes_fotos', d))
  }
  return d
}

export interface PlanoGuardado {
  plano: PlanoIA
  /** A lista numerada que o planejador viu: os números do plano são índices dela. */
  fatos: Fato[]
  ajustes: string[]
  modelo_id: string
  selecao: string
  modelo_ia: string
  custo_centavos: number
  em: string
}

export async function planejarDocumento(ctx: Ctx, a: {
  secoes: SecaoParaMapear[]
  ocorrencias: { n: number; data: string; categoria: string; endereco: string }[]
  fatos: Fato[]
  fotos: { id: string; hora: string; ocorrencia: number; descricao: string }[]
  modeloId: string
  selecao: string
}): Promise<PlanoGuardado | { recusa: string }> {
  const antes = ctx.gasto.total
  const r = await chamar(ctx, 'Planejando o documento (um caso ou vários, fatos, fotos, contradições)', {
    acao: 'planejar', secoes: a.secoes, ocorrencias: a.ocorrencias, fotos: a.fotos,
    fatos: a.fatos.map((f, i) => ({ n: i + 1, chave: f.chave, valor: f.valor, procedencia: f.procedencia, de: f.de })),
  }, IA_DO_PAPEL.plano)
  if (!r) return { recusa: 'a chamada do planejamento falhou ou o teto barrou' }
  const deCampo = a.fatos.map((f, i) => ['chegada', 'nota', 'foto', 'audio'].includes(tipoDoFato(f.chave) ?? '') ? i + 1 : 0).filter(Boolean)
  const v = validarPlanoIA(r.resposta, { titulos: a.secoes.map((s) => s.titulo), nFatos: a.fatos.length, fotos: a.fotos.map((f) => f.id), fatosDeCampo: deCampo })
  if (!v.ok) {
    const i = ctx.fila.add(`O código recusou o plano: ${v.motivo}`)
    ctx.fila.set(i, 'falhou', 'vale a regra fixa nesta rodada')
    return { recusa: v.motivo }
  }
  const g: PlanoGuardado = { plano: v.valor, fatos: a.fatos, ajustes: v.ajustes, modelo_id: a.modeloId, selecao: a.selecao,
    modelo_ia: r.modelo ?? IA_DO_PAPEL.plano.modelo, custo_centavos: ctx.gasto.total - antes, em: new Date().toISOString() }
  await ctx.api.salvarCampo(ctx.relatorioId, campoJson('plano_ia', g))
  return g
}

export interface Conferencia { alertas: { texto: string; secoes: string[]; fatos: number[] }[]; modelo_ia: string; custo_centavos: number; em: string }

/** Os números de fato de cada seção são locais a ela (a redação numera a lista
 *  que recebeu). Para a conferência, viram os números da lista do plano. */
export function remarcar(marcado: string, locais: FatoCitado[], uniao: Fato[]): string {
  const global = (n: number) => {
    const f = locais.find((x) => x.n === n)
    const i = f ? uniao.findIndex((u) => u.chave === f.chave && u.valor === f.valor && (u.registro ?? null) === (f.registro ?? null)) : -1
    return i >= 0 ? i + 1 : null
  }
  return marcado.replace(/\[\[([\d,\s]+)\]\]/g, (_, d: string) => {
    const ns = [...new Set(d.split(',').map((x) => global(Number(x.trim()))).filter((x): x is number => x != null))]
    return ns.length ? `[[${ns.join(',')}]]` : ''
  })
}

export async function conferirDocumento(ctx: Ctx, secoes: { chave: string; titulo: string; texto_marcado: string }[], uniao: Fato[]): Promise<Conferencia | null> {
  if (!secoes.length) return null
  const antes = ctx.gasto.total
  const r = await chamar(ctx, 'Conferindo o documento inteiro contra os fatos', {
    acao: 'conferir', secoes, fatos: uniao.map((f, i) => ({ n: i + 1, chave: f.chave, valor: f.valor, procedencia: f.procedencia, de: f.de })),
  }, IA_DO_PAPEL.conferencia)
  if (!r) return null
  const bruto = (r.resposta as { alertas?: unknown } | null)?.alertas
  const alertas = (Array.isArray(bruto) ? bruto : []).slice(0, 20).map((x) => {
    const a = (x ?? {}) as { texto?: unknown; secoes?: unknown; fatos?: unknown }
    return {
      texto: String(a.texto ?? '').slice(0, 600),
      secoes: Array.isArray(a.secoes) ? a.secoes.map(String).slice(0, 6) : [],
      fatos: Array.isArray(a.fatos) ? a.fatos.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= uniao.length) : [],
    }
  }).filter((a) => a.texto)
  const c: Conferencia = { alertas, modelo_ia: r.modelo ?? IA_DO_PAPEL.conferencia.modelo, custo_centavos: ctx.gasto.total - antes, em: new Date().toISOString() }
  await ctx.api.salvarCampo(ctx.relatorioId, campoJson('conferencia_ia', c))
  return c
}

// ------------------------------------------------------------- histórico --
/** Uma rodada de Processar, para comparar os sistemas no mesmo relatório. */
export interface Execucao {
  sistema: string; em: string; segundos: number; custo_centavos: number; chamadas: number
  falhas: number; simulado: boolean; ia_leitura: string; nota?: string
}

export const campoJson = (chave: string, v: unknown) =>
  ({ chave, candidatos: [], escolhido: null, valor_manual: JSON.stringify(v), aprovado: false })
