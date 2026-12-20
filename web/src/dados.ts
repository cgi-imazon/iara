import type { Feature, FeatureCollection } from 'geojson'
import { supabase } from './supabase'
import { erroDoAuth } from './regraSenha'
import { umaVez } from './emVoo'
import { ehPontoNulo, pontoDe, type Geo } from './ponto'

// O município não aparece mais em lugar nenhum do cliente. Quem recorta é a
// RLS, pelo tenant da sessão: pedir "os alertas" já devolve só os do município
// de quem perguntou. Cravar o código aqui foi o que fez a web de Paragominas
// aparecer para qualquer um que entrasse.
export type Tenant = {
  nome: string
  cod_municipio_ibge: string
  centro_lat: number | null
  centro_lon: number | null
  tem_modelo_documento: boolean
}

export type Prioritario = {
  alerta_id: number
  classe: string | null
  data_alerta: string | null
  dias_desde_alerta: number | null
  area_ha: number | null
  cod_imovel: string | null
  condicao_imovel: string | null
  // Tem embargo ligado ao IMÓVEL, em qualquer data: alimenta a frase "o imóvel
  // tem embargo registrado". Sem filtro temporal de propósito (0042).
  tem_embargo: boolean
  // O polígono do ALERTA cai dentro de área embargada ainda ativa (sem
  // desembargo casado) e lavrada até a data do alerta. É a checagem geométrica,
  // a única das quatro que não depende de o alerta cair em imóvel com CAR.
  embargo_no_alerta: boolean
  // Autos com coordenada no imóvel, lavrados ATÉ a data do alerta (0025/0042).
  // Conta linhas da base: o mesmo auto pode vir em mais de uma localização.
  qtd_autos: number
  tem_autorizacao_vigente: boolean
  // Tipos de registro oficial que agravam e cruzam com o alerta (embargo,
  // autuação anterior): 0, 1 ou 2. Substituiu o score na cor do mapa.
  qtd_cruzamentos: number
  motivos: string[]
  resumo: string | null
  lat: number | null
  lon: number | null
}

export type Ocorrencia = {
  id: string
  titulo: string | null
  // `descricao` saiu na 0072: a coluna existia desde a 0002 e ficou em 0 de 53
  // linhas. A descrição do fiscal sempre viveu em `constatacao.descricao`.
  alerta_id: number | null
  cod_imovel: string | null
  ordem_fiscalizacao: string | null
  status: string
  criado_em_dispositivo: string
  recebido_em: string
  // Quem assina o relatório é quem foi a campo. Vem embutido para não fazer uma
  // consulta de perfil por ocorrência.
  autor: { nome: string; matricula: string | null } | null
}

// A matrícula é o que identifica o agente no documento, então a assinatura sai
// com ela ou não sai. O join é pela FK autor_id, a única de ocorrencia para perfil.
const OCORRENCIA = '*, autor:perfil!autor_id (nome, matricula)'

export type Registro = {
  id: string
  ocorrencia_id: string
  tipo: string
  texto: string | null
  caminho_armazenamento: string | null
  hash_sha256: string | null
  precisao_m: number | null
  capturado_em: string
}

export type FonteAtualizacao = {
  fonte: string
  executado_em: string
  dado_ate: string | null
  registros: number | null
}

// Carimbo do pipeline diário (fonte_atualizacao, migração 0036). A RLS recorta
// pro município da sessão. Vazio = a carga ainda foi manual, sem carimbo.
export function atualizacoes(): Promise<FonteAtualizacao[]> {
  return umaVez('atualizacoes', async () => {
    const { data, error } = await supabase
      .from('fonte_atualizacao')
      .select('fonte, executado_em, dado_ate, registros')
    if (error) return []
    return data ?? []
  })
}

// Registro oficial bruto, como veio da fonte (RPC grounding_do_alerta).
export type RegistroBruto = Record<string, string | number | boolean | null>

export type Grounding = {
  alerta: RegistroBruto | null
  imovel: RegistroBruto | null
  embargos: RegistroBruto[]
  desembargos: RegistroBruto[]
  autos: RegistroBruto[]
  autorizacoes: RegistroBruto[]
}

export async function groundingDoAlerta(alertaId: number): Promise<Grounding> {
  const { data, error } = await supabase.rpc('grounding_do_alerta', { p_alerta_id: alertaId })
  if (error) throw error
  return data as Grounding
}

export type Perfil = {
  id: string
  nome: string
  papel: 'fiscal' | 'coordenador'
  ativo: boolean
}

// O próprio usuário, com o tenant_id que o storage usa como primeira pasta.
export async function meuPerfil(): Promise<(Perfil & { tenant_id: string }) | null> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth?.user) return null
  const { data, error } = await supabase
    .from('perfil')
    .select('id, nome, papel, ativo, tenant_id')
    .eq('id', auth.user.id)
    .single()
  if (error) return null
  // O storage recorta pela pasta do tenant ATIVO (meu_tenant()), não pelo do
  // perfil. Para quem tem um tenant só os dois coincidem; para Imazon e Moiru
  // enviar a base com o tenant do perfil cairia na pasta errada e a política
  // negaria.
  const ativo = (await meusTenants()).find((t) => t.ativo)
  return { ...data, tenant_id: ativo?.id ?? data.tenant_id }
}

// Todos os usuários do município (a RLS recorta ao tenant da sessão).
export async function listarPerfis(): Promise<Perfil[]> {
  const { data, error } = await supabase
    .from('perfil')
    .select('id, nome, papel, ativo')
    .order('nome')
  if (error) return []
  return data ?? []
}

// O que a lista de Equipe mostra além do perfil, e só para a coordenação: o
// e-mail mora em auth.users e o uso do app em evento_uso, os dois fora da
// RLS de quem chama. Função antiga (sem 'listar') ou erro: lista vazia, e a
// tela segue sem as colunas novas em vez de quebrar.
export type DetalheDaPessoa = {
  id: string
  email: string | null
  ultimo_login: string | null
  ultimo_uso_app: string | null
  // Até quando vale a senha provisória; null quando a pessoa já criou a dela.
  provisoria_ate: string | null
  varios_orgaos: boolean
  // Nunca registrou nada (0130): a coordenação pode remover a conta de vez.
  removivel?: boolean
}

export async function detalhesDaEquipe(): Promise<DetalheDaPessoa[]> {
  const { data, error } = await supabase.functions.invoke('admin-usuarios', { body: { acao: 'listar' } })
  if (error || !Array.isArray(data?.pessoas)) return []
  return data.pessoas as DetalheDaPessoa[]
}

// Gestão de usuários: passa pela Edge Function admin-usuarios, que valida no
// servidor que quem chama é coordenação ativa. O cliente só transporta.
// O id de quem está logado, uma vez por carga: a pílula de autoria usa para
// escrever "Você" nas ocorrências da própria pessoa.
export function meuId(): Promise<string | null> {
  return umaVez('meuId', async () => {
    const { data } = await supabase.auth.getUser()
    return data?.user?.id ?? null
  })
}

// Troca a própria senha (Ajustes, "Mudar senha"). Pede a atual antes, de
// propósito: quem acha a web aberta num computador da secretaria não troca a
// senha de outra pessoa. Conferir é entrar de novo com ela; a sessão continua
// a mesma pessoa. Devolve a frase de erro, ou null se trocou.
export async function trocarMinhaSenha(atual: string, nova: string): Promise<string | null> {
  const { data: auth } = await supabase.auth.getUser()
  const email = auth?.user?.email
  if (!email) return 'Sessão vencida. Entre de novo.'
  const conferida = await supabase.auth.signInWithPassword({ email, password: atual })
  if (conferida.error) return 'A senha atual não confere.'
  const { error } = await supabase.auth.updateUser({ password: nova })
  return error ? erroDoAuth(error.message) : null
}

export async function adminUsuarios(
  corpo: Record<string, unknown>,
): Promise<{ ok?: boolean; senha?: string; ate?: string; erro?: string; codigo?: string }> {
  const { data, error } = await supabase.functions.invoke('admin-usuarios', { body: corpo })
  if (error) {
    // O corpo da resposta de erro da função tem a mensagem real.
    try {
      const detalhe = await (error as { context?: Response }).context?.json()
      if (detalhe?.erro) return { erro: detalhe.erro, codigo: detalhe.codigo }
    } catch {
      /* cai no genérico */
    }
    return { erro: error.message ?? 'falha na chamada' }
  }
  return data ?? { erro: 'resposta vazia' }
}

// Upload de base da secretaria (bucket 'bases', só coordenação pela política).
// O nome do arquivo vira chave de storage, então sai sem acento nem espaço.
export async function enviarBase(tenantId: string, arquivo: File): Promise<string | null> {
  const limpo = arquivo.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
  const caminho = `${tenantId}/${new Date().toISOString().slice(0, 10)}-${limpo}`
  const { error } = await supabase.storage.from('bases').upload(caminho, arquivo)
  return error ? error.message : null
}

export type BaseEnviada = { name: string; created_at: string; metadata: { size: number } | null }

export async function listarBases(tenantId: string): Promise<BaseEnviada[]> {
  const { data, error } = await supabase.storage
    .from('bases')
    .list(tenantId, { sortBy: { column: 'created_at', order: 'desc' } })
  if (error) return []
  return (data ?? []) as BaseEnviada[]
}

// A política "meu tenant" já devolve uma linha só, a do usuário da sessão.
export async function meuTenant(): Promise<Tenant | null> {
  const { data, error } = await supabase
    .from('tenant')
    .select('nome, cod_municipio_ibge, centro_lat, centro_lon, tem_modelo_documento')
    .single()
  if (error) return null
  return data
}

export type TenantDisponivel = {
  id: string
  nome: string
  slug: string
  cod_municipio_ibge: string
  ativo: boolean
}

// Os tenants que este usuário pode olhar (0066). Fiscal e coordenador têm um
// só; Imazon e Moiru têm os quatro e escolhem qual está ativo.
export function meusTenants(): Promise<TenantDisponivel[]> {
  return umaVez('meusTenants', async () => {
    const { data, error } = await supabase.rpc('meus_tenants')
    if (error) return []
    return (data ?? []) as TenantDisponivel[]
  })
}

// Troca o tenant ativo no servidor. Quem chama recarrega a página: todo cache
// do cliente foi montado para o tenant anterior.
export async function escolherTenant(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('escolher_tenant', { p_tenant_id: id })
  return error ? error.message : null
}

// Só os municípios que mandaram a própria base têm embargo e auto municipais.
// Sem esta checagem o rodapé creditaria a secretaria por um dado que ela não
// forneceu. A RLS já limita a contagem ao município da sessão.
export async function temBaseMunicipal(): Promise<boolean> {
  const { count, error } = await supabase
    .from('embargo_area')
    .select('id', { count: 'exact', head: true })
    .eq('fonte', 'SEMMA')
  if (error) return false
  return (count ?? 0) > 0
}

const COLUNAS =
  'alerta_id, classe, data_alerta, dias_desde_alerta, area_ha, cod_imovel, condicao_imovel, tem_embargo, embargo_no_alerta, qtd_autos, tem_autorizacao_vigente, qtd_cruzamentos, motivos, resumo, lat, lon'

// Duas ordenações: "data" traz os mais recentes primeiro, "area" as maiores
// áreas. A ordenação é do servidor de propósito.
//
// O corte fixo de 31 dias saiu (14/08). Ele era contado a partir de HOJE, mas o
// DETER chega com semanas de atraso, então a janela real era só a interseção
// entre as duas coisas: em 14/08 a tela padrão mostrava 1 alerta em Ulianópolis
// e 23 em Paragominas, sem dizer por quê. Pior, com o dado 32 dias atrasado a
// lista zeraria e o fiscal leria "não há desmatamento no meu município". Agora
// a lista é sempre os N mais recentes, e a tela declara o recorte que mostra.
// Um alerta pelo número. A lista carrega os 300 mais recentes, então alerta
// antigo (ou clicado no mapa, que desenha mais que a lista) não está em memória
// e a ficha não abriria.
export async function alertaPorId(alertaId: number): Promise<Prioritario | null> {
  const { data, error } = await supabase
    .from('alerta_prioritario')
    .select(COLUNAS)
    .eq('alerta_id', alertaId)
    .maybeSingle()
  if (error) return null
  return (data as Prioritario) ?? null
}

export function faixaDeDatas(itens: Prioritario[]): { de: string; ate: string } | null {
  const datas = itens.map((i) => i.data_alerta).filter((d): d is string => !!d).sort()
  if (datas.length === 0) return null
  return { de: datas[0], ate: datas[datas.length - 1] }
}

// Recorte temporal ancorado na data mais recente do dado do município, nunca
// em hoje: o DETER atrasa 14 a 26 dias e ancorar em `now()` foi o que escondeu
// 1.287 dos 1.288 alertas de Ulianópolis em 14/08.
export function ancoraDoRecorte(): Promise<{ ate: string | null; alertas_no_municipio: number } | null> {
  return umaVez('ancoraDoRecorte', async () => {
    const { data, error } = await supabase.rpc('ancora_do_recorte')
    if (error) return null
    return data?.[0] ?? null
  })
}

// `meses` nulo = tudo. O retorno traz `recorte` ao lado de `features`, com
// quantos foram desenhados e quantos existem: o teto tem que ser visível, que é
// o que faltava no limite de 200 que ninguém declarava.
export type Recorte = { desenhados: number; no_recorte?: number; no_acervo?: number; truncado: boolean }

export async function alertasNoRecorte(meses: number | null) {
  const { data, error } = await supabase.rpc('alertas_no_recorte', { p_meses: meses })
  if (error) throw error
  return data as FeatureCollection & { recorte?: Recorte }
}

export async function evidenciasNoMapa() {
  const { data, error } = await supabase.rpc('evidencias_no_mapa', {})
  if (error) throw error
  const fc = data as FeatureCollection & { recorte?: Recorte }
  return { ...fc, features: (fc.features ?? []).filter((f) => !ehPontoNulo(f.geometry as Geo)) }
}

export async function contextoDoAlerta(alertaId: number) {
  const { data, error } = await supabase.rpc('contexto_do_alerta', { p_alerta_id: alertaId })
  if (error) throw error
  return data as FeatureCollection
}

// Teto da LISTA, não do acervo. 200 é o que cabe numa tela sem virtualizar e
// sem o navegador engasgar; acima disso ninguém rola. O acervo inteiro sai pela
// planilha, que pagina (ver todosOsPrioritarios abaixo).
//
// Antes deste número o teto era 1.000, e ele não tinha sido escolhido por
// ninguém: era o corte de resposta do PostgREST aparecendo como se fosse
// decisão de produto. O `p_teto` da função é 2.000 e nunca chegava a valer.
//
// O recorte continua declarado na tela ("a lista mostra N de M nesta janela").
// Baixar o teto sem essa frase seria esconder mais e avisar menos.
const TETO_DA_LISTA = 200

export async function prioritariosNoRecorte(
  meses: number | null,
  ordem: 'data' | 'area',
): Promise<{ itens: Prioritario[]; noRecorte: number }> {
  const { data, error } = await supabase.rpc('prioritarios_no_recorte', {
    p_meses: meses,
    p_ordem: ordem,
    p_teto: TETO_DA_LISTA,
  })
  if (error) throw error
  const linhas = (data ?? []) as { dados: Prioritario; no_recorte: number }[]
  return { itens: linhas.map((l) => l.dados), noRecorte: linhas[0]?.no_recorte ?? 0 }
}

// O PostgREST corta a resposta em 1.000 linhas, e é daí que vinha o teto da
// planilha: ela exportava o que a lista tinha na mão. Exportar 1.000 de 3.314
// sem o usuário pedir é pior que exportar nada, porque o arquivo sai do sistema
// e vira anexo de processo com a cara de acervo completo.
//
// A lista pode continuar com teto, que ninguém rola 20 mil linhas. A planilha
// não pode: ela pagina até o fim da janela escolhida.
//
// O `p_teto` da função é 2.000 por padrão e nunca chegava a valer, porque o
// corte do PostgREST vem antes. Aqui ele é passado explicitamente para não
// virar um segundo teto escondido atrás do primeiro.
const PAGINA = 1000

// Os mesmos alertas que o mapa desenha (alertas_no_recorte corta em 2.000, do
// mais recente para o mais antigo), com os campos de cruzamento que o GeoJSON
// do mapa não traz. É daqui que sai a cor de cada polígono (casca/camadas.ts),
// sem pedir função nova ao banco.
export async function alertasDesenhados(meses: number | null): Promise<Prioritario[]> {
  const todos: Prioritario[] = []
  for (let de = 0; de < 2000; de += PAGINA) {
    const { data, error } = await supabase
      .rpc('prioritarios_no_recorte', { p_meses: meses, p_ordem: 'data', p_teto: 2000 })
      .range(de, de + PAGINA - 1)
    if (error) throw error
    const linhas = (data ?? []) as { dados: Prioritario }[]
    todos.push(...linhas.map((l) => l.dados))
    if (linhas.length < PAGINA) break
  }
  return todos
}

export async function todosOsPrioritarios(
  meses: number | null,
  ordem: 'data' | 'area',
  aoProgredir?: (carregados: number, total: number) => void,
): Promise<Prioritario[]> {
  const todos: Prioritario[] = []
  let total = Infinity

  for (let de = 0; de < total; de += PAGINA) {
    const { data, error } = await supabase
      .rpc('prioritarios_no_recorte', { p_meses: meses, p_ordem: ordem, p_teto: 100000 })
      .range(de, de + PAGINA - 1)
    if (error) throw error

    const linhas = (data ?? []) as { dados: Prioritario; no_recorte: number }[]
    if (linhas.length === 0) break
    if (total === Infinity) total = linhas[0]?.no_recorte ?? linhas.length

    todos.push(...linhas.map((l) => l.dados))
    aoProgredir?.(todos.length, total)

    // Página curta significa fim do conjunto. Sem esta saída, um total maior que
    // o real deixaria o laço pedindo páginas vazias até estourar o contador.
    if (linhas.length < PAGINA) break
  }

  return todos
}

export async function alertaGeojson(alertaId: number) {
  const { data, error } = await supabase.rpc('alerta_geojson', { p_alerta_id: alertaId })
  if (error) throw error
  return data as FeatureCollection
}

export async function embargosGeojson() {
  const { data, error } = await supabase.rpc('embargos_geojson')
  if (error) throw error
  return data as FeatureCollection
}

// O embargo do IBAMA vem em duas formas: ponto (o que a consulta pública dá) e
// polígono (o shapefile das áreas). O polígono é o que responde "o alerta cai
// dentro do embargo", então tem que estar desenhado, não só marcado.
export async function embargoAreasGeojson() {
  const { data, error } = await supabase.rpc('embargo_areas_geojson')
  if (error) throw error
  return data as FeatureCollection
}

// Camada completa do CAR do município (pedido de Paragominas, 04/09). Pesada
// (0,7 a 2,2 MB simplificada), então só é buscada quando o interruptor liga.
export async function carDoMunicipio() {
  const { data, error } = await supabase.rpc('car_do_municipio')
  if (error) throw error
  return data as { gerado_em: string; recorte: { total: number }; car: FeatureCollection }
}

// O recorte do app também serve à web: é de onde sai o limite municipal
// (pedido de Tailândia, 04/09). Chave `limite` vazia enquanto o ETL não rodar.
export async function limiteDoMunicipio(): Promise<FeatureCollection | null> {
  const { data, error } = await supabase.rpc('recorte_do_municipio')
  if (error) return null
  const limite = data?.limite as FeatureCollection | undefined
  return limite && limite.features.length > 0 ? limite : null
}

// PrevisIA (Imazon), migração 0117: células de ~1 km cruzadas com alerta e
// imóvel. Aviso na ficha; fora do download. Única exceção, pedida em 15/10: o
// chip "Maior risco" da lista do Mapa filtra e ordena pela classe dominante.
export type ClassePrevisia = { classe: number; rotulo: string; de: number; ate: number | null; cor: string }
type BasePrevisia = { ano: number; classes: ClassePrevisia[]; classes_provisorias: boolean; classe_aviso: number }
export type CamadaPrevisia = BasePrevisia & { fonte: string; geojson: FeatureCollection }
export type FatiaPrevisia = { classe: number; ha: number; fracao: number }
export type PrevisiaDoAlerta = BasePrevisia & {
  alerta: { dominante: number | null; fracao: number | null; aviso: boolean; distribuicao: FatiaPrevisia[] }
  imovel: { cod_imovel: string; dominante: number | null; aviso: boolean; distribuicao: FatiaPrevisia[] } | null
}

// Nulo quando o município não tem PrevisIA carregado.
export async function camadaPrevisia(): Promise<CamadaPrevisia | null> {
  const { data, error } = await supabase.rpc('previsia_do_municipio')
  if (error) return null
  return (data as CamadaPrevisia | null) ?? null
}

export async function previsiaDoAlerta(alertaId: number): Promise<PrevisiaDoAlerta | null> {
  const { data, error } = await supabase.rpc('previsia_do_alerta', { p_alerta_id: alertaId })
  if (error) return null
  return (data as PrevisiaDoAlerta | null) ?? null
}

// Classe dominante de cada alerta do município, para o chip "Maior risco",
// mais o rótulo de cada classe. Mapa vazio quando não há PrevisIA ou a
// consulta falha: o chip some.
export type RiscoDosAlertas = { porAlerta: Map<number, number>; rotulo: Map<number, string> }
export async function classesPrevisiaDosAlertas(): Promise<RiscoDosAlertas> {
  const vazio = { porAlerta: new Map(), rotulo: new Map() }
  const { data, error } = await supabase.rpc('previsia_dos_alertas')
  if (error || !data) return vazio
  const d = data as { classes: ClassePrevisia[] | null; alertas: Record<string, number> }
  return {
    porAlerta: new Map(Object.entries(d.alertas).map(([id, classe]) => [Number(id), classe])),
    rotulo: new Map((d.classes ?? []).map((c) => [c.classe, c.rotulo])),
  }
}

export async function imovelGeojson(codImovel: string) {
  const { data, error } = await supabase.rpc('imovel_geojson', { p_cod_imovel: codImovel })
  if (error) throw error
  return data as Feature | null
}

export async function ocorrenciasDoAlerta(alertaId: number): Promise<Ocorrencia[]> {
  const { data, error } = await supabase
    .from('ocorrencia')
    .select(OCORRENCIA)
    .eq('alerta_id', alertaId)
    .order('recebido_em', { ascending: false })
  if (error) throw error
  return data ?? []
}

// Uma ocorrência pelo id, para o endereço (#/mapa/ocorrencia/<id>) abrir a
// ficha direto. Só devolve o que a RLS do tenant da sessão deixa ver.
export async function ocorrenciaPorId(id: string): Promise<Ocorrencia | null> {
  const { data, error } = await supabase.from('ocorrencia').select(OCORRENCIA).eq('id', id).maybeSingle()
  if (error) return null
  return data ?? null
}

export async function ocorrenciasRecentes(limite = 50): Promise<Ocorrencia[]> {
  const { data, error } = await supabase
    .from('ocorrencia')
    .select(OCORRENCIA)
    .order('recebido_em', { ascending: false })
    .limit(limite)
  if (error) throw error
  return data ?? []
}

// A constatação é onde o aplicativo guarda o ponto marcado e a nota escrita
// (descrição, coordenada, tipo de dano, área estimada). Sem ela a ficha
// mostrava só foto e áudio e o fiscal via o ponto sumir (22/08).
export interface Constatacao {
  id: string
  ocorrencia_id: string
  descricao: string | null
  tipo_dano: string | null
  area_estimada_ha: number | null
  precisao_m: number | null
  lonlat: [number, number] | null
  criado_em_dispositivo: string
}

export async function constatacoesDaOcorrencia(ocorrenciaId: string): Promise<Constatacao[]> {
  const { data, error } = await supabase
    .from('constatacao')
    .select('id, ocorrencia_id, descricao, tipo_dano, area_estimada_ha, precisao_m, criado_em_dispositivo, geom')
    .eq('ocorrencia_id', ocorrenciaId)
    .order('criado_em_dispositivo', { ascending: true })
  if (error) throw error
  return (data ?? []).map((c) => {
    return {
      id: c.id,
      ocorrencia_id: c.ocorrencia_id,
      descricao: c.descricao,
      tipo_dano: c.tipo_dano,
      area_estimada_ha: c.area_estimada_ha,
      precisao_m: c.precisao_m,
      lonlat: pontoDe(c.geom as Geo),
      criado_em_dispositivo: c.criado_em_dispositivo,
    }
  })
}

// Só as coordenadas dos registros e constatações de uma ocorrência, para o
// mapa enquadrar a ficha aberta mesmo quando a fonte `evidencias` ainda não
// chegou ou não a contém (teto de 2000 da RPC). Barato: duas consultas por id.
export async function pontosDaOcorrencia(ocorrenciaId: string): Promise<[number, number][]> {
  const [r, c] = await Promise.all([
    supabase.from('registro').select('geom').eq('ocorrencia_id', ocorrenciaId).not('geom', 'is', null),
    supabase.from('constatacao').select('geom').eq('ocorrencia_id', ocorrenciaId).not('geom', 'is', null),
  ])
  const pontos: [number, number][] = []
  for (const linha of [...(r.data ?? []), ...(c.data ?? [])]) {
    const p = pontoDe(linha.geom as Geo)
    if (p) pontos.push(p)
  }
  return pontos
}

export async function registrosDaOcorrencia(ocorrenciaId: string): Promise<Registro[]> {
  const { data, error } = await supabase
    .from('registro')
    .select('*')
    .eq('ocorrencia_id', ocorrenciaId)
    .order('capturado_em', { ascending: true })
  if (error) throw error
  return data ?? []
}

export async function urlAssinada(caminho: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('evidencias').createSignedUrl(caminho, 3600)
  if (error) return null
  return data?.signedUrl ?? null
}

// Log de auditoria (migração 0050, TdR §12). O cliente não escreve na tabela:
// só chama esta função, que é a única porta.
export async function registrarAuditoria(
  acao: 'criacao' | 'edicao' | 'exportacao' | 'exclusao',
  entidade: string,
  entidadeId: string | null,
  detalhe: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.rpc('registrar_auditoria', {
    p_acao: acao,
    p_entidade: entidade,
    p_entidade_id: entidadeId,
    p_detalhe: detalhe,
  })
  if (error) throw error
}

// Baixa o binário de uma evidência. O link assinado vale uma hora e é o mesmo
// caminho que a tela usa para exibir; aqui a resposta vira bytes para o ZIP.
export async function baixarEvidencia(caminho: string): Promise<Blob | null> {
  const { data, error } = await supabase.storage.from('evidencias').download(caminho)
  if (error) return null
  return data
}

// Uma consulta com tudo que o manifesto do pacote precisa (RPC da 0051): a tela
// busca registro por ocorrência e não traz coordenada nem autor.
export type RegistroPacote = {
  ocorrencia_id: string
  ocorrencia_titulo: string | null
  ocorrencia_criada_em: string
  registro_id: string
  tipo: string
  texto: string | null
  caminho_armazenamento: string | null
  hash_sha256: string | null
  lat: number | null
  lon: number | null
  precisao_m: number | null
  capturado_em: string
  autor: string | null
  matricula: string | null
}

export async function registrosParaPacote(alertaId: number): Promise<RegistroPacote[]> {
  const { data, error } = await supabase.rpc('registros_para_pacote', { p_alerta_id: alertaId })
  if (error) throw error
  return data ?? []
}

// Mesma projeção, escopo por ocorrência: é o que empacota a ocorrência SEM
// alerta (Paragominas registrou uma em campo em 01/09 e a web não tinha como
// baixar os arquivos).
export async function registrosParaPacoteOcorrencia(ocorrenciaId: string): Promise<RegistroPacote[]> {
  const { data, error } = await supabase.rpc('registros_para_pacote_ocorrencia', {
    p_ocorrencia_id: ocorrenciaId,
  })
  if (error) throw error
  return data ?? []
}

// Lista de ocorrências com filtro (RPC da 0052). Substitui `pendencias`, que
// vira o filtro `soPendentes` ligado por padrão.
export type Diligencia = {
  ocorrencia_id: string
  titulo: string | null
  // Quem batiza a ocorrência é a CATEGORIA, não o título: desde 23/08 o
  // aplicativo grava em `titulo` só um carimbo automático ("Ocorrência 23/08
  // 14:32"), e listar por ele dá uma coluna de linhas iguais.
  categoria: string | null
  status: string
  arquivada_em: string | null
  // 'diligencia_aberta' saiu na 0073: ninguém mais conclui ocorrência no
  // aplicativo, então esse motivo marcava TODAS e a caixa nunca esvaziava.
  motivo_pendencia: 'sem_evidencia' | 'sem_categoria' | null
  alerta_id: number | null
  cod_imovel: string | null
  autor_id: string | null
  autor: string | null
  classe_alerta: string | null
  criado_em: string
  registros: number
  com_arquivo: number
}

// O nome que a lista e a ficha mostram: um só, o autor da ocorrência, que é
// quem assina. Numa junção, a coordenação escolhe a principal por esse nome
// (decisão de produto, 10/11: uma ocorrência, um relatório, um responsável). Quem mais
// registrou nela continua no banco, mas não aparece como coautor.
export function nomeDoResponsavel(d: Pick<Diligencia, 'autor'>): string {
  return d.autor ?? 'fiscal não identificado'
}

export async function ocorrencias(f: {
  desde?: string | null
  ate?: string | null
  autor?: string | null
  classe?: string | null
  soPendentes: boolean
  incluirArquivadas?: boolean
}): Promise<Diligencia[]> {
  const filtro = {
    p_desde: f.desde || null,
    p_ate: f.ate || null,
    p_autor: f.autor || null,
    p_so_pendentes: f.soPendentes,
    p_classe: f.classe || null,
    p_incluir_arquivadas: f.incluirArquivadas ?? false,
  }
  return umaVez(`ocorrencias ${JSON.stringify(filtro)}`, async () => {
    const { data, error } = await supabase.rpc('diligencias_do_tenant', filtro)
    if (error) throw error
    return data ?? []
  })
}

// Juntar ocorrências (0127). Dois fiscais no mesmo ponto abrem duas
// ocorrências; a coordenação junta depois. Tudo aqui tolera a migração ainda
// não aplicada: sem ela não há sugestão nem juntada, e a tela segue como era.
export type ParSugerido = { a: string; b: string; motivos: string[]; distancia_m: number | null }

export async function sugestoesDeJuncao(): Promise<ParSugerido[]> {
  const { data, error } = await supabase.rpc('sugestoes_de_juncao')
  if (error) return []
  return data ?? []
}

export type Juntada = { id: string; incorporada_a: string; incorporada_em: string }

export async function ocorrenciasJuntadas(): Promise<Juntada[]> {
  const { data, error } = await supabase
    .from('ocorrencia')
    .select('id, incorporada_a, incorporada_em')
    .not('incorporada_a', 'is', null)
  if (error) return []
  return (data ?? []) as Juntada[]
}

// O cabeçalho que a comparação mostra lado a lado. Tipo, área e nota moram na
// constatação; o CAR, na ocorrência (vem da lista).
export type CabecalhoDaFicha = {
  ocorrencia_id: string
  tipo_dano: string | null
  tipo_outro: string | null
  area_estimada_ha: number | null
  descricao: string | null
}

export async function cabecalhosDasFichas(ids: string[]): Promise<Record<string, CabecalhoDaFicha>> {
  const { data, error } = await supabase
    .from('constatacao')
    .select('ocorrencia_id, tipo_dano, campos_extras, area_estimada_ha, descricao, atualizado_em_dispositivo')
    .in('ocorrencia_id', ids)
    .order('atualizado_em_dispositivo', { ascending: false })
  if (error) throw error
  const saida: Record<string, CabecalhoDaFicha> = {}
  for (const c of data ?? []) {
    if (saida[c.ocorrencia_id]) continue
    saida[c.ocorrencia_id] = {
      ocorrencia_id: c.ocorrencia_id,
      tipo_dano: c.tipo_dano,
      tipo_outro: (c.campos_extras as { tipo_outro?: string } | null)?.tipo_outro ?? null,
      area_estimada_ha: c.area_estimada_ha,
      descricao: c.descricao,
    }
  }
  return saida
}

export type CampoDoCabecalho = 'tipo' | 'area' | 'nota' | 'car'

export async function juntarOcorrencias(
  principal: string,
  outras: string[],
  cabecalho: Partial<Record<CampoDoCabecalho, string>>,
): Promise<void> {
  const { error } = await supabase.rpc('juntar_ocorrencias', {
    p_principal: principal,
    p_outras: outras,
    p_cabecalho: cabecalho,
  })
  if (error) throw error
}

export async function desfazerJuncao(principal: string): Promise<void> {
  const { error } = await supabase.rpc('desfazer_juncao', { p_principal: principal })
  if (error) throw error
}

// Classes de alerta presentes no município da sessão, para a tela não oferecer
// filtro que não devolve nada.
export async function classesDeAlerta(): Promise<{ classe: string; alertas: number }[]> {
  const { data, error } = await supabase.rpc('classes_de_alerta')
  if (error) return []
  return data ?? []
}

export type CategoriaFeedback =
  | 'lugar_errado'
  | 'area_nao_confere'
  | 'ja_verificado'
  | 'imovel_errado'
  | 'outro'

// Feedback do fiscal sobre um alerta (RPC registrar_feedback_alerta, migração 0060).
export async function registrarFeedbackAlerta(
  alertaGid: number,
  categoria: CategoriaFeedback,
  texto: string,
): Promise<void> {
  const { error } = await supabase.rpc('registrar_feedback_alerta', {
    p_alerta_gid: alertaGid,
    p_categoria: categoria,
    p_texto: texto.trim() === '' ? null : texto.trim(),
  })
  if (error) throw error
}

// Páginas de documento fotografadas no aplicativo desde `desde` (Início,
// "Papéis lavrados"). Leitura direta da tabela, pela RLS da sessão: nenhuma
// função nova no banco. Quem conta DOCUMENTOS, e não páginas, é
// casca/painel.ts. O teto é declarado: passou dele, a tela diz que a conta
// parou ali em vez de mostrar um número menor como se fosse o todo.
export const TETO_PAGINAS_DE_DOCUMENTO = 1000

export type PaginaDocumento = {
  ocorrencia_id: string
  documento_id: string | null
  tipo_documento: string | null
  numero_documento: string | null
  serie: string | null
  capturado_em: string
}

export async function paginasDeDocumento(desde: string): Promise<{ paginas: PaginaDocumento[]; noTeto: boolean }> {
  const { data, error } = await supabase
    .from('registro')
    .select('ocorrencia_id, documento_id, tipo_documento, numero_documento, serie, capturado_em')
    .eq('tipo', 'documento')
    .gte('capturado_em', desde)
    .order('capturado_em', { ascending: false })
    .limit(TETO_PAGINAS_DE_DOCUMENTO)
  if (error) throw error
  const paginas = (data ?? []) as PaginaDocumento[]
  return { paginas, noTeto: paginas.length >= TETO_PAGINAS_DE_DOCUMENTO }
}

// Fotos e páginas de documento de umas poucas ocorrências (Início, "Do
// campo"): uma consulta só para todas, em vez de duas por ocorrência.
export type RegistroResumido = {
  ocorrencia_id: string
  tipo: string
  caminho_armazenamento: string | null
  capturado_em: string
  geom: { type?: string; coordinates?: [number, number] } | null
  documento_id: string | null
  tipo_documento: string | null
  numero_documento: string | null
  serie: string | null
}

export async function fotosEDocumentos(ocorrenciaIds: string[]): Promise<RegistroResumido[]> {
  if (ocorrenciaIds.length === 0) return []
  const { data, error } = await supabase
    .from('registro')
    .select('ocorrencia_id, tipo, caminho_armazenamento, capturado_em, geom, documento_id, tipo_documento, numero_documento, serie')
    .in('ocorrencia_id', ocorrenciaIds)
    .in('tipo', ['foto', 'documento'])
    .order('capturado_em', { ascending: true })
  if (error) throw error
  return (data ?? []) as RegistroResumido[]
}
