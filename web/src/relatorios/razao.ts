// A razão de fatos: o que o APARELHO mediu, virando candidato de relatório.
//
// ⚠ Isto é função pura sobre linhas já buscadas, de propósito. É o lado que
// não depende de IA nenhuma, é o que serve de árbitro para o que a IA lê, e é
// a única parte do fluxo que precisa estar certa sempre. Separada do Supabase,
// ela tem teste de verdade.
//
// A procedência é sempre 'mediu' aqui: hora do aparelho, GPS da foto, área
// caminhada, perfil de quem registrou, alerta que originou a ocorrência. Nada
// nesta função lê papel nem chama modelo.

import type { Candidato } from './tipos.ts'

export interface LinhaOcorrencia {
  id: string
  titulo: string | null
  ordem_fiscalizacao?: string | null
  alerta_id: number | null
  cod_imovel: string | null
  criado_em_dispositivo: string
  /** `cargo` é o do perfil, quando a busca o trouxer (o papel de Altamira
   *  escreve "Nome (Cargo)" na equipe). */
  autor: { nome: string; matricula: string | null; cargo?: string | null } | null
  /** O alerta que originou a ocorrência, quando há (tabela `alerta`): data da
   *  detecção, área e fonte. Opcional: a demonstração e testes antigos não trazem. */
  alerta?: { data_alerta: string | null; area_ha: number | null; fonte: string | null; id_fonte: string | null; classe: string | null } | null
}

export interface LinhaConstatacao {
  ocorrencia_id: string
  descricao: string | null
  tipo_dano?: string | null
  area_estimada_ha: number | null
  endereco: string | null
  bairro: string | null
  cep: string | null
  lonlat: [number, number] | null
  criado_em_dispositivo: string
}

export interface LinhaRegistro {
  id: string
  ocorrencia_id: string
  tipo: string
  /** Descrição da foto ou texto da nota, como o fiscal escreveu. */
  texto?: string | null
  tipo_documento?: string | null
  numero_documento?: string | null
  capturado_em: string
  lonlat: [number, number] | null
  origem_coordenada: string | null
}

export interface LinhaAutuado {
  ocorrencia_id: string
  nome: string | null
  cpf_cnpj: string | null
  logradouro: string | null
  municipio: string | null
  // O resto do endereço e o contato, como o fiscal digitou na tela Autuado
  // (0098). Opcionais: a demonstração e os testes antigos não os trazem.
  numero?: string | null
  bairro?: string | null
  cep?: string | null
  telefone?: string | null
  email?: string | null
}

export interface Pacote {
  ocorrencias: LinhaOcorrencia[]
  constatacoes: LinhaConstatacao[]
  registros: LinhaRegistro[]
  autuados: LinhaAutuado[]
}

const FUSO = 'America/Belem'

/** Grau, minuto e segundo com hemisfério em letra: a forma do auto de infração,
 *  da carta náutica e do GPS de mão. Grau decimal fica para o banco. */
export function gms(lon: number, lat: number): string {
  const um = (v: number, pos: string, neg: string) => {
    const h = v >= 0 ? pos : neg
    const a = Math.abs(v)
    const g = Math.floor(a)
    const m = Math.floor((a - g) * 60)
    const s = ((a - g) * 60 - m) * 60
    return `${g}°${String(m).padStart(2, '0')}'${s.toFixed(3).replace('.', ',')}"${h}`
  }
  return `${um(lon, 'L', 'W')} / ${um(lat, 'N', 'S')}`
}

export const dataBR = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(iso))

export const horaBR = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(iso)).replace(':', 'h') + 'min'

/** ⚠ NÃO PADRONIZA CASAS DECIMAIS. `constatacao.area_estimada_ha` é
 *  numeric(12,2) no banco, e os papéis das secretarias escrevem quatro casas
 *  (18,9862 ha). Formatar sempre com quatro acrescentaria zeros que o dado não
 *  tem, o que num relatório é afirmar precisão inexistente. Sai o que existe. */
const num = (v: number) => {
  const t = v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
  return (t.includes('.') ? t : v.toFixed(2)).replace('.', ',')
}

/**
 * Os candidatos medidos de um conjunto de ocorrências.
 *
 * ⚠ A ÁREA vira DOIS candidatos quando há mais de uma ocorrência: a da
 * primeira e a soma. Não é indecisão nossa: um relatório que cobre três
 * ocorrências pode querer qualquer uma das duas, e escolher sozinho seria
 * inventar o alcance do documento. É a pergunta que a tela faz ao fiscal.
 */
export function razaoDeFatos(p: Pacote): Record<string, Candidato[]> {
  const r: Record<string, Candidato[]> = {}
  const por = (chave: string, c: Candidato) => { (r[chave] ??= []).push(c) }

  const ocs = [...p.ocorrencias].sort(
    (a, b) => +new Date(a.criado_em_dispositivo) - +new Date(b.criado_em_dispositivo))
  if (ocs.length === 0) return r
  const primeira = ocs[0]

  por('data', { valor: dataBR(primeira.criado_em_dispositivo), procedencia: 'mediu',
    de: 'hora do aparelho na primeira ocorrência' })

  const nomes = [...new Set(ocs.map((o) => o.autor).filter(Boolean)
    .map((a) => a!.matricula ? `${a!.nome}, matrícula ${a!.matricula}` : a!.nome))]
  if (nomes.length) {
    por('equipe', { valor: nomes.join('\n'), procedencia: 'mediu',
      de: `perfil de quem registrou ${ocs.length === 1 ? 'a ocorrência' : 'as ocorrências'}` })
  }

  const alertas = [...new Set(ocs.map((o) => o.alerta_id).filter((x): x is number => x != null))]
  if (alertas.length) {
    por('motivacao', { valor: `Alerta ${alertas.join(', ')}`, procedencia: 'mediu',
      de: 'alerta que originou a ocorrência' })
  }

  // ⚠ Na ORDEM das ocorrências, não na ordem em que o banco devolveu. "A
  // primeira ocorrência" da área e a coordenada da ficha saíam da ocorrência
  // errada quando o banco respondia noutra ordem.
  const ordem = (id: string) => ocs.findIndex((o) => o.id === id)
  const fichas = p.constatacoes.filter((c) => ordem(c.ocorrencia_id) >= 0)
    .sort((a, b) => ordem(a.ocorrencia_id) - ordem(b.ocorrencia_id))

  // Motivação e demanda, como o cabeçalho do relatório de constatação pede.
  // A ordem de fiscalização é a que o fiscal registrou na ficha.
  const ordens = [...new Set(ocs.map((o) => o.ordem_fiscalizacao).filter((x): x is string => !!x))]
  if (ordens.length) por('motivacao', { valor: `Ordem de Fiscalização Nº ${ordens.join(' e ')}`, procedencia: 'mediu', de: 'ficha da ocorrência' })
  const cats = [...new Set(fichas.map((c) => c.tipo_dano).filter((x): x is string => !!x))]
  if (cats.length) por('demanda', { valor: `Constatação de ${cats.map((c) => CATEGORIA[c] ?? c).join(' e ')}`, procedencia: 'mediu', de: 'categoria escolhida no aparelho' })

  const areas = fichas.map((c) => c.area_estimada_ha).filter((a): a is number => a != null)
  if (areas.length === 1) {
    por('area_ha', { valor: num(areas[0]), procedencia: 'mediu', de: 'ficha da ocorrência, caminhada em campo' })
  } else if (areas.length > 1) {
    por('area_ha', { valor: num(areas[0]), procedencia: 'mediu', de: 'só a primeira ocorrência' })
    por('area_ha', { valor: num(areas.reduce((a, b) => a + b, 0)), procedencia: 'mediu',
      de: `soma das ${areas.length} ocorrências deste relatório` })
  }

  // Sem ponto na ficha, vale o GPS da primeira FOTO, como a origem diz. O
  // primeiro registro de qualquer tipo costuma ser o áudio da saída, na sede,
  // a quilômetros do local (achado em 07/10, irmão da chegada às 06h54).
  const comGeo = fichas.find((c) => c.lonlat) ??
    p.registros.filter((g) => g.tipo === 'foto' && g.lonlat && ordem(g.ocorrencia_id) >= 0)
      .sort((a, b) => ordem(a.ocorrencia_id) - ordem(b.ocorrencia_id) || +new Date(a.capturado_em) - +new Date(b.capturado_em))[0]
  if (comGeo?.lonlat) {
    por('coordenadas', { valor: gms(comGeo.lonlat[0], comGeo.lonlat[1]), procedencia: 'mediu',
      de: 'lonlat' in comGeo && 'descricao' in comGeo ? 'coordenada da ficha' : 'GPS da primeira foto' })
  }

  const endereco = fichas.find((c) => c.endereco)?.endereco
  if (endereco) por('local', { valor: endereco, procedencia: 'mediu', de: 'endereço da ficha' })

  // O autuado foi DIGITADO pelo fiscal no aparelho, não lido de papel. Ele
  // entra como medido porque é dado de origem conhecida, e serve de árbitro
  // para o que o OCR devolver do talão.
  for (const a of p.autuados.filter((x) => ocs.some((o) => o.id === x.ocorrencia_id))) {
    if (a.nome) por('autuado_nome', { valor: a.nome, procedencia: 'mediu', de: 'digitado no aparelho, em campo' })
    if (a.cpf_cnpj) por('autuado_cpf_cnpj', { valor: a.cpf_cnpj, procedencia: 'mediu', de: 'digitado no aparelho, em campo' })
  }

  // Dois candidatos iguais viram um, com as duas origens somadas. Na tela,
  // escolher entre dois valores idênticos é pergunta sem conteúdo.
  for (const chave of Object.keys(r)) {
    const vistos = new Map<string, Candidato>()
    for (const c of r[chave]) {
      const atual = vistos.get(c.valor)
      if (atual) atual.de = `${atual.de}; ${c.de}`
      else vistos.set(c.valor, { ...c })
    }
    r[chave] = [...vistos.values()]
  }
  return r
}

// ---------------------------------------------------------------- fatos --
// O que a redação recebe, SEÇÃO A SEÇÃO.
//
// ⚠ Cada seção recebe só os fatos dela. Com a lista inteira em todas, o
// objetivo e as considerações finais saíam como cópia da seção de campo
// (medido em 05/10: as três repetiam CAR, coordenada e área).
//
// ⚠ A chave do fato DIZ o que ele é. Em 05/10 um fato chamado
// "area_total_ha" virou "a área total do imóvel é de 18,9862 ha" no texto,
// quando era a área desmatada. O modelo lê a chave como significado.

export interface Fato {
  chave: string; valor: string; procedencia: 'mediu' | 'leu' | 'relatado'; de: string
  /** O registro de onde o fato saiu (nota, foto, áudio, papel). Nulo quando
   *  vem da ficha ou da ocorrência. É o que a tela usa para mostrar a origem
   *  de cada frase redigida. */
  registro?: string | null
  ocorrencia?: string
}
export type SecaoDeProsa = 'objetivo' | 'localizacao' | 'constatacoes' | 'conclusoes'

const CATEGORIA: Record<string, string> = {
  desmatamento: 'desmatamento', queimada: 'queimada', exploracao_madeireira: 'exploração madeireira',
  mineracao: 'mineração', ocupacao_irregular: 'ocupação irregular', outro: 'outra',
}
const DOCUMENTO: Record<string, string> = {
  auto_infracao: 'auto de infração', termo_embargo: 'termo de embargo', notificacao: 'notificação',
  termo_apreensao: 'termo de apreensão', termo_deposito: 'termo de depósito',
}

/** O que foi lido de papel e transcrito de áudio, já guardado no relatório. */
export interface Leituras {
  /** Campo lido de papel (número, autuado...), com o registro de origem. */
  lidos: { chave: string; valor: string; registro: string | null }[]
  /** Transcrição de cada áudio, pelo registro do áudio. */
  transcricoes: { registro: string | null; texto: string }[]
}

const RAIO_DO_LOCAL_M = 1500
/** Distância em metros entre dois [lon, lat], pela fórmula do haversine. */
export function distanciaM(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

export function fatosPorSecao(p: Pacote, l: Leituras = { lidos: [], transcricoes: [] }): Record<SecaoDeProsa, Fato[]> {
  const r: Record<SecaoDeProsa, Fato[]> = { objetivo: [], localizacao: [], constatacoes: [], conclusoes: [] }
  const ocs = [...p.ocorrencias].sort((a, b) => +new Date(a.criado_em_dispositivo) - +new Date(b.criado_em_dispositivo))
  const varias = ocs.length > 1
  ocs.forEach((o, n) => {
    const pre = varias ? `ocorrencia_${n + 1}_de_${dataBR(o.criado_em_dispositivo).slice(0, 5)}.` : ''
    const F = (s: SecaoDeProsa, chave: string, valor: string | null | undefined, procedencia: Fato['procedencia'], de: string, registro: string | null = null) => {
      if (valor != null && String(valor).trim()) r[s].push({ chave: pre + chave, valor: String(valor).trim(), procedencia, de, registro, ocorrencia: o.id })
    }
    const ficha = p.constatacoes.find((c) => c.ocorrencia_id === o.id)
    const regs = p.registros.filter((g) => g.ocorrencia_id === o.id)
      .sort((a, b) => +new Date(a.capturado_em) - +new Date(b.capturado_em))
    const categoria = ficha?.tipo_dano ? CATEGORIA[ficha.tipo_dano] ?? ficha.tipo_dano : null

    F('objetivo', 'ordem_de_fiscalizacao', o.ordem_fiscalizacao, 'mediu', 'ficha da ocorrência')
    F('objetivo', 'categoria_da_ocorrencia', categoria, 'mediu', 'categoria escolhida no aparelho')
    F('objetivo', 'data_da_diligencia', dataBR(o.criado_em_dispositivo), 'mediu', 'hora do aparelho')
    F('objetivo', 'car_do_imovel', o.cod_imovel, 'mediu', 'CAR registrado na ocorrência')
    F('objetivo', 'endereco_de_acesso', ficha?.endereco, 'mediu', 'endereço da ficha')

    F('localizacao', 'endereco_de_acesso', ficha?.endereco, 'mediu', 'endereço da ficha')
    F('localizacao', 'coordenada_do_ponto', ficha?.lonlat ? gms(ficha.lonlat[0], ficha.lonlat[1]) : null, 'mediu', 'GPS da ficha')
    F('localizacao', 'car_do_imovel', o.cod_imovel, 'mediu', 'CAR registrado na ocorrência')

    // "No local" quer dizer perto do ponto da ficha: o primeiro áudio do dia
    // costuma ser gravado na saída, na sede, a quilômetros dali (medido em
    // 07/10 na operação de Tailândia: 06h54 na sede contra 09h14 no local).
    // Sem ponto na ficha, vale a primeira foto; sem foto, o primeiro registro.
    const perto = ficha?.lonlat ? regs.find((g) => g.lonlat && distanciaM(g.lonlat, ficha.lonlat!) <= RAIO_DO_LOCAL_M) : undefined
    const primeiro = perto ?? (ficha?.lonlat ? undefined : regs.find((g) => g.tipo === 'foto') ?? regs[0])
    F('constatacoes', 'hora_do_primeiro_registro_no_local', primeiro ? horaBR(primeiro.capturado_em) : null, 'mediu',
      perto ? `primeiro registro a menos de ${RAIO_DO_LOCAL_M / 1000} km do ponto da ficha` : 'hora do primeiro registro no aparelho', primeiro?.id ?? null)
    F('constatacoes', 'coordenada_do_ponto', ficha?.lonlat ? gms(ficha.lonlat[0], ficha.lonlat[1]) : null, 'mediu', 'GPS da ficha')
    F('constatacoes', 'area_estimada_na_ficha_ha', ficha?.area_estimada_ha != null ? num(ficha.area_estimada_ha) : null, 'mediu', 'área estimada pelo fiscal na ficha')
    F('constatacoes', 'nota_de_campo_da_ficha', ficha?.descricao, 'relatado', 'nota digitada pelo fiscal')
    for (const g of regs) {
      const h = horaBR(g.capturado_em).replace('min', '')
      if (g.tipo === 'nota') F('constatacoes', `nota_de_campo_das_${h}`, g.texto, 'relatado', 'nota digitada pelo fiscal', g.id)
      if (g.tipo === 'foto') F('constatacoes', `foto_das_${h}`, g.texto || 'foto sem descrição', 'mediu', 'foto com hora e GPS do aparelho', g.id)
      if (g.tipo === 'audio') {
        const t = l.transcricoes.find((x) => x.registro === g.id)?.texto
        F('constatacoes', `transcricao_do_audio_das_${h}`, t, 'relatado', 'áudio gravado em campo, transcrito', g.id)
      }
      if (g.tipo === 'documento') {
        const tipo = g.tipo_documento ? DOCUMENTO[g.tipo_documento] ?? g.tipo_documento : 'documento'
        const lido = l.lidos.filter((x) => x.registro === g.id)
        const numero = lido.find((x) => x.chave === 'numero')?.valor ?? g.numero_documento
        F('conclusoes', `documento_lavrado_${tipo.replace(/\s+/g, '_')}`, numero ? `${tipo} nº ${numero}` : tipo,
          lido.length ? 'leu' : 'mediu', lido.length ? 'lido da foto do papel' : 'tipo registrado no aparelho', g.id)
        for (const x of lido.filter((x) => x.chave !== 'numero'))
          F('conclusoes', `${x.chave}_lido_no_${tipo.replace(/\s+/g, '_')}`, x.valor, 'leu', 'lido da foto do papel', g.id)
      }
    }
    for (const a of p.autuados.filter((x) => x.ocorrencia_id === o.id))
      F('conclusoes', 'nome_do_autuado_ou_notificado', a.nome, 'mediu', 'digitado no aparelho')
    F('conclusoes', 'area_estimada_na_ficha_ha', ficha?.area_estimada_ha != null ? num(ficha.area_estimada_ha) : null, 'mediu', 'área estimada pelo fiscal na ficha')
  })
  return r
}

/** O que vai ser processado por IA, para a tela dizer antes de gastar. */
export function custoDoProcessamento(p: Pacote) {
  const docs = p.registros.filter((g) => g.tipo === 'documento').length
  const audios = p.registros.filter((g) => g.tipo === 'audio').length
  const fotos = p.registros.filter((g) => g.tipo === 'foto').length
  return { docs, audios, fotos }
}

/** Nota ou áudio que a pessoa arrastou para uma seção, na bancada: vira fato
 *  DAQUELA seção, marcado como relatado. Áudio ainda sem transcrição fica de
 *  fora até o processamento transcrever. */
export function comExtras(
  fatos: Record<SecaoDeProsa, Fato[]>, p: Pacote, l: Leituras, extras: Partial<Record<SecaoDeProsa, string[]>>,
): Record<SecaoDeProsa, Fato[]> {
  const r = { ...fatos }
  for (const [sec, ids] of Object.entries(extras) as [SecaoDeProsa, string[]][]) {
    if (!r[sec]) continue
    r[sec] = [...r[sec]]
    for (const id of ids) {
      const g = p.registros.find((x) => x.id === id)
      if (!g) continue
      const h = horaBR(g.capturado_em).replace('min', '')
      const texto = g.tipo === 'nota' ? g.texto : g.tipo === 'audio' ? l.transcricoes.find((x) => x.registro === id)?.texto : null
      if (texto?.trim()) r[sec].push({ chave: `${g.tipo === 'nota' ? 'nota' : 'audio'}_das_${h}_posta_nesta_secao_pelo_fiscal`,
        valor: texto.trim(), procedencia: 'relatado', de: g.tipo === 'nota' ? 'nota digitada pelo fiscal' : 'áudio gravado em campo, transcrito',
        registro: g.id, ocorrencia: g.ocorrencia_id })
    }
  }
  return r
}
