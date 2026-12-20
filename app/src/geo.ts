// Cálculos de navegação do modo Avenza (F2): distância em linha reta e azimute.
// Sem dependências: haversine e trigonometria esférica padrão.

const RAIO_TERRA_M = 6371008.8;

function paraRadianos(graus: number): number {
  return (graus * Math.PI) / 180;
}

export function distanciaMetros(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = paraRadianos(lat2 - lat1);
  const dLon = paraRadianos(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(paraRadianos(lat1)) * Math.cos(paraRadianos(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.sqrt(a));
}

// Azimute inicial (graus 0-360, norte = 0) do ponto 1 para o ponto 2.
export function azimuteGraus(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const f1 = paraRadianos(lat1);
  const f2 = paraRadianos(lat2);
  const dLon = paraRadianos(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dLon);
  const graus = (Math.atan2(y, x) * 180) / Math.PI;
  return (graus + 360) % 360;
}

const RUMOS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'] as const;

export function rumoCardinal(azimute: number): string {
  return RUMOS[Math.round(((azimute % 360) / 45)) % 8];
}

export function formatarDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros)} m`;
  return `${(metros / 1000).toFixed(1).replace('.', ',')} km`;
}

// Coordenada em graus, minutos e segundos, que é como auto de infração, carta
// náutica e GPS de mão escrevem. Grau decimal é conveniente para calcular e
// péssimo para ditar no rádio ou copiar à mão para o papel.
//
// O hemisfério vai em letra (S/N, O/L) em vez de sinal: "-2,59" já foi lido
// como "2,59 norte" em campo mais de uma vez.
function graus(valor: number, positivo: string, negativo: string): string {
  const hemisferio = valor >= 0 ? positivo : negativo;
  const absoluto = Math.abs(valor);
  let g = Math.floor(absoluto);
  let m = Math.floor((absoluto - g) * 60);
  // arredonda o segundo antes de compor, senão 59,6" vira 59" e perde-se 1 s
  let s = Math.round((absoluto - g - m / 60) * 3600);
  if (s === 60) {
    s = 0;
    m += 1;
  }
  if (m === 60) {
    m = 0;
    g += 1;
  }
  return `${g}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${hemisferio}`;
}

export function formatarLatitude(lat: number): string {
  return graus(lat, 'N', 'S');
}

export function formatarLongitude(lon: number): string {
  return graus(lon, 'L', 'O');
}

export function formatarCoordenada(lat: number, lon: number): string {
  return `${formatarLatitude(lat)} ${formatarLongitude(lon)}`;
}

// Comprimento de uma trilha [[lon, lat, ts], ...] em metros.
export function comprimentoTrilhaMetros(pontos: [number, number, number][]): number {
  let total = 0;
  for (let i = 1; i < pontos.length; i++) {
    total += distanciaMetros(pontos[i - 1][1], pontos[i - 1][0], pontos[i][1], pontos[i][0]);
  }
  return total;
}

// Centroide simples de uma geometria GeoJSON (para virar destino de navegação).
export function centroide(geometria: GeoJSON.Geometry): { lat: number; lon: number } | null {
  const pontos: [number, number][] = [];
  const varrer = (coordenadas: unknown): void => {
    if (Array.isArray(coordenadas) && typeof coordenadas[0] === 'number') {
      pontos.push([coordenadas[0] as number, coordenadas[1] as number]);
    } else if (Array.isArray(coordenadas)) {
      for (const parte of coordenadas) varrer(parte);
    }
  };
  if (!('coordinates' in geometria)) return null;
  varrer(geometria.coordinates);
  if (pontos.length === 0) return null;
  const somaLon = pontos.reduce((s, p) => s + p[0], 0);
  const somaLat = pontos.reduce((s, p) => s + p[1], 0);
  return { lon: somaLon / pontos.length, lat: somaLat / pontos.length };
}
