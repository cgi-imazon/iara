import {
  apagarArea,
  areaDosAlertas,
  planejarAreas,
  tilesDaArea,
  ZOOM_ALERTAS_MAX,
  ZOOM_ALERTAS_MIN,
  ZOOM_MAX_OFFLINE,
  apagarSatelite,
  areaDoRaio,
  areaMunicipio,
  baixarArea,
  baixarSatelite,
  bboxDoRaio,
  enumerarTiles,
  ID_MUNICIPIO,
  obterEstadoSatelite,
  planejarSatelite,
  tileDeLonLat,
  urlTemplateLocal,
  type BBox,
} from './satelite';

jest.mock('expo-file-system/legacy', () =>
  jest.requireActual('../../__mocks__/expo-file-system-legacy')
);

const { __limparArquivos, __arquivos, writeAsStringAsync } =
  jest.requireMock('expo-file-system/legacy');

// recorte pequeno perto de Paragominas, para os testes ficarem rápidos
const BBOX: BBox = [-47.5, -3.2, -47.3, -3.0];
const TEMPLATE = 'https://tiles/{z}/{y}/{x}.jpg';

function mockTiles(falharEm?: string) {
  globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
    const caminho = String(url);
    if (falharEm && caminho.includes(falharEm)) {
      return { ok: false, status: 500, text: async () => 'erro' } as Response;
    }
    return { ok: true, status: 200, text: async () => 'jpeg-falso' } as Response;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  __limparArquivos();
});

describe('matemática de tiles (XYZ / Web Mercator)', () => {
  it('origem e cantos batem com o esquema slippy map', () => {
    expect(tileDeLonLat(0, 0, 1)).toEqual({ x: 1, y: 1 });
    expect(tileDeLonLat(-180, 85.0511, 2)).toEqual({ x: 0, y: 0 });
    expect(tileDeLonLat(179.9, -85.0511, 2)).toEqual({ x: 3, y: 3 });
  });

  it('índices ficam dentro de 0 a 2^z - 1 mesmo com latitude extrema', () => {
    const { x, y } = tileDeLonLat(200, -89, 3);
    expect(x).toBeLessThanOrEqual(7);
    expect(y).toBeLessThanOrEqual(7);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
  });

  it('cada nível de zoom mais fundo tem mais tiles que o anterior', () => {
    const porZoom = (z: number) => enumerarTiles(BBOX, z, z).length;
    expect(porZoom(8)).toBeGreaterThanOrEqual(1);
    expect(porZoom(13)).toBeGreaterThan(porZoom(10));
    // e todo tile do plano é válido para o seu zoom
    for (const t of enumerarTiles(BBOX)) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(2 ** t.z);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(2 ** t.z);
    }
  });

  it('bboxDoRaio: 5 km a -3 graus dá ~0,045 grau para cada lado', () => {
    const [oeste, sul, leste, norte] = bboxDoRaio([-47.4, -3.1], 5);
    expect(norte - sul).toBeCloseTo(0.0898, 3);
    expect(leste - oeste).toBeCloseTo(0.0899, 3);
    expect((oeste + leste) / 2).toBeCloseTo(-47.4, 6);
    expect((sul + norte) / 2).toBeCloseTo(-3.1, 6);
    // só z14: um raio de 5 km cabe em poucas dezenas de imagens
    const plano = planejarSatelite(bboxDoRaio([-47.4, -3.1], 5), 14, 14);
    expect(Object.keys(plano.porZoom)).toEqual(['14']);
    expect(plano.totalTiles).toBeGreaterThan(9);
    expect(plano.totalTiles).toBeLessThan(50);
  });

  it('o plano estima o tamanho do download', () => {
    const plano = planejarSatelite(BBOX);
    expect(plano.totalTiles).toBe(enumerarTiles(BBOX).length);
    expect(plano.estimativaBytes).toBe(plano.totalTiles * 16 * 1024);
  });
});

describe('download do satélite offline', () => {
  it('baixa tudo, grava o estado e informa o progresso', async () => {
    mockTiles();
    const progresso: number[] = [];
    const estado = await baixarSatelite(BBOX, TEMPLATE, (feitos) => progresso.push(feitos));
    const total = enumerarTiles(BBOX).length;
    expect(areaMunicipio(estado)?.totalTiles).toBe(total);
    expect(areaMunicipio(estado)?.bbox).toEqual(BBOX);
    expect(progresso.length).toBe(total);
    expect(progresso[progresso.length - 1]).toBe(total);
    expect(await obterEstadoSatelite()).toEqual(estado);
    // o template local aponta para os arquivos que acabaram de descer
    const exemplo = enumerarTiles(BBOX)[0];
    const caminho = urlTemplateLocal()
      .replace('{z}', String(exemplo.z))
      .replace('{x}', String(exemplo.x))
      .replace('{y}', String(exemplo.y));
    expect(__arquivos().has(caminho)).toBe(true);
  });

  it('falha persistente interrompe sem gravar estado; retomada pula o que já desceu', async () => {
    const tiles = enumerarTiles(BBOX);
    const alvo = tiles[Math.floor(tiles.length / 2)];
    mockTiles(`/${alvo.z}/${alvo.y}/${alvo.x}.jpg`);
    await expect(baixarSatelite(BBOX, TEMPLATE)).rejects.toThrow('Falha ao baixar');
    expect(await obterEstadoSatelite()).toBeNull();

    const baixadosAntes = __arquivos().size;
    expect(baixadosAntes).toBeGreaterThan(0);

    // a rede volta: a retomada só busca o que falta
    mockTiles();
    const chamadas = (globalThis.fetch as jest.Mock).mock;
    await baixarSatelite(BBOX, TEMPLATE);
    expect(await obterEstadoSatelite()).not.toBeNull();
    expect(chamadas.calls.length).toBe(tiles.length - baixadosAntes);
  });

  it('cancelamento para o download e não grava estado', async () => {
    mockTiles();
    const cancelamento = { cancelado: false };
    const estado = await baixarSatelite(
      BBOX,
      TEMPLATE,
      (feitos) => {
        if (feitos >= 3) cancelamento.cancelado = true;
      },
      cancelamento
    );
    expect(estado).toBeNull();
    expect(await obterEstadoSatelite()).toBeNull();
    expect(__arquivos().size).toBeLessThan(enumerarTiles(BBOX).length);
  });

  it('apagar remove as imagens e o estado', async () => {
    mockTiles();
    await baixarSatelite(BBOX, TEMPLATE);
    expect(__arquivos().size).toBeGreaterThan(0);
    await apagarSatelite();
    expect(await obterEstadoSatelite()).toBeNull();
    expect(__arquivos().size).toBe(0);
  });
});

describe('áreas de satélite (município + raios em z14)', () => {
  it('estado.json antigo, de uma área só, é lido como o município', async () => {
    await writeAsStringAsync(
      'file:///doc/satelite/estado.json',
      JSON.stringify({
        totalTiles: 1234,
        zoomMin: 8,
        zoomMax: 13,
        baixadoEm: '2026-08-01T00:00:00Z',
      })
    );
    const estado = await obterEstadoSatelite();
    expect(estado?.areas).toHaveLength(1);
    expect(areaMunicipio(estado)).toMatchObject({
      id: ID_MUNICIPIO,
      totalTiles: 1234,
      zoomMin: 8,
      zoomMax: 13,
      baixadoEm: '2026-08-01T00:00:00Z',
    });
  });

  it('raio baixado depois do município entra na lista sem apagar o que havia', async () => {
    mockTiles();
    await baixarSatelite(BBOX, TEMPLATE);
    const raio = areaDoRaio([-47.4, -3.1], 2);
    const estado = await baixarArea(raio, TEMPLATE);
    expect(estado?.areas.map((a) => a.id)).toEqual([ID_MUNICIPIO, raio.id]);
    expect(estado?.areas[1]).toMatchObject({
      nome: 'Raio 2 km',
      zoomMin: 14,
      zoomMax: 14,
    });
    expect(estado?.areas[1].totalTiles).toBe(enumerarTiles(raio.bbox, 14, 14).length);
  });

  it('apagar um raio some com os tiles dele e poupa o município e o outro raio', async () => {
    mockTiles();
    await baixarSatelite(BBOX, TEMPLATE);
    const tilesMunicipio = __arquivos().size;
    const a = { ...areaDoRaio([-47.4, -3.1], 2), id: 'raio-a' };
    // b se sobrepõe a a: os tiles em comum têm de ficar
    const b = { ...areaDoRaio([-47.39, -3.09], 2), id: 'raio-b' };
    await baixarArea(a, TEMPLATE);
    await baixarArea(b, TEMPLATE);
    const caminho = (t: { z: number; x: number; y: number }) =>
      `file:///doc/satelite/${t.z}/${t.x}/${t.y}.jpg`;
    const deB = new Set(enumerarTiles(b.bbox, 14, 14).map(caminho));
    const soDeA = enumerarTiles(a.bbox, 14, 14)
      .map(caminho)
      .filter((c) => !deB.has(c));
    expect(soDeA.length).toBeGreaterThan(0);

    const estado = await apagarArea('raio-a');
    expect(estado?.areas.map((x) => x.id)).toEqual([ID_MUNICIPIO, 'raio-b']);
    for (const c of soDeA) expect(__arquivos().has(c)).toBe(false);
    for (const c of deB) expect(__arquivos().has(c)).toBe(true);
    // estado.json + município intactos
    expect(__arquivos().size).toBe(tilesMunicipio + deB.size);

    // sem vizinho no z14, o último raio derruba o diretório inteiro do zoom
    await apagarArea('raio-b');
    expect([...__arquivos().keys()].some((c) => c.includes('/satelite/14/'))).toBe(false);
    expect((await obterEstadoSatelite())?.areas.map((x) => x.id)).toEqual([ID_MUNICIPIO]);
    expect(__arquivos().size).toBe(tilesMunicipio);
  });

  it('apagar a última área limpa tudo', async () => {
    mockTiles();
    await baixarArea(areaDoRaio([-47.4, -3.1], 2), TEMPLATE);
    const [unica] = (await obterEstadoSatelite())!.areas;
    expect(await apagarArea(unica.id)).toBeNull();
    expect(__arquivos().size).toBe(0);
  });
});

describe('detalhe em volta dos alertas', () => {
  it('o município para no z12 e o detalhe dos alertas cobre z13 e z14', () => {
    expect(ZOOM_MAX_OFFLINE).toBe(12);
    expect(ZOOM_ALERTAS_MIN).toBe(13);
    expect(ZOOM_ALERTAS_MAX).toBe(14);
  });

  it('alertas vizinhos não contam o mesmo tile duas vezes', () => {
    // dois pontos a ~100 m um do outro: os retalhos se sobrepõem quase inteiros
    const area = areaDosAlertas([
      [-47.4, -3.1],
      [-47.401, -3.101],
    ]);
    const tiles = tilesDaArea(area);
    const chaves = new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`));
    expect(chaves.size).toBe(tiles.length);
    // e bem menos que a soma cega dos dois retalhos
    const soma = area.bboxes!.reduce(
      (n, caixa) => n + tilesDaArea({ bbox: caixa, zoomMin: 13, zoomMax: 14 }).length,
      0
    );
    expect(tiles.length).toBeLessThan(soma);
  });

  it('planejarAreas soma município e alertas sem repetir e sem z13 do município', () => {
    const plano = planejarAreas([
      { id: 'municipio', nome: 'M', bbox: BBOX, zoomMin: 8, zoomMax: 12 },
      areaDosAlertas([[-47.4, -3.1]]),
    ]);
    const municipioSo = planejarSatelite(BBOX, 8, 12);
    expect(plano.porZoom[13]).toBeGreaterThan(0);
    expect(plano.porZoom[14]).toBeGreaterThan(0);
    // o z13 do plano é só o retalho do alerta, muito menor que o município em z13
    expect(plano.porZoom[13]).toBeLessThan(planejarSatelite(BBOX, 13, 13).totalTiles);
    expect(plano.totalTiles).toBe(
      municipioSo.totalTiles + plano.porZoom[13] + plano.porZoom[14]
    );
  });
});
