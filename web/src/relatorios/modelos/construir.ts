// Atalhos para escrever um modelo sem ruído. Só açúcar sobre `tipos.ts`:
// o que sai daqui é o mesmo objeto que se escreveria à mão.

import type {
  BlocoDeCelula, Bordas, Celula, FormatoTexto, LinhaTabela, Paragrafo, Secao, Traco, Trecho, TrechoSlot,
  TrechoTexto, Vazio,
} from './tipos.ts'

/** Twips (vigésimos de ponto, a unidade do XML do Word) para pt. */
export const twips = (v: number) => Math.round((v / 20) * 100) / 100
/** EMU (a unidade das imagens no XML do Word) para pt. */
export const emu = (v: number) => Math.round((v / 12700) * 100) / 100

export const t = (texto: string, f: Omit<TrechoTexto, 't'> = {}): TrechoTexto => ({ t: texto, ...f })
/** Texto fixo em negrito. */
export const n = (texto: string, f: FormatoTexto = {}): TrechoTexto => ({ t: texto, b: true, ...f })
export const slot = (id: string, f: FormatoTexto = {}): TrechoSlot => ({ slot: id, ...f })
export const tab = { tab: true } as const

type SemTipo<T> = Omit<T, 'tipo'>
export const p = (trechos: Trecho[], f: Omit<SemTipo<Paragrafo>, 'trechos'> = {}): Paragrafo => ({ tipo: 'paragrafo', trechos, ...f })
export const titulo = (trechos: Trecho[], f: Omit<SemTipo<Paragrafo>, 'trechos'> = {}): Paragrafo => ({ tipo: 'titulo', trechos, ...f })
export const vazio = (f: SemTipo<Vazio> = {}): Vazio => ({ tipo: 'vazio', ...f })
export const secao = (s: SemTipo<Secao>): Secao => ({ tipo: 'secao', ...s })

export const celula = (span: number, blocos: BlocoDeCelula[], f: Omit<Celula, 'span' | 'blocos'> = {}): Celula => ({ span, blocos, ...f })
export const linha = (celulas: Celula[], f: Omit<LinhaTabela, 'celulas'> = {}): LinhaTabela => ({ celulas, ...f })

export const fio = (espessura = 0.5, cor?: string): Traco => ({ estilo: 'simples', espessura, cor })
export const grade = (espessura = 0.5, cor?: string): Bordas => {
  const f = fio(espessura, cor)
  return { topo: f, base: f, esquerda: f, direita: f, dentroH: f, dentroV: f }
}
