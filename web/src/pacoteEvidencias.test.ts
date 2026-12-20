// Testes do pacote de várias ocorrências (pacoteEvidencias.ts): uma pasta por
// ocorrência, nome legível e único, e a marcada sem registro declarada no
// leia-me da raiz sem quebrar o pacote. Sem rede: os registros e os arquivos
// vêm de funções falsas.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import JSZip from 'jszip'
import type { RegistroPacote } from './dados'
import { montarPacoteDeOcorrencias, nomesDasPastas, pontosEmGeojson, type OcorrenciaParaPacote } from './pacoteEvidencias.ts'

function registro(ocorrencia_id: string, tipo: string, caminho: string | null): RegistroPacote {
  return {
    ocorrencia_id,
    ocorrencia_titulo: 'Ocorrência 07/10 14:32',
    ocorrencia_criada_em: '2026-10-07T17:32:00Z',
    registro_id: `${ocorrencia_id}-${tipo}-${caminho ?? 'nota'}`,
    tipo,
    texto: caminho ? null : 'cerca nova',
    caminho_armazenamento: caminho,
    hash_sha256: caminho ? 'abc' : null,
    lat: -3.1,
    lon: -47.3,
    precisao_m: 5,
    capturado_em: '2026-10-07T17:40:00Z',
    autor: 'Fiscal Teste',
    matricula: null,
  }
}

const OCS: OcorrenciaParaPacote[] = [
  { ocorrencia_id: 'aaaaaaaa-1111', criado_em: '2026-10-07T17:32:00Z', categoria: 'desmatamento', alerta_id: 292 },
  // Mesmo dia, categoria e alerta: a pasta precisa de desempate.
  { ocorrencia_id: 'bbbbbbbb-2222', criado_em: '2026-10-07T18:00:00Z', categoria: 'desmatamento', alerta_id: 292 },
  // Sem alerta, categoria com acento, e já 7/10 no UTC mas 6/10 em Belém.
  { ocorrencia_id: 'cccccccc-3333', criado_em: '2026-10-07T01:00:00Z', categoria: 'Extração de areia', alerta_id: null },
  // Marcada sem nenhum registro.
  { ocorrencia_id: 'dddddddd-4444', criado_em: '2026-10-05T12:00:00Z', categoria: null, alerta_id: null },
]

test('nomes das pastas: dia de Belém, categoria sem acento, alerta só se houver, únicos', () => {
  const nomes = nomesDasPastas(OCS)
  assert.equal(nomes.get('aaaaaaaa-1111'), '2026-10-07_desmatamento_alerta-292')
  assert.equal(nomes.get('bbbbbbbb-2222'), '2026-10-07_desmatamento_alerta-292_bbbbbb')
  assert.equal(nomes.get('cccccccc-3333'), '2026-10-06_extracao-de-areia')
  assert.equal(nomes.get('dddddddd-4444'), '2026-10-05_sem-categoria')
  assert.equal(new Set(nomes.values()).size, OCS.length)
})

test('pacote de ocorrências: uma pasta por ocorrência, vazia declarada no leia-me da raiz', async () => {
  const registros: Record<string, RegistroPacote[]> = {
    'aaaaaaaa-1111': [registro('aaaaaaaa-1111', 'foto', 'x/a1.jpg'), registro('aaaaaaaa-1111', 'nota', null)],
    'bbbbbbbb-2222': [registro('bbbbbbbb-2222', 'foto', 'x/b1.jpg'), registro('bbbbbbbb-2222', 'audio', 'x/falha.m4a')],
    'cccccccc-3333': [registro('cccccccc-3333', 'foto', 'x/c1.jpg')],
  }
  const zip = new JSZip()
  const r = await montarPacoteDeOcorrencias(
    zip,
    OCS,
    'Paragominas',
    async (id) => registros[id] ?? [],
    async (caminho) => (caminho.includes('falha') ? null : new Uint8Array([1, 2, 3])),
  )

  assert.equal(r.raiz, 'pacote-4-ocorrencias_paragominas')
  assert.equal(r.ocorrencias, 3)
  assert.equal(r.arquivos, 3)
  assert.equal(r.faltaram, 1)
  assert.equal(r.semArquivo, 1)
  assert.deepEqual(r.exportadas, ['aaaaaaaa-1111', 'bbbbbbbb-2222', 'cccccccc-3333'])
  assert.deepEqual(r.semRegistro, ['dddddddd-4444'])

  const arquivos = Object.keys(zip.files).filter((k) => !zip.files[k].dir).sort()
  const raiz = r.raiz
  assert.deepEqual(arquivos, [
    `${raiz}/2026-10-06_extracao-de-areia/foto-01.jpg`,
    `${raiz}/2026-10-06_extracao-de-areia/leia-me.txt`,
    `${raiz}/2026-10-06_extracao-de-areia/manifesto.csv`,
    `${raiz}/2026-10-06_extracao-de-areia/pontos.geojson`,
    `${raiz}/2026-10-07_desmatamento_alerta-292/foto-01.jpg`,
    `${raiz}/2026-10-07_desmatamento_alerta-292/leia-me.txt`,
    `${raiz}/2026-10-07_desmatamento_alerta-292/manifesto.csv`,
    `${raiz}/2026-10-07_desmatamento_alerta-292/notas-e-pontos.txt`,
    `${raiz}/2026-10-07_desmatamento_alerta-292/pontos.geojson`,
    `${raiz}/2026-10-07_desmatamento_alerta-292_bbbbbb/foto-01.jpg`,
    `${raiz}/2026-10-07_desmatamento_alerta-292_bbbbbb/leia-me.txt`,
    `${raiz}/2026-10-07_desmatamento_alerta-292_bbbbbb/manifesto.csv`,
    `${raiz}/2026-10-07_desmatamento_alerta-292_bbbbbb/pontos.geojson`,
    `${raiz}/leia-me.txt`,
    `${raiz}/pontos.geojson`,
  ])

  const leiaMe = await zip.file(`${raiz}/leia-me.txt`)!.async('string')
  assert.match(leiaMe, /2026-10-07_desmatamento_alerta-292: alerta 292, 1 arquivo\(s\), 1 registro\(s\) sem arquivo/)
  assert.match(leiaMe, /2026-10-06_extracao-de-areia: sem alerta, 1 arquivo\(s\)/)
  assert.match(leiaMe, /_bbbbbb: alerta 292, 1 arquivo\(s\), 1 nao baixado/)
  assert.match(leiaMe, /fora do pacote\):\n2026-10-05_sem-categoria \(sem alerta\)/)

  // O manifesto da pasta diz a ocorrência pelo nome da própria pasta, e o
  // arquivo que não veio fica declarado.
  const manifesto = await zip.file(`${raiz}/2026-10-07_desmatamento_alerta-292_bbbbbb/manifesto.csv`)!.async('string')
  assert.match(manifesto, /"2026-10-07_desmatamento_alerta-292_bbbbbb";.*"audio";"NAO FOI POSSIVEL BAIXAR"/)
})

test('pacote de ocorrências: nenhuma com registro é erro, não zip vazio', async () => {
  await assert.rejects(
    montarPacoteDeOcorrencias(new JSZip(), OCS.slice(3), 'Paragominas', async () => [], async () => null),
    /Nenhuma das ocorrências marcadas/,
  )
})

test('pontos.geojson: um ponto por registro com coordenada, 0,0 e sem coordenada ficam fora', () => {
  const ponto = { ...registro('aaaaaaaa-1111', 'ponto', null), texto: 'porteira' }
  const nulo = { ...registro('aaaaaaaa-1111', 'foto', 'x/z.jpg'), lat: 0, lon: 0 }
  const sem = { ...registro('aaaaaaaa-1111', 'nota', null), lat: null, lon: null }
  const fc = pontosEmGeojson([ponto, nulo, sem].map((registro) => ({ pasta: 'p1', registro })))
  assert.equal(fc.features.length, 1)
  assert.deepEqual(fc.features[0].geometry.coordinates, [-47.3, -3.1])
  assert.equal(fc.features[0].properties.nome, 'porteira')
  assert.equal(fc.features[0].properties.ocorrencia, 'p1')
})

test('pacote de ocorrências: pontos.geojson na raiz e em cada pasta', async () => {
  const registros: Record<string, RegistroPacote[]> = {
    'aaaaaaaa-1111': [registro('aaaaaaaa-1111', 'foto', 'x/a1.jpg')],
    'cccccccc-3333': [registro('cccccccc-3333', 'ponto', null)],
  }
  const zip = new JSZip()
  const r = await montarPacoteDeOcorrencias(zip, OCS.slice(0, 3), 'Paragominas', async (id) => registros[id] ?? [], async () => new Uint8Array([1]))
  const raiz = JSON.parse(await zip.file(`${r.raiz}/pontos.geojson`)!.async('string'))
  assert.equal(raiz.features.length, 2)
  assert.ok(zip.file(`${r.raiz}/2026-10-07_desmatamento_alerta-292/pontos.geojson`))
})
