// "Em que CAR eu estou?" (pedido de Paragominas e do Imazon, 03/11): ponto do
// GPS contra a malha completa do CAR que já mora no aparelho (carregarCarCache,
// RPC 0093). Tudo offline, sem biblioteca de geometria: polígono com buraco e
// multipolígono pela regra par-ímpar, distância à borda em metros numa
// projeção local (erro desprezível nas poucas centenas de metros que importam).
//
// Módulo puro: a tela entrega a coleção e a posição e recebe a resposta.
//
// Os limites abaixo são provisórios até o Imazon validar em campo (07/11):
// a malha do aparelho é simplificada em ~11 m (0093) e o GPS erra de 5 a 15 m,
// então a menos de 20 m de outro imóvel o ponto pode estar do outro lado.
import type { SituacaoCar } from './recorte';

export const LIMITE_DIVISA_M = 20;
export const LIMITE_PROXIMO_M = 500;
export const PRECISAO_RUIM_M = 30;

export interface CarNoPonto {
  cod_imovel: string;
  situacao: SituacaoCar;
  area_ha: number | null;
  /** Distância da posição à borda do imóvel, em metros. */
  distanciaM: number;
}

export interface ResultadoCarNoPonto {
  /** Imóveis que contêm o ponto; CAR é autodeclarado e se sobrepõe. Menor área primeiro. */
  dentro: CarNoPonto[];
  /** Imóveis que NÃO contêm o ponto mas estão a menos de LIMITE_DIVISA_M. */
  divisa: CarNoPonto[];
  /** Só quando o ponto não cai em nenhum: o mais perto, se a menos de LIMITE_PROXIMO_M. */
  maisProximo: CarNoPonto | null;
}

type Anel = GeoJSON.Position[];
type XY = [number, number];

const METROS_POR_GRAU_LAT = 110_540;
const METROS_POR_GRAU_LON_EQUADOR = 111_320;
// Margem do pré-filtro por caixa: 500 m em graus, com folga.
const MARGEM_GRAUS = (LIMITE_PROXIMO_M * 1.5) / METROS_POR_GRAU_LAT;

function poligonos(g: GeoJSON.Geometry | null | undefined): Anel[][] {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

function caixa(polys: Anel[][]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p[0] ?? []) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

// Par-ímpar sobre todos os anéis de um polígono: furo conta como fora.
function contem(poly: Anel[], lon: number, lat: number): boolean {
  let dentro = false;
  for (const anel of poly) {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const [xi, yi] = anel[i];
      const [xj, yj] = anel[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        dentro = !dentro;
      }
    }
  }
  return dentro;
}

function distanciaSegmento(a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2));
  return Math.hypot(a[0] + t * dx, a[1] + t * dy);
}

function distanciaBorda(polys: Anel[][], lon: number, lat: number): number {
  const kx = METROS_POR_GRAU_LON_EQUADOR * Math.cos((lat * Math.PI) / 180);
  const ky = METROS_POR_GRAU_LAT;
  const xy = (p: GeoJSON.Position): XY => [(p[0] - lon) * kx, (p[1] - lat) * ky];
  let minimo = Infinity;
  for (const poly of polys) for (const anel of poly) {
    for (let i = 1; i < anel.length; i++) {
      const d = distanciaSegmento(xy(anel[i - 1]), xy(anel[i]));
      if (d < minimo) minimo = d;
    }
  }
  return minimo;
}

function porArea(a: CarNoPonto, b: CarNoPonto): number {
  return (a.area_ha ?? Infinity) - (b.area_ha ?? Infinity);
}

export function carsNoPonto(
  fc: GeoJSON.FeatureCollection | null | undefined,
  lon: number,
  lat: number
): ResultadoCarNoPonto {
  const dentro: CarNoPonto[] = [];
  const fora: CarNoPonto[] = [];
  for (const f of fc?.features ?? []) {
    const polys = poligonos(f.geometry);
    if (!polys.length) continue;
    const [x0, y0, x1, y1] = caixa(polys);
    if (lon < x0 - MARGEM_GRAUS || lon > x1 + MARGEM_GRAUS) continue;
    if (lat < y0 - MARGEM_GRAUS || lat > y1 + MARGEM_GRAUS) continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const item: CarNoPonto = {
      cod_imovel: String(p.cod_imovel ?? ''),
      situacao: (p.situacao as SituacaoCar | undefined) ?? 'desconhecido',
      area_ha: typeof p.area_ha === 'number' ? p.area_ha : null,
      distanciaM: distanciaBorda(polys, lon, lat),
    };
    if (polys.some((poly) => contem(poly, lon, lat))) dentro.push(item);
    else fora.push(item);
  }
  dentro.sort(porArea);
  fora.sort((a, b) => a.distanciaM - b.distanciaM);
  const divisa = fora.filter((c) => c.distanciaM < LIMITE_DIVISA_M);
  const maisProximo =
    !dentro.length && fora[0] && fora[0].distanciaM < LIMITE_PROXIMO_M ? fora[0] : null;
  return { dentro, divisa, maisProximo };
}
