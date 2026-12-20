// Testes das funções puras de motivos.ts. Elas moram em módulo próprio, e não
// dentro de App.tsx, porque App.tsx puxa Supabase e MapLibre: lança sem
// VITE_SUPABASE_URL e importa CSS e um worker que só o Vite resolve. O módulo
// separado é o que permite testar o código de produção em si, e não uma cópia.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ladoDoAlerta, referenciasDoMotivo, type EntradaReferenciavel } from './motivos.ts'

// A função devolve faixas estruturadas para a tela poder linkar cada uma. Os
// testes comparam o texto que o leitor vê, que é o que interessa aqui.
const texto = (frase: string, entradas: EntradaReferenciavel[]) => {
  const r = referenciasDoMotivo(frase, entradas)
  return r === null ? null : `[${r.map((f) => f.rotulo).join(', ')}]`
}

// --- ladoDoAlerta ------------------------------------------------------

test('ladoDoAlerta: registro antes do alerta é anterior', () => {
  assert.equal(ladoDoAlerta('2026-01-01', '2026-02-01'), 'anterior')
})

test('ladoDoAlerta: registro depois do alerta é posterior', () => {
  assert.equal(ladoDoAlerta('2026-03-01', '2026-02-01'), 'posterior')
})

test('ladoDoAlerta: mesma data conta como anterior (regra <=)', () => {
  assert.equal(ladoDoAlerta('2026-02-01', '2026-02-01'), 'anterior')
})

test('ladoDoAlerta: compara só os 10 primeiros caracteres (timestamp completo)', () => {
  assert.equal(ladoDoAlerta('2026-01-01T23:59:59Z', '2026-02-01T00:00:00Z'), 'anterior')
  assert.equal(ladoDoAlerta('2026-03-01T00:00:00-03:00', '2026-02-01'), 'posterior')
})

test('ladoDoAlerta: data do registro undefined/null devolve undefined', () => {
  assert.equal(ladoDoAlerta(undefined, '2026-02-01'), undefined)
  assert.equal(ladoDoAlerta(null, '2026-02-01'), undefined)
})

test('ladoDoAlerta: data do alerta undefined/null devolve undefined', () => {
  assert.equal(ladoDoAlerta('2026-02-01', undefined), undefined)
  assert.equal(ladoDoAlerta('2026-02-01', null), undefined)
})

test('ladoDoAlerta: string fora do formato ISO devolve undefined', () => {
  assert.equal(ladoDoAlerta('data inválida', '2026-02-01'), undefined)
  assert.equal(ladoDoAlerta('2026-02-01', 'não é data'), undefined)
  assert.equal(ladoDoAlerta('26-02-01', '2026-02-01'), undefined)
  assert.equal(ladoDoAlerta('', '2026-02-01'), undefined)
})

// --- referenciasDoMotivo -------------------------------------------------

// As 14 frases reais do banco, cada uma com o tipo de entrada que deveria casar.
const entradasBase: EntradaReferenciavel[] = [
  { tipo: 'alerta', registro: {} },
  { tipo: 'imovel', registro: {} },
  { tipo: 'embargo', registro: {} },
  { tipo: 'desembargo', registro: {} },
  { tipo: 'auto', registro: {} },
  { tipo: 'autorizacao', registro: {} },
]

test('frase "alerta antigo: 68 dias" não referencia nada (sem assunto de entrada)', () => {
  assert.equal(texto('alerta antigo: 68 dias', entradasBase), null)
})

test('frase "área de 12.4 ha" não referencia nada', () => {
  assert.equal(texto('área de 12.4 ha', entradasBase), null)
})

test('frase "cruza 3 imóveis com CAR; análise cobre o de maior sobreposição" referencia o imóvel', () => {
  const r = texto(
    'cruza 3 imóveis com CAR; análise cobre o de maior sobreposição',
    entradasBase,
  )
  assert.equal(r, '[2]')
})

test('frase "imóvel já autuado N vez(es) antes deste alerta" referencia só os autos ANTERIORES', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 1
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 2
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 3
    { tipo: 'auto', registro: {} }, // 4, sem data: fora dos dois lados
  ]
  assert.equal(
    texto('imóvel já autuado 2 vez(es) antes deste alerta', entradas),
    '[1, 3]',
  )
})

test('frase "o imóvel tem embargo registrado" referencia os embargos', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'embargo', registro: {} }, { tipo: 'auto', registro: {} }]
  assert.equal(texto('o imóvel tem embargo registrado', entradas), '[1]')
})

test('frase "houve N autuação(ões) no imóvel depois deste alerta" referencia só os autos POSTERIORES', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 1
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 2
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 3
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 4
  ]
  assert.equal(
    texto('houve 2 autuação(ões) no imóvel depois deste alerta: pode já ter sido trabalhado', entradas),
    '[2, 4]',
  )
})

test('REGRESSAO: frases antes/depois de auto devolvem conjuntos disjuntos', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 1
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 2
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 3
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 4
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 5
  ]
  const antes = texto('imóvel já autuado 2 vez(es) antes deste alerta', entradas)
  const depois = texto(
    'houve 3 autuação(ões) no imóvel depois deste alerta: pode já ter sido trabalhado',
    entradas,
  )
  assert.equal(antes, '[1-2]')
  assert.equal(depois, '[3-5]')

  const numerosDe = (ref: string | null) =>
    (ref ?? '')
      .replace(/[[\]]/g, '')
      .split(', ')
      .filter(Boolean)
      .flatMap((parte) => {
        const [ini, fim] = parte.split('-').map(Number)
        if (fim === undefined) return [ini]
        const lista = []
        for (let n = ini; n <= fim; n++) lista.push(n)
        return lista
      })

  const setAntes = new Set(numerosDe(antes))
  const setDepois = new Set(numerosDe(depois))
  for (const n of setAntes) assert.equal(setDepois.has(n), false, `${n} não pode aparecer nos dois lados`)
})

test('frase "área grande: 45.8 ha" não referencia nada', () => {
  assert.equal(texto('área grande: 45.8 ha', entradasBase), null)
})

test('frase "fora de imóvel com CAR" referencia o imóvel (via \\bcar\\b)', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'imovel', registro: {} }]
  assert.equal(texto('fora de imóvel com CAR', entradas), '[1]')
})

test('frase "embargo lavrado depois do alerta" referencia só embargos POSTERIORES', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'embargo', quando: 'anterior', registro: {} }, // 1
    { tipo: 'embargo', quando: 'posterior', registro: {} }, // 2
  ]
  assert.equal(
    texto('embargo lavrado depois do alerta: pode já ter sido trabalhado', entradas),
    '[2]',
  )
})

test('frase "o alerta está dentro de área embargada pelo IBAMA" referencia embargo, não desembargo', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'embargo', registro: { fonte: 'IBAMA' } },
    { tipo: 'desembargo', registro: { fonte: 'IBAMA' } },
  ]
  assert.equal(texto('o alerta está dentro de área embargada pelo IBAMA', entradas), '[1]')
})

test('frase "alerta de 20 dias" não referencia nada', () => {
  assert.equal(texto('alerta de 20 dias', entradasBase), null)
})

test('frase "o alerta está dentro de área embargada pela secretaria do município" referencia embargo', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'embargo', registro: { fonte: 'SEMMA' } }]
  assert.equal(
    texto('o alerta está dentro de área embargada pela secretaria do município', entradas),
    '[1]',
  )
})

test('frase "alerta recente: 5 dias" não referencia nada', () => {
  assert.equal(texto('alerta recente: 5 dias', entradasBase), null)
})

test('frase "atenção: há autorização de supressão vigente (SINAFLOR)" referencia autorizacao', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'autorizacao', registro: {} }]
  assert.equal(
    texto('atenção: há autorização de supressão vigente (SINAFLOR)', entradas),
    '[1]',
  )
})

// --- desembargo antes de embargo (substring) ---

test('"desembargo" casa desembargo e NÃO embargo, mesmo contendo a substring "embarg"', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'embargo', registro: {} }, { tipo: 'desembargo', registro: {} }]
  assert.equal(texto('houve desembargo registrado', entradas), '[2]')
})

// --- auto de infração como sinônimo de "autua" ---

test('"auto de infração" sem a palavra "autua" ainda referencia auto', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'auto', registro: {} }]
  assert.equal(texto('existe auto de infração registrado', entradas), '[1]')
})

// --- faixas contíguas e não contíguas ---

test('faixa contígua vira "2-3"', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'imovel', registro: {} },
    { tipo: 'auto', registro: {} },
    { tipo: 'auto', registro: {} },
    { tipo: 'embargo', registro: {} },
  ]
  assert.equal(texto('existe auto de infração registrado', entradas), '[2-3]')
})

test('números não contíguos viram lista "1, 4"', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'embargo', registro: {} },
    { tipo: 'auto', registro: {} },
    { tipo: 'auto', registro: {} },
    { tipo: 'embargo', registro: {} },
  ]
  assert.equal(texto('o imóvel tem embargo registrado', entradas), '[1, 4]')
})

// --- nenhuma entrada casando ---

test('nenhuma entrada do tipo certo devolve null', () => {
  const entradas: EntradaReferenciavel[] = [{ tipo: 'auto', registro: {} }, { tipo: 'auto', registro: {} }]
  assert.equal(texto('o imóvel tem embargo registrado', entradas), null)
})

test('lista de entradas vazia devolve null', () => {
  assert.equal(texto('o imóvel tem embargo registrado', []), null)
})

// --- entrada com quando indefinido some das duas frases filtradas ---

test('entrada com quando undefined não aparece nem em "antes" nem em "depois"', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'auto', quando: 'anterior', registro: {} }, // 1
    { tipo: 'auto', registro: {} }, // 2, sem data
    { tipo: 'auto', quando: 'posterior', registro: {} }, // 3
  ]
  assert.equal(texto('imóvel já autuado antes deste alerta', entradas), '[1]')
  assert.equal(
    texto('houve autuação no imóvel depois deste alerta', entradas),
    '[3]',
  )
})

// --- casos acrescentados depois do code review -------------------------

test('embargo do IBAMA e da secretaria não referenciam um ao outro', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'embargo', quando: 'anterior', registro: { fonte: 'IBAMA' } },
    { tipo: 'embargo', quando: 'anterior', registro: { fonte: 'SEMMA' } },
  ]
  assert.equal(texto('o alerta está dentro de área embargada pelo IBAMA', entradas), '[1]')
  assert.equal(
    texto('o alerta está dentro de área embargada pela secretaria do município', entradas),
    '[2]',
  )
})

test('frase de embargo sem jurisdição nomeada referencia os dois', () => {
  const entradas: EntradaReferenciavel[] = [
    { tipo: 'embargo', quando: 'anterior', registro: { fonte: 'IBAMA' } },
    { tipo: 'embargo', quando: 'anterior', registro: { fonte: 'SEMMA' } },
  ]
  assert.equal(texto('o imóvel tem embargo registrado', entradas), '[1-2]')
})

test('ladoDoAlerta: fronteira <= bate com o SQL do recálculo', () => {
  // `ai.data_auto::date <= b.data_alerta` e
  // `ea.data_embargo is null or ea.data_embargo <= a.data_alerta`.
  assert.equal(ladoDoAlerta('2026-07-21', '2026-07-21'), 'anterior')
  assert.equal(ladoDoAlerta('2026-07-22', '2026-07-21'), 'posterior')
})
