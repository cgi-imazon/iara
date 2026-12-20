import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiDaDemonstracao, xmlDeExemplo, docxDeExemplo, MODELO_DEMONSTRACAO, OCORRENCIAS_DEMONSTRACAO, type Etapa } from './demonstracao.ts'
import { planoDoXml } from './montar.ts'
import { trechos } from './fontes.ts'

const fonte = (arquivo: string) => readFileSync(new URL(arquivo, import.meta.url), 'utf8')

test('⚠ a demonstração não importa o Supabase nem valor de api.ts', () => {
  const imports = fonte('./demonstracao.ts').split('\n').filter((l) => /^import\b/.test(l))
  for (const l of imports) {
    assert.ok(!/supabase/.test(l), `import do Supabase na demonstração: ${l}`)
    if (/['"]\.\/api\.ts['"]/.test(l)) assert.match(l, /^import type\b/, `valor de api.ts na demonstração: ${l}`)
  }
})

test('⚠ toda função de api.ts que grava começa pela trava de demonstração', () => {
  const corpo = fonte('./api.ts')
  const funcoes = corpo.split(/\n(?=(?:export )?(?:async )?function )/).slice(1)
  const grava = /\.(insert|update|upsert|delete|upload|remove)\(|functions\.invoke\(|\.rpc\(/
  let conferidas = 0
  for (const f of funcoes) {
    const nome = /function (\w+)/.exec(f)![1]
    if (nome === 'semGravarNaDemonstracao' || nome === 'abrirDemonstracao') continue
    // o corpo vai até a próxima função e começa no "{" que fecha a assinatura
    // (o tipo de retorno pode ter chaves e quebrar linha, como em chamarIA)
    const abre = /[)>] \{\n/.exec(f)!
    const corpoDaFuncao = f.slice(abre.index + abre[0].length)
    // chamar outra função que grava também conta (relerModelo chama converterModelo)
    if (!grava.test(corpoDaFuncao.replace(/zip\.remove\(/g, ''))) continue
    conferidas++
    assert.match(corpoDaFuncao.trimStart(), /^semGravarNaDemonstracao\(/, `${nome} grava e não começa pela trava`)
  }
  assert.ok(conferidas >= 10, `só ${conferidas} funções de gravação achadas: o teste perdeu o rumo`)
})

test('o papel de exemplo tem as quatro seções, data, número e assinatura', () => {
  const p = planoDoXml(xmlDeExemplo())
  assert.deepEqual(p.secoes.map((s) => s.chave), ['objetivo', 'localizacao', 'constatacoes', 'conclusoes'])
  assert.ok(p.data != null && p.titulo != null)
  assert.deepEqual(p.rotulos.map((r) => r.chave), ['motivacao', 'demanda'])
  assert.ok(p.assinatura, 'sem bloco de assinatura')
})

test('cada frase redigida da demonstração cita fatos que existem', async () => {
  const campos = await apiDaDemonstracao('processada').campos('demonstracao')
  for (const s of ['objetivo', 'localizacao', 'constatacoes', 'conclusoes']) {
    const k = campos.find((c) => c.chave === s)!.candidatos[0]
    const ns = new Set(k.fatos!.map((f) => f.n))
    for (const t of trechos(k.marcado!).flat()) for (const n of t.fatos) assert.ok(ns.has(n), `${s}: fato ${n} citado e ausente`)
    assert.ok(!/\[\[/.test(k.valor), `${s}: marca no texto limpo`)
  }
  assert.deepEqual(await apiDaDemonstracao('com-modelo').campos('demonstracao'), [])
})

test('⚠ nenhuma função da demonstração sai do navegador', async () => {
  const antes = globalThis.fetch
  const chamadas: string[] = []
  globalThis.fetch = (async (u: unknown) => { chamadas.push(String(u)); throw new Error('rede na demonstração') }) as typeof fetch
  try {
    for (const etapa of ['sem-modelo', 'com-modelo', 'marcada', 'processada'] as Etapa[]) {
      const api = apiDaDemonstracao(etapa)
      const ids = OCORRENCIAS_DEMONSTRACAO.map((o) => o.id)
      await api.campos('demonstracao'); await api.carregarPacote(ids); await api.fotosDasOcorrencias(ids)
      await api.miniaturas(ids); await api.conteudoDaOcorrencia(ids[0]); await api.leiturasFeitas('demonstracao')
      await api.definirOcorrencias('demonstracao', ids); await api.atualizarRelatorio('demonstracao', { nome: 'x' })
      await api.salvarCampo('demonstracao', { chave: 'x', candidatos: [], escolhido: null, valor_manual: 'x', aprovado: false })
      await api.semearCampos('demonstracao', {}); await api.marcarExportado('demonstracao', true)
      await api.lembrarNoModelo(MODELO_DEMONSTRACAO, 'x', null); await api.criarRelatorio('t', 'x', null, null, [])
      assert.deepEqual(await api.chamarIA({ acao: 'redigir' }), { ok: true, simulado: true, custo_centavos: 0 })
      await assert.rejects(() => api.gerarRelatorio({ modelo: MODELO_DEMONSTRACAO, campos: [], valores: {}, fotos: [], equipe: [], decisoes: {}, numero: null }))
      await assert.rejects(() => api.arquivoDoModelo(MODELO_DEMONSTRACAO))
    }
    const bytes = await docxDeExemplo()
    assert.ok(bytes.byteLength > 500)
  } finally { globalThis.fetch = antes }
  assert.deepEqual(chamadas, [])
})
