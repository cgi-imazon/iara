// O "expert": o pedido de redação de cada seção de prosa, montado do guia do
// redator do modelo (`Slot.guia`) e dos fatos que a seção recebe.
//
// A redação continua sendo a `redigir` da `relatorio-ia`, com as mesmas regras
// duras (só fatos, frase sem fato não existe, cada frase cita os números dos
// fatos que a sustentam: redacao-v2, `fontes.ts`). O guia entra num campo
// próprio, `guia`, e diz à IA o JEITO desta secretaria escrever esta seção:
// o que vai ali, extensão, tom, aberturas típicas, como citar, o que nunca
// escrever e trechos do papel original anonimizados. Sem `guia`, a função faz
// o que sempre fez.
//
// ⚠ Função pura: tem teste.

import type { Fato, SecaoDeProsa } from '../razao.ts'
import type { DadosDoApp } from './dados.ts'
import { formatar } from './formatos.ts'
import type { ChaveApp, Modelo } from './tipos.ts'

/** O teto do guia no pedido. A função corta de novo do lado dela. */
export const TETO_DO_GUIA = 6000

/** Como cada dado do aplicativo vira fato para a redação: a CHAVE diz o que
 *  ele é (a IA lê a chave como significado) e o valor sai como o texto
 *  corrido do papel escreve. */
const COMO_FATO: Record<ChaveApp, { chave: string; formato: string; sufixo?: string }> = {
  numero_relatorio: { chave: 'numero_do_relatorio', formato: 'texto' },
  data_inicio: { chave: 'data_da_inspecao', formato: 'data_extenso' },
  data_fim: { chave: 'data_do_ultimo_registro', formato: 'data_extenso' },
  hora_inicio: { chave: 'hora_de_chegada_ao_local', formato: 'hora_hmin' },
  hora_termino: { chave: 'hora_do_ultimo_registro_em_campo', formato: 'hora_hmin' },
  equipe: { chave: 'agentes_que_registraram', formato: 'lista_e' },
  local: { chave: 'endereco_do_local', formato: 'texto' },
  municipio: { chave: 'municipio_do_orgao', formato: 'texto' },
  coordenada: { chave: 'latitude_do_ponto', formato: 'latitude_gms' },
  car: { chave: 'car_do_imovel', formato: 'lista_e' },
  area_ha: { chave: 'area_estimada_total_na_ficha', formato: 'area', sufixo: ' ha' },
  categoria: { chave: 'categoria_da_ocorrencia', formato: 'lista_e' },
  ordem_fiscalizacao: { chave: 'ordem_de_fiscalizacao', formato: 'numeros' },
  alerta: { chave: 'alerta_que_originou', formato: 'numeros' },
  autuado_nome: { chave: 'nome_do_autuado', formato: 'lista_e' },
  autuado_cpf_cnpj: { chave: 'cpf_ou_cnpj_do_autuado', formato: 'lista_e' },
  autuado_endereco: { chave: 'endereco_do_autuado', formato: 'texto' },
  autos_de_infracao: { chave: 'auto_de_infracao_lavrado', formato: 'numeros' },
  termos_de_embargo: { chave: 'termo_de_embargo_lavrado', formato: 'numeros' },
  documentos_lavrados: { chave: 'documentos_lavrados_em_campo', formato: 'lista_e' },
  data_emissao: { chave: 'data_de_emissao', formato: 'data_extenso' },
  autor: { chave: 'autor_do_relatorio', formato: 'texto' },
  equipe_cargo: { chave: 'agentes_com_cargo', formato: 'lista_e' },
  turnos: { chave: 'turno_da_vistoria', formato: 'turnos' },
  autuado_pf: { chave: 'autuado_pessoa_fisica', formato: 'lista_e' },
  autuado_pj: { chave: 'autuado_pessoa_juridica', formato: 'lista_e' },
  equipe_matricula: { chave: 'agentes_com_matricula', formato: 'lista_e' },
  vistoria_em_campo: { chave: 'houve_vistoria_em_campo_com_fotos', formato: 'texto' },
  pontos: { chave: 'coordenadas_dos_pontos', formato: 'coordenadas_lon_lat_barra' },
  data_autuacao: { chave: 'data_da_autuacao', formato: 'data_curta' },
  auto_serie: { chave: 'serie_do_auto_de_infracao', formato: 'texto' },
  auto_valor: { chave: 'valor_da_multa_no_auto_em_reais', formato: 'reais' },
  termo_serie: { chave: 'serie_do_termo_de_embargo', formato: 'texto' },
  area_autuada: { chave: 'area_autuada', formato: 'area_numero', sufixo: ' ha' },
  area_embargada: { chave: 'area_embargada', formato: 'area_numero', sufixo: ' ha' },
  auto_artigo: { chave: 'artigo_do_auto_de_infracao', formato: 'texto' },
  autuado_logradouro: { chave: 'logradouro_do_autuado', formato: 'lista_e' },
  autuado_numero: { chave: 'numero_do_endereco_do_autuado', formato: 'lista_e' },
  autuado_bairro: { chave: 'bairro_do_autuado', formato: 'lista_e' },
  autuado_cidade: { chave: 'cidade_do_autuado', formato: 'lista_e' },
  autuado_cep: { chave: 'cep_do_autuado', formato: 'lista_e' },
  autuado_telefone: { chave: 'telefone_do_autuado', formato: 'lista_e' },
  autuado_email: { chave: 'email_do_autuado', formato: 'lista_e' },
  alerta_data: { chave: 'data_de_deteccao_do_alerta', formato: 'lista_e' },
  alerta_area: { chave: 'area_do_alerta_medida_pelo_satelite', formato: 'lista_e' },
}

/** Os fatos que a seção recebe: os das seções da razão que o slot declara,
 *  mais os dados do aplicativo que ele pede. Sem repetir. */
export function fatosDoSlot(m: Modelo, slotId: string, porSecao: Record<SecaoDeProsa, Fato[]>, app: DadosDoApp): Fato[] {
  const s = m.slots[slotId]
  if (!s || s.tipo !== 'prosa') throw new Error(`não é prosa: ${slotId}`)
  const saida: Fato[] = []
  const visto = new Set<string>()
  const por = (f: Fato) => {
    const k = `${f.chave}\u0000${f.valor}`
    if (visto.has(k)) return
    visto.add(k)
    saida.push(f)
  }
  // Quem recebe o número do alerta recebe também a data e a área dele.
  const chaves = [...(s.fatos?.app ?? [])]
  if (chaves.includes('alerta')) chaves.push('alerta_data', 'alerta_area')
  for (const chave of chaves) {
    const d = app[chave]
    if (!d) continue
    const c = COMO_FATO[chave]
    const v = formatar(c.formato, d.valor)
    if (v) por({ chave: c.chave, valor: v + (c.sufixo ?? ''), procedencia: 'mediu', de: d.de })
  }
  for (const sec of s.fatos?.secoes ?? []) for (const f of porSecao[sec] ?? []) por(f)
  return saida
}

const lista = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n')

/** O guia da seção, em texto, para ir no campo `guia` do `redigir`. */
export function textoDoGuia(m: Modelo, slotId: string): string {
  const s = m.slots[slotId]
  const g = s?.guia
  if (!s || !g) throw new Error(`slot sem guia do redator: ${slotId}`)
  const [pMin, pMax] = g.paragrafos
  const [wMin, wMax] = g.palavras
  const partes = [
    `Você redige para o papel da ${m.orgao} de ${m.municipio} (PA): "${m.nome}". Escreva como os agentes desta secretaria escrevem.`,
    `Seção: ${s.secao ?? s.rotulo}`,
    `O que vai aqui: ${g.oQue}`,
    `Extensão: ${pMin === pMax ? `${pMin}` : `de ${pMin} a ${pMax}`} parágrafo(s), de ${wMin} a ${wMax} palavras cada; menos, se os fatos não derem para mais. Separe os parágrafos com uma linha em branco.`,
    `Tom: ${g.tom}`,
    `Aberturas típicas deste papel (adapte; o que está entre colchetes sai dos fatos, e sem o fato a frase não se usa):\n${lista(g.aberturas)}`,
    `Como os fatos aparecem no texto: ${g.citar}`,
    `Nunca:\n${lista(g.nunca)}`,
  ]
  if (g.exemplos.length) {
    partes.push(`Exemplos do papel desta secretaria (nomes, lugares, datas e números foram trocados por fictícios; mostram FORMA e TOM, nunca são fonte de fato):\n${g.exemplos.map((e) => `«${e}»`).join('\n')}`)
  }
  return partes.join('\n\n').slice(0, TETO_DO_GUIA)
}

/** O corpo do pedido à `relatorio-ia` para redigir esta seção. */
export function pedidoDeRedacao(m: Modelo, slotId: string, porSecao: Record<SecaoDeProsa, Fato[]>, app: DadosDoApp, relatorioId?: string) {
  const g = m.slots[slotId]?.guia
  if (!g) throw new Error(`slot sem guia do redator: ${slotId}`)
  return {
    acao: 'redigir' as const,
    ...(relatorioId ? { relatorio_id: relatorioId } : {}),
    secao: slotId,
    paragrafos: g.paragrafos[1],
    fatos: fatosDoSlot(m, slotId, porSecao, app),
    guia: textoDoGuia(m, slotId),
  }
}
