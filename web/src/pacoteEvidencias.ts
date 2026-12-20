// Montagem do pacote de evidências, sem rede e sem navegador: recebe o zip,
// os registros e quem baixa cada arquivo, e escreve as pastas. Mora fora de
// evidencias.ts pelo mesmo motivo de motivos.ts e linhaDoTempo.ts: aquele
// arquivo puxa o Supabase, e o teste em node não consegue importá-lo. Quem
// busca registros, grava a auditoria e entrega o zip ao disco continua lá.
//
// Desde 23/08 (pedido de campo) cada pasta tem três arquivos:
// - manifesto.csv: SÓ a planilha, sem linha de comentário, para abrir limpa
//   no Excel;
// - leia-me.txt: o contexto e as contagens que antes poluíam o CSV;
// - notas-e-pontos.txt: os registros sem arquivo (ponto marcado e nota
//   escrita), legíveis sem planilha. Eles continuam no manifesto também: o
//   txt é leitura, o CSV é a lista completa.

import type JSZip from 'jszip'
import type { RegistroPacote } from './dados'

export type BaixarArquivo = (caminho: string) => Promise<Blob | ArrayBuffer | Uint8Array | null>

export type ResultadoPacote = {
  ocorrencias: number
  arquivos: number
  faltaram: number
  semArquivo: number
}

function doisDigitos(n: number) {
  return String(n).padStart(2, '0')
}

// Nome de pasta e arquivo sem acento, espaço ou barra. O pacote é aberto no
// Windows da secretaria, e caractere estranho em caminho vira arquivo que não
// abre, ou nome truncado em silêncio.
export function limpo(texto: string, max = 40) {
  return (
    texto
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, max) || 'sem-titulo'
  )
}

function extensao(caminho: string) {
  const m = caminho.match(/\.([a-zA-Z0-9]{2,5})$/)
  return m ? m[1].toLowerCase() : 'bin'
}

function csv(valor: unknown) {
  const t = valor == null ? '' : String(valor)
  // Célula iniciada por um destes vira fórmula no Excel. Mesma proteção da
  // planilha, com a mesma exceção: número negativo não é fórmula, e latitude
  // no Pará é sempre negativa.
  const perigosa = /^[=+@\t\r]/.test(t) || (t.startsWith('-') && !/^-?[\d.]+$/.test(t))
  return `"${(perigosa ? `'${t}` : t).replace(/"/g, '""')}"`
}

function agoraEmBelem() {
  return `${new Date().toLocaleString('pt-BR', { timeZone: 'America/Belem' })} (hora de Belem)`
}

const COLUNAS = [
  'ocorrencia',
  'ocorrencia_criada_em',
  'tipo',
  'arquivo_no_pacote',
  'sha256',
  'lat',
  'lon',
  'precisao_m',
  'capturado_em',
  'autor',
  'matricula',
  'texto',
]

function coordenada(r: RegistroPacote) {
  if (r.lat == null || r.lon == null) return 'sem coordenada'
  const precisao = r.precisao_m != null ? ` (precisao ${Math.round(r.precisao_m)} m)` : ''
  return `${r.lat}, ${r.lon}${precisao}`
}

// Monta UMA pasta do pacote (a de um alerta, ou a de uma ocorrência) dentro
// do zip e devolve as contagens. O cabeçalho do leia-me vem do chamador
// porque a ocorrência sem alerta (Paragominas, 01/09) não tem classe nem data
// de detecção para afirmar. Não registra auditoria nem baixa o zip.
//
// Por padrão cada ocorrência ganha uma subpasta numerada (o pacote do alerta
// junta várias). Com `ocorrenciaUnica`, a pasta já É a da ocorrência e os
// arquivos ficam direto nela, sem um nível a mais que repetiria o nome.
// pontos.geojson (APP-07 do Imazon, 19/09: "exportar os pontos em formato
// nativo do QGIS"). GeoJSON abre no QGIS arrastando o arquivo, sem conversão;
// cada registro com coordenada vira um ponto, com a pasta da ocorrência, o
// tipo, a hora e o hash para casar com o manifesto. Coordenada 0,0 é
// localização vazia do Android (ver ponto.ts) e fica de fora.
export function pontosEmGeojson(itens: { pasta: string; registro: RegistroPacote }[]) {
  const features = itens
    .filter(({ registro: r }) => r.lat != null && r.lon != null && !(r.lat === 0 && r.lon === 0))
    .map(({ pasta, registro: r }) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [r.lon as number, r.lat as number] },
      properties: {
        ocorrencia: pasta,
        tipo: r.tipo,
        nome: r.tipo === 'ponto' ? r.texto : null,
        capturado_em: r.capturado_em,
        precisao_m: r.precisao_m,
        autor: r.autor,
        matricula: r.matricula,
        texto: r.texto,
        sha256: r.hash_sha256,
      },
    }))
  return { type: 'FeatureCollection' as const, features }
}

export async function montarPastaDeRegistros(
  zip: JSZip,
  raiz: string,
  cabecalho: string[],
  municipio: string,
  registros: RegistroPacote[],
  baixarArquivo: BaixarArquivo,
  ocorrenciaUnica?: string,
): Promise<ResultadoPacote> {
  const linhas = [COLUNAS.map(csv).join(';')]
  const notas: string[] = []

  // A ordem vem do banco (ocorrência, depois hora da captura), então basta
  // numerar as pastas na ordem em que as ocorrências aparecem.
  const pastaDe = new Map<string, string>()
  const contadorDe = new Map<string, Record<string, number>>()
  let arquivos = 0
  let faltaram = 0
  let semArquivo = 0

  for (const r of registros) {
    if (!pastaDe.has(r.ocorrencia_id)) {
      const n = doisDigitos(pastaDe.size + 1)
      const dia = (r.ocorrencia_criada_em ?? '').slice(0, 10)
      pastaDe.set(
        r.ocorrencia_id,
        ocorrenciaUnica ?? `ocorrencia-${n}_${dia}_${limpo(r.ocorrencia_titulo ?? '')}`,
      )
      contadorDe.set(r.ocorrencia_id, {})
    }
    const pasta = pastaDe.get(r.ocorrencia_id)!
    const contador = contadorDe.get(r.ocorrencia_id)!

    let arquivo = ''
    if (r.caminho_armazenamento) {
      const bytes = await baixarArquivo(r.caminho_armazenamento)
      if (bytes) {
        contador[r.tipo] = (contador[r.tipo] ?? 0) + 1
        arquivo = `${r.tipo}-${doisDigitos(contador[r.tipo])}.${extensao(r.caminho_armazenamento)}`
        zip.file(ocorrenciaUnica ? `${raiz}/${arquivo}` : `${raiz}/${pasta}/${arquivo}`, bytes)
        arquivos++
      } else {
        // Arquivo que não veio não pode sumir do manifesto. Some do pacote e
        // fica declarado, senão o pacote afirma uma completude que não tem.
        arquivo = 'NAO FOI POSSIVEL BAIXAR'
        faltaram++
      }
    } else {
      // Ponto e nota não têm binário e são metade dos registros. Sem o
      // manifesto (e o txt) eles não existiriam no pacote.
      semArquivo++
      notas.push(
        [
          `[${pasta}]`,
          `tipo: ${r.tipo}`,
          `capturado em: ${r.capturado_em}`,
          `coordenada: ${coordenada(r)}`,
          r.autor ? `autor: ${r.autor}${r.matricula ? ` (matricula ${r.matricula})` : ''}` : null,
          r.texto ? `texto: ${r.texto}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      )
    }

    linhas.push(
      [
        pasta,
        r.ocorrencia_criada_em,
        r.tipo,
        arquivo,
        r.hash_sha256 ?? '',
        r.lat ?? '',
        r.lon ?? '',
        r.precisao_m ?? '',
        r.capturado_em,
        r.autor ?? '',
        r.matricula ?? '',
        r.texto ?? '',
      ]
        .map(csv)
        .join(';'),
    )
  }

  const leiaMe = [
    ...cabecalho,
    `Municipio: ${municipio}`,
    `Ocorrencias incluidas: ${pastaDe.size}`,
    `Arquivos no pacote: ${arquivos}`,
    `Registros sem arquivo (ponto e nota): ${semArquivo}, listados em notas-e-pontos.txt e no manifesto`,
    `Arquivos que nao puderam ser baixados: ${faltaram}`,
    `Exportado em ${agoraEmBelem()}`,
    '',
    'manifesto.csv e a lista completa dos registros, um por linha, para abrir em planilha.',
    'O sha256 foi calculado no aparelho no momento da captura. Conferir o arquivo',
    'do pacote contra ele prova que nao houve alteracao depois.',
    'pontos.geojson tem cada registro com coordenada como ponto: abre no QGIS',
    'arrastando o arquivo para o mapa.',
  ].join('\n')

  zip.file(`${raiz}/leia-me.txt`, `${leiaMe}\n`)
  // BOM, senão o Excel do Windows lê acento errado. Mesma decisão da planilha.
  zip.file(`${raiz}/manifesto.csv`, `﻿${linhas.join('\n')}\n`)
  if (notas.length > 0) {
    zip.file(`${raiz}/notas-e-pontos.txt`, `${notas.join('\n\n')}\n`)
  }
  const pontos = pontosEmGeojson(registros.map((r) => ({ pasta: pastaDe.get(r.ocorrencia_id)!, registro: r })))
  if (pontos.features.length > 0) zip.file(`${raiz}/pontos.geojson`, JSON.stringify(pontos))

  return { ocorrencias: pastaDe.size, arquivos, faltaram, semArquivo }
}

// ---------------------------------------------- pacote de várias ocorrências

// O que o pacote precisa saber de cada ocorrência. A linha da lista
// (`Diligencia`) já satisfaz isto.
export type OcorrenciaParaPacote = {
  ocorrencia_id: string
  criado_em?: string | null
  categoria?: string | null
  alerta_id?: number | null
  classe_alerta?: string | null
}

export type ResultadoPacoteOcorrencias = ResultadoPacote & {
  raiz: string
  // Ocorrências exportadas (com pelo menos um registro), pelo id.
  exportadas: string[]
  // Marcadas sem nenhum registro: ficam fora do zip e declaradas no leia-me.
  semRegistro: string[]
}

// Dia da ocorrência no relógio de Belém, que é o do fiscal: das 21h à
// meia-noite no Pará o UTC já virou o dia seguinte.
function diaEmBelem(iso: string | null | undefined) {
  if (!iso) return 'sem-data'
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return 'sem-data'
  return t.toLocaleDateString('en-CA', { timeZone: 'America/Belem' })
}

// Nome legível e único de cada pasta: dia de criação no aparelho, categoria
// sem acento e, se houver, o alerta (`2026-10-07_desmatamento_alerta-292`).
// Duas ocorrências do mesmo dia, categoria e alerta são comuns (duas idas ao
// mesmo caso): a segunda ganha um pedaço do id, que é o que as distingue.
export function nomesDasPastas(ocorrencias: OcorrenciaParaPacote[]): Map<string, string> {
  const base = (o: OcorrenciaParaPacote) =>
    [
      diaEmBelem(o.criado_em),
      o.categoria ? limpo(o.categoria, 32) : 'sem-categoria',
      o.alerta_id != null ? `alerta-${o.alerta_id}` : null,
    ]
      .filter(Boolean)
      .join('_')
  const usados = new Set<string>()
  const nomes = new Map<string, string>()
  for (const o of ocorrencias) {
    if (nomes.has(o.ocorrencia_id)) continue
    let nome = base(o)
    // O id é único, então no pior caso o id inteiro desempata.
    const id = limpo(o.ocorrencia_id, 64)
    for (let n = 6; usados.has(nome) && n <= id.length + 1; n += 2) nome = `${base(o)}_${id.slice(0, n)}`
    usados.add(nome)
    nomes.set(o.ocorrencia_id, nome)
  }
  return nomes
}

function cabecalhoDaOcorrencia(o: OcorrenciaParaPacote): string[] {
  return [
    `Pacote de evidencias de uma ocorrencia`,
    `Categoria: ${o.categoria ?? 'sem categoria'}`,
    o.alerta_id != null
      ? `Alerta ligado: ${o.alerta_id}${o.classe_alerta ? ` (${o.classe_alerta})` : ''}`
      : 'Sem alerta associado (registrada em campo)',
  ]
}

// Várias ocorrências num zip só, uma pasta por OCORRÊNCIA (pedido do Flávio,
// 08/10: a entidade central é a ocorrência, não o alerta). Cada pasta tem
// manifesto, leia-me e notas próprios, como se tivesse sido baixada sozinha;
// a raiz tem um leia-me com a lista. Ocorrência marcada sem registro não
// quebra o pacote: fica declarada no leia-me da raiz e no resultado.
//
// Não grava auditoria nem baixa: devolve o zip montado para quem chama, que
// registra a exportação ANTES de entregar o arquivo.
export async function montarPacoteDeOcorrencias(
  zip: JSZip,
  ocorrencias: OcorrenciaParaPacote[],
  municipio: string,
  buscarRegistros: (ocorrenciaId: string) => Promise<RegistroPacote[]>,
  baixarArquivo: BaixarArquivo,
): Promise<ResultadoPacoteOcorrencias> {
  const unicas = ocorrencias.filter((o, i) => ocorrencias.findIndex((x) => x.ocorrencia_id === o.ocorrencia_id) === i)
  const raiz = `pacote-${unicas.length}-ocorrencias_${limpo(municipio, 24)}`
  const nomes = nomesDasPastas(unicas)
  const total: ResultadoPacoteOcorrencias = {
    ocorrencias: 0,
    arquivos: 0,
    faltaram: 0,
    semArquivo: 0,
    raiz,
    exportadas: [],
    semRegistro: [],
  }
  const resumo: string[] = []
  const vazias: string[] = []
  const todosOsPontos: { pasta: string; registro: RegistroPacote }[] = []

  for (const o of unicas) {
    const nome = nomes.get(o.ocorrencia_id)!
    const alerta = o.alerta_id != null ? `alerta ${o.alerta_id}` : 'sem alerta'
    const registros = await buscarRegistros(o.ocorrencia_id)
    if (registros.length === 0) {
      total.semRegistro.push(o.ocorrencia_id)
      vazias.push(`${nome} (${alerta})`)
      continue
    }
    const r = await montarPastaDeRegistros(
      zip,
      `${raiz}/${nome}`,
      cabecalhoDaOcorrencia(o),
      municipio,
      registros,
      baixarArquivo,
      nome,
    )
    todosOsPontos.push(...registros.map((registro) => ({ pasta: nome, registro })))
    total.ocorrencias++
    total.arquivos += r.arquivos
    total.faltaram += r.faltaram
    total.semArquivo += r.semArquivo
    total.exportadas.push(o.ocorrencia_id)
    resumo.push(
      `${nome}: ${alerta}, ${r.arquivos} arquivo(s)` +
        (r.semArquivo > 0 ? `, ${r.semArquivo} registro(s) sem arquivo` : '') +
        (r.faltaram > 0 ? `, ${r.faltaram} nao baixado(s)` : ''),
    )
  }

  if (total.ocorrencias === 0) {
    throw new Error('Nenhuma das ocorrências marcadas tem registro de campo (foto, áudio, ponto ou nota) para exportar.')
  }

  zip.file(
    `${raiz}/leia-me.txt`,
    [
      `Pacote de evidencias de ${total.ocorrencias} ocorrencia(s)`,
      `Municipio: ${municipio}`,
      `Exportado em ${agoraEmBelem()}`,
      '',
      'Uma pasta por ocorrencia: dia em que foi criada no aparelho, categoria e',
      'o alerta ligado, quando ha.',
      '',
      ...resumo,
      ...(vazias.length > 0
        ? ['', 'Marcadas sem nenhum registro de campo (fora do pacote):', ...vazias]
        : []),
      '',
      'Cada pasta tem manifesto.csv, leia-me.txt e, quando ha ponto ou nota,',
      'notas-e-pontos.txt proprios.',
      'pontos.geojson, nesta pasta, junta os pontos de todas as ocorrencias:',
      'abre no QGIS arrastando o arquivo para o mapa.',
    ].join('\n') + '\n',
  )
  const pontos = pontosEmGeojson(todosOsPontos)
  if (pontos.features.length > 0) zip.file(`${raiz}/pontos.geojson`, JSON.stringify(pontos))

  return total
}
