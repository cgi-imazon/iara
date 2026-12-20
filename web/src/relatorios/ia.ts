// Qual IA lê o papel e redige, escolhida na tela: PROVISÓRIO, para testes
// (Flávio, 07/10: comparar a leitura de letra de mão entre modelos).
//
// Só a Moiru escolhe (`liberarEscolha`, chamado pela Bancada para quem vê mais
// de um município); a escolha mora no navegador dela. Todas as outras contas
// usam IA_PADRAO e INTEGRACAO_PADRAO, abaixo: é aqui que se define o que as
// secretarias e o Imazon usam. Vai em cada chamada à `relatorio-ia`, que só
// aceita os modelos da lista dela. Preço em dólar por milhão de tokens
// (entrada/saída), da tabela da API de 2026-10-06.

export interface ModeloIA { id: string; rotulo: string; entrada: number; saida: number; esforco: boolean }

export const MODELOS_IA: ModeloIA[] = [
  { id: 'claude-opus-5-5', rotulo: 'Opus 5.5', entrada: 4, saida: 20, esforco: true },
  { id: 'claude-fable-5-1', rotulo: 'Fable 5.1', entrada: 10, saida: 50, esforco: true },
  { id: 'claude-sonnet-5-5', rotulo: 'Sonnet 5.5', entrada: 2, saida: 10, esforco: true },
  // O Haiku 5.5 aceita esforço; o 4.5 não, e a função tira o parâmetro dele.
  { id: 'claude-haiku-5-5', rotulo: 'Haiku 5.5', entrada: 0.1, saida: 0.5, esforco: true },
  { id: 'claude-haiku-4-5', rotulo: 'Haiku 4.5', entrada: 1, saida: 5, esforco: false },
]
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export interface EscolhaIA { modelo: string; esforco: string | null }
const CHAVE = 'sumauma.relatorio.ia'
/** O que todos usam fora da Moiru. Esforço nulo: cada ação usa o seu
 *  (leitura de papel `high`, modelo `low`, redação `medium`). */
export const IA_PADRAO: EscolhaIA = { modelo: 'claude-opus-5-5', esforco: null }

// Fechada até a Bancada confirmar que a conta é da Moiru: na dúvida, padrão.
let liberada = false
export function liberarEscolha(v: boolean) { liberada = v }

export function iaEscolhida(): EscolhaIA {
  if (!liberada) return { ...IA_PADRAO }
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as EscolhaIA | null
    if (v && MODELOS_IA.some((m) => m.id === v.modelo)) {
      return { modelo: v.modelo, esforco: v.esforco && (ESFORCOS as readonly string[]).includes(v.esforco) ? v.esforco : null }
    }
  } catch { /* sem armazenamento: vale o padrão */ }
  return { ...IA_PADRAO }
}

export function escolherIa(v: EscolhaIA) {
  try { localStorage.setItem(CHAVE, JSON.stringify(v)) } catch { /* vale só nesta visita */ }
}

// ------------------------------------------------------------ integração --
// Qual sistema junta as ocorrências no documento, também PROVISÓRIO (Flávio,
// 08/10: comparar na mão os quatro de `entregas-sumauma/2-relatorios/c-desenhos-anteriores/relatorio-logica-de-integracao.html`).
// O que cada um faz está em `integracao.ts` e no processar da Bancada.

export type Integracao = 'atual' | 'hibrido' | 'simples' | 'completa'
export const INTEGRACOES: { id: Integracao; rotulo: string; dica: string }[] = [
  { id: 'atual', rotulo: 'Atual (regra fixa)', dica: 'A palavra-chave do título decide o papel de cada seção e o código distribui os fatos. Sem IA na integração.' },
  { id: 'hibrido', rotulo: 'Híbrido', dica: 'A regra fixa decide; a IA só é chamada para as seções que a palavra-chave não reconheceu. Uma vez por modelo, guardado.' },
  { id: 'simples', rotulo: 'Simples (IA mapeia)', dica: 'A IA diz o papel de todas as seções e que tipos de fato cada uma recebe. Tenta Sonnet 5.5, refaz com Opus 5.5 se o código recusar, e cai na regra se recusar de novo. Uma vez por modelo, guardado.' },
  { id: 'completa', rotulo: 'Completa (IA constrói)', dica: 'Haiku 5.5 descreve cada foto, Opus 5.5 planeja o documento (um caso ou vários, fatos por seção, fotos, contradições), Sonnet 5.5 redige cada seção e confere o todo. O código valida o plano e para no teto em dólar.' },
]
export const INTEGRACAO_PADRAO: Integracao = 'atual'
const CHAVE_INTEGRACAO = 'sumauma.relatorio.integracao'

export function integracaoEscolhida(): Integracao {
  if (!liberada) return INTEGRACAO_PADRAO
  try {
    const v = localStorage.getItem(CHAVE_INTEGRACAO)
    if (INTEGRACOES.some((i) => i.id === v)) return v as Integracao
  } catch { /* sem armazenamento: vale o padrão */ }
  return INTEGRACAO_PADRAO
}

export function escolherIntegracao(v: Integracao) {
  try { localStorage.setItem(CHAVE_INTEGRACAO, v) } catch { /* vale só nesta visita */ }
}
