import type { Prioritario } from '../dados'

// Cor do alerta por situação (redesenho B, 08/10/2026). Em 15/08 a cor por
// `qtd_cruzamentos` saiu do mapa porque "a legenda confundia mais do que
// ajudava, e cor sem legenda é enfeite". Volta aqui com três estados só, cada
// um com a frase que o explica, e a legenda fica sempre à vista no canto do
// mapa enquanto a camada estiver ligada.
//
// ⚠ FONTE ÚNICA: o mapa pinta e a legenda escreve lendo esta lista.
export type EstadoAlerta = 'achado' | 'campo' | 'sem'

export const CORES_DO_ALERTA: { estado: EstadoAlerta; rotulo: string; explica: string; cor: string }[] = [
  {
    estado: 'achado',
    rotulo: 'com achado',
    explica: 'cai em área embargada ou em imóvel autuado antes do alerta',
    cor: '#F26A3D',
  },
  {
    estado: 'campo',
    rotulo: 'com ida a campo',
    explica: 'tem ocorrência do aplicativo ligada a ele',
    cor: '#7ED3A6',
  },
  {
    estado: 'sem',
    rotulo: 'sem achado nem registro',
    explica: 'sem cruzamento oficial e sem ocorrência ligada',
    cor: '#FFFFFF',
  },
]

// Alerta com achado: cai em área embargada ativa ou em imóvel autuado antes
// dele (qtd_cruzamentos, 0040/0042). É a régua da cor "com achado", do chip
// "Com achado" da lista do Mapa e do "prioritário" do Início: uma só.
export function temAchado(a: Pick<Prioritario, 'embargo_no_alerta' | 'qtd_cruzamentos'>): boolean {
  return a.embargo_no_alerta || a.qtd_cruzamentos > 0
}

// Ida a campo vence achado: o achado continua escrito na ficha, mas o que a
// cor responde no mapa é "ainda falta alguém olhar?".
export function estadoDoAlerta(a: Prioritario, visitados: Set<number>): EstadoAlerta {
  if (visitados.has(a.alerta_id)) return 'campo'
  if (temAchado(a)) return 'achado'
  return 'sem'
}

// Os motivos que dizem alguma coisa do lugar, na ordem do banco. Os de idade
// ("alerta recente: 3 dias") e de tamanho ("área de 12 ha") saem: a data e a
// área já estão escritas ao lado. A lista do Mapa mostra o primeiro; o "Para
// onde ir" do Início mostra todos, como etiqueta.
export function motivosDoLugar(motivos: readonly string[]): string[] {
  return motivos.filter((x) => !/^(alerta (recente|antigo|de \d)|área (grande|de)|cruza )/i.test(x))
}

export const COR_EMBARGO = '#C026D3'

// Nome legível da classe do DETER. Os mesmos textos de classe_legivel()
// (migração 0012), com maiúscula inicial porque aqui são título de linha.
const CLASSE: Record<string, string> = {
  DESMATAMENTO_CR: 'Desmatamento com corte raso',
  DESMATAMENTO_VEG: 'Desmatamento com vegetação remanescente',
  CICATRIZ_DE_QUEIMADA: 'Cicatriz de queimada',
  DEGRADACAO: 'Degradação florestal',
  CS_DESORDENADO: 'Corte seletivo desordenado',
  CS_GEOMETRICO: 'Corte seletivo geométrico',
  MINERACAO: 'Mineração',
}

// As frases dos motivos vêm do banco com plural de formulário ("2 vez(es)").
// Só o texto mostrado muda; quem cruza a frase com os registros recebe a
// original.
export function frase(m: string): string {
  return m.replace(/(\d+) vez\(es\)/g, (_, n) => `${n} ${n === '1' ? 'vez' : 'vezes'}`).replace(/(\d+) autuação\(ões\)/g, (_, n) => `${n} ${n === '1' ? 'autuação' : 'autuações'}`)
}

export function nomeDaClasse(classe: string | null): string {
  if (!classe) return 'Alerta'
  const t = CLASSE[classe] ?? classe.replace(/_/g, ' ').toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}
