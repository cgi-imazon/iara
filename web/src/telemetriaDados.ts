import { supabase } from './supabase'

// Leitura da telemetria: seis RPCs que só devolvem agregado, nunca linha crua.
// Todas são security invoker por cima da RLS, então o recorte por município é
// o mesmo da sessão: pedir "a telemetria" já devolve só a do tenant de quem
// perguntou. Erro sobe para a tela dizer que não carregou, em vez de fingir
// zero: painel de telemetria mentindo "está tudo quieto" é pior que quebrado.

export type SyncDia = {
  dia: string
  p50_min: number | null
  p90_min: number | null
  registros: number
  falhas: number
  sessoes_expiradas: number
}

export type Funil = {
  no_recorte: number
  abertos: number
  registrar: number
  ocorrencias: number
}

export type AtividadeFiscal = {
  nome: string
  dia: string
  ocorrencias: number
  capturas: number
}

export type Download = {
  evento: 'download_recorte' | 'download_satelite'
  vezes: number
  mediana_s: number | null
  media_mb: number | null
}

export type Integridade = {
  origem_coordenada: { camera: number; exif: number; registro: number; ausente: number }
  concluidas_sem_evidencia: number
  concluidas: number
  conflitos_30d: number
}

export type EventoWeb = {
  evento: string
  vezes: number
}

// As duas abaixo (0090) são SECURITY DEFINER, ao contrário das seis primeiras:
// existem para comparar municípios entre si, e invoker devolveria só o tenant
// ativo. O portão telemetria_liberada() continua vindo antes de qualquer
// leitura, dentro da própria função.

export type DownloadUsuario = {
  municipio: string
  nome: string
  vezes: number
  ultimo: string | null
  kb_ultimo: number | null
  seg_medio: number | null
}

export type OcorrenciaDia = {
  dia: string
  municipio: string
  criadas: number
}

export async function telemetriaSync(dias: number): Promise<SyncDia[]> {
  const { data, error } = await supabase.rpc('telemetria_sync', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as SyncDia[]
}

export async function telemetriaFunil(dias: number): Promise<Funil> {
  const { data, error } = await supabase.rpc('telemetria_funil', { p_dias: dias })
  if (error) throw error
  return data as Funil
}

export async function telemetriaAtividade(dias: number): Promise<AtividadeFiscal[]> {
  const { data, error } = await supabase.rpc('telemetria_atividade', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as AtividadeFiscal[]
}

export async function telemetriaDownloads(dias: number): Promise<Download[]> {
  const { data, error } = await supabase.rpc('telemetria_downloads', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as Download[]
}

export async function telemetriaIntegridade(): Promise<Integridade> {
  const { data, error } = await supabase.rpc('telemetria_integridade')
  if (error) throw error
  return data as Integridade
}

export async function telemetriaWeb(dias: number): Promise<EventoWeb[]> {
  const { data, error } = await supabase.rpc('telemetria_web', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as EventoWeb[]
}

export async function telemetriaDownloadPorUsuario(dias: number): Promise<DownloadUsuario[]> {
  const { data, error } = await supabase.rpc('telemetria_download_por_usuario', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as DownloadUsuario[]
}

export async function telemetriaOcorrenciasPorDia(dias: number): Promise<OcorrenciaDia[]> {
  const { data, error } = await supabase.rpc('telemetria_ocorrencias_por_dia', { p_dias: dias })
  if (error) throw error
  return (data ?? []) as OcorrenciaDia[]
}
