import type { Prioritario } from './dados'

// Planilha da lista de alertas, gerada no navegador com o que já está na tela.
// Separador ';' e decimal com vírgula: é o que o Excel em português abre certo
// sem assistente de importação. O BOM na frente é o que faz a acentuação
// aparecer certa no Excel (sem ele, UTF-8 vira mojibake lá).

// Célula que começa com = + - @ viraria fórmula no Excel/LibreOffice; o
// apóstrofo neutraliza. O dado vem de bases externas (DETER, CAR, SEMMA),
// então nenhuma célula é confiável por construção.
function celula(valor: unknown): string {
  if (valor == null) return ''
  const ehNumero = typeof valor === 'number' || (typeof valor === 'string' && /^-?\d+(\.\d+)?$/.test(valor))
  let texto = ehNumero ? String(valor).replace('.', ',') : String(valor)
  // Número puro não é fórmula: sem o apóstrofo, senão toda latitude negativa
  // vira texto no Excel e a coluna deixa de somar e ordenar.
  if (!ehNumero && /^[=+\-@]/.test(texto)) texto = `'${texto}`
  if (/[";\n\r]/.test(texto)) texto = `"${texto.replace(/"/g, '""')}"`
  return texto
}

export function baixarPlanilha(itens: Prioritario[], nomeTenant: string) {
  const cabecalho = [
    'alerta',
    'detectado em',
    'classe',
    'area (ha)',
    'motivos',
    'dentro de embargo',
    'autos anteriores',
    'autorizacao vigente',
    'imovel (CAR)',
    'condicao do CAR',
    'lat',
    'lon',
  ]
  const linhas = itens.map((i) =>
    [
      i.alerta_id,
      i.data_alerta,
      i.classe,
      i.area_ha,
      i.motivos.join(' | '),
      i.tem_embargo ? 'sim' : 'nao',
      i.qtd_autos,
      i.tem_autorizacao_vigente ? 'sim' : 'nao',
      i.cod_imovel,
      i.condicao_imovel,
      i.lat,
      i.lon,
    ]
      .map(celula)
      .join(';'),
  )
  const csv = '\ufeff' + [cabecalho.join(';'), ...linhas].join('\r\n')

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const ancora = document.createElement('a')
  ancora.href = url
  const dia = new Date().toISOString().slice(0, 10)
  ancora.download = `alertas-${nomeTenant.toLowerCase().replace(/\s+/g, '-')}-${dia}.csv`
  ancora.click()
  URL.revokeObjectURL(url)
}
