// Contas do Início "painel enxuto" (Versão 2 do entregas-sumauma/1-site/simulador-inicio-repensado.html,
// escolhida pelo Flávio em 12/10/2026). Mora fora do .tsx pelo mesmo motivo de
// linhaDoTempo.ts: o componente puxa Supabase e MapLibre, e o teste em node
// não consegue importar nenhum dos dois. Aqui é só função pura.
//
// Duas réguas de tempo, de propósito. Alerta conta pela ÚLTIMA DETECÇÃO
// DISPONÍVEL (âncora), porque o DETER chega com 14 a 26 dias de atraso e
// "últimos 7 dias de hoje" mostraria zero e seria lido como "nada aconteceu".
// Papel e ocorrência contam pelo relógio, porque o aplicativo envia no dia.
//
// Nada aqui conta por pessoa: nem nome, nem ranking, nem quantidade por
// fiscal. O Início fala do território e da secretaria como um todo.

import type { Prioritario } from '../dados'
import { pontoDe } from '../ponto.ts'
import { frase, motivosDoLugar, temAchado } from './camadas.ts'
import { categoriaLegivel, chaveDoDocumento, grausMinutosSegundos } from './linhaDoTempo.ts'

// ------------------------------------------------------------------- réguas

// ⚠ A RÉGUA DE "PRIORITÁRIO", NUM LUGAR SÓ. Proposta no simulador do Início
// repensado (Versão 2, nota do "i" de "Prioritários com visita") e aceita pelo
// Flávio em 12/10/2026: alerta de 5 ha ou mais COM ACHADO (o mesmo `temAchado`
// da cor do mapa e do chip "Com achado") OU de 25 ha ou mais, detectado nos
// últimos 60 dias de dado. Regra fixa, sem pontuação: o score foi cortado da
// V1 (CLAUDE.md, "Escopo da V1"). A lista "Para onde ir" do Mapa
// (`?lista=prioritarios`) usa esta mesma função.
export const AREA_MINIMA_HA = 5
export const AREA_GRANDE_HA = 25
export const JANELA_PRIORITARIO_DIAS = 60

/** Semanas das barras de "Alertas novos": a da manchete mais sete de contexto. */
export const SEMANAS_NAS_BARRAS = 8
/** Janela de "Papéis lavrados", em dias de relógio. */
export const JANELA_PAPEIS_DIAS = 30
/** Quantas ocorrências aparecem em "Do campo". */
export const QUANTOS_DO_CAMPO = 6
/** Quantos de "Para onde ir" aparecem no Início (e levam número no mapa). */
export const QUANTOS_PARA_ONDE_IR = 5
/** Sem leitura nova do DETER há este tanto de dias, o aviso âmbar aparece. */
export const DIAS_DETER_ATRASADO = 2

export const DIA = 24 * 3600 * 1000

// ---------------------------------------------------------------- formatação

// Data pura (AAAA-MM-DD) ancorada ao meio-dia UTC: não volta um dia no fuso.
export function diaUTC(iso: string) {
  return Date.parse(`${iso.slice(0, 10)}T12:00:00Z`)
}

export function ddmm(t: number) {
  const d = new Date(t)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function num(n: number) {
  return Math.round(n).toLocaleString('pt-BR')
}

/** Hectares como o simulador escreve: uma casa abaixo de 10 ha, nenhuma acima. */
export function hectares(n: number) {
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: n < 10 ? 1 : 0 })} ha`
}

/** "18 a 24/09" na mesma semana do mês; "28/08 a 03/09" quando vira o mês. */
export function rotuloSemana(fim: number) {
  const ini = fim - 6 * DIA
  const a = new Date(ini)
  const b = new Date(fim)
  if (a.getUTCMonth() === b.getUTCMonth()) return `${String(a.getUTCDate()).padStart(2, '0')} a ${ddmm(fim)}`
  return `${ddmm(ini)} a ${ddmm(fim)}`
}

const FUSO = 'America/Belem'
const diaBelem = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: FUSO })

/** Dia e mês no fuso de Belém, para datas de relógio (não de dado). */
export function ddmmBelem(t: number) {
  const [, m, d] = diaBelem(t).split('-')
  return `${d}/${m}`
}

/** "hoje, 09:12", "ontem, 16:40", "06/10" (ou "06/10/2025" em outro ano). Dia de Belém. */
export function quandoCurto(iso: string, agora: number = Date.now()) {
  const t = Date.parse(iso)
  const dia = diaBelem(t)
  const hoje = diaBelem(agora)
  const hora = new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO })
  if (dia === hoje) return `hoje, ${hora}`
  if (dia === diaBelem(Date.parse(`${hoje}T12:00:00Z`) - DIA)) return `ontem, ${hora}`
  const [a, m, d] = dia.split('-')
  return a === hoje.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a}`
}

/** Como quandoCurto, mas com a hora também nos dias antigos: "04/10, 06:30". */
export function quandoComHora(iso: string, agora: number = Date.now()) {
  const curto = quandoCurto(iso, agora)
  if (curto.includes(':')) return curto
  return `${curto}, ${new Date(Date.parse(iso)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO })}`
}

// --------------------------------------------------------------- alertas

type ComData = Pick<Prioritario, 'data_alerta'>

/** Fim da semana de dado: a âncora do recorte; sem ela, o alerta mais novo. */
export function fimDoDado(alertas: readonly ComData[], ancora: string | null): number | null {
  if (ancora) return diaUTC(ancora)
  const datas = alertas.map((a) => (a.data_alerta ? diaUTC(a.data_alerta) : 0)).filter((t) => t > 0)
  return datas.length ? Math.max(...datas) : null
}

/** Dias entre a detecção e a âncora (0 = detectado no último dia de dado). */
export function idadeDoAlerta(a: ComData, fim: number | null) {
  return a.data_alerta && fim != null ? Math.round((fim - diaUTC(a.data_alerta)) / DIA) : Infinity
}

type Regua = Pick<Prioritario, 'data_alerta' | 'area_ha' | 'embargo_no_alerta' | 'qtd_cruzamentos'>

export function ehPrioritario(a: Regua, fim: number | null) {
  const area = a.area_ha ?? 0
  return (
    idadeDoAlerta(a, fim) < JANELA_PRIORITARIO_DIAS &&
    area >= AREA_MINIMA_HA &&
    (temAchado(a) || area >= AREA_GRANDE_HA)
  )
}

/** Mais recentes primeiro; no mesmo dia, o maior primeiro. */
export function maisRecentesPrimeiro<T extends Pick<Prioritario, 'data_alerta' | 'area_ha'>>(a: T, b: T) {
  return (b.data_alerta ?? '').localeCompare(a.data_alerta ?? '') || (b.area_ha ?? 0) - (a.area_ha ?? 0)
}

export type Cobertura<T> = {
  /** Prioritários da janela, com ou sem visita. */
  total: number
  comVisita: number
  /** null quando não há prioritário: 0% seria lido como "ninguém foi". */
  pct: number | null
  /** Os sem visita, mais recentes primeiro: é a lista "Para onde ir". */
  pendentes: T[]
}

// Visitado = pelo menos uma ocorrência do aplicativo ligada ao alerta
// (ocorrencia.alerta_id), o mesmo `visitados` da cor "com ida a campo".
export function coberturaDosPrioritarios<T extends Regua & Pick<Prioritario, 'alerta_id'>>(
  alertas: readonly T[],
  fim: number | null,
  visitados: ReadonlySet<number>,
): Cobertura<T> {
  const pri = alertas.filter((a) => ehPrioritario(a, fim))
  const pendentes = pri.filter((a) => !visitados.has(a.alerta_id)).sort(maisRecentesPrimeiro)
  const comVisita = pri.length - pendentes.length
  return {
    total: pri.length,
    comVisita,
    pct: pri.length ? Math.round((100 * comVisita) / pri.length) : null,
    pendentes,
  }
}

export type Semana = {
  /** Alertas da última semana de dado. */
  novos: number
  area: number
  /** Contagem por semana, da mais antiga para a da manchete (a última). */
  semanas: number[]
  /** Média semanal das sete anteriores; null sem dado nenhum nelas. */
  media: number | null
}

export function semanaDeDado(alertas: readonly Pick<Prioritario, 'data_alerta' | 'area_ha'>[], fim: number | null): Semana {
  const porSemana = Array.from({ length: SEMANAS_NAS_BARRAS }, (_, i) => SEMANAS_NAS_BARRAS - 1 - i).map((w) =>
    alertas.filter((a) => {
      const d = idadeDoAlerta(a, fim)
      return d >= w * 7 && d < w * 7 + 7
    }),
  )
  const ultima = porSemana[porSemana.length - 1]
  const anteriores = porSemana.slice(0, -1).map((s) => s.length)
  const somaAnt = anteriores.reduce((s, n) => s + n, 0)
  return {
    novos: ultima.length,
    area: ultima.reduce((s, a) => s + (a.area_ha ?? 0), 0),
    semanas: porSemana.map((s) => s.length),
    media: somaAnt > 0 ? somaAnt / anteriores.length : null,
  }
}

// ------------------------------------------------------------- etiquetas

export type Etiqueta = { texto: string; tom: 'achado' | 'embargo' | 'info' }

// O motivo do banco (montar_resumo) em etiqueta curta. A frase longa continua
// inteira na ficha do alerta; aqui só cabe o assunto. Tom com significado:
// magenta é embargo (a cor do embargo no mapa), laranja é autuação anterior
// (a cor "com achado"), cinza é informação que não pesa no achado.
export function etiquetaDoMotivo(m: string): Etiqueta {
  const t = m.toLowerCase()
  if (t.includes('desembarg')) return { texto: frase(m), tom: 'info' }
  if (/embargada pelo ibama/.test(t)) return { texto: 'embargo IBAMA no alerta', tom: 'embargo' }
  if (/embargada pela secretaria/.test(t)) return { texto: 'embargo municipal no alerta', tom: 'embargo' }
  if (/embargad/.test(t)) return { texto: 'embargo no alerta', tom: 'embargo' }
  if (/tem embargo/.test(t)) return { texto: 'imóvel com embargo', tom: 'embargo' }
  const autuado = /autuado (\d+) vez/.exec(t)
  if (autuado) return { texto: `imóvel autuado ${autuado[1]} ${autuado[1] === '1' ? 'vez' : 'vezes'} antes`, tom: 'achado' }
  if (/autoriza/.test(t)) return { texto: 'autorização de supressão vigente', tom: 'info' }
  if (/fora de imóvel/.test(t)) return { texto: 'fora de imóvel com CAR', tom: 'info' }
  return { texto: frase(m), tom: 'info' }
}

export function etiquetasDoAlerta(a: Pick<Prioritario, 'motivos' | 'embargo_no_alerta' | 'qtd_cruzamentos'>): Etiqueta[] {
  const lista = motivosDoLugar(a.motivos ?? []).map(etiquetaDoMotivo)
  // Entrou pela área: sem achado, o motivo é ser grande, e a etiqueta diz isso.
  if (!temAchado(a)) lista.unshift({ texto: 'grande, sem achado', tom: 'info' })
  return lista
}

// ---------------------------------------------------------------- manchete

export type Parte = { texto: string; destaque?: boolean }

export function manchete(p: {
  municipio: string
  fim: number | null
  semana: Semana
  cobertura: Pick<Cobertura<unknown>, 'total' | 'pendentes'>
}): Parte[] {
  const { municipio, fim, semana, cobertura } = p
  // Sem âncora e sem alerta não há semana de dado: a frase diz que é falta
  // de carga, para ninguém ler a tela vazia como "não houve desmatamento".
  if (fim == null)
    return [{ texto: `Ainda não há alerta do DETER carregado para ${municipio}. Isso é falta de carga, não ausência de desmatamento.` }]
  const partes: Parte[] = [{ texto: `Na semana de ${rotuloSemana(fim)} o DETER ` }]
  if (semana.novos === 0) partes.push({ texto: 'não marcou ' }, { texto: 'nenhum alerta novo', destaque: true }, { texto: ` em ${municipio}. ` })
  else
    partes.push(
      { texto: 'marcou ' },
      { texto: `${semana.novos} ${semana.novos === 1 ? 'alerta novo' : 'alertas novos'}`, destaque: true },
      { texto: ` em ${municipio}, somando ${hectares(semana.area)}. ` },
    )
  const k = cobertura.pendentes.length
  if (cobertura.total === 0) partes.push({ texto: `Nenhum alerta prioritário nos últimos ${JANELA_PRIORITARIO_DIAS} dias de dado.` })
  else if (k === 0)
    partes.push(
      { texto: 'Todos os ' },
      { texto: `${cobertura.total} ${cobertura.total === 1 ? 'alerta prioritário' : 'alertas prioritários'}`, destaque: true },
      { texto: ` já ${cobertura.total === 1 ? 'tem' : 'têm'} registro de campo.` },
    )
  else
    partes.push(
      // O sujeito é o alerta, não a equipe: "seguem sem ninguém em campo" era
      // lido pelo fiscal como cobrança, e o dado nem sustenta a frase (ida a
      // campo sem o alerta ligado no aplicativo não entra na conta).
      { texto: `${k} ${k === 1 ? 'alerta prioritário' : 'alertas prioritários'} ainda sem registro de campo`, destaque: true },
      { texto: '.' },
    )
  return partes
}

// ------------------------------------------------------------------- papéis

export type PaginaDeDocumento = {
  ocorrencia_id: string
  documento_id?: string | null
  tipo_documento?: string | null
  numero_documento?: string | null
  serie?: string | null
}

export type Papeis = { total: number; autos: number; embargos: number; notificacoes: number; outros: number }

// Documentos, não páginas: um auto de três páginas é um papel. A chave é a do
// cartão do aplicativo (documento_id, ou o par tipo + número para página
// anterior à 0085), sempre dentro da mesma ocorrência: dois "Termo de
// embargo" sem número em ocorrências diferentes são dois papéis.
// "Outros" junta termo de apreensão, nome livre ("Outro") e página sem tipo.
export function contarPapeis(paginas: readonly PaginaDeDocumento[]): Papeis {
  const tipos = new Map<string, string | null>()
  for (const p of paginas) {
    const chave = `${p.ocorrencia_id}|${chaveDoDocumento(p)}`
    if (!tipos.has(chave)) tipos.set(chave, p.tipo_documento ?? null)
  }
  const r: Papeis = { total: tipos.size, autos: 0, embargos: 0, notificacoes: 0, outros: 0 }
  for (const t of tipos.values()) {
    if (t === 'auto_infracao') r.autos++
    else if (t === 'termo_embargo') r.embargos++
    else if (t === 'notificacao') r.notificacoes++
    else r.outros++
  }
  return r
}

// ------------------------------------------------------------------ do campo

const DOCUMENTO_MINUSCULO: Record<string, string> = {
  auto_infracao: 'auto de infração',
  termo_embargo: 'termo de embargo',
  notificacao: 'notificação',
  termo_apreensao: 'termo de apreensão',
}

export type OcorrenciaResumo = {
  ocorrencia_id: string
  categoria: string | null
  criado_em: string
  arquivada_em: string | null
}

export type RegistroDoCampo = PaginaDeDocumento & {
  tipo: string
  caminho_armazenamento: string | null
  capturado_em: string
  geom?: { type?: string; coordinates?: [number, number] } | null
}

export type ItemDoCampo = {
  ocorrencia_id: string
  categoria: string
  /** Coordenada em graus, minutos e segundos (a forma do auto de infração). */
  lugar: string | null
  quando: string
  fotos: number
  capa: string
  /** "auto de infração e notificação", ou null sem papel. */
  documentos: string | null
}

// As últimas ocorrências COM FOTO, só com categoria, lugar e data. Quem fez
// não entra, nem aqui nem no tipo: o Início não fala de pessoa.
// Arquivada fica de fora: arquivar é tirar da frente.
export function ultimasDoCampo(
  ocs: readonly OcorrenciaResumo[],
  registros: readonly RegistroDoCampo[],
  agora: number = Date.now(),
  quantos = QUANTOS_DO_CAMPO,
): ItemDoCampo[] {
  const porOc = new Map<string, RegistroDoCampo[]>()
  for (const r of registros) {
    const l = porOc.get(r.ocorrencia_id)
    if (l) l.push(r)
    else porOc.set(r.ocorrencia_id, [r])
  }
  const saida: ItemDoCampo[] = []
  for (const o of [...ocs].filter((x) => !x.arquivada_em).sort((a, b) => b.criado_em.localeCompare(a.criado_em))) {
    if (saida.length >= quantos) break
    const regs = [...(porOc.get(o.ocorrencia_id) ?? [])].sort((a, b) => a.capturado_em.localeCompare(b.capturado_em))
    const fotos = regs.filter((r) => r.tipo === 'foto')
    const capa = fotos.find((r) => r.caminho_armazenamento)
    if (!capa?.caminho_armazenamento) continue
    const comPonto = fotos.find((r) => pontoDe(r.geom))
    const docs = new Map<string, string>()
    for (const r of regs.filter((x) => x.tipo === 'documento')) {
      const chave = chaveDoDocumento(r)
      if (!docs.has(chave))
        docs.set(chave, (r.tipo_documento && DOCUMENTO_MINUSCULO[r.tipo_documento]) || r.serie?.trim().toLowerCase() || 'documento')
    }
    const nomes = [...new Set(docs.values())]
    saida.push({
      ocorrencia_id: o.ocorrencia_id,
      categoria: o.categoria ? categoriaLegivel(o.categoria) : 'Sem categoria',
      lugar: comPonto?.geom?.coordinates
        ? grausMinutosSegundos(comPonto.geom.coordinates[1], comPonto.geom.coordinates[0])
        : null,
      quando: quandoCurto(o.criado_em, agora),
      fotos: fotos.length,
      capa: capa.caminho_armazenamento,
      documentos: nomes.length ? nomes.join(' e ') : null,
    })
  }
  return saida
}

// ------------------------------------------------------------------- bases

/** Dias sem leitura nova do DETER, quando passa do limite; senão null. */
export function deterAtrasado(executadoEm: string | null | undefined, agora: number = Date.now()): number | null {
  if (!executadoEm) return null
  const dias = Math.floor((agora - Date.parse(executadoEm)) / DIA)
  return dias >= DIAS_DETER_ATRASADO ? dias : null
}
