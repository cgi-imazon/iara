import type { RegistroBruto } from './dados'

export type Entrada = {
  chave: string
  tipo: 'imovel' | 'embargo' | 'desembargo' | 'auto' | 'autorizacao' | 'alerta'
  titulo: string
  sub: string
  registro: RegistroBruto
  link?: { url: string; rotulo: string }
  // Anterior ou posterior ao alerta. É o que separa reincidência de "já pode
  // ter sido trabalhado": as migrações 0025 e 0032 existem para isso, e sem o
  // marcador aqui a frase "antes" e a frase "depois" referenciam as mesmas
  // linhas do índice.
  quando?: 'anterior' | 'posterior'
}

// Compara data do registro com a data do alerta. Registro sem data não recebe
// lado nenhum: não entra na contagem de nenhuma das duas frases, que é o mesmo
// critério do banco (auto sem data fica fora dos dois lados desde a 0025).
export function ladoDoAlerta(dataRegistro: unknown, dataAlerta: unknown): 'anterior' | 'posterior' | undefined {
  const r = String(dataRegistro ?? '').slice(0, 10)
  const a = String(dataAlerta ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r) || !/^\d{4}-\d{2}-\d{2}$/.test(a)) return undefined
  return r <= a ? 'anterior' : 'posterior'
}

// A referência só olha três campos da entrada. Declarar isso em vez de exigir
// a `Entrada` inteira é o que permite testar a função com dados mínimos.
export type EntradaReferenciavel = Pick<Entrada, 'tipo' | 'quando' | 'registro'>

// Uma faixa de referência. `rotulo` é a forma legível ("2-3"), `alvo` é a linha
// do índice para onde o link leva e `ate` é a última linha da faixa. `ate`
// existe porque quem clica na frase precisa marcar TODAS as linhas que a
// sustentam, não só a primeira: sem ele, "2-3" deixaria a linha 3 por marcar.
export type Faixa = { rotulo: string; alvo: number; ate: number }

// Qual linha do índice sustenta cada frase da checagem. O casamento é pelo
// assunto da frase, que é escrita pelo banco (montar_resumo) num vocabulário
// fixo: embargo, autuação, imóvel/CAR, autorização.
export function referenciasDoMotivo(motivo: string, entradas: readonly EntradaReferenciavel[]) {
  const texto = motivo.toLowerCase()
  const alvo: Entrada['tipo'][] = []
  // "desembargo" contém "embargo": testar o mais específico primeiro, senão a
  // frase sobre desembargo referencia também os embargos.
  if (texto.includes('desembarg')) alvo.push('desembargo')
  else if (texto.includes('embarg')) alvo.push('embargo')
  if (texto.includes('autua') || texto.includes('auto de infração')) alvo.push('auto')
  if (texto.includes('autoriza')) alvo.push('autorizacao')
  // O imóvel é o pano de fundo de quase toda frase ("o imóvel tem embargo
  // registrado", "imóvel já autuado N vezes"): só vale como referência quando é
  // o assunto, isto é, quando nada mais casou. "car" com fronteira de palavra,
  // senão verificar, aplicar e carregar puxariam a linha do imóvel.
  if (alvo.length === 0 && (texto.includes('imóve') || /\bcar\b/.test(texto))) alvo.push('imovel')

  // Duas frases do banco falam de auto ("já autuado N vezes ANTES deste alerta"
  // e "houve N autuações DEPOIS deste alerta"), e duas falam de embargo. Casar
  // só pelo assunto faz as duas apontarem para as mesmas linhas, desfazendo na
  // tela a separação temporal que as migrações 0025 e 0032 garantem no banco.
  //
  // Duas frases nomeiam a jurisdição do embargo ("pelo IBAMA", "pela secretaria
  // do município"). Sem filtrar por fonte, cada uma referencia os embargos da
  // outra: é o mesmo defeito do lado temporal, só que por origem do registro.
  const fonte = texto.includes('ibama')
    ? 'IBAMA'
    : texto.includes('secretaria do município')
      ? 'SEMMA'
      : undefined

  const lado: Entrada['quando'] | undefined = texto.includes('depois')
    ? 'posterior'
    : texto.includes('antes')
      ? 'anterior'
      : undefined

  const numeros = entradas
    .map((entrada, i) =>
      alvo.includes(entrada.tipo) &&
      (lado === undefined || entrada.quando === lado) &&
      (fonte === undefined || String(entrada.registro.fonte ?? '') === fonte)
        ? i + 1
        : 0,
    )
    .filter((n) => n > 0)
  if (numeros.length === 0) return null

  // Faixas contíguas viram "2-3": a lista fica legível quando um motivo aponta
  // para sete autos seguidos. Cada faixa carrega o primeiro número como alvo,
  // que é para onde o link leva, e o último em `ate`.
  const faixas: Faixa[] = []
  let inicio = numeros[0]
  let fim = numeros[0]
  const fechar = () =>
    faixas.push({ rotulo: inicio === fim ? `${inicio}` : `${inicio}-${fim}`, alvo: inicio, ate: fim })
  for (const n of numeros.slice(1)) {
    if (n === fim + 1) {
      fim = n
      continue
    }
    fechar()
    inicio = n
    fim = n
  }
  fechar()
  return faixas
}
