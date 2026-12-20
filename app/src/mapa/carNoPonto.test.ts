import { carsNoPonto, LIMITE_DIVISA_M } from './carNoPonto';

// Perto de Paragominas. 0,001 grau de latitude = ~110,5 m.
const LAT = -3.0;
const LON = -47.35;
const M_LAT = 1 / 110_540;
const M_LON = 1 / (111_320 * Math.cos((LAT * Math.PI) / 180));

// Quadrado com o canto sudoeste em (dx, dy) metros do ponto de referência.
function quadrado(dx: number, dy: number, lado: number): GeoJSON.Position[] {
  const x0 = LON + dx * M_LON;
  const y0 = LAT + dy * M_LAT;
  const x1 = x0 + lado * M_LON;
  const y1 = y0 + lado * M_LAT;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}

function imovel(
  cod: string,
  geometry: GeoJSON.Geometry,
  area_ha: number | null = 10,
  situacao = 'ativo'
): GeoJSON.Feature {
  return { type: 'Feature', geometry, properties: { cod_imovel: cod, area_ha, situacao } };
}

function colecao(...features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features };
}

const ponto = (dx: number, dy: number) => [LON + dx * M_LON, LAT + dy * M_LAT] as const;

describe('carsNoPonto', () => {
  it('acha o imóvel que contém o ponto e mede a distância até a borda', () => {
    const fc = colecao(imovel('A', { type: 'Polygon', coordinates: [quadrado(0, 0, 1000)] }));
    const r = carsNoPonto(fc, ...ponto(500, 300));
    expect(r.dentro.map((c) => c.cod_imovel)).toEqual(['A']);
    expect(r.dentro[0].distanciaM).toBeCloseTo(300, -1);
    expect(r.divisa).toEqual([]);
    expect(r.maisProximo).toBeNull();
  });

  it('lista todos os imóveis sobrepostos, menor área primeiro', () => {
    const fc = colecao(
      imovel('GRANDE', { type: 'Polygon', coordinates: [quadrado(0, 0, 1000)] }, 100),
      imovel('PEQUENO', { type: 'Polygon', coordinates: [quadrado(400, 400, 200)] }, 4),
      imovel('SEM_AREA', { type: 'Polygon', coordinates: [quadrado(300, 300, 400)] }, null)
    );
    const r = carsNoPonto(fc, ...ponto(500, 500));
    expect(r.dentro.map((c) => c.cod_imovel)).toEqual(['PEQUENO', 'GRANDE', 'SEM_AREA']);
  });

  it('avisa divisa com imóvel vizinho a menos do limite', () => {
    const fc = colecao(
      imovel('A', { type: 'Polygon', coordinates: [quadrado(0, 0, 1000)] }),
      imovel('VIZINHO', { type: 'Polygon', coordinates: [quadrado(1010, 0, 500)] })
    );
    const r = carsNoPonto(fc, ...ponto(995, 500));
    expect(r.dentro.map((c) => c.cod_imovel)).toEqual(['A']);
    expect(r.divisa.map((c) => c.cod_imovel)).toEqual(['VIZINHO']);
    expect(r.divisa[0].distanciaM).toBeLessThan(LIMITE_DIVISA_M);
  });

  it('não avisa divisa com imóvel além do limite', () => {
    const fc = colecao(
      imovel('A', { type: 'Polygon', coordinates: [quadrado(0, 0, 1000)] }),
      imovel('LONGE', { type: 'Polygon', coordinates: [quadrado(1100, 0, 500)] })
    );
    expect(carsNoPonto(fc, ...ponto(995, 500)).divisa).toEqual([]);
  });

  it('fora de todos: devolve o mais próximo só até 500 m', () => {
    const fc = colecao(imovel('A', { type: 'Polygon', coordinates: [quadrado(0, 0, 100)] }));
    const perto = carsNoPonto(fc, ...ponto(400, 50));
    expect(perto.dentro).toEqual([]);
    expect(perto.maisProximo?.cod_imovel).toBe('A');
    expect(perto.maisProximo?.distanciaM).toBeCloseTo(300, -1);
    expect(carsNoPonto(fc, ...ponto(700, 50)).maisProximo).toBeNull();
  });

  it('ponto dentro do furo do polígono conta como fora', () => {
    const fc = colecao(
      imovel('COM_FURO', {
        type: 'Polygon',
        coordinates: [quadrado(0, 0, 1000), quadrado(400, 400, 200)],
      })
    );
    const r = carsNoPonto(fc, ...ponto(500, 500));
    expect(r.dentro).toEqual([]);
    expect(r.maisProximo?.cod_imovel).toBe('COM_FURO');
  });

  it('acha o ponto na segunda parte de um multipolígono', () => {
    const fc = colecao(
      imovel('MULTI', {
        type: 'MultiPolygon',
        coordinates: [[quadrado(0, 0, 100)], [quadrado(2000, 2000, 100)]],
      })
    );
    expect(carsNoPonto(fc, ...ponto(2050, 2050)).dentro.map((c) => c.cod_imovel)).toEqual(['MULTI']);
  });

  it('sem malha ou com geometria estranha não quebra', () => {
    expect(carsNoPonto(null, LON, LAT)).toEqual({ dentro: [], divisa: [], maisProximo: null });
    const fc = colecao({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [LON, LAT] },
      properties: { cod_imovel: 'X' },
    });
    expect(carsNoPonto(fc, LON, LAT).dentro).toEqual([]);
  });

  it('situação ausente vira desconhecido', () => {
    const fc = colecao({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [quadrado(0, 0, 100)] },
      properties: { cod_imovel: 'A' },
    });
    expect(carsNoPonto(fc, ...ponto(50, 50)).dentro[0].situacao).toBe('desconhecido');
  });
});
