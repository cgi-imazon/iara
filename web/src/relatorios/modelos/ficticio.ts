// Duas ocorrências FICTÍCIAS e plausíveis em Tailândia, para os testes, a
// prévia (`previa.html`) e a página de comparação. Nomes, CPF, endereços,
// números e coordenadas são inventados; as fotos foram desenhadas pelo mesmo
// gerador da semente local (`supabase/semear-local-arquivos.py`).
//
// A prosa abaixo foi escrita à mão no jeito do guia do redator, para mostrar
// o papel preenchido sem chamar IA nenhuma.
//
// ⚠ Só o que o aplicativo de fato coleta numa ocorrência real (13/10/2026):
// a prévia "preenchido" tem que ser honesta, e o que sobra amarelo é o que o
// escritório vai digitar. Por isso não há ordem de fiscalização (a coluna
// existe desde a 0011, mas nem o aplicativo nem a web escrevem nela) nem
// número do relatório (o banco não numera relatório). A prosa só usa os
// fatos daqui; o que o papel pede e o app não sabe fica como [lacuna].

import type { Pacote } from '../razao.ts'
import type { Contexto } from './dados.ts'
import type { FotoEntrada, ProsaEntrada } from './resolver.ts'

const O1 = 'f1c71c10-0000-4000-8000-000000000001'
const O2 = 'f1c71c10-0000-4000-8000-000000000002'
const autor1 = { nome: 'Joel Carvalho', matricula: '10.211' }
const autor2 = { nome: 'Rita Nogueira', matricula: '10.198' }

export const pacoteFicticio: Pacote = {
  ocorrencias: [
    { id: O1, titulo: null, ordem_fiscalizacao: null, alerta_id: 4471203, cod_imovel: 'PA-1508126-3F2A9C0D41B7465E8A1C2D3E4F5A6B7C', criado_em_dispositivo: '2026-06-04T12:05:00Z', autor: autor1 },
    { id: O2, titulo: null, ordem_fiscalizacao: null, alerta_id: 4471588, cod_imovel: null, criado_em_dispositivo: '2026-06-04T13:50:00Z', autor: autor2 },
  ],
  constatacoes: [
    { ocorrencia_id: O1, descricao: 'Derrubada recente, galhada em leiras, sem máquina no local.', tipo_dano: 'desmatamento', area_estimada_ha: 3.2, endereco: 'Vicinal do Km 12, Colônia Nova Esperança, zona rural', bairro: null, cep: null, lonlat: [-48.912345, -2.951234], criado_em_dispositivo: '2026-06-04T12:20:00Z' },
    { ocorrencia_id: O2, descricao: 'Queima recente, troncos carbonizados, ocupante presente.', tipo_dano: 'queimada', area_estimada_ha: 5.8, endereco: 'Estrada do Arraial, Gleba Tauá, zona rural', bairro: null, cep: null, lonlat: [-48.874321, -2.987654], criado_em_dispositivo: '2026-06-04T14:05:00Z' },
  ],
  registros: [
    // O áudio da saída, gravado na sede: não conta como chegada ao local.
    { id: 'r-audio-sede', ocorrencia_id: O1, tipo: 'audio', capturado_em: '2026-06-04T09:54:00Z', lonlat: [-48.9469, -2.9461], origem_coordenada: 'registro' },
    { id: 'r-foto-1', ocorrencia_id: O1, tipo: 'foto', texto: 'Área com supressão recente de vegetação nativa', capturado_em: '2026-06-04T12:21:00Z', lonlat: [-48.912345, -2.951234], origem_coordenada: 'camera' },
    { id: 'r-foto-2', ocorrencia_id: O1, tipo: 'foto', texto: 'Leiras de galhada na área desmatada', capturado_em: '2026-06-04T12:38:00Z', lonlat: [-48.913002, -2.952011], origem_coordenada: 'camera' },
    { id: 'r-nota-1', ocorrencia_id: O1, tipo: 'nota', texto: 'Ninguém no local. Vizinho diz que a derrubada foi há duas semanas.', capturado_em: '2026-06-04T12:45:00Z', lonlat: [-48.912400, -2.951300], origem_coordenada: 'registro' },
    { id: 'r-foto-3', ocorrencia_id: O2, tipo: 'foto', texto: 'Troncos carbonizados na área queimada', capturado_em: '2026-06-04T14:07:00Z', lonlat: [-48.874321, -2.987654], origem_coordenada: 'camera' },
    { id: 'r-foto-4', ocorrencia_id: O2, tipo: 'foto', texto: 'Solo exposto após a queima', capturado_em: '2026-06-04T14:19:00Z', lonlat: [-48.875010, -2.988120], origem_coordenada: 'camera' },
    { id: 'r-nota-2', ocorrencia_id: O2, tipo: 'nota', texto: 'Ocupante diz que pôs fogo para limpar o pasto.', capturado_em: '2026-06-04T14:25:00Z', lonlat: [-48.874400, -2.987700], origem_coordenada: 'registro' },
    { id: 'r-doc-1', ocorrencia_id: O2, tipo: 'documento', tipo_documento: 'auto_infracao', numero_documento: '0412/2026', capturado_em: '2026-06-04T14:30:00Z', lonlat: [-48.874400, -2.987700], origem_coordenada: 'registro' },
  ],
  autuados: [
    { ocorrencia_id: O2, nome: 'Raimundo Ferreira Lima', cpf_cnpj: '481.392.017-55', logradouro: 'Estrada do Arraial, s/n, Gleba Tauá', municipio: 'Tailândia' },
  ],
}

export const contextoFicticio: Contexto = { municipio: 'Tailândia', hoje: '2026-06-10T15:00:00Z' }

export const prosaFicticia: Record<string, ProsaEntrada> = {
  historico: { texto: 'No dia 4 de junho de 2026, os agentes de fiscalização desta Secretaria dirigiram-se aos endereços acima mencionados a fim de verificar em campo os alertas nº 4471203 e nº 4471588.' },
  descritivo: { texto: [
    'Por volta das 09h21min, os agentes de fiscalização chegaram ao primeiro local, na Vicinal do Km 12, Colônia Nova Esperança, com o objetivo de verificar o desmatamento apontado pelo alerta. Foi constatada supressão recente de vegetação nativa, com a galhada disposta em leiras, em área estimada pela equipe em 3,2 ha. Conforme registrado pela equipe, não havia ninguém no local, e um vizinho informou que a derrubada ocorreu cerca de duas semanas antes.',
    'Em seguida, por volta das 11h07min, a equipe deslocou-se à Estrada do Arraial, Gleba Tauá, onde encontrou área com vestígios de queima recente, troncos carbonizados e solo exposto, em área estimada em 5,8 ha. Segundo o relato registrado pela equipe, o ocupante informou que o fogo foi ateado para limpeza do pasto.',
    'A vistoria foi encerrada por volta das 11h30min.',
  ].join('\n\n') },
  conclusao: { texto: 'Diante do constatado na Estrada do Arraial, foi lavrado o Auto de Infração nº 0412/2026 em nome de Raimundo Ferreira Lima. Quanto ao primeiro local, na Vicinal do Km 12, onde ninguém foi encontrado, [encaminhamento].' },
}

/** As fotos das ocorrências, na ordem de hora. `src` diz onde a tela acha o
 *  arquivo (a prévia importa os .jpg; o teste lê do disco). */
export function fotosFicticias(src: (nome: string) => string): FotoEntrada[] {
  return pacoteFicticio.registros.filter((g) => g.tipo === 'foto').map((g, i) => ({
    id: g.id, src: src(`foto-${i + 1}.jpg`), largura: 800, altura: 600, legenda: g.texto ?? null,
    de: 'foto do aparelho, com hora e GPS', ocorrencia: g.ocorrencia_id,
  }))
}
