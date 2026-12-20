// Dicas para melhorar o relatório (painel da Bancada, modelos fixos).
//
// Decisão do Flávio (14/10): a base são as diretrizes de checagem do MP
// (modelo de parecer técnico, imazon-kb/amazoniahack), mas a tela NUNCA fala
// de MP, promotor ou parecer: é uma ajuda opcional, em tom de oferta, que
// começa mostrando o que o relatório já tem. Duas camadas:
//   1. regras fixas sobre o papel resolvido e os dados do app (este arquivo):
//      grátis, instantâneas, e são as ÚNICAS que movem a nota do documento;
//   2. a revisão do texto com IA (ação `revisar` da `relatorio-ia`), só ao
//      clicar; a resposta passa por `sugestoesValidas` antes de aparecer.
// A nota é do DOCUMENTO, nunca da pessoa: faixa e fração, sem 0 a 100, e não
// aparece em lista, painel nem telemetria.
//
// ⚠ Função pura, sem DOM nem banco: tem teste.

import type { DadosDoApp, Modelo, Resolvido } from './modelos/index.ts'
import type { Pacote } from './razao.ts'
import { slotsDeFigura } from './fixo.ts'

export type Peso = 1 | 2 | 3
export interface Ctx { m: Modelo; r: Record<string, Resolvido>; app: DadosDoApp; pacote: Pacote }

export interface Ponto {
  id: string
  /** Curto, para a linha da lista ("Quem responde pela área"). */
  titulo: string
  /** Quando já está no relatório ("Área citada em hectares"). */
  temTexto: string
  /** O que é e o que se ganha, em tom de oferta. */
  ganho: string
  peso: Peso
  /** Onde fica no papel (marcador na margem, "Ver no papel", "Acrescentar"). */
  alvo: string | null
  aplica: boolean
  tem: boolean
}

const RURAL = ['desmatamento', 'queimada', 'exploracao_madeireira', 'mineracao']
const LACUNA_NA_PROSA = /\[[^\]\n]{2,80}\]/

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const datasDoAlerta = (app: DadosDoApp): string[] => {
  const v = app.alerta_data?.valor
  return (Array.isArray(v) ? v : v ? [String(v)] : []).map(String)
}
/** "26/09/2026" vira "26 de setembro de 2026" (o texto corrido escreve assim). */
const porExtenso = (d: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d)
  return m ? `${Number(m[1])} de ${MESES[Number(m[2]) - 1]} de ${m[3]}` : d
}

/** O primeiro slot que satisfaz a condição, na ordem do papel. */
const slotQue = (m: Modelo, f: (id: string, s: Modelo['slots'][string]) => boolean) =>
  Object.entries(m.slots).find(([id, s]) => f(id, s))?.[0] ?? null
const preenchido = (v: Resolvido | undefined) =>
  !!v && !v.vazio && (!!v.texto.trim() || !!v.fotos?.length || !!v.figura) && !v.pedacos?.some((x) => x.lacuna)
const textoDe = (v: Resolvido | undefined) => (v && !v.vazio ? v.texto : '')

/** Os pontos que costumam fortalecer um relatório, avaliados neste caso. */
export function pontos({ m, r, app, pacote }: Ctx): Ponto[] {
  const prosa = (secao: string, chave?: string) => slotQue(m, (_, s) => s.tipo === 'prosa'
    && (!!s.fatos?.secoes.includes(secao as never) || (!!chave && !!s.fatos?.app?.includes(chave as never))))
  const comFonte = (...fontes: string[]) => slotQue(m, (_, s) => !!s.fonte && fontes.includes(s.fonte))
  const prosas = Object.keys(m.slots).filter((id) => m.slots[id].tipo === 'prosa').map((id) => textoDe(r[id])).join('\n')
  const rural = pacote.constatacoes.some((c) => RURAL.includes(c.tipo_dano ?? ''))
  const fotos = pacote.registros.filter((g) => g.tipo === 'foto')
  const docs = pacote.registros.filter((g) => g.tipo === 'documento')
  const figura = [...slotsDeFigura(m)][0] ?? null
  const conclusao = prosa('conclusoes')
  const recurso = slotQue(m, (id) => /recurso_hidrico|recurso/.test(id))
  const aOrigem = prosa('objetivo', 'alerta')
  const aArea = prosa('constatacoes', 'area_ha')
  const aCoord = comFonte('coordenada', 'pontos')
  const aCar = comFonte('car')
  const aResp = comFonte('autuado_nome', 'autuado_pf', 'autuado_pj')
  const aDocs = comFonte('autos_de_infracao', 'termos_de_embargo', 'documentos_lavrados')
  const aFotos = slotQue(m, (_, s) => s.tipo === 'fotos')

  const lista: Ponto[] = [
    { id: 'origem', titulo: 'De onde veio a demanda', temTexto: 'Origem da demanda citada', peso: 3, alvo: aOrigem,
      ganho: 'Dizer de onde veio a demanda (alerta, denúncia ou ordem) ajuda quem lê a entender o começo do caso.',
      aplica: true, tem: !!app.alerta || !!app.ordem_fiscalizacao || /\b(alerta|den[uú]ncia|ordem de fiscaliza)/i.test(prosas) },
    { id: 'periodo', titulo: 'Data do alerta', temTexto: 'Data do alerta citada', peso: 2, alvo: aOrigem ?? aArea,
      ganho: 'A data em que o satélite detectou o alerta situa o desmatamento no tempo.',
      aplica: !!app.alerta_data, tem: datasDoAlerta(app).some((d) => prosas.includes(d) || prosas.includes(porExtenso(d))) },
    { id: 'area', titulo: 'Área em hectares', temTexto: 'Área citada em hectares', peso: 3, alvo: aArea,
      ganho: 'A área em hectares dá a dimensão do que foi visto.',
      aplica: true, tem: !!app.area_ha || /\d\s*(ha\b|hectares?)/i.test(prosas) },
    { id: 'coordenadas', titulo: 'Coordenadas do local', temTexto: 'Coordenadas do local', peso: 2, alvo: aCoord,
      ganho: 'As coordenadas situam o local com precisão, para quem for voltar lá.',
      aplica: !!aCoord, tem: aCoord ? preenchido(r[aCoord]) : !!app.coordenada },
    { id: 'car', titulo: 'Imóvel no CAR', temTexto: 'Imóvel identificado no CAR', peso: 2, alvo: aCar,
      ganho: 'Se estiver à mão, o recibo do CAR deixa a identificação do imóvel mais firme.',
      aplica: rural, tem: aCar ? preenchido(r[aCar]) : !!app.car },
    { id: 'responsavel', titulo: 'Quem responde pela área', temTexto: 'Responsável pela área identificado', peso: 3, alvo: aResp,
      ganho: 'Com o nome de quem responde pela área, o relatório liga a pessoa ao local.',
      aplica: rural, tem: aResp ? preenchido(r[aResp]) : !!app.autuado_nome },
    { id: 'documentos', titulo: 'Número dos documentos lavrados', temTexto: 'Documentos lavrados com número', peso: 2, alvo: aDocs,
      ganho: 'O número do auto ou do termo amarra o relatório aos documentos do caso.',
      aplica: docs.length > 0, tem: !!app.autos_de_infracao || !!app.termos_de_embargo || docs.every((g) => !!g.numero_documento) },
    { id: 'fotos', titulo: 'Posição das fotos', temTexto: 'Fotos com hora e GPS da câmera', peso: 2, alvo: aFotos,
      ganho: 'Foto que veio da galeria ou sem GPS: uma observação na legenda diz de onde veio a posição.',
      aplica: fotos.length > 0, tem: fotos.every((g) => g.origem_coordenada === 'camera' && !!g.lonlat) },
    { id: 'figura', titulo: 'Imagem do local', temTexto: 'Imagem do local no relatório', peso: 2, alvo: figura,
      ganho: 'Um mapa ou a imagem de satélite de antes e depois mostra o tamanho e a época da mudança.',
      aplica: !!figura, tem: !!figura && !!r[figura]?.figura },
    { id: 'relato', titulo: 'Relato de campo', temTexto: 'Nota ou áudio de campo', peso: 1, alvo: null,
      ganho: 'Uma nota ou um áudio gravado em campo registra o que a equipe viu e ouviu.',
      aplica: true, tem: pacote.registros.some((g) => g.tipo === 'nota' || g.tipo === 'audio') },
    { id: 'encaminhamento', titulo: 'Encaminhamento', temTexto: 'Encaminhamento escrito', peso: 2, alvo: conclusao,
      ganho: 'Uma linha sobre o que vem depois fecha o caso para quem lê.',
      aplica: !!conclusao, tem: !!conclusao && preenchido(r[conclusao]) && !LACUNA_NA_PROSA.test(textoDe(r[conclusao])) },
    { id: 'recurso', titulo: "Curso d'água e áreas protegidas", temTexto: "Curso d'água informado", peso: 1, alvo: recurso,
      ganho: "Dizer se há curso d'água por perto, ou se a área toca reserva legal ou unidade de conservação, completa o quadro.",
      aplica: !!recurso, tem: !!recurso && preenchido(r[recurso]) },
  ]
  return lista
}

export type Faixa = 'reforcar' | 'caminho' | 'solido'
export const ROTULO_FAIXA: Record<Faixa, string> = { reforcar: 'Dá para reforçar', caminho: 'Bom caminho', solido: 'Sólido' }

/** A nota do documento: só regras, e o que não se aplica sai da conta. */
export function nota(ps: Ponto[]) {
  const ap = ps.filter((p) => p.aplica)
  const ok = ap.filter((p) => p.tem)
  const fr = ap.length ? ok.length / ap.length : 1
  const faixa: Faixa = fr >= 0.8 ? 'solido' : fr >= 0.5 ? 'caminho' : 'reforcar'
  return { aplicaveis: ap.length, cobertos: ok.length, fr, faixa, faltam: ap.filter((p) => !p.tem).sort((a, b) => b.peso - a.peso) }
}

// --------------------------------------------------- camada 2: a revisão --
export interface SugestaoIA {
  id: string
  secao: string
  titulo: string
  texto: string
  trecho: string
  novo: string
  fatos: number[]
  peso: Peso
}

const espacos = (s: string) => s.replace(/\s+/g, ' ').trim()
const corte = (s: unknown, n: number) => (typeof s === 'string' ? espacos(s).slice(0, n) : '')
/** Identificador estável da sugestão (seção + trecho), para o "agora não". */
const idDe = (secao: string, trecho: string) => {
  let h = 0
  for (const c of `${secao}|${trecho}`) h = (h * 31 + c.charCodeAt(0)) | 0
  return `ia:${(h >>> 0).toString(36)}`
}

/** O filtro da resposta da IA: só passa sugestão com seção conhecida, trecho
 *  que existe de verdade no texto dela e ao menos um fato que existe. O resto
 *  é descartado antes de aparecer (a IA inventa trecho às vezes). */
export function sugestoesValidas(resposta: unknown, textos: Record<string, string>, nFatos: number): SugestaoIA[] {
  const lista = (resposta as { sugestoes?: unknown })?.sugestoes
  if (!Array.isArray(lista)) return []
  const saida: SugestaoIA[] = []
  for (const x of lista.slice(0, 10)) {
    const secao = corte(x?.secao, 80)
    const trecho = corte(x?.trecho, 400)
    const texto = textos[secao]
    if (!texto || trecho.length < 8 || !espacos(texto).includes(trecho)) continue
    const fatos = (Array.isArray(x?.fatos) ? x.fatos : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= nFatos)
    if (!fatos.length) continue
    const titulo = corte(x?.titulo, 60), explicacao = corte(x?.texto, 240)
    if (!titulo || !explicacao) continue
    const p = Number(x?.peso)
    const id = idDe(secao, trecho)
    if (saida.some((s) => s.id === id)) continue
    saida.push({ id, secao, titulo, texto: explicacao, trecho, novo: corte(x?.novo, 1200), fatos, peso: (p === 3 || p === 1 ? p : 2) as Peso })
  }
  return saida.slice(0, 6)
}

/** O texto da seção com o trecho trocado pelo novo (aceitar uma sugestão). */
export function aplicarSugestao(texto: string, s: Pick<SugestaoIA, 'trecho' | 'novo'>): string | null {
  if (!s.novo.trim()) return null
  // O trecho foi conferido com espaços normalizados: procura igual aqui.
  const partes = s.trecho.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(partes.join('\\s+'))
  return re.test(texto) ? texto.replace(re, s.novo) : null
}
