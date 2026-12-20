import type { FeatureCollection } from 'geojson'

// Situação do imóvel no CAR (SEMMA de Tailândia, 16/09: "ativo, pendente,
// validado"). Mesma régua do app (mapa/recorte.ts). CAR é autodeclarado: a
// situação diz o que o órgão já olhou, não o que há no chão.
export type SituacaoCar = 'validado' | 'ativo' | 'pendente' | 'suspenso' | 'cancelado' | 'desconhecido'

export const SITUACAO_CAR: { chave: SituacaoCar; rotulo: string; cor: string }[] = [
  { chave: 'validado', rotulo: 'CAR validado', cor: '#3E6659' },
  { chave: 'ativo', rotulo: 'CAR ativo, não analisado', cor: '#F2C744' },
  { chave: 'pendente', rotulo: 'CAR pendente', cor: '#7FB3E0' },
  { chave: 'suspenso', rotulo: 'CAR suspenso', cor: '#A03B28' },
  { chave: 'cancelado', rotulo: 'CAR cancelado', cor: '#8C8C8C' },
]

export function situacaoDoImovel(status: unknown, condicao: unknown): SituacaoCar {
  const st = typeof status === 'string' ? status.toUpperCase() : ''
  const cd = typeof condicao === 'string' ? condicao.toLowerCase() : ''
  if (st === 'CA') return 'cancelado'
  if (st === 'SU') return 'suspenso'
  if (st === 'PE') return 'pendente'
  if (st === 'AT') {
    return cd.startsWith('analisado sem pend') || cd.includes('em conformidade') ? 'validado' : 'ativo'
  }
  return 'desconhecido'
}

export function anotarSituacao(fc: FeatureCollection): FeatureCollection {
  return {
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: { ...f.properties, situacao: situacaoDoImovel(f.properties?.status, f.properties?.condicao) },
    })),
  }
}
