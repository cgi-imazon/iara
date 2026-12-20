// O vocabulário do relatório, num lugar só.

/** A procedência reduzida às três ideias que fazem sentido para o fiscal.
 *  "base de dados" e "proposta de IA" são a nossa engenharia, não a cabeça
 *  dele: o que ele precisa saber é se a máquina MEDIU, se alguém LEU de um
 *  papel (e portanto pode estar errado) ou se o texto foi REDIGIDO. */
export type Procedencia = 'mediu' | 'leu' | 'redigiu'

export interface Candidato {
  valor: string
  procedencia: Procedencia
  de: string
  confianca?: number | null
  fonte_tipo?: string | null
  fonte_id?: string | null
  /** Só na prosa redigida: o texto com as marcas de fonte por frase
   *  ("[[1,4]]") e os fatos numerados que a redação recebeu (ver fontes.ts). */
  marcado?: string | null
  fatos?: import('./fontes.ts').FatoCitado[]
}

export interface Campo {
  chave: string
  candidatos: Candidato[]
  escolhido: number | null
  valor_manual: string | null
  aprovado: boolean
}

export interface ModeloRelatorio {
  id: string
  nome: string
  formato: 'docx' | 'pdf' | 'imagem'
  caminho_arquivo: string | null
  estrutura: { secoes: unknown[]; lacunas: unknown[] }
  versao: number
}

export interface Relatorio {
  id: string
  nome: string
  modelo_id: string | null
  modelo_versao: number | null
  estado: 'rascunho' | 'exportado'
  criado_em: string
  atualizado_em: string
  processado_em: string | null
}

/** Os rótulos que o fiscal vê. A chave é o contrato; isto é a tradução. */
export const ROTULO: Record<string, string> = {
  data: 'Data da autuação',
  motivacao: 'Motivação',
  equipe: 'Equipe de fiscalização',
  local: 'Local',
  coordenadas: 'Coordenadas',
  area_ha: 'Área (ha)',
  autuado_nome: 'Autuado',
  autuado_cpf_cnpj: 'CPF ou CNPJ do autuado',
  numero: 'Número do auto',
  serie: 'Série',
  valor_multa: 'Valor da multa',
  embargo_numero: 'Número do embargo',
  artigo: 'Enquadramento',
  transcricao: 'Transcrição dos áudios',
  objetivo: 'Do objetivo',
  localizacao: 'Da localização',
  constatacoes: 'Constatações',
  conclusoes: 'Conclusões e procedimentos',
}

/** As seções de prosa: não se escolhem, leem-se e aprovam-se. */
export const SECOES_DE_PROSA = ['objetivo', 'localizacao', 'constatacoes', 'conclusoes'] as const

export const ehProsa = (chave: string): boolean =>
  (SECOES_DE_PROSA as readonly string[]).includes(chave)

export const valorDe = (c: Campo): string | null => {
  if (c.valor_manual) return c.valor_manual
  // ⚠ Prosa gerada chega SEM `escolhido`: a `registrar_leitura_ia` não escolhe
  // por ninguém. Sem esta linha o texto pago ficava invisível ("não gerado") e
  // fora da contagem de pendências. Ele aparece como proposta, a mais recente,
  // e só vale depois que a pessoa aprova.
  if (c.escolhido == null && ehProsa(c.chave)) return c.candidatos.at(-1)?.valor ?? null
  if (c.escolhido == null) return null
  return c.candidatos[c.escolhido]?.valor ?? null
}

/** O que ainda falta: escolhas sem resposta e textos não lidos. Esta contagem
 *  é o número que a barra mostra, e ela precisa ser pequena para ser honesta. */
export function pendencias(campos: Campo[]) {
  const escolhas = campos.filter((c) => !ehProsa(c.chave) && valorDe(c) == null && c.candidatos.length > 0)
  const textos = campos.filter((c) => ehProsa(c.chave) && !c.aprovado && valorDe(c) != null)
  return { escolhas, textos, total: escolhas.length + textos.length }
}
