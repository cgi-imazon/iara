import JSZip from 'jszip'
import {
  baixarEvidencia,
  registrarAuditoria,
  registrosParaPacote,
  registrosParaPacoteOcorrencia,
} from './dados'
import {
  limpo,
  montarPacoteDeOcorrencias,
  montarPastaDeRegistros,
  type OcorrenciaParaPacote,
  type ResultadoPacote,
  type ResultadoPacoteOcorrencias,
} from './pacoteEvidencias'

export type { OcorrenciaParaPacote, ResultadoPacote, ResultadoPacoteOcorrencias }

// Pacote de evidências: busca os registros, registra a auditoria e entrega o
// zip ao disco. A montagem das pastas (manifesto, leia-me, notas) mora em
// pacoteEvidencias.ts, sem rede, para o teste em node conseguir conferir.
//
// Dentro do pacote de um alerta cada ocorrência é uma pasta, porque a linha
// do tempo é o que o julgador lê para entender por que houve autuação, e
// achatar as idas destrói isso. O pacote em lote da lista é por OCORRÊNCIA
// (08/10): uma pasta por ocorrência marcada.

// O que o pacote precisa saber do alerta. `Prioritario` satisfaz isto; a lista
// de ocorrências também consegue montar a partir do que tem na linha.
export type AlertaParaPacote = {
  alerta_id: number
  classe?: string | null
  data_alerta?: string | null
}

function cabecalhoDoAlerta(alerta: AlertaParaPacote): string[] {
  return [
    `Pacote de evidencias do alerta ${alerta.alerta_id}`,
    `Classe: ${alerta.classe ?? 'nao informada'}, detectado em ${alerta.data_alerta ?? 'sem data'}`,
  ]
}

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  URL.revokeObjectURL(url)
}

export async function baixarPacoteDeEvidencias(
  alerta: AlertaParaPacote,
  municipio: string,
): Promise<ResultadoPacote> {
  const registros = await registrosParaPacote(alerta.alerta_id)
  if (registros.length === 0) {
    throw new Error(
      'As ocorrências deste alerta ainda não têm nenhum registro anexado (foto, áudio, ponto ou nota); não há o que exportar.',
    )
  }

  const zip = new JSZip()
  const raiz = `alerta-${alerta.alerta_id}_${limpo(municipio, 24)}`
  const r = await montarPastaDeRegistros(zip, raiz, cabecalhoDoAlerta(alerta), municipio, registros, baixarEvidencia)
  const blob = await zip.generateAsync({ type: 'blob' })

  // A exportação é registrada ANTES de o arquivo chegar ao disco, e se o log
  // falhar o download não acontece. É o momento em que PII de terceiros (placa,
  // motorista, rosto) deixa a plataforma, e é o que o TdR §12 quer ver.
  await registrarAuditoria('exportacao', 'alerta', String(alerta.alerta_id), {
    ocorrencias: r.ocorrencias,
    arquivos: r.arquivos,
    registros_sem_arquivo: r.semArquivo,
    arquivos_faltando: r.faltaram,
    municipio,
  })

  baixar(blob, `${raiz}.zip`)
  return r
}

// Pacote de UMA ocorrência, com ou sem alerta (pedido de Paragominas, 04/09:
// a ocorrência de campo de 01/09, sem alerta, não tinha como sair da web).
export async function baixarPacoteDeOcorrencia(
  ocorrenciaId: string,
  municipio: string,
): Promise<ResultadoPacote> {
  const registros = await registrosParaPacoteOcorrencia(ocorrenciaId)
  if (registros.length === 0) {
    throw new Error(
      'Esta ocorrência ainda não tem nenhum registro anexado (foto, áudio, ponto ou nota); não há o que exportar.',
    )
  }

  const zip = new JSZip()
  const dia = (registros[0].ocorrencia_criada_em ?? '').slice(0, 10)
  const raiz = `ocorrencia-${dia}_${limpo(municipio, 24)}`
  const cabecalho = [`Pacote de evidencias de uma ocorrencia registrada em campo`]
  const r = await montarPastaDeRegistros(zip, raiz, cabecalho, municipio, registros, baixarEvidencia)
  const blob = await zip.generateAsync({ type: 'blob' })

  // Mesmo invariante dos pacotes por alerta: auditoria antes do disco.
  await registrarAuditoria('exportacao', 'ocorrencia', ocorrenciaId, {
    ocorrencias: r.ocorrencias,
    arquivos: r.arquivos,
    registros_sem_arquivo: r.semArquivo,
    arquivos_faltando: r.faltaram,
    municipio,
  })

  baixar(blob, `${raiz}.zip`)
  return r
}

// Várias ocorrências num zip só, uma pasta por ocorrência (a lista de
// Ocorrências, 08/10). Substitui o pacote em lote por alerta, que deixava de
// fora a ocorrência sem alerta e juntava numa pasta só as idas do mesmo caso.
// Uma ocorrência sozinha sai igual ao botão da ficha.
export async function baixarPacoteDeOcorrencias(
  ocorrencias: OcorrenciaParaPacote[],
  municipio: string,
): Promise<ResultadoPacoteOcorrencias> {
  if (ocorrencias.length === 0) throw new Error('Nenhuma ocorrência marcada.')
  if (ocorrencias.length === 1) {
    const id = ocorrencias[0].ocorrencia_id
    const r = await baixarPacoteDeOcorrencia(id, municipio)
    return { ...r, raiz: '', exportadas: [id], semRegistro: [] }
  }

  const zip = new JSZip()
  const total = await montarPacoteDeOcorrencias(
    zip,
    ocorrencias,
    municipio,
    registrosParaPacoteOcorrencia,
    baixarEvidencia,
  )
  const blob = await zip.generateAsync({ type: 'blob' })

  // Mesmo invariante dos outros pacotes: log de auditoria antes do disco, uma
  // linha por ocorrência exportada; se o log falhar, nada é baixado.
  for (const id of total.exportadas) {
    await registrarAuditoria('exportacao', 'ocorrencia', id, {
      municipio,
      pacote: total.raiz,
      ocorrencias_no_pacote: total.ocorrencias,
    })
  }

  baixar(blob, `${total.raiz}.zip`)
  return total
}
