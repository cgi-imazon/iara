// Alertas no mapa do aplicativo: a RPC pacote_de_alertas (migração 0061)
// devolve numa chamada os alertas da janela com geometria cheia, motivos e
// centro, mais o contexto (imóvel, embargo, desembargo) deduplicado. A
// resposta inteira vai para um arquivo e o mapa funciona sem rede.
//
// Arquivo, não SQLite: o GeoJSON é lido inteiro e entregue ao MapLibre;
// coluna JSON não daria consulta nenhuma. Só o carimbo da última atualização
// mora em preferencia, para a interface dizer "alertas de dd/mm".
//
// Medido em 22/08 com as contas de fiscal: Altamira 4,6 s e 3,1 MB (2.205
// alertas, 6 meses), Paragominas 2,7 s e 1,3 MB. Por isso a janela padrão
// é 6 meses e o acervo histórico fica fora.
import * as FileSystem from 'expo-file-system/legacy';

import { obterBanco } from '../bd/conexao';
import { semRede } from '../rede';
import { supabase } from '../supabase';

export const MESES_PADRAO = 6;

export interface PropriedadesAlerta {
  alerta_id: number;
  classe: string | null;
  data_alerta: string | null;
  area_ha: number | null;
  motivos: string[] | null;
  cod_imovel: string | null;
  lon: number | null;
  lat: number | null;
}

// Dados do CAR que viajam com o imóvel do contexto (0084). Só o que existe no
// cadastro entra: o servidor tira as chaves nulas.
export interface DetalheImovel {
  status?: string;
  condicao?: string;
  tipo?: string;
  area_ha?: number;
  atualizado_em?: string;
}

export interface PropriedadesContexto {
  camada: 'imovel' | 'embargo' | 'desembargo';
  rotulo: string;
  fonte: string | null;
  data: string | null;
  alerta_ids: number[];
  detalhe?: DetalheImovel | null;
}

export type ColecaoAlertas = GeoJSON.FeatureCollection<GeoJSON.Geometry, PropriedadesAlerta>;
export type ColecaoContexto = GeoJSON.FeatureCollection<GeoJSON.Geometry, PropriedadesContexto>;

export interface PacoteAlertas {
  gerado_em: string;
  // executado_em do DETER no banco (0086); ausente em pacote de build antigo
  carregado_em?: string | null;
  meses: number;
  ate: string | null;
  total: number;
  no_acervo: number;
  alertas: ColecaoAlertas;
  contexto: ColecaoContexto;
}

export interface CacheAlertas {
  pacote: PacoteAlertas;
  // quando este aparelho recebeu o pacote (ISO), para o badge e a idade
  atualizadoEm: string;
}

const DIRETORIO = () => `${FileSystem.documentDirectory}alertas/`;
const ARQUIVO_PACOTE = () => `${DIRETORIO()}pacote.json`;
const CHAVE_ATUALIZADO_EM = 'alertas_atualizado_em';

async function lerCarimbo(): Promise<string | null> {
  const db = await obterBanco();
  const linha = await db.getFirstAsync<{ valor: string }>(
    'SELECT valor FROM preferencia WHERE chave = ?',
    [CHAVE_ATUALIZADO_EM]
  );
  return linha?.valor ?? null;
}

async function gravarCarimbo(iso: string): Promise<void> {
  const db = await obterBanco();
  await db.runAsync(
    'INSERT INTO preferencia (chave, valor, atualizado_em) VALUES (?, ?, ?) ' +
      'ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em',
    [CHAVE_ATUALIZADO_EM, iso, iso]
  );
}

export async function carregarAlertasCache(): Promise<CacheAlertas | null> {
  try {
    const bruto = await FileSystem.readAsStringAsync(ARQUIVO_PACOTE());
    const pacote = JSON.parse(bruto) as PacoteAlertas;
    const atualizadoEm = (await lerCarimbo()) ?? pacote.gerado_em;
    return { pacote, atualizadoEm };
  } catch {
    return null;
  }
}

// Busca o pacote e grava. Sem rede devolve null e o cache anterior fica
// intacto: o arquivo só é trocado depois que a resposta inteira chegou.
export async function atualizarAlertas(meses = MESES_PADRAO): Promise<CacheAlertas | null> {
  const { data, error } = await supabase.rpc('pacote_de_alertas', { p_meses: meses });
  if (error) {
    if (semRede(error)) return null;
    throw new Error(error.message);
  }
  const pacote = data as PacoteAlertas;
  await FileSystem.makeDirectoryAsync(DIRETORIO(), { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(ARQUIVO_PACOTE(), JSON.stringify(pacote));
  const atualizadoEm = new Date().toISOString();
  await gravarCarimbo(atualizadoEm);
  return { pacote, atualizadoEm };
}

export function idadeHoras(atualizadoEm: string | null, agora = Date.now()): number {
  if (!atualizadoEm) return Number.POSITIVE_INFINITY;
  const t = new Date(atualizadoEm).getTime();
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return (agora - t) / 3_600_000;
}

// Chamada junto da sincronização: só vai à rede se o cache está velho.
// Erro de rede volta null; outro erro é engolido, porque o alerta velho no
// aparelho é melhor que nenhum e a tela mostra a data.
export async function atualizarAlertasSeVelho(horas = 24): Promise<CacheAlertas | null> {
  const carimbo = await lerCarimbo().catch(() => null);
  if (idadeHoras(carimbo) < horas) return null;
  try {
    return await atualizarAlertas();
  } catch {
    return null;
  }
}

export interface AlertaAberto {
  alerta: GeoJSON.Feature<GeoJSON.Geometry, PropriedadesAlerta>;
  contexto: ColecaoContexto;
}

// O contexto do pacote é deduplicado (um imóvel serve a vários alertas);
// aqui ele é recortado para o alerta aberto.
export function abrirAlerta(cache: CacheAlertas, alertaId: number): AlertaAberto | null {
  const alerta = cache.pacote.alertas.features.find((f) => f.properties.alerta_id === alertaId);
  if (!alerta) return null;
  const features = cache.pacote.contexto.features.filter((f) =>
    f.properties.alerta_ids.includes(alertaId)
  );
  return { alerta, contexto: { type: 'FeatureCollection', features } };
}

// Motivos que só repetem um campo da ficha saem; o do CAR vira nota do CAR.
// Mesma regra da ficha da web (App.tsx, 21/08).
export function achadosDoAlerta(motivos: string[] | null | undefined): {
  achados: string[];
  notaImovel: string | null;
} {
  const lista = motivos ?? [];
  const rotulo = (m: string) =>
    m.startsWith('o alerta está ')
      ? 'Alerta ' + m.slice('o alerta está '.length)
      : m.charAt(0).toUpperCase() + m.slice(1);
  return {
    achados: lista.filter((m) => !/^(alerta recente:|área grande:|cruza )/.test(m)).map(rotulo),
    notaImovel: lista.find((m) => m.startsWith('cruza ')) ?? null,
  };
}

export async function apagarAlertasCache(): Promise<void> {
  await FileSystem.deleteAsync(DIRETORIO(), { idempotent: true }).catch(() => {});
}
