import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  tipoDoFato, secoesParaMapear, validarMapa, redistribuir, uniaoDeFatos, validarPlanoIA, mapaDoPlano, fatosDoPlano,
  TIPOS_DE_FATO, DESCRICAO_DO_TIPO, type SecaoParaMapear,
} from './integracao.ts'
import { fatosPorSecao, type Fato, type Pacote, type SecaoDeProsa } from './razao.ts'
import type { ParInfo } from './plano.ts'

const P = (texto: string, imagens = 0): ParInfo => ({ texto, imagens })
const F = (chave: string, valor = 'v', extra: Partial<Fato> = {}): Fato =>
  ({ chave, valor, procedencia: 'mediu', de: 'teste', registro: null, ocorrencia: 'a', ...extra })
const vazio = (): Record<SecaoDeProsa, Fato[]> => ({ objetivo: [], localizacao: [], constatacoes: [], conclusoes: [] })

// ------------------------------------------------------------ tipoDoFato --

test('tipoDoFato: cada chave que fatosPorSecao produz tem tipo, com ou sem prefixo de ocorrência', () => {
  const casos: [string, string | null][] = [
    ['ordem_de_fiscalizacao', 'ordem_de_fiscalizacao'], ['categoria_da_ocorrencia', 'categoria'],
    ['data_da_diligencia', 'data'], ['car_do_imovel', 'car'], ['endereco_de_acesso', 'endereco'],
    ['coordenada_do_ponto', 'coordenada'], ['hora_do_primeiro_registro_no_local', 'chegada'],
    ['area_estimada_na_ficha_ha', 'area'], ['nota_de_campo_da_ficha', 'nota'], ['nota_de_campo_das_09h14', 'nota'],
    ['foto_das_09h20', 'foto'], ['foto_das_09h20_vista_pela_ia', 'foto'], ['transcricao_do_audio_das_10h02', 'audio'],
    ['documento_lavrado_auto_de_infração', 'documento_lavrado'], ['numero_lido_no_auto_de_infração', 'lido_no_documento'],
    ['nome_do_autuado_ou_notificado', 'autuado'],
  ]
  for (const [c, t] of casos) {
    assert.equal(tipoDoFato(c), t, c)
    assert.equal(tipoDoFato(`ocorrencia_2_de_10/06.${c}`), t, `com prefixo: ${c}`)
  }
})

test('tipoDoFato: o que a pessoa arrastou e o desconhecido dão nulo', () => {
  assert.equal(tipoDoFato('nota_das_09h14_posta_nesta_secao_pelo_fiscal'), null)
  assert.equal(tipoDoFato('ocorrencia_1_de_10/06.audio_das_10h02_posta_nesta_secao_pelo_fiscal'), null)
  assert.equal(tipoDoFato('qualquer_coisa'), null)
})

test('todo tipo tem descrição para o prompt', () => {
  for (const t of TIPOS_DE_FATO) assert.ok(DESCRICAO_DO_TIPO[t].length > 10, t)
})

test('⚠ toda chave que fatosPorSecao produz de verdade tem tipo', () => {
  const pac: Pacote = {
    ocorrencias: [
      { id: 'a', titulo: null, ordem_fiscalizacao: '8/2026', alerta_id: null, cod_imovel: 'PA-1', criado_em_dispositivo: '2026-06-10T12:00:00Z', autor: null },
      { id: 'b', titulo: null, alerta_id: null, cod_imovel: null, criado_em_dispositivo: '2026-06-11T12:00:00Z', autor: null },
    ],
    constatacoes: [{ ocorrencia_id: 'a', descricao: 'pasto', tipo_dano: 'desmatamento', area_estimada_ha: 3, endereco: 'Vicinal 1',
      bairro: null, cep: null, lonlat: [-47, -3], criado_em_dispositivo: '2026-06-10T12:00:00Z' }],
    registros: [
      { id: 'r1', ocorrencia_id: 'a', tipo: 'foto', texto: 'pasto', capturado_em: '2026-06-10T12:10:00Z', lonlat: [-47, -3], origem_coordenada: 'camera' },
      { id: 'r2', ocorrencia_id: 'a', tipo: 'nota', texto: 'gado', capturado_em: '2026-06-10T12:11:00Z', lonlat: null, origem_coordenada: null },
      { id: 'r3', ocorrencia_id: 'a', tipo: 'audio', capturado_em: '2026-06-10T12:12:00Z', lonlat: null, origem_coordenada: null },
      { id: 'r4', ocorrencia_id: 'a', tipo: 'documento', tipo_documento: 'auto_infracao', capturado_em: '2026-06-10T12:13:00Z', lonlat: null, origem_coordenada: null },
    ],
    autuados: [{ ocorrencia_id: 'a', nome: 'Fulano', cpf_cnpj: null, logradouro: null, municipio: null }],
  }
  const f = fatosPorSecao(pac, { lidos: [{ chave: 'numero', valor: '1', registro: 'r4' }, { chave: 'autuado', valor: 'Fulano', registro: 'r4' }],
    transcricoes: [{ registro: 'r3', texto: 'chegamos' }] })
  const chaves = Object.values(f).flat().map((x) => x.chave)
  assert.ok(chaves.length > 10)
  for (const c of chaves) assert.notEqual(tipoDoFato(c), null, c)
})

// ------------------------------------------------------ secoesParaMapear --

test('secoesParaMapear: só seções com corpo, com o trecho do caso antigo cortado em 500', () => {
  const longo = 'palavra '.repeat(100)
  const s = secoesParaMapear([
    P('1. OBJETIVO'), P('Texto   do objetivo\nantigo.'), P('Mais uma linha.'),
    P('2. DAS CONSTATAÇÕES'),
    P('3. SENSORIAMENTO REMOTO'), P(longo),
    P('4. CONSIDERAÇÕES FINAIS'), P('Conclusão antiga do caso.'),
  ])
  assert.deepEqual(s.map((x) => [x.titulo, x.chave_regra, x.gabinete]), [
    ['OBJETIVO', 'objetivo', false], ['SENSORIAMENTO REMOTO', null, true], ['CONSIDERAÇÕES FINAIS', 'conclusoes', false]])
  assert.equal(s[0].trecho, 'Texto do objetivo antigo. Mais uma linha.')
  assert.equal(s[1].trecho.length, 500)
})

// ----------------------------------------------------------- validarMapa --

const SECOES: SecaoParaMapear[] = [
  { titulo: 'OBJETIVO', trecho: '', chave_regra: 'objetivo', gabinete: false },
  { titulo: 'METODOLOGIA E FONTES DE DADOS', trecho: '', chave_regra: 'constatacoes', gabinete: false },
  { titulo: 'HISTÓRICO DO PROCESSO', trecho: '', chave_regra: null, gabinete: true },
  { titulo: 'DA ÁREA VISITADA', trecho: '', chave_regra: null, gabinete: true },
  { titulo: 'CONCLUSÃO TÉCNICA', trecho: '', chave_regra: 'conclusoes', gabinete: false },
]
const recusou = (r: ReturnType<typeof validarMapa> | ReturnType<typeof validarPlanoIA>, trecho: RegExp) => {
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.motivo, trecho)
}

test('híbrido feliz: título sem diferença de caixa e espaço vira o título exato; seção da regra é ignorada', () => {
  const r = validarMapa({ secoes: [
    { titulo: '  histórico do processo ', papel: 'escritorio', porque: 'x'.repeat(400) },
    { titulo: 'DA ÁREA VISITADA', papel: 'localizacao' },
    { titulo: 'OBJETIVO', papel: 'conclusoes' },
  ] }, SECOES, 'hibrido')
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(Object.keys(r.valor), ['HISTÓRICO DO PROCESSO', 'DA ÁREA VISITADA'])
  assert.equal(r.valor['HISTÓRICO DO PROCESSO'].porque!.length, 300)
  assert.equal(r.valor['DA ÁREA VISITADA'].papel, 'localizacao')
  assert.equal(r.ajustes.length, 1)
  assert.match(r.ajustes[0], /OBJETIVO/)
})

test('híbrido: prosa que a regra já deu a outra seção recusa', () => {
  recusou(validarMapa({ secoes: [{ titulo: 'DA ÁREA VISITADA', papel: 'constatacoes' }] }, SECOES, 'hibrido'), /METODOLOGIA/)
})

test('validarMapa: cada recusa tem motivo', () => {
  recusou(validarMapa(null, SECOES, 'hibrido'), /lista de seções/)
  recusou(validarMapa({ secoes: 'x' }, SECOES, 'hibrido'), /lista de seções/)
  recusou(validarMapa({ secoes: [{ titulo: 'INEXISTENTE', papel: 'escritorio' }] }, SECOES, 'hibrido'), /não existe/)
  recusou(validarMapa({ secoes: [{ titulo: 'DA ÁREA VISITADA', papel: 'campo' }] }, SECOES, 'hibrido'), /não é um dos cinco/)
  recusou(validarMapa({ secoes: [{ titulo: 'DA ÁREA VISITADA', papel: 'localizacao', recebe: ['foto', 'satelite'] }] }, SECOES, 'hibrido'), /satelite/)
  recusou(validarMapa({ secoes: [
    { titulo: 'HISTÓRICO DO PROCESSO', papel: 'localizacao' }, { titulo: 'DA ÁREA VISITADA', papel: 'localizacao' }] }, SECOES, 'hibrido'), /duas seções/)
})

const TUDO = (extra: Record<string, unknown> = {}) => [
  { titulo: 'OBJETIVO', papel: 'objetivo' },
  { titulo: 'METODOLOGIA E FONTES DE DADOS', papel: 'escritorio' },
  { titulo: 'HISTÓRICO DO PROCESSO', papel: 'escritorio' },
  { titulo: 'DA ÁREA VISITADA', papel: 'constatacoes', ...extra },
  { titulo: 'CONCLUSÃO TÉCNICA', papel: 'conclusoes' },
]

test('simples feliz: a IA pode tirar a prosa de quem a regra deu', () => {
  const r = validarMapa({ secoes: TUDO() }, SECOES, 'simples')
  assert.ok(r.ok)
  if (r.ok) assert.equal(r.valor['METODOLOGIA E FONTES DE DADOS'].papel, 'escritorio')
})

test('simples: seção que falta recusa', () => {
  recusou(validarMapa({ secoes: TUDO().slice(1) }, SECOES, 'simples'), /OBJETIVO/)
})

test('⚠ simples, cobertura: constatações sem "recebe" cobre o campo; com "recebe" curto, recusa', () => {
  recusou(validarMapa({ secoes: TUDO({ recebe: ['chegada', 'foto'] }) }, SECOES, 'simples'), /nota, audio/)
  const ok = validarMapa({ secoes: TUDO({ recebe: ['chegada', 'foto', 'nota', 'audio'] }) }, SECOES, 'simples')
  assert.ok(ok.ok)
  // espalhado em duas seções também cobre
  const partes = TUDO({ recebe: ['chegada', 'foto'] })
  partes[4] = { titulo: 'CONCLUSÃO TÉCNICA', papel: 'conclusoes', recebe: ['nota', 'audio'] } as never
  assert.ok(validarMapa({ secoes: partes }, SECOES, 'simples').ok)
  // "recebe" na seção de escritório não conta e sai com ajuste
  const esc = TUDO({ recebe: ['chegada', 'foto'] })
  esc[1] = { titulo: 'METODOLOGIA E FONTES DE DADOS', papel: 'escritorio', recebe: ['nota', 'audio'] } as never
  recusou(validarMapa({ secoes: esc }, SECOES, 'simples'), /nota, audio/)
})

// ----------------------------------------------------------- redistribuir --

test('redistribuir: o tipo pedido vem de qualquer seção, sem repetir; o arrastado fica; nada muta', () => {
  const car = F('car_do_imovel', 'PA-1')
  const fatos = vazio()
  fatos.objetivo = [F('ordem_de_fiscalizacao', '8/2026'), car]
  fatos.localizacao = [{ ...car }, F('coordenada_do_ponto', '3S')]
  fatos.constatacoes = [F('foto_das_09h20', 'pasto', { registro: 'r1' })]
  fatos.conclusoes = [F('nota_das_10h00_posta_nesta_secao_pelo_fiscal', 'gado', { registro: 'r9' })]
  const copia = structuredClone(fatos)
  const r = redistribuir(fatos, {
    'CONCLUSÃO': { papel: 'conclusoes', recebe: ['foto', 'car'] },
    'LOCAL': { papel: 'localizacao' },
    'METODOLOGIA': { papel: 'escritorio' },
  })
  assert.deepEqual(r.conclusoes.map((f) => f.chave), ['car_do_imovel', 'foto_das_09h20', 'nota_das_10h00_posta_nesta_secao_pelo_fiscal'])
  assert.deepEqual(r.localizacao, fatos.localizacao)
  assert.deepEqual(r.objetivo, fatos.objetivo)
  assert.deepEqual(r.constatacoes, fatos.constatacoes)
  assert.deepEqual(fatos, copia)
})

test('redistribuir: o mesmo CAR de duas ocorrências diferentes não é repetição', () => {
  const fatos = vazio()
  fatos.objetivo = [F('car_do_imovel', 'PA-1', { ocorrencia: 'a' }), F('car_do_imovel', 'PA-1', { ocorrencia: 'b' })]
  const r = redistribuir(fatos, { 'X': { papel: 'localizacao', recebe: ['car'] } })
  assert.equal(r.localizacao.length, 2)
})

// ------------------------------------------------------------ uniaoDeFatos --

test('uniaoDeFatos: sem repetir, e a descrição da IA logo depois da foto', () => {
  const fatos = vazio()
  fatos.objetivo = [F('car_do_imovel', 'PA-1')]
  fatos.localizacao = [F('car_do_imovel', 'PA-1')]
  fatos.constatacoes = [F('foto_das_09h20', 'pasto', { registro: 'r1' }), F('foto_das_09h30', 'rio', { registro: 'r2' }), F('nota_de_campo_da_ficha', 'gado')]
  const u = uniaoDeFatos(fatos, { r1: '  Pasto recém-formado com tocos queimados. ', r9: 'outra' })
  assert.deepEqual(u.map((f) => f.chave), ['car_do_imovel', 'foto_das_09h20', 'foto_das_09h20_vista_pela_ia', 'foto_das_09h30', 'nota_de_campo_da_ficha'])
  assert.deepEqual(u[2], { chave: 'foto_das_09h20_vista_pela_ia', valor: 'Pasto recém-formado com tocos queimados.', procedencia: 'leu',
    de: 'descrição da foto feita pela IA', registro: 'r1', ocorrencia: 'a' })
})

// ---------------------------------------------------------- validarPlanoIA --

const CTX = { titulos: ['OBJETIVO', 'METODOLOGIA', 'DA VISTORIA', 'CONCLUSÃO'], nFatos: 6, fotos: ['f1', 'f2'], fatosDeCampo: [3, 4] }
const plano = (extra: Record<string, unknown> = {}) => ({
  caso: 'um', porque: 'uma ocorrência só',
  secoes: [
    { titulo: 'objetivo', papel: 'objetivo', fatos: [1], orientacao: 'curto' },
    { titulo: 'METODOLOGIA', papel: 'escritorio', fatos: [], orientacao: '' },
    { titulo: 'DA VISTORIA', papel: 'constatacoes', fatos: [3, 4], orientacao: 'em ordem de hora' },
    { titulo: 'CONCLUSÃO', papel: 'conclusoes', fatos: [5, 6], orientacao: '' },
  ],
  fotos: [{ id: 'f1', legenda: 'Pasto' }],
  alertas: [],
  ...extra,
})

test('validarPlanoIA feliz: título exato, nada a ajustar', () => {
  const r = validarPlanoIA(plano(), CTX)
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(r.ajustes, [])
  assert.equal(r.valor.secoes[0].titulo, 'OBJETIVO')
  assert.deepEqual(mapaDoPlano(r.valor)['DA VISTORIA'], { papel: 'constatacoes', porque: 'em ordem de hora' })
})

test('validarPlanoIA: cada recusa', () => {
  recusou(validarPlanoIA({}, CTX), /lista de seções/)
  recusou(validarPlanoIA(plano({ secoes: [{ titulo: 'OBJETIVO', papel: 'resumo', fatos: [] }] }), CTX), /não é um dos cinco/)
  recusou(validarPlanoIA(plano({ secoes: [
    { titulo: 'OBJETIVO', papel: 'conclusoes', fatos: [] }, { titulo: 'CONCLUSÃO', papel: 'conclusoes', fatos: [] }] }), CTX), /duas seções/)
  recusou(validarPlanoIA(plano({ secoes: [{ titulo: 'METODOLOGIA', papel: 'escritorio', fatos: [] }] }), CTX), /nenhuma seção/)
})

test('validarPlanoIA: título inexistente sai, fato fora da faixa sai, caso estranho vira "um", texto é cortado', () => {
  const p = plano({ caso: 'muitos', porque: 'p'.repeat(700) })
  p.secoes.push({ titulo: 'ANEXOS', papel: 'escritorio', fatos: [], orientacao: '' })
  p.secoes[3] = { titulo: 'CONCLUSÃO', papel: 'conclusoes', fatos: [5, 0, 7, 2.5, 6], orientacao: 'o'.repeat(700) }
  const r = validarPlanoIA(p, CTX)
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.valor.caso, 'um')
  assert.equal(r.valor.porque.length, 600)
  assert.equal(r.valor.secoes.length, 4)
  assert.deepEqual(r.valor.secoes[3].fatos, [5, 6])
  assert.equal(r.valor.secoes[3].orientacao.length, 600)
  assert.equal(r.ajustes.length, 3)
})

test('validarPlanoIA: foto de fora ou repetida sai, legenda vazia ganha a padrão, corta em 12', () => {
  const r = validarPlanoIA(plano({ fotos: [{ id: 'f1', legenda: '' }, { id: 'f1', legenda: 'de novo' }, { id: 'zz', legenda: 'x' }, { id: 'f2', legenda: 'Rio' }] }), CTX)
  assert.ok(r.ok)
  if (r.ok) {
    assert.deepEqual(r.valor.fotos, [{ id: 'f1', legenda: 'Registro fotográfico' }, { id: 'f2', legenda: 'Rio' }])
    assert.equal(r.ajustes.length, 3)
  }
  const muitas = Array.from({ length: 15 }, (_, i) => `f${i}`)
  const r2 = validarPlanoIA(plano({ fotos: muitas.map((id) => ({ id, legenda: id })) }), { ...CTX, fotos: muitas })
  assert.ok(r2.ok)
  if (r2.ok) { assert.equal(r2.valor.fotos.length, 12); assert.match(r2.ajustes.join(' '), /15 fotos/) }
})

test('⚠ validarPlanoIA: fato de campo que ninguém citou entra no fim das constatações', () => {
  const p = plano()
  p.secoes[2].fatos = [4]
  const r = validarPlanoIA(p, CTX)
  assert.ok(r.ok)
  if (r.ok) { assert.deepEqual(r.valor.secoes[2].fatos, [4, 3]); assert.match(r.ajustes[0], /constatações: 3/) }
  // citado só por seção de escritório não conta
  const q = plano()
  q.secoes[2].fatos = []
  q.secoes[1].fatos = [3, 4]
  const r2 = validarPlanoIA(q, CTX)
  assert.ok(r2.ok)
  if (r2.ok) assert.deepEqual(r2.valor.secoes[2].fatos, [3, 4])
  // sem constatações, só anota
  const s = plano()
  s.secoes.splice(2, 1)
  const r3 = validarPlanoIA(s, CTX)
  assert.ok(r3.ok)
  if (r3.ok) assert.match(r3.ajustes[0], /ficaram sem seção/)
})

test('validarPlanoIA: alerta com fato inválido perde o número; alerta sem texto sai', () => {
  const r = validarPlanoIA(plano({ alertas: [{ texto: 'Área diverge entre as ocorrências', fatos: [5, 99] }, { texto: '', fatos: [1] }] }), CTX)
  assert.ok(r.ok)
  if (r.ok) { assert.deepEqual(r.valor.alertas, [{ texto: 'Área diverge entre as ocorrências', fatos: [5] }]); assert.equal(r.ajustes.length, 2) }
})

test('fatosDoPlano: os fatos da seção daquele papel, na ordem citada', () => {
  const r = validarPlanoIA(plano(), CTX)
  assert.ok(r.ok)
  if (!r.ok) return
  const uniao = [1, 2, 3, 4, 5, 6].map((n) => F(`f${n}`))
  r.valor.secoes[2].fatos = [4, 3, 9]
  assert.deepEqual(fatosDoPlano(r.valor, 'constatacoes', uniao).map((f) => f.chave), ['f4', 'f3'])
  assert.deepEqual(fatosDoPlano(r.valor, 'localizacao', uniao), [])
})
