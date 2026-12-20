// Recorte estático do município: embargos e extensão, pela RPC
// recorte_do_municipio (migrações 0062 a 0064). Substitui o pacote do bucket
// `mapa`, que nunca foi publicado neste projeto. Mesmo desenho do cache de
// alertas: a resposta inteira vai para um arquivo, o carimbo para preferencia.
// O CAR inteiro saiu em 22/08 (decisão do Guilherme): os imóveis que importam
// são os tocados por alerta, e esses vêm no contexto de pacote_de_alertas.
//
// Medido em 22/08: Altamira 3,2 s e 1,4 MB (1.925 embargos), Paragominas
// 1,3 s e 0,6 MB.
import * as FileSystem from 'expo-file-system/legacy';

import { obterBanco } from '../bd/conexao';
import { SITE } from '../enderecos';
import { registrarEvento } from '../bd/fila';
import { semRede } from '../rede';
import { supabase } from '../supabase';

export interface PropriedadesEmbargo {
  rotulo: string;
  fonte: string | null;
  data: string | null;
  cod_car: string | null;
}

export type BBox = [number, number, number, number];

export interface Recorte {
  gerado_em: string;
  municipio: string;
  cod_municipio_ibge: string;
  centro: [number, number];
  bbox: BBox | null;
  // Fronteira do município (malha do IBGE, migração 0092). Chega vazia
  // enquanto o ETL de limites não rodar; recorte antigo em cache nem tem a
  // chave, por isso opcional.
  limite?: GeoJSON.FeatureCollection;
  embargos: GeoJSON.FeatureCollection<GeoJSON.Geometry, PropriedadesEmbargo>;
}

export interface CacheRecorte {
  recorte: Recorte;
  atualizadoEm: string;
}

const DIRETORIO = () => `${FileSystem.documentDirectory}recorte/`;
const ARQUIVO = () => `${DIRETORIO()}recorte.json`;
const ARQUIVO_CAR = () => `${DIRETORIO()}car.json`;
const ARQUIVO_BRASAO = () => `${DIRETORIO()}brasao.png`;
const CHAVE_ATUALIZADO_EM = 'recorte_atualizado_em';
const CHAVE_CAR_ATUALIZADO_EM = 'car_atualizado_em';

// Limiar do aviso de recorte defasado no mapa (pedido de Paragominas, 04/09;
// decisão do Guilherme: avisar só quando passar de 24h, para o aviso não virar
// ruído que o fiscal aprende a ignorar).
export const HORAS_ATE_AVISAR_RECORTE = 24;

export function idadeDoRecorteHoras(atualizadoEm: string, agora: Date = new Date()): number {
  const inicio = new Date(atualizadoEm).getTime();
  if (Number.isNaN(inicio)) return Number.POSITIVE_INFINITY;
  return (agora.getTime() - inicio) / 3_600_000;
}

async function lerCarimbo(chave: string = CHAVE_ATUALIZADO_EM): Promise<string | null> {
  const db = await obterBanco();
  const linha = await db.getFirstAsync<{ valor: string }>(
    'SELECT valor FROM preferencia WHERE chave = ?',
    [chave]
  );
  return linha?.valor ?? null;
}

async function gravarCarimbo(iso: string, chave: string = CHAVE_ATUALIZADO_EM): Promise<void> {
  const db = await obterBanco();
  await db.runAsync(
    'INSERT INTO preferencia (chave, valor, atualizado_em) VALUES (?, ?, ?) ' +
      'ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em',
    [chave, iso, iso]
  );
}

export async function carregarRecorteCache(): Promise<CacheRecorte | null> {
  try {
    const bruto = await FileSystem.readAsStringAsync(ARQUIVO());
    const recorte = JSON.parse(bruto) as Recorte;
    const atualizadoEm = (await lerCarimbo()) ?? recorte.gerado_em;
    return { recorte, atualizadoEm };
  } catch {
    return null;
  }
}

// Sem rede devolve null e o cache anterior fica intacto.
export async function atualizarRecorte(): Promise<CacheRecorte | null> {
  const inicio = Date.now();
  const { data, error } = await supabase.rpc('recorte_do_municipio');
  if (error) {
    if (semRede(error)) return null;
    throw new Error(error.message);
  }
  const recorte = data as Recorte;
  const bruto = JSON.stringify(recorte);
  await FileSystem.makeDirectoryAsync(DIRETORIO(), { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(ARQUIVO(), bruto);
  const atualizadoEm = new Date().toISOString();
  await gravarCarimbo(atualizadoEm);
  await registrarEvento('download_recorte', {
    bytes: bruto.length,
    duracao_ms: Date.now() - inicio,
  });
  // O brasão pega carona no download do recorte; falha dele não falha nada.
  await atualizarBrasao(recorte.cod_municipio_ibge);
  return { recorte, atualizadoEm };
}

// Malha completa do CAR (pedido de Paragominas, 04/09; RPC da 0093). Download
// próprio, fora do recorte: 0,7 a 2,2 MB por município. Mesmo desenho de
// cache; mora dentro de recorte/ para a troca de tenant apagar tudo junto.
export interface CacheCar {
  car: GeoJSON.FeatureCollection;
  total: number;
  atualizadoEm: string;
}

export async function carregarCarCache(): Promise<CacheCar | null> {
  try {
    const bruto = await FileSystem.readAsStringAsync(ARQUIVO_CAR());
    const dados = JSON.parse(bruto) as { car: GeoJSON.FeatureCollection; recorte: { total: number } };
    const atualizadoEm = (await lerCarimbo(CHAVE_CAR_ATUALIZADO_EM)) ?? '';
    return { car: anotarSituacao(dados.car), total: dados.recorte?.total ?? dados.car.features.length, atualizadoEm };
  } catch {
    return null;
  }
}

// Situação do imóvel no CAR, a partir de status e condição da análise (pedido
// da SEMMA de Tailândia, 16/09: "ativo, pendente, validado"). O CAR é
// autodeclarado: a situação diz o que o órgão já olhou, não o que há no chão.
export type SituacaoCar = 'validado' | 'ativo' | 'pendente' | 'suspenso' | 'cancelado' | 'desconhecido';

export const SITUACAO_CAR: { chave: SituacaoCar; rotulo: string; cor: string }[] = [
  { chave: 'validado', rotulo: 'CAR validado', cor: '#3E6659' },
  { chave: 'ativo', rotulo: 'CAR ativo, não analisado', cor: '#B8A1E0' },
  { chave: 'pendente', rotulo: 'CAR pendente', cor: '#7FB3E0' },
  { chave: 'suspenso', rotulo: 'CAR suspenso', cor: '#A03B28' },
  { chave: 'cancelado', rotulo: 'CAR cancelado', cor: '#8C8C8C' },
];

export function situacaoDoImovel(status: unknown, condicao: unknown): SituacaoCar {
  const st = typeof status === 'string' ? status.toUpperCase() : '';
  const cd = typeof condicao === 'string' ? condicao.toLowerCase() : '';
  if (st === 'CA') return 'cancelado';
  if (st === 'SU') return 'suspenso';
  if (st === 'PE') return 'pendente';
  if (st === 'AT') {
    return cd.startsWith('analisado sem pend') || cd.includes('em conformidade') ? 'validado' : 'ativo';
  }
  return 'desconhecido';
}

// Grava `situacao` em cada feição para a camada pintar por expressão.
export function anotarSituacao(fc: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
  return {
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: { ...f.properties, situacao: situacaoDoImovel(f.properties?.status, f.properties?.condicao) },
    })),
  };
}

export async function atualizarCar(): Promise<CacheCar | null> {
  const inicio = Date.now();
  const { data, error } = await supabase.rpc('car_do_municipio');
  if (error) {
    if (semRede(error)) return null;
    throw new Error(error.message);
  }
  const bruto = JSON.stringify(data);
  await FileSystem.makeDirectoryAsync(DIRETORIO(), { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(ARQUIVO_CAR(), bruto);
  const atualizadoEm = new Date().toISOString();
  await gravarCarimbo(atualizadoEm, CHAVE_CAR_ATUALIZADO_EM);
  await registrarEvento('download_car', {
    bytes: bruto.length,
    duracao_ms: Date.now() - inicio,
  });
  const dados = data as { car: GeoJSON.FeatureCollection; recorte: { total: number } };
  return { car: anotarSituacao(dados.car), total: dados.recorte?.total ?? dados.car.features.length, atualizadoEm };
}

// Brasão do órgão, servido pela web pública por código IBGE (mesmos arquivos
// do cabeçalho da web). Vai na cópia carimbada da foto (pedido de Tailândia,
// 04/09). Falha calada: sem brasão o carimbo sai como sempre saiu.
// ⚠ Conferir o content-type, nunca só o HTTP 200: o rewrite de SPA devolve
// 200 com HTML para qualquer caminho morto.
export async function atualizarBrasao(codMunicipioIbge: string): Promise<void> {
  const destino = ARQUIVO_BRASAO();
  try {
    const r = await FileSystem.downloadAsync(
      `${SITE}/brasoes/${codMunicipioIbge}.png`,
      destino
    );
    const tipo = (r.headers['Content-Type'] ?? r.headers['content-type'] ?? '').toString();
    if (r.status !== 200 || !tipo.startsWith('image/')) {
      await FileSystem.deleteAsync(destino, { idempotent: true }).catch(() => {});
    }
  } catch {
    await FileSystem.deleteAsync(destino, { idempotent: true }).catch(() => {});
  }
}

// Caminho local do brasão, ou null se ele nunca veio.
export async function brasaoLocal(): Promise<string | null> {
  const info = await FileSystem.getInfoAsync(ARQUIVO_BRASAO()).catch(() => null);
  return info?.exists ? ARQUIVO_BRASAO() : null;
}

export async function apagarRecorteCache(): Promise<void> {
  await FileSystem.deleteAsync(DIRETORIO(), { idempotent: true }).catch(() => {});
}

// Bytes no disco do que o mapa guarda, separados como a tela de Ajustes
// mostra: satélite (pasta z/x/y.jpg) e desenho (recorte + alertas).
export interface BytesDoMapa {
  satelite: number;
  desenho: number;
  total: number;
}

export async function bytesDoMapa(): Promise<BytesDoMapa> {
  const raiz = FileSystem.documentDirectory ?? '';
  const tamanho = async (caminho: string): Promise<number> => {
    const info = await FileSystem.getInfoAsync(caminho).catch(() => null);
    return info?.exists && 'size' in info && typeof info.size === 'number' ? info.size : 0;
  };
  const desenho =
    (await tamanho(`${raiz}recorte/recorte.json`)) +
    (await tamanho(`${raiz}recorte/car.json`)) +
    (await tamanho(`${raiz}alertas/pacote.json`));
  // getInfoAsync em diretório soma os arquivos recursivamente do lado nativo
  // (Android e iOS), numa chamada só. Somar em JS, arquivo a arquivo, era uma
  // ida à ponte por tile: em Altamira (~17 mil tiles em z8-13) levava minutos,
  // e a tela de Ajustes ficava em "0 MB" enquanto isso.
  const satelite = await tamanho(`${raiz}satelite/`);
  return { satelite, desenho, total: satelite + desenho };
}
