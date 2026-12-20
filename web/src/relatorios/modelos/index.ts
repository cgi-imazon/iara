// O registro dos modelos fixos. Quais municípios existem nesta instalação
// está em `municipios/index.ts` (ver LEIA-ME.md); aqui entra também o modelo
// de exemplo, que não é de secretaria nenhuma. O teste gera o .docx de todo
// modelo registrado.

import type { Modelo } from './tipos.ts'
import { exemplo } from './exemplo.ts'
import { MODELOS_DOS_MUNICIPIOS, MODELO_DO_MUNICIPIO } from './municipios/index.ts'

export const MODELOS: Record<string, Modelo> = {
  exemplo,
  ...MODELOS_DOS_MUNICIPIOS,
}

export { MODELO_DO_MUNICIPIO }

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** O modelo da secretaria, ou nulo se ela não tem um recriado. O nome do
 *  órgão ("SEMMA Paragominas") é a segunda tentativa, para base sem o código. */
export function modeloFixoDe(t: { cod_municipio_ibge?: string | null; nome?: string | null } | null): Modelo | null {
  if (!t) return null
  const id = (t.cod_municipio_ibge && MODELO_DO_MUNICIPIO[t.cod_municipio_ibge])
    ?? Object.keys(MODELOS_DOS_MUNICIPIOS).find((k) => semAcento(t.nome ?? '').includes(k))
  return id ? MODELOS[id] ?? null : null
}

export type { Modelo } from './tipos.ts'
export { resolver, resolverSlot, condicaoVale, lacunas, type Entrada, type Resolvido, type FotoEntrada } from './resolver.ts'
export { dadosDoApp, type Contexto, type DadosDoApp } from './dados.ts'
export { gerarDocx } from './gerar-docx.ts'
export { pedidoDeRedacao, textoDoGuia, fatosDoSlot } from './prompt.ts'
