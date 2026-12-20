// O que o APLICATIVO sabe, para os slots `campo_app`. Preenchido por código,
// sem IA, e sempre com a origem ao lado (Flávio, 07/10: todo dado na tela diz
// de onde veio).
//
// A integração de várias ocorrências é REGRA FIXA, a mesma de `razao.ts`:
//   - data: a da primeira ocorrência; se as ocorrências caem em dias
//     diferentes, `data_fim` é a da última;
//   - início: o primeiro registro PERTO do ponto da ficha (o áudio da saída é
//     gravado na sede, a quilômetros dali); término: o último registro;
//   - coordenada e local: os da primeira ocorrência que tiver;
//   - equipe: todos que registraram, sem repetir.
//
// ⚠ Função pura sobre o `Pacote` já buscado: tem teste.

import { distanciaM, type Leituras, type Pacote } from '../razao.ts'
import type { ChaveApp } from './tipos.ts'
import { turno, type ValorApp } from './formatos.ts'

export interface DadoDoApp { valor: ValorApp; de: string }
export type DadosDoApp = Partial<Record<ChaveApp, DadoDoApp>>

export interface Contexto {
  /** Número do relatório na sequência da secretaria ("25/2026"), se houver. */
  numero?: string | null
  /** Município do órgão, como se escreve ("Tailândia"). */
  municipio?: string | null
  /** Data de emissão (ISO). Sem ela, hoje. */
  hoje?: string | null
  /** O que foi LIDO das fotos dos papéis (auto de infração, termo de
   *  embargo): número, série, data, valor, área, autuado. Paragominas tira o
   *  quadro de Resultados daqui. */
  leituras?: Leituras | null
  /** Nome completo, no perfil, de quem gera o relatório (o "Autor" de
   *  Altamira). Sem ele, o autor é o primeiro da equipe. */
  autor?: string | null
}

const RAIO_DO_LOCAL_M = 1500

const CATEGORIA: Record<string, string> = {
  desmatamento: 'desmatamento', queimada: 'queimada', exploracao_madeireira: 'exploração madeireira',
  mineracao: 'mineração', ocupacao_irregular: 'ocupação irregular', outro: 'outra',
}
const DOCUMENTO: Record<string, string> = {
  auto_infracao: 'auto de infração', termo_embargo: 'termo de embargo', notificacao: 'notificação',
  termo_apreensao: 'termo de apreensão', termo_deposito: 'termo de depósito',
}

export function dadosDoApp(p: Pacote, ctx: Contexto = {}): DadosDoApp {
  const d: DadosDoApp = {}
  const por = (k: ChaveApp, valor: ValorApp | null | undefined, de: string) => {
    if (valor == null) return
    if (Array.isArray(valor) && valor.length === 0) return
    if (typeof valor === 'string' && !valor.trim()) return
    d[k] = { valor, de }
  }
  if (ctx.numero) por('numero_relatorio', ctx.numero, 'numeração do relatório na secretaria')
  if (ctx.municipio) por('municipio', ctx.municipio, 'município do órgão')
  por('data_emissao', ctx.hoje ?? new Date().toISOString(), ctx.hoje ? 'data de emissão do relatório' : 'data de hoje')
  if (ctx.autor?.trim()) por('autor', ctx.autor.trim(), 'perfil de quem gera o relatório')

  const ocs = [...p.ocorrencias].sort((a, b) => +new Date(a.criado_em_dispositivo) - +new Date(b.criado_em_dispositivo))
  if (!ocs.length) return d
  const varias = ocs.length > 1
  const ordem = (id: string) => ocs.findIndex((o) => o.id === id)
  const fichas = p.constatacoes.filter((c) => ordem(c.ocorrencia_id) >= 0)
    .sort((a, b) => ordem(a.ocorrencia_id) - ordem(b.ocorrencia_id))
  const regs = p.registros.filter((g) => ordem(g.ocorrencia_id) >= 0)
    .sort((a, b) => +new Date(a.capturado_em) - +new Date(b.capturado_em))

  // Data: a do primeiro registro (a ida a campo), não a da criação da
  // ocorrência no aparelho, que pode ser da véspera. Sem registro, a da ocorrência.
  const primeiraData = regs[0]?.capturado_em ?? ocs[0].criado_em_dispositivo
  const ultimaData = regs.at(-1)?.capturado_em ?? ocs.at(-1)!.criado_em_dispositivo
  por('data_inicio', primeiraData, regs.length ? 'hora do aparelho no primeiro registro' : 'hora do aparelho na ocorrência')
  if (dia(ultimaData) !== dia(primeiraData)) por('data_fim', ultimaData, 'hora do aparelho no último registro')

  // Início: o primeiro registro a menos de 1,5 km do ponto da ficha, em cada
  // ocorrência; vale o mais cedo. Sem ponto na ficha, a primeira foto.
  const inicios = ocs.map((o) => {
    const ficha = fichas.find((c) => c.ocorrencia_id === o.id)
    const dela = regs.filter((g) => g.ocorrencia_id === o.id)
    if (ficha?.lonlat) return dela.find((g) => g.lonlat && distanciaM(g.lonlat, ficha.lonlat!) <= RAIO_DO_LOCAL_M)
    return dela.find((g) => g.tipo === 'foto') ?? dela[0]
  }).filter((g): g is NonNullable<typeof g> => !!g).sort((a, b) => +new Date(a.capturado_em) - +new Date(b.capturado_em))
  if (inicios[0]) {
    por('hora_inicio', inicios[0].capturado_em, fichas.some((c) => c.lonlat)
      ? `primeiro registro a menos de ${RAIO_DO_LOCAL_M / 1000} km do ponto da ficha` : 'hora da primeira foto no aparelho')
  }
  if (regs.length > 1) por('hora_termino', regs.at(-1)!.capturado_em, 'hora do último registro no aparelho')
  // Turno: o da chegada e o do último registro, sem repetir ("manhã e tarde").
  if (inicios[0]) {
    const fim = regs.length > 1 ? regs.at(-1)!.capturado_em : inicios[0].capturado_em
    const T = ['manhã', 'tarde', 'noite'], a = T.indexOf(turno(inicios[0].capturado_em)), b = T.indexOf(turno(fim))
    por('turnos', b >= a ? T.slice(a, b + 1) : [T[a], T[b]], 'hora da chegada e do último registro no aparelho')
  }

  const nomes = [...new Set(ocs.map((o) => o.autor?.nome).filter((x): x is string => !!x))]
  por('equipe', nomes, `perfil de quem registrou ${varias ? 'as ocorrências' : 'a ocorrência'}`)
  // A mesma equipe com o cargo do perfil de cada um (o primeiro registro de
  // cada pessoa diz o cargo). Sem cargo, o formatador deixa a lacuna.
  const membros = nomes.map((nome) => ({ nome, cargo: ocs.find((o) => o.autor?.nome === nome && o.autor.cargo?.trim())?.autor?.cargo ?? null }))
  por('equipe_cargo', membros, `perfil de quem registrou ${varias ? 'as ocorrências' : 'a ocorrência'}${membros.every((m) => m.cargo) ? ', com o cargo' : ''}`)
  if (!d.autor) por('autor', nomes[0], 'primeiro da equipe, no perfil de quem registrou')

  const enderecos = [...new Set(fichas.map((c) => c.endereco).filter((x): x is string => !!x?.trim()))]
  por('local', enderecos.join('; '), varias && enderecos.length > 1 ? 'endereço das fichas, na ordem das ocorrências' : 'endereço da ficha')

  const comPonto = fichas.find((c) => c.lonlat)
  const foto = regs.find((g) => g.tipo === 'foto' && g.lonlat)
  if (comPonto?.lonlat) por('coordenada', comPonto.lonlat, 'GPS da ficha da ocorrência')
  else if (foto?.lonlat) por('coordenada', foto.lonlat, 'GPS da primeira foto')

  const cars = [...new Set(ocs.map((o) => o.cod_imovel).filter((x): x is string => !!x))]
  por('car', cars, 'CAR registrado na ocorrência')
  const areas = fichas.map((c) => c.area_estimada_ha).filter((a): a is number => a != null)
  if (areas.length) {
    const soma = areas.reduce((a, b) => a + b, 0)
    por('area_ha', String(Math.round(soma * 10000) / 10000), areas.length > 1 ? `soma das ${areas.length} fichas` : 'área estimada na ficha')
  }
  const cats = [...new Set(fichas.map((c) => c.tipo_dano).filter((x): x is string => !!x).map((c) => CATEGORIA[c] ?? c))]
  por('categoria', cats, 'categoria escolhida no aparelho')
  const ordens = [...new Set(ocs.map((o) => o.ordem_fiscalizacao).filter((x): x is string => !!x))]
  por('ordem_fiscalizacao', ordens, 'ficha da ocorrência')
  const alertas = [...new Set(ocs.map((o) => o.alerta_id).filter((x): x is number => x != null).map(String))]
  por('alerta', alertas, 'alerta que originou a ocorrência')
  // Data e área do alerta, como o satélite registrou. A data vem sem hora:
  // meio-dia em Belém, para não virar o dia anterior no fuso.
  const doAlerta = ocs.map((o) => o.alerta).filter((a): a is NonNullable<typeof a> => !!a)
  por('alerta_data', [...new Set(doAlerta.map((a) => a.data_alerta).filter((x): x is string => !!x)
    .map((x) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem' }).format(new Date(`${x.slice(0, 10)}T12:00:00-03:00`))))],
    'data de detecção do alerta pelo satélite')
  por('alerta_area', [...new Set(doAlerta.map((a) => a.area_ha).filter((x): x is number => x != null)
    .map((x) => `${String(Math.round(Number(x) * 100) / 100).replace('.', ',')} ha`))], 'área do alerta medida pelo satélite')

  const autuados = p.autuados.filter((a) => ordem(a.ocorrencia_id) >= 0)
  por('autuado_nome', [...new Set(autuados.map((a) => a.nome).filter((x): x is string => !!x))], 'digitado no aparelho, em campo')
  por('autuado_cpf_cnpj', [...new Set(autuados.map((a) => a.cpf_cnpj).filter((x): x is string => !!x))], 'digitado no aparelho, em campo')
  por('autuado_endereco', [...new Set(autuados.map((a) => [a.logradouro, a.municipio].filter(Boolean).join(', ')).filter((x) => x))], 'digitado no aparelho, em campo')
  const parte = (k: 'logradouro' | 'numero' | 'bairro' | 'municipio' | 'cep' | 'telefone' | 'email') =>
    [...new Set(autuados.map((a) => a[k]?.trim()).filter((x): x is string => !!x))]
  por('autuado_logradouro', parte('logradouro'), 'digitado no aparelho, em campo')
  por('autuado_numero', parte('numero'), 'digitado no aparelho, em campo')
  por('autuado_bairro', parte('bairro'), 'digitado no aparelho, em campo')
  por('autuado_cidade', parte('municipio'), 'digitado no aparelho, em campo')
  por('autuado_cep', parte('cep'), 'digitado no aparelho, em campo')
  por('autuado_telefone', parte('telefone'), 'digitado no aparelho, em campo')
  por('autuado_email', parte('email'), 'digitado no aparelho, em campo')
  // Pessoa física ou jurídica pelo documento digitado ("CPF ou CNPJ" na tela
  // do autuado): 14 dígitos é CNPJ. Sem documento, conta como pessoa física,
  // e a origem avisa para conferir.
  const digitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').length
  const pj = autuados.filter((a) => digitos(a.cpf_cnpj) === 14), pf = autuados.filter((a) => !pj.includes(a))
  por('autuado_pj', [...new Set(pj.map((a) => a.nome).filter((x): x is string => !!x))], 'digitado no aparelho, em campo, com CNPJ')
  por('autuado_pf', [...new Set(pf.map((a) => a.nome).filter((x): x is string => !!x))],
    pf.every((a) => digitos(a.cpf_cnpj) === 11) ? 'digitado no aparelho, em campo, com CPF' : 'digitado no aparelho, em campo, sem CPF: conferir se é pessoa física')

  const docs = regs.filter((g) => g.tipo === 'documento')
  // O que se leu da foto do papel ganha do que foi digitado no aparelho.
  const lidos = ctx.leituras?.lidos ?? []
  const lido = (g: { id: string }, chave: string) => lidos.find((x) => x.registro === g.id && x.chave === chave)?.valor?.trim() || null
  const doTipo = (tipo: string) => docs.filter((g) => g.tipo_documento === tipo)
  const numeros = (tipo: string) => [...new Set(doTipo(tipo).map((g) => lido(g, 'numero') ?? g.numero_documento).filter((x): x is string => !!x))]
  const numeroLido = (tipo: string) => doTipo(tipo).some((g) => lido(g, 'numero'))
  por('autos_de_infracao', numeros('auto_infracao'), numeroLido('auto_infracao') ? 'número lido da foto do auto de infração' : 'número do auto registrado no aparelho')
  por('termos_de_embargo', numeros('termo_embargo'), numeroLido('termo_embargo') ? 'número lido da foto do termo de embargo' : 'número do termo registrado no aparelho')
  por('documentos_lavrados', [...new Set(docs.map((g) => {
    const t = g.tipo_documento ? DOCUMENTO[g.tipo_documento] ?? g.tipo_documento : 'documento'
    return g.numero_documento ? `${t} nº ${g.numero_documento}` : t
  }))], 'documentos fotografados no aparelho')

  // ------------------------------------------------------ Paragominas --
  // A equipe com a matrícula do perfil (um por linha no papel).
  por('equipe_matricula', nomes.map((nome) => {
    const a = ocs.find((o) => o.autor?.nome === nome)?.autor
    return { nome, cargo: a?.cargo ?? null, matricula: a?.matricula ?? null }
  }), `perfil de quem registrou ${varias ? 'as ocorrências' : 'a ocorrência'}`)
  // Vistoria em campo: alguma foto com o GPS da câmera (ou do EXIF). Sem
  // ela, a constatação foi remota, e o papel de Paragominas acrescenta os
  // textos da validação por imagem de satélite.
  const deCampo = regs.filter((g) => g.tipo === 'foto' && g.lonlat && (g.origem_coordenada === 'camera' || g.origem_coordenada === 'exif'))
  if (deCampo.length) por('vistoria_em_campo', 'sim', `${deCampo.length} foto(s) de campo com o GPS da câmera`)
  // Os pontos: o da ficha de cada ocorrência, depois os das fotos de campo e
  // dos pontos marcados, sem repetir lugar (50 m), no máximo cinco.
  const pontos: [number, number][] = []
  for (const x of [...fichas.map((c) => c.lonlat), ...regs.filter((g) => g.tipo === 'ponto' || deCampo.includes(g)).map((g) => g.lonlat)]) {
    if (x && pontos.length < 5 && !pontos.some((q) => distanciaM(q, x) < 50)) pontos.push(x)
  }
  por('pontos', pontos, pontos.length > 1 ? 'GPS das fichas, das fotos de campo e dos pontos marcados' : fichas.some((c) => c.lonlat) ? 'GPS da ficha da ocorrência' : 'GPS da foto de campo')
  // Lido do auto de infração e do termo de embargo. Série e valor só quando
  // há UM papel de cada (o quadro tem uma célula); com vários, o escritório.
  // ⚠ Sem leitura, NADA disso se adivinha (Flávio, 13/10/2026): a data da ida
  // a campo não é a da autuação, a área da ficha é estimativa e não é a
  // autuada, e a área do auto não é a do embargo. Sem o papel lido, lacuna.
  const autos = doTipo('auto_infracao'), termos = doTipo('termo_embargo')
  const unico = (gs: typeof docs, chave: string) => { const xs = [...new Set(gs.map((g) => lido(g, chave)).filter((x): x is string => !!x))]; return xs.length === 1 ? xs[0] : null }
  const dataLida = unico(autos, 'data')
  const iso = dataLida ? isoDeDataLida(dataLida) : null
  if (iso) por('data_autuacao', iso, 'data lida da foto do auto de infração')
  por('auto_serie', unico(autos, 'serie'), 'série lida da foto do auto de infração')
  por('termo_serie', unico(termos, 'serie'), 'série lida da foto do termo de embargo')
  por('auto_valor', unico(autos, 'valor_multa'), 'valor lido da foto do auto de infração')
  por('auto_artigo', unico(autos, 'artigo'), 'artigo lido do enquadramento na foto do auto de infração')
  por('area_autuada', unico(autos, 'area_ha'), 'área lida da foto do auto de infração')
  por('area_embargada', unico(termos, 'area_ha'), 'área lida da foto do termo de embargo')
  if (!d.autuado_nome) por('autuado_nome', [...new Set(autos.map((g) => lido(g, 'autuado_nome')).filter((x): x is string => !!x))], 'nome lido da foto do auto de infração')
  if (!d.autuado_pf && !d.autuado_pj && d.autuado_nome) por('autuado_pf', d.autuado_nome.valor, `${d.autuado_nome.de}: conferir se é pessoa física`)
  return d
}

/** "02/04/2024" (como se lê no papel) para ISO ao meio-dia de Belém. */
function isoDeDataLida(s: string): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
  if (!m) return null
  const [dd, mm, aa] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${aa}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T15:00:00Z`
}

const dia = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Belem' }).format(new Date(iso))
