// Contas da ficha de ocorrência da versão B (08/10/2026): contagem por tipo,
// linha do tempo e formatação de coordenada e hora. Mora fora do .tsx pelo
// mesmo motivo de motivos.ts: o componente puxa Supabase e MapLibre, e o
// teste em node não consegue importar nenhum dos dois. Aqui é só função pura,
// e o teste confere o código de produção, não uma cópia.
//
// Os tipos abaixo repetem o formato que registrosDaOcorrencia e
// constatacoesDaOcorrencia devolvem, em vez de importá-los de dados.ts: o
// select('*') do registro traz colunas que o tipo `Registro` não declara
// (tipo_documento, serie, pagina, documento_id, geom), e são elas que dizem
// "Auto de infração, 2 páginas" em vez de "documento".
import { pontoDe } from '../ponto.ts'

export type RegistroCampo = {
  id: string
  tipo: string
  texto: string | null
  caminho_armazenamento: string | null
  hash_sha256: string | null
  precisao_m: number | null
  capturado_em: string
  tipo_documento?: string | null
  numero_documento?: string | null
  // Nome livre do documento "outro" (0070): o aparelho manda em
  // tipo_documento_outro e o servidor guarda em `serie`.
  serie?: string | null
  pagina?: number | null
  documento_id?: string | null
  geom?: { type?: string; coordinates?: [number, number] } | null
}

export type ConstatacaoCampo = {
  id: string
  descricao: string | null
  tipo_dano: string | null
  area_estimada_ha: number | null
  precisao_m: number | null
  lonlat: [number, number] | null
  criado_em_dispositivo: string
}

export const FUSO = 'America/Belem'

// ---------------------------------------------------------------- formatação

export function diaBelem(t: number | Date | string) {
  return new Date(t).toLocaleDateString('en-CA', { timeZone: FUSO })
}

export function horaBelem(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO })
}

// "08/10/2026 14:30": a data inteira, para a legenda do visor de fotos. Na
// linha do tempo o dia já está no contexto; no visor a foto aparece sozinha,
// e hora sem dia não serve para conferir com o auto de infração.
export function dataHoraBelem(iso: string) {
  return `${new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO })} ${horaBelem(iso)}`
}

// "ontem, 16:54": a forma da linha do cabeçalho da ficha. O dia é o de Belém,
// não o do relógio de quem olha, pelo mesmo motivo da lista: das 21h à
// meia-noite no Pará o UTC já virou o dia seguinte.
export function quando(iso: string, agora: number = Date.now()) {
  const dia = diaBelem(iso)
  const hoje = diaBelem(agora)
  const ontem = diaBelem(Date.parse(`${hoje}T12:00:00Z`) - 24 * 3600 * 1000)
  const [a, m, d] = dia.split('-')
  const rotulo =
    dia === hoje ? 'hoje' : dia === ontem ? 'ontem' : a === hoje.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a}`
  return `${rotulo}, ${horaBelem(iso)}`
}

// Coordenada em graus, minutos e segundos com o hemisfério em letra, como o
// aplicativo escreve (`formatarCoordenada`, app/src/geo.ts): é a forma do auto
// de infração e a que se dita no rádio. Grau decimal fica para o banco.
export function grausMinutosSegundos(lat: number, lon: number) {
  const um = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v)
    let g = Math.floor(a)
    let m = Math.floor((a - g) * 60)
    let s = Math.round(((a - g) * 60 - m) * 60)
    // O arredondamento do segundo pode dar 60, e 2°57'60" não existe.
    if (s === 60) {
      s = 0
      m += 1
    }
    if (m === 60) {
      m = 0
      g += 1
    }
    return `${g}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${v < 0 ? neg : pos}`
  }
  return `${um(lat, 'N', 'S')} ${um(lon, 'L', 'O')}`
}

// ------------------------------------------------------------------ documento

const NOME_DO_DOCUMENTO: Record<string, string> = {
  auto_infracao: 'Auto de infração',
  notificacao: 'Notificação',
  termo_embargo: 'Termo de embargo',
  termo_apreensao: 'Termo de apreensão',
}

// O nome que o fiscal vê no aparelho: o do enum, ou o que ele escreveu em
// "Outro". Página sem tipo (capturada antes da 0044) diz só "Documento".
export function nomeDoDocumento(r: RegistroCampo) {
  const base =
    (r.tipo_documento && NOME_DO_DOCUMENTO[r.tipo_documento]) ||
    (r.serie && r.serie.trim()) ||
    'Documento'
  return r.numero_documento ? `${base} nº ${r.numero_documento}` : base
}

// O que agrupa as páginas é o documento_id (0085). Página anterior a ele não
// tem a coluna e agrupa pelo par tipo + número, como o aplicativo fazia: é
// a mesma regra do cartão do aparelho, e só ela mantém os dois iguais.
export function chaveDoDocumento(r: Pick<RegistroCampo, 'documento_id' | 'tipo_documento' | 'numero_documento' | 'serie'>) {
  return r.documento_id ?? `${r.tipo_documento ?? ''}|${r.numero_documento ?? ''}|${r.serie ?? ''}`
}

// ------------------------------------------------------------------- contagem

export type Resumo = {
  fotos: number
  audios: number
  // Nota escrita e ponto marcado contam juntos, no ícone de nota: é a "ficha"
  // da ocorrência no aparelho, e o fiscal os escreve no mesmo gesto.
  notas: number
  // Documentos, não páginas: um auto de três páginas é um papel.
  docs: number
  capa: { tipo: 'foto' | 'documento'; caminho: string | null } | null
}

export function resumir(registros: RegistroCampo[], constatacoes: ConstatacaoCampo[]): Resumo {
  const docs = new Set<string>()
  let fotos = 0
  let audios = 0
  let notas = 0
  for (const r of registros) {
    if (r.tipo === 'foto') fotos++
    else if (r.tipo === 'audio') audios++
    else if (r.tipo === 'documento') docs.add(chaveDoDocumento(r))
    else if (r.tipo === 'nota' || r.tipo === 'ponto') notas++
  }
  // A constatação só conta quando diz alguma coisa: ela existe para toda
  // ocorrência classificada (é onde mora o tipo de dano), e contar a que só
  // tem categoria inventaria uma nota que ninguém escreveu.
  for (const c of constatacoes) if ((c.descricao && c.descricao.trim()) || c.lonlat) notas++
  // Capa da linha: a primeira foto. Sem foto, a primeira página de documento
  // (desenhada como papel, como no simulador). Sem nenhuma das duas, nada.
  const foto = registros.find((r) => r.tipo === 'foto')
  const pagina = registros.find((r) => r.tipo === 'documento')
  return {
    fotos,
    audios,
    notas,
    docs: docs.size,
    capa: foto
      ? { tipo: 'foto', caminho: foto.caminho_armazenamento }
      : pagina
        ? { tipo: 'documento', caminho: pagina.caminho_armazenamento }
        : null,
  }
}

// ------------------------------------------------------------ linha do tempo

export type Evento =
  | { tipo: 'origem'; em: string; alertaId: number | null }
  | { tipo: 'fotos'; em: string; itens: RegistroCampo[] }
  | { tipo: 'documento'; em: string; nome: string; paginas: RegistroCampo[] }
  | { tipo: 'audio'; em: string; registro: RegistroCampo }
  | { tipo: 'nota'; em: string; registro: RegistroCampo }
  | { tipo: 'ponto'; em: string; registro: RegistroCampo }
  | { tipo: 'ficha'; em: string; constatacao: ConstatacaoCampo }
  | { tipo: 'outro'; em: string; registro: RegistroCampo }

// A ordem é a do aparelho (capturado_em), na hora em que cada coisa foi
// registrada, como a linha do tempo do aplicativo. Duas regras de agrupamento:
// fotos SEGUIDAS viram um evento só ("5 fotos"), porque o fiscal tira em
// rajada e cinco linhas iguais escondem o resto; e as páginas de um documento
// ficam juntas mesmo que outra coisa tenha sido registrada no meio, porque o
// documento é um papel só.
export function montarLinhaDoTempo(
  registros: RegistroCampo[],
  constatacoes: ConstatacaoCampo[],
  origem: { em: string; alertaId: number | null },
): Evento[] {
  const ordenados = [...registros].sort((a, b) => a.capturado_em.localeCompare(b.capturado_em))
  const corpo: Evento[] = []
  const documentos = new Map<string, Extract<Evento, { tipo: 'documento' }>>()
  for (const r of ordenados) {
    const ultimo = corpo[corpo.length - 1]
    if (r.tipo === 'foto') {
      if (ultimo?.tipo === 'fotos') ultimo.itens.push(r)
      else corpo.push({ tipo: 'fotos', em: r.capturado_em, itens: [r] })
    } else if (r.tipo === 'documento') {
      const chave = chaveDoDocumento(r)
      const doc = documentos.get(chave)
      if (doc) doc.paginas.push(r)
      else {
        const novo = { tipo: 'documento' as const, em: r.capturado_em, nome: nomeDoDocumento(r), paginas: [r] }
        documentos.set(chave, novo)
        corpo.push(novo)
      }
    } else if (r.tipo === 'audio' || r.tipo === 'nota' || r.tipo === 'ponto') {
      corpo.push({ tipo: r.tipo, em: r.capturado_em, registro: r })
    } else {
      // Tipo que o banco ainda não tem: aparece como veio, em vez de sumir.
      corpo.push({ tipo: 'outro', em: r.capturado_em, registro: r })
    }
  }
  for (const doc of documentos.values()) doc.paginas.sort((a, b) => (a.pagina ?? 0) - (b.pagina ?? 0))
  for (const c of constatacoes) {
    const temConteudo =
      (c.descricao && c.descricao.trim()) || c.lonlat || c.tipo_dano || c.area_estimada_ha != null
    if (temConteudo) corpo.push({ tipo: 'ficha', em: c.criado_em_dispositivo, constatacao: c })
  }
  // Ordenação estável: o que empatou no carimbo fica na ordem em que entrou.
  corpo.sort((a, b) => a.em.localeCompare(b.em))
  return [{ tipo: 'origem', em: origem.em, alertaId: origem.alertaId }, ...corpo]
}

// ------------------------------------------------------------------- visor

export type ItemDoVisor = {
  registro: RegistroCampo
  // Nome do documento ("Auto de infração nº 12") nas páginas; nulo nas fotos.
  documento: string | null
  // A página como a linha do tempo a numera: a do aparelho, ou a posição.
  pagina: number | null
}

// O que o visor percorre com as setas, na ordem da linha do tempo. Duas
// sequências, e não uma: quem abriu a página 1 de um auto quer a página 2, e
// não uma foto de mata no meio do papel; quem abriu uma foto quer as outras
// fotos da ocorrência, de todos os grupos, e não só as da mesma rajada.
// Registro sem arquivo entra assim mesmo, para "3 de 5" bater com o "5 fotos"
// que a ficha mostra; o visor diz que o arquivo ainda não chegou.
export function sequenciasDoVisor(eventos: Evento[]): { fotos: ItemDoVisor[]; paginas: ItemDoVisor[] } {
  const fotos: ItemDoVisor[] = []
  const paginas: ItemDoVisor[] = []
  for (const e of eventos) {
    if (e.tipo === 'fotos') for (const r of e.itens) fotos.push({ registro: r, documento: null, pagina: null })
    else if (e.tipo === 'documento')
      e.paginas.forEach((r, i) => paginas.push({ registro: r, documento: e.nome, pagina: r.pagina ?? i + 1 }))
  }
  return { fotos, paginas }
}

// Nome com que o arquivo cai na pasta de downloads: "foto-03.jpg",
// "auto-de-infracao-n-12-pagina-02.jpg". O caminho no bucket é um uuid, e dez
// uuids numa pasta não dizem a ninguém qual é qual (a mesma regra do
// compartilhar do aplicativo, que nomeia foto-01.jpg). A extensão vem do
// caminho, que o sync já tira do mime; sem ela, o nome sai sem extensão.
export function nomeParaBaixar(item: ItemDoVisor, posicao: number) {
  const ext = item.registro.caminho_armazenamento?.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase()
  const fim = ext ? `.${ext}` : ''
  if (!item.documento) return `foto-${String(posicao).padStart(2, '0')}${fim}`
  const doc = item.documento
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${doc || 'documento'}-pagina-${String(item.pagina ?? posicao).padStart(2, '0')}${fim}`
}

// Pontos da ocorrência para o mini-mapa e para a coordenada da ficha: o ponto
// marcado na constatação primeiro (é o que o fiscal escolheu como o lugar do
// fato), depois o de cada registro. Mesma fonte que pontosDaOcorrencia lê.
export function pontosDe(registros: RegistroCampo[], constatacoes: ConstatacaoCampo[]): [number, number][] {
  const pontos: [number, number][] = []
  for (const c of constatacoes) if (c.lonlat) pontos.push(c.lonlat)
  for (const r of registros) {
    const p = pontoDe(r.geom)
    if (p) pontos.push(p)
  }
  return pontos
}

// Iniciais do avatar: primeiro e último nome, como o simulador.
export function iniciais(nome: string | null) {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  const primeira = partes[0][0]
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : ''
  return (primeira + ultima).toUpperCase()
}

// Os seis valores de fábrica do enum tipo_dano, com acento, como os chips do
// aplicativo os escrevem (APRESENTACAO_TIPO). Sem esta tabela a lista dizia
// "Mineracao" e "Exploracao madeireira".
const CATEGORIA_DE_FABRICA: Record<string, string> = {
  desmatamento: 'Desmatamento',
  queimada: 'Queimada',
  exploracao_madeireira: 'Exploração madeireira',
  mineracao: 'Mineração',
  ocupacao_irregular: 'Ocupação irregular',
  outro: 'Outro',
}

// A categoria chega como o fiscal a vê no aparelho: o valor do enum
// ("exploracao_madeireira") ou o que ele escreveu em "Outro". O filtro de
// tipo do alerta também passa por aqui com a classe do DETER
// ("DESMATAMENTO_CR"), por isso o resto vai para minúsculas.
export function categoriaLegivel(categoria: string) {
  const fabrica = CATEGORIA_DE_FABRICA[categoria]
  if (fabrica) return fabrica
  const t = categoria.replace(/_/g, ' ').toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}
