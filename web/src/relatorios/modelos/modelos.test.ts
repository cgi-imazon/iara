import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { MODELOS } from './index.ts'
import { recursos } from './recursos.ts'
import { exemplo } from './exemplo.ts'
import { CHAVES_APP, type Bloco, type BlocoDeCelula, type BlocoDeMargem, type Modelo, type Trecho } from './tipos.ts'
import { resolver, type Entrada, type FotoEntrada } from './resolver.ts'
import { dadosDoApp } from './dados.ts'
import { FORMATOS, formatar } from './formatos.ts'
import { expandir, textoPlano } from './leiaute.ts'
import { dimensoesDaImagem, gerarDocx } from './gerar-docx.ts'
import { fatosDoSlot, pedidoDeRedacao, textoDoGuia } from './prompt.ts'
import { contextoFicticio, fotosFicticias, pacoteFicticio, prosaFicticia } from './ficticio.ts'
import { fatosPorSecao } from '../razao.ts'

const PUBLICO = new URL('../../../public/', import.meta.url)
const carregar = async (src: string) => new Uint8Array(readFileSync(new URL(src, PUBLICO)))
const fotos: FotoEntrada[] = fotosFicticias((n) => new URL(`./ficticio/${n}`, import.meta.url).pathname)
  .map((f) => ({ ...f, bytes: new Uint8Array(readFileSync(f.src)) }))
const preenchida = (): Entrada => ({ app: dadosDoApp(pacoteFicticio, contextoFicticio), prosa: prosaFicticia, fotos: { fotos } })
const TODOS: Modelo[] = [...Object.values(MODELOS), recursos]

// ------------------------------------------------------------- auxiliares --

/** Todo slot citado pelos blocos (corpo, cabeçalho, rodapé, formas, listas). */
function slotsCitados(m: Modelo): Set<string> {
  const s = new Set<string>()
  const ts = (xs: Trecho[] | undefined): void => xs?.forEach((t) => {
    if ('slot' in t) s.add(t.slot.split('.')[0])
    if ('lista' in t) { s.add(t.lista); ts(t.trechos) }
    if ('se' in t) { s.add(t.se.slot); ts(t.trechos) }
  })
  const b = (x: Bloco | BlocoDeCelula | BlocoDeMargem): void => {
    if ('condicao' in x && x.condicao) s.add(x.condicao.slot)
    switch (x.tipo) {
      case 'paragrafo': case 'titulo': case 'data_local': ts(x.trechos); break
      case 'secao': ts(x.trechosDepois); break
      case 'prosa': case 'fotos': s.add(x.slot); break
      case 'figura': s.add(x.slot); if (x.legendaSlot) s.add(x.legendaSlot); break
      case 'tabela': x.linhas.forEach((l) => { if (l.repetir) s.add(l.repetir); l.celulas.forEach((c) => c.blocos.forEach(b)) }); break
      case 'assinaturas': x.itens.forEach((i) => i.rotulos.forEach(ts)); break
      case 'forma': x.paragrafos?.forEach(b); break
      case 'caixa': x.blocos.forEach(b); break
      case 'repetir': s.add(x.slot); x.blocos.forEach(b); x.primeiro?.forEach(b); break
    }
  }
  ;[...m.corpo, ...m.cabecalho, ...m.rodape].forEach(b)
  for (const sl of Object.values(m.slots)) if (sl.condicao) s.add(sl.condicao.slot)
  return s
}

/** O texto de cada parágrafo do XML, na ordem. */
const paragrafosDoXml = (xml: string) => [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)].map((p) =>
  [...p[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map((x) => x[0] === '<w:tab/>' ? '\t' : x[0] === '<w:br/>' ? '\n' : x[1]).join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'))

const naoVazios = (xs: string[]) => xs.filter((x) => x.trim())

// ----------------------------------------------------------------- forma --

for (const m of TODOS) {
  test(`${m.id}: todo slot citado existe, e todo slot existe porque é citado`, () => {
    const citados = slotsCitados(m)
    for (const id of citados) assert.ok(m.slots[id], `slot citado e não declarado: ${id}`)
    for (const id of Object.keys(m.slots)) assert.ok(citados.has(id), `slot declarado e nunca citado: ${id}`)
  })

  test(`${m.id}: campo do aplicativo aponta para chave que existe, formato que existe`, () => {
    for (const [id, s] of Object.entries(m.slots)) {
      if (s.tipo === 'campo_app') assert.ok(s.fonte && (CHAVES_APP as readonly string[]).includes(s.fonte), `${id}: fonte ${s.fonte}`)
      if (s.formato) assert.ok(FORMATOS[s.formato], `${id}: formato ${s.formato}`)
      for (const c of Object.values(s.lista ?? {})) if (c.formato) assert.ok(FORMATOS[c.formato], `${id}: formato ${c.formato}`)
    }
  })

  test(`${m.id}: o texto da tela é o texto do .docx, na mesma ordem (vazio e preenchido)`, async () => {
    for (const e of [{ app: {} }, preenchida()] as Entrada[]) {
      const r = resolver(m, e)
      const zip = await JSZip.loadAsync(await gerarDocx(m, r, { carregar }))
      const doc = await zip.file('word/document.xml')!.async('string')
      assert.deepEqual(naoVazios(paragrafosDoXml(doc)), naoVazios(textoPlano(expandir(m, r))))
    }
  })

  test(`${m.id}: o .docx tem cabeçalho e rodapé de verdade, página e margens do modelo`, async () => {
    const zip = await JSZip.loadAsync(await gerarDocx(m, resolver(m, { app: {} }), { carregar }))
    const doc = await zip.file('word/document.xml')!.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    assert.match(doc, /<w:headerReference w:type="default" r:id="(rId\d+)"\/>/)
    assert.match(rels, /Target="header1.xml"/)
    assert.match(rels, /Target="footer1.xml"/)
    assert.match(doc, new RegExp(`<w:pgSz w:w="${Math.round(m.pagina.largura * 20)}" w:h="${Math.round(m.pagina.altura * 20)}"/>`))
    assert.match(doc, new RegExp(`w:left="${Math.round(m.pagina.margens.esquerda * 20)}"`))
    const tipos = await zip.file('[Content_Types].xml')!.async('string')
    assert.match(tipos, /header\+xml/)
    assert.match(tipos, /footer\+xml/)
  })
}


// ---------------------------------------------------------------- expert --

test('o guia do redator vira o pedido de redação, com a seção, os exemplos e os fatos da seção', () => {
  const g = textoDoGuia(exemplo, 'descritivo')
  assert.ok(g.includes('Seção: 5. DESCRITIVO DA INSPEÇÃO'))
  assert.ok(g.includes('Por volta das [hora]'))
  assert.ok(g.includes('nunca são fonte de fato'))
  assert.ok(g.length <= 6000)
  const porSecao = fatosPorSecao(pacoteFicticio)
  const app = dadosDoApp(pacoteFicticio, contextoFicticio)
  const pedido = pedidoDeRedacao(exemplo, 'descritivo', porSecao, app)
  assert.equal(pedido.acao, 'redigir')
  assert.equal(pedido.secao, 'descritivo')
  assert.equal(pedido.guia, g)
  assert.ok(pedido.fatos.some((f) => f.chave === 'hora_de_chegada_ao_local' && f.valor === '09h21min'))
  assert.ok(pedido.fatos.some((f) => f.chave.includes('nota_de_campo')), 'as notas de campo vão como fato relatado')
  const hist = fatosDoSlot(exemplo, 'historico', porSecao, app)
  assert.ok(hist.some((f) => f.chave === 'data_da_inspecao' && f.valor === '4 de junho de 2026'))
  assert.ok(!hist.some((f) => f.chave.includes('nota_de_campo')), 'o Histórico não recebe as notas do Descritivo')
})

// --------------------------------------------------- recursos do formato --

test('recursos: forma, moldura da página, caixa que atravessa página, lista repetida, hachura, recorte de foto, campos de página', async () => {
  const foto = (id: string, largura: number, altura: number): FotoEntrada => ({ id, src: '', bytes: fotos[0].bytes, largura, altura, de: 'teste', legenda: 'Área da propriedade objeto de infração' })
  const r = resolver(recursos, { app: {}, prosa: { historico: { texto: 'Um parágrafo.' } }, manual: { multa_total: 'R$ 1,00', imovel: 'Fazenda Exemplo' },
    listas: { multa: [{ tipificacao: 'a', artigo: 'Artigo 52', unitario: '1,00', valor: 'R$ 1,00' }, { tipificacao: 'b', artigo: 'Artigo 58', unitario: '2,00', valor: 'R$ 2,00' }] },
    fotos: { fotos: [foto('a', 800, 600), foto('b', 800, 600), foto('c', 600, 800)] } })
  const zip = await JSZip.loadAsync(await gerarDocx(recursos, r, { carregar }))
  const doc = await zip.file('word/document.xml')!.async('string')
  const cab = await zip.file('word/header1.xml')!.async('string')
  const rod = await zip.file('word/footer1.xml')!.async('string')
  assert.match(doc, /<w:pgBorders w:offsetFrom="page">/)
  assert.match(cab, /prst="roundRect"/)
  assert.match(cab, /<w:vMerge w:val="restart"\/>/)
  assert.match(cab, /<w:instrText xml:space="preserve"> PAGE <\/w:instrText>/)
  assert.match(cab, /<w:instrText xml:space="preserve"> NUMPAGES <\/w:instrText>/)
  assert.match(cab, /behindDoc="1"/, 'marca d\'água atrás do texto')
  assert.match(rod, /<a:gradFill/, 'faixa de duas cores e filete em degradê')
  assert.ok(rod.includes('Rua das Palmeiras n° 100, Centro'), 'texto dentro da forma, verbatim')
  assert.equal((doc.match(/<w:pBdr><w:top w:val="single" w:sz="4" w:space="4"/g) ?? []).length, 2, 'título e prosa na mesma caixa de bordas')
  const ps = paragrafosDoXml(doc)
  assert.ok(ps.includes('Pela infração a: multa de R$ 1,00;') && ps.includes('Pela infração b: multa de R$ 2,00;'), 'um parágrafo por item da lista')
  assert.ok(ps.includes('Artigo 52') && ps.includes('Artigo 58'), 'uma linha da tabela por item')
  assert.match(doc, /w:val="diagStripe"/)
  assert.match(doc, /<a:srcRect /, 'foto recortada para encher a célula')
  assert.ok(ps.includes('Figura 2 - Área da propriedade objeto de infração.') && ps.includes('Figura 3 - Área da propriedade objeto de infração.'), 'numeração a partir de 2')
  assert.equal((doc.match(/<wp:inline /g) ?? []).length, 3, 'duas paisagens na grade de cima, a retrato na de baixo')
  assert.ok(ps.includes('OBJETIVO\t1.1'), 'índice como texto fixo, com tabulação')
  assert.match(doc, /w:leader="dot"/)
})

test('lista vazia mostra uma repetição só, com lacunas rotuladas', () => {
  const itens = expandir(recursos, resolver(recursos, { app: {} }))
  const texto = textoPlano(itens)
  assert.ok(texto.includes('Pela infração [tipificação]: multa de [valor];'))
})

// -------------------------------------------------------------- formatos --

test('formatos do papel', () => {
  assert.equal(formatar('rfa', '7/2026'), 'RFA-007/2026')
  assert.equal(formatar('hora_h_min', '2026-06-04T12:21:00Z'), '09h:21min')
  assert.equal(formatar('data_extenso', '2026-06-10T15:00:00Z'), '10 de junho de 2026')
  assert.equal(formatar('lista_e', ['A', 'B', 'C']), 'A, B e C')
  assert.equal(formatar('sim_nao', 'sim'), '[X] SIM      [   ] NÃO')
  assert.equal(formatar('sim_nao', 'talvez'), null)
  assert.equal(formatar('latitude_gms', [-48.5, -3.211369]), `03° 12' 40.93"`)
})

test('dimensões lidas do cabeçalho do JPEG e do PNG', async () => {
  assert.deepEqual(dimensoesDaImagem(fotos[0].bytes!), { largura: 800, altura: 600 })
  assert.deepEqual(dimensoesDaImagem(await carregar('modelos/exemplo/logo.png')), { largura: 600, altura: 190 })
})


test('formatos de hora, coordenada, extenso e dinheiro', () => {
  assert.equal(formatar('hora_hr', '2026-06-04T12:30:00Z'), '9:30hr')
  assert.equal(formatar('latitude_gms_virgula', [-47.377264, -3.686686]), `03°41'12,07" S`)
  assert.equal(formatar('extenso_reais', '256.200,00'), 'duzentos e cinquenta e seis mil e duzentos reais')
  assert.equal(formatar('extenso_reais', '6430'), 'seis mil quatrocentos e trinta reais')
  assert.equal(formatar('extenso_reais', '1000000'), 'um milhão de reais')
  assert.equal(formatar('extenso_reais', '101,01'), 'cento e um reais e um centavo')
  assert.equal(formatar('produto_reais', ['1.000,00', '8,1990']), '8.199,00')
  assert.equal(formatar('soma_reais', ['256.200,00', '6.430,00']), '262.630,00')
  assert.equal(formatar('qtd_propriedades', ['A', 'B']), '02 (duas) propriedades, sendo elas')
  assert.equal(formatar('caixas_sim_nao', 'talvez'), null)
  assert.equal(formatar('cpf', ['481.392.017-55', '12.345.678/0001-90']), '481.392.017-55')
  assert.equal(formatar('cnpj', ['481.392.017-55', '12.345.678/0001-90']), '12.345.678/0001-90')
  assert.equal(formatar('cpf', ['12.345.678/0001-90']), null)
})
