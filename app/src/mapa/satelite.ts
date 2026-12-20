// Satélite offline sob demanda (decisão de 07/07/2026): a V1 usa o mosaico
// EOX online; quem vai para área sem sinal pode pré-baixar as imagens do
// recorte do município antes de sair da sede. Download direto do aparelho,
// retomável (imagem já baixada não desce de novo); o estado só é gravado
// com tudo completo, então download interrompido nunca vira "pronto".
import * as FileSystem from 'expo-file-system/legacy';

import { registrarEvento } from '../bd/fila';

// [oeste, sul, leste, norte], como os bounds do MapLibre
export type BBox = [number, number, number, number];

export const ZOOM_MIN_OFFLINE = 8;
// O z13 sozinho era ~75% dos bytes (Altamira: 232 MB com o município inteiro
// em z8-13, medido em 22/08/2026). Desde 23/08 o município inteiro para no 12
// (~38 m por pixel, mata e pasto ainda se distinguem) e o detalhe (z13-14, com
// o 14 na resolução nativa do Sentinel-2) desce só em volta dos alertas da
// janela, que é onde o fiscal precisa de nitidez.
export const ZOOM_MAX_OFFLINE = 12;
// Detalhe em volta dos alertas: z13 e z14.
export const ZOOM_ALERTAS_MIN = 13;
export const ZOOM_ALERTAS_MAX = 14;
// Raio de detalhe em volta de cada alerta, em km.
export const RAIO_ALERTA_KM = 2;
// Raio manual em volta de um ponto: só o z14, o que falta ao resto.
export const ZOOM_RAIO = 14;
const BYTES_MEDIOS_POR_TILE = 16 * 1024; // média observada no mosaico EOX

// Sentinel-2 cloudless da EOX: imagem aberta do Copernicus, sem chave e sem
// mensalidade. Mesma fonte da web. Antes vinha no manifest do pacote, que
// deixou de existir (22/08).
export const SATELITE_EOX = {
  url_template:
    'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
  atribuicao: 'Sentinel-2 cloudless (EOX), dados Copernicus',
  // APP-12 e WEB-03b do relatório do Imazon: "exibir a data da imagem e o
  // sensor que está sendo visualizado no mapa".
  //
  // ⚠ NÃO É "A IMAGEM DE HOJE". `s2cloudless-2020` é um MOSAICO do ano de
  // 2020: cada pedaço da tela vem da passagem menos nublada daquele ano, e não
  // existe uma data única para o que está na tela. Escrever "2020" e chamar de
  // mosaico é o que o dado sustenta; escrever uma data cheia seria inventar
  // precisão. Quem compara desmatamento com o fundo precisa saber disso: o
  // alerta é de 2026 e a imagem embaixo dele é de seis anos antes.
  sensor: 'Sentinel-2',
  ano_do_mosaico: 2020,
  // A frase pronta, para a tela não montar texto de dois jeitos diferentes.
  procedencia: 'imagem: Sentinel-2, mosaico de 2020',
};
// 12 fios: tile de 16 KB é dominado por latência de requisição, não por
// banda; com 4, Altamira levava ~10 min.
const DOWNLOADS_SIMULTANEOS = 12;
const TENTATIVAS_POR_TILE = 2;

export interface TileXYZ {
  z: number;
  x: number;
  y: number;
}

// Índice do tile (esquema XYZ / Web Mercator) que contém o ponto.
export function tileDeLonLat(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  const prender = (v: number) => Math.min(n - 1, Math.max(0, v));
  return { x: prender(x), y: prender(y) };
}

export function enumerarTiles(
  bbox: BBox,
  zoomMin: number = ZOOM_MIN_OFFLINE,
  zoomMax: number = ZOOM_MAX_OFFLINE
): TileXYZ[] {
  const [oeste, sul, leste, norte] = bbox;
  const tiles: TileXYZ[] = [];
  for (let z = zoomMin; z <= zoomMax; z++) {
    // canto noroeste tem os menores índices x e y; sudeste, os maiores
    const noroeste = tileDeLonLat(oeste, norte, z);
    const sudeste = tileDeLonLat(leste, sul, z);
    for (let x = noroeste.x; x <= sudeste.x; x++) {
      for (let y = noroeste.y; y <= sudeste.y; y++) {
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}

// Caixa que envolve um círculo de raioKm em torno do ponto. Equiretangular:
// 1 grau de latitude = 111,32 km e a longitude encolhe com cos(lat). A
// cerca de -3 graus o erro é irrelevante para escolher tiles.
export function bboxDoRaio(centro: [number, number], raioKm: number): BBox {
  const [lon, lat] = centro;
  const dLat = raioKm / 111.32;
  const dLon = raioKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

export interface PlanoSatelite {
  totalTiles: number;
  estimativaBytes: number;
  estimativaMB: number;
  porZoom: Record<number, number>;
}

export function planejarSatelite(
  bbox: BBox,
  zoomMin: number = ZOOM_MIN_OFFLINE,
  zoomMax: number = ZOOM_MAX_OFFLINE
): PlanoSatelite {
  const tiles = enumerarTiles(bbox, zoomMin, zoomMax);
  const porZoom: Record<number, number> = {};
  for (const t of tiles) porZoom[t.z] = (porZoom[t.z] ?? 0) + 1;
  const estimativaBytes = tiles.length * BYTES_MEDIOS_POR_TILE;
  return {
    totalTiles: tiles.length,
    estimativaBytes,
    estimativaMB: Math.max(1, Math.round(estimativaBytes / (1024 * 1024))),
    porZoom,
  };
}

const DIRETORIO_SATELITE = () => `${FileSystem.documentDirectory}satelite/`;

// Uma área baixada: o município inteiro (id 'municipio', z8-13) ou um raio em
// volta de um ponto escolhido pelo fiscal (id 'raio-<momento>', só z14).
export interface AreaSatelite {
  id: string;
  nome: string;
  bbox: BBox;
  // Área feita de vários retalhos (um por alerta): a bbox acima é a
  // envolvente, quem manda nos tiles é esta lista. Ausente = a própria bbox.
  bboxes?: BBox[];
  zoomMin: number;
  zoomMax: number;
  totalTiles: number;
  baixadoEm: string;
}

// Tiles de uma área, sem repetição (retalhos vizinhos dividem tile).
export function tilesDaArea(area: {
  bbox: BBox;
  bboxes?: BBox[];
  zoomMin: number;
  zoomMax: number;
}): TileXYZ[] {
  const caixas = area.bboxes ?? [area.bbox];
  const vistos = new Set<string>();
  const tiles: TileXYZ[] = [];
  for (const caixa of caixas) {
    for (const t of enumerarTiles(caixa, area.zoomMin, area.zoomMax)) {
      const chave = `${t.z}/${t.x}/${t.y}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      tiles.push(t);
    }
  }
  return tiles;
}

// O que se pede para baixar; totalTiles e baixadoEm nascem no fim do download.
export type AreaPedida = Omit<AreaSatelite, 'totalTiles' | 'baixadoEm'>;

export const ID_MUNICIPIO = 'municipio';

// estado.json: { areas: AreaSatelite[] }. Antes de 22/08 o arquivo era uma
// área só ({ totalTiles, zoomMin, zoomMax, baixadoEm }, sem bbox), o município.
export interface EstadoSatelite {
  areas: AreaSatelite[];
}

export function areaMunicipio(estado: EstadoSatelite | null): AreaSatelite | null {
  return estado?.areas.find((a) => a.id === ID_MUNICIPIO) ?? null;
}

const CAMINHO_ESTADO = () => `${DIRETORIO_SATELITE()}estado.json`;
// O arquivo antigo não tinha bbox. Para apagar, só o zoom importa (ver
// apagarArea); o mundo inteiro serve de bbox sem mentir sobre o que há.
const BBOX_DESCONHECIDA: BBox = [-180, -85, 180, 85];

export async function obterEstadoSatelite(): Promise<EstadoSatelite | null> {
  try {
    const bruto = JSON.parse(await FileSystem.readAsStringAsync(CAMINHO_ESTADO()));
    if (Array.isArray(bruto?.areas)) return bruto as EstadoSatelite;
    if (typeof bruto?.totalTiles !== 'number') return null;
    const antigo = bruto as {
      totalTiles: number;
      zoomMin: number;
      zoomMax: number;
      baixadoEm: string;
    };
    return {
      areas: [
        {
          id: ID_MUNICIPIO,
          nome: 'Município',
          bbox: BBOX_DESCONHECIDA,
          zoomMin: antigo.zoomMin,
          zoomMax: antigo.zoomMax,
          totalTiles: antigo.totalTiles,
          baixadoEm: antigo.baixadoEm,
        },
      ],
    };
  } catch {
    return null;
  }
}

async function gravarEstado(estado: EstadoSatelite): Promise<void> {
  await FileSystem.writeAsStringAsync(CAMINHO_ESTADO(), JSON.stringify(estado));
}

// Template para o MapLibre ler as imagens locais (documentDirectory já é file://).
export function urlTemplateLocal(): string {
  return `${DIRETORIO_SATELITE()}{z}/{x}/{y}.jpg`;
}

function preencherTemplate(template: string, tile: TileXYZ): string {
  return template
    .replace('{z}', String(tile.z))
    .replace('{x}', String(tile.x))
    .replace('{y}', String(tile.y));
}

export interface Cancelamento {
  cancelado: boolean;
}

export function areaDoMunicipio(bbox: BBox): AreaPedida {
  return {
    id: ID_MUNICIPIO,
    nome: 'Município',
    bbox,
    zoomMin: ZOOM_MIN_OFFLINE,
    zoomMax: ZOOM_MAX_OFFLINE,
  };
}

export const ID_ALERTAS = 'alertas';

// Detalhe z13-14 em volta dos alertas da janela. A envolvente serve de bbox
// nominal; os retalhos é que descem.
export function areaDosAlertas(
  pontos: [number, number][],
  raioKm: number = RAIO_ALERTA_KM
): AreaPedida {
  const caixas = pontos.map((p) => bboxDoRaio(p, raioKm));
  const envolvente: BBox = caixas.reduce(
    (e, c) => [Math.min(e[0], c[0]), Math.min(e[1], c[1]), Math.max(e[2], c[2]), Math.max(e[3], c[3])],
    caixas[0]
  );
  return {
    id: ID_ALERTAS,
    nome: 'Detalhe dos alertas',
    bbox: envolvente,
    bboxes: caixas,
    zoomMin: ZOOM_ALERTAS_MIN,
    zoomMax: ZOOM_ALERTAS_MAX,
  };
}

// Estimativa de um download de várias áreas, sem contar tile duas vezes.
export function planejarAreas(areas: AreaPedida[]): PlanoSatelite {
  const vistos = new Set<string>();
  const porZoom: Record<number, number> = {};
  let total = 0;
  for (const area of areas) {
    for (const t of tilesDaArea(area)) {
      const chave = `${t.z}/${t.x}/${t.y}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      porZoom[t.z] = (porZoom[t.z] ?? 0) + 1;
      total += 1;
    }
  }
  const estimativaBytes = total * BYTES_MEDIOS_POR_TILE;
  return {
    totalTiles: total,
    estimativaBytes,
    estimativaMB: Math.max(1, Math.round(estimativaBytes / (1024 * 1024))),
    porZoom,
  };
}

export function areaDoRaio(centro: [number, number], raioKm: number): AreaPedida {
  return {
    id: `raio-${Date.now()}`,
    nome: `Raio ${raioKm} km`,
    bbox: bboxDoRaio(centro, raioKm),
    zoomMin: ZOOM_RAIO,
    zoomMax: ZOOM_RAIO,
  };
}

// Município inteiro em z8-13. Devolve o estado completo gravado, ou null se cancelado.
export function baixarSatelite(
  bbox: BBox,
  urlTemplate: string,
  aoProgredir?: (feitos: number, total: number) => void,
  cancelamento?: Cancelamento
): Promise<EstadoSatelite | null> {
  return baixarArea(areaDoMunicipio(bbox), urlTemplate, aoProgredir, cancelamento);
}

export async function baixarArea(
  area: AreaPedida,
  urlTemplate: string,
  aoProgredir?: (feitos: number, total: number) => void,
  cancelamento?: Cancelamento
): Promise<EstadoSatelite | null> {
  const tiles = tilesDaArea(area);
  await FileSystem.makeDirectoryAsync(DIRETORIO_SATELITE(), {
    intermediates: true,
  }).catch(() => {});

  let feitos = 0;
  let indice = 0;
  let erro: Error | null = null;

  const trabalhar = async () => {
    while (erro === null && !cancelamento?.cancelado) {
      const atual = indice;
      indice += 1;
      if (atual >= tiles.length) return;
      const tile = tiles[atual];
      const destino = `${DIRETORIO_SATELITE()}${tile.z}/${tile.x}/${tile.y}.jpg`;
      const info = await FileSystem.getInfoAsync(destino);
      if (!info.exists) {
        await FileSystem.makeDirectoryAsync(`${DIRETORIO_SATELITE()}${tile.z}/${tile.x}/`, {
          intermediates: true,
        }).catch(() => {});
        let status = 0;
        for (let tentativa = 0; tentativa < TENTATIVAS_POR_TILE && status !== 200; tentativa++) {
          const resultado = await FileSystem.downloadAsync(
            preencherTemplate(urlTemplate, tile),
            destino
          ).catch(() => ({ status: 0 }));
          status = resultado.status;
        }
        if (status !== 200) {
          // downloadAsync grava o corpo mesmo em erro; não deixar lixo para trás
          await FileSystem.deleteAsync(destino, { idempotent: true }).catch(() => {});
          erro = new Error(
            `Falha ao baixar a imagem ${tile.z}/${tile.x}/${tile.y} (HTTP ${status})`
          );
          return;
        }
      }
      feitos += 1;
      aoProgredir?.(feitos, tiles.length);
    }
  };

  await Promise.all(Array.from({ length: DOWNLOADS_SIMULTANEOS }, trabalhar));
  if (erro !== null) throw erro;
  // cancelado: os tiles que desceram ficam (retomada), mas não há estado "pronto"
  if (cancelamento?.cancelado) return null;

  const pronta: AreaSatelite = {
    ...area,
    totalTiles: tiles.length,
    baixadoEm: new Date().toISOString(),
  };
  const anterior = (await obterEstadoSatelite())?.areas.filter((a) => a.id !== area.id) ?? [];
  const estado: EstadoSatelite = { areas: [...anterior, pronta] };
  await gravarEstado(estado);
  return estado;
}

export async function apagarSatelite(): Promise<void> {
  await FileSystem.deleteAsync(DIRETORIO_SATELITE(), {
    idempotent: true,
  }).catch(() => {});
}

// Apaga só o que é da área: zoom que nenhuma outra área usa cai inteiro
// (diretório); zoom compartilhado apaga tile a tile, poupando os das outras.
// Na prática o município é z8-13 e os raios z14, então só dois raios se cruzam.
export async function apagarArea(id: string): Promise<EstadoSatelite | null> {
  const estado = await obterEstadoSatelite();
  const area = estado?.areas.find((a) => a.id === id);
  if (!estado || !area) return estado;
  const outras = estado.areas.filter((a) => a.id !== id);
  const restante: EstadoSatelite = { areas: outras };
  if (outras.length === 0) {
    await apagarSatelite();
    return null;
  }
  for (let z = area.zoomMin; z <= area.zoomMax; z++) {
    const vizinhas = outras.filter((o) => o.zoomMin <= z && z <= o.zoomMax);
    if (vizinhas.length === 0) {
      await FileSystem.deleteAsync(`${DIRETORIO_SATELITE()}${z}/`, {
        idempotent: true,
      }).catch(() => {});
      continue;
    }
    const protegidos = new Set<string>();
    for (const o of vizinhas) {
      for (const t of tilesDaArea({ ...o, zoomMin: z, zoomMax: z })) protegidos.add(`${t.x}/${t.y}`);
    }
    for (const t of tilesDaArea({ ...area, zoomMin: z, zoomMax: z })) {
      if (protegidos.has(`${t.x}/${t.y}`)) continue;
      await FileSystem.deleteAsync(`${DIRETORIO_SATELITE()}${z}/${t.x}/${t.y}.jpg`, {
        idempotent: true,
      }).catch(() => {});
    }
  }
  await gravarEstado(restante);
  return restante;
}

// ---------------------------------------------------------------------------
// Download em andamento fora do ciclo de vida das telas: trocar de aba ou
// fechar o painel não interrompe; as telas apenas observam o progresso.
// (Com o app em segundo plano o Android pode pausar a rede do processo; a
// retomada por tile já baixado cobre esse caso ao voltar.)

export interface ProgressoSatelite {
  feitos: number;
  total: number;
}

let cancelamentoAtivo: Cancelamento | null = null;
let areaAtiva: string | null = null;
let progressoAtivo: ProgressoSatelite | null = null;
let erroAtivo: string | null = null;
const ouvintes = new Set<() => void>();

function notificarOuvintes() {
  for (const ouvinte of ouvintes) ouvinte();
}

// Registra um observador do download; retorna a função que o desregistra.
export function assinarDownloadSatelite(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

export function haDownloadSatelite(): boolean {
  return cancelamentoAtivo !== null;
}

export function progressoDownloadSatelite(): ProgressoSatelite | null {
  return progressoAtivo;
}

export function erroDownloadSatelite(): string | null {
  return erroAtivo;
}

// Id da área que está descendo agora (null sem download).
export function areaEmDownload(): string | null {
  return areaAtiva;
}

// O botão do painel baixa o pacote padrão: município em z8-12 e, se houver
// alertas com coordenada, o detalhe z13-14 em volta deles.
export function iniciarDownloadSatelite(
  bbox: BBox,
  urlTemplate: string,
  pontosDeAlerta: [number, number][] = []
): Promise<void> {
  const areas = [areaDoMunicipio(bbox)];
  if (pontosDeAlerta.length > 0) areas.push(areaDosAlertas(pontosDeAlerta));
  return iniciarDownloadAreas(areas, urlTemplate);
}

export function iniciarDownloadArea(
  area: AreaPedida,
  urlTemplate: string = SATELITE_EOX.url_template
): Promise<void> {
  return iniciarDownloadAreas([area], urlTemplate);
}

// Um download por vez: o segundo é recusado com erro, e a tela decide o que
// dizer. Várias áreas descem em sequência com progresso somado: o fiscal vê
// um download só.
export async function iniciarDownloadAreas(
  areas: AreaPedida[],
  urlTemplate: string = SATELITE_EOX.url_template
): Promise<void> {
  if (cancelamentoAtivo) throw new Error('Já há um download de satélite em andamento.');
  const cancelamento: Cancelamento = { cancelado: false };
  cancelamentoAtivo = cancelamento;
  progressoAtivo = null;
  erroAtivo = null;
  const totalGeral = areas.reduce((soma, a) => soma + tilesDaArea(a).length, 0);
  const inicio = Date.now();
  let feitosAntes = 0;
  try {
    for (const area of areas) {
      if (cancelamento.cancelado) break;
      areaAtiva = area.id;
      notificarOuvintes();
      await baixarArea(
        area,
        urlTemplate,
        (feitos, total) => {
          if (feitos % 25 === 0 || feitos === total) {
            progressoAtivo = { feitos: feitosAntes + feitos, total: totalGeral };
            notificarOuvintes();
          }
        },
        cancelamento
      );
      feitosAntes += tilesDaArea(area).length;
    }
    if (!cancelamento.cancelado) {
      // telemetria nunca atrapalha o download: falha ao gravar não vira erroAtivo
      await registrarEvento('download_satelite', {
        tiles: totalGeral,
        duracao_ms: Date.now() - inicio,
        mb_estimado: Math.max(1, Math.round((totalGeral * BYTES_MEDIOS_POR_TILE) / (1024 * 1024))),
      }).catch(() => {});
    }
  } catch {
    erroAtivo = 'Download interrompido; toque de novo para continuar de onde parou.';
  } finally {
    cancelamentoAtivo = null;
    areaAtiva = null;
    progressoAtivo = null;
    notificarOuvintes();
  }
}

export function cancelarDownloadSatelite(): void {
  if (cancelamentoAtivo) cancelamentoAtivo.cancelado = true;
}
