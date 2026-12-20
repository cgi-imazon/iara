import {
  abrirAlerta,
  achadosDoAlerta,
  atualizarAlertas,
  atualizarAlertasSeVelho,
  carregarAlertasCache,
  idadeHoras,
  type PacoteAlertas,
} from './alertas';
import { __zerarConexao } from '../bd/conexao';

jest.mock('expo-sqlite');
jest.mock('../supabase');
jest.mock('expo-file-system/legacy', () =>
  jest.requireActual('../../__mocks__/expo-file-system-legacy')
);

const { __limparBancos } = jest.requireMock('expo-sqlite');
const { __limparArquivos } = jest.requireMock('expo-file-system/legacy');
const { __limpar: __limparSupabase, __definirRpc, __chamadas } = jest.requireMock('../supabase');

const PACOTE: PacoteAlertas = {
  gerado_em: '2026-08-22T12:00:00Z',
  carregado_em: '2026-08-22T05:18:00Z',
  meses: 6,
  ate: '2026-08-13',
  total: 2,
  no_acervo: 10,
  alertas: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 1,
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
        properties: {
          alerta_id: 1,
          classe: 'CS_DESORDENADO',
          data_alerta: '2026-08-13',
          area_ha: 10.5,
          motivos: ['alerta recente: 8 dias', 'o alerta está dentro de área embargada pelo IBAMA'],
          cod_imovel: 'PA-1',
          lon: 0.5,
          lat: 0.3,
        },
      },
      {
        type: 'Feature',
        id: 2,
        geometry: { type: 'Polygon', coordinates: [[[2, 2], [3, 2], [3, 3], [2, 2]]] },
        properties: {
          alerta_id: 2,
          classe: null,
          data_alerta: '2026-07-01',
          area_ha: null,
          motivos: null,
          cod_imovel: null,
          lon: 2.5,
          lat: 2.3,
        },
      },
    ],
  },
  contexto: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [5, 0], [5, 5], [0, 0]]] },
        properties: { camada: 'imovel', rotulo: 'PA-1', fonte: null, data: null, alerta_ids: [1] },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
        properties: { camada: 'embargo', rotulo: 'TAD-9', fonte: 'IBAMA', data: '2024-01-01', alerta_ids: [1, 2] },
      },
    ],
  },
};

beforeEach(() => {
  __zerarConexao();
  __limparBancos();
  __limparArquivos();
  __limparSupabase();
});

describe('cache de alertas', () => {
  it('sem pacote no aparelho devolve null', async () => {
    expect(await carregarAlertasCache()).toBeNull();
  });

  it('atualiza pela RPC, grava e lê de volta com carimbo', async () => {
    __definirRpc('pacote_de_alertas', { data: PACOTE, error: null });
    const novo = await atualizarAlertas();
    expect(novo?.pacote.total).toBe(2);
    expect(__chamadas().some((c: { metodo: string; alvo: string }) => c.metodo === "rpc" && c.alvo === "pacote_de_alertas")).toBe(true);

    const lido = await carregarAlertasCache();
    expect(lido?.pacote.alertas.features).toHaveLength(2);
    expect(idadeHoras(lido!.atualizadoEm)).toBeLessThan(1);
  });

  it('sem rede devolve null e não mexe no cache anterior', async () => {
    __definirRpc('pacote_de_alertas', { data: PACOTE, error: null });
    await atualizarAlertas();
    __definirRpc('pacote_de_alertas', { data: null, error: { message: 'Network request failed', status: 0 } });
    expect(await atualizarAlertas()).toBeNull();
    expect((await carregarAlertasCache())?.pacote.total).toBe(2);
  });

  it('erro do servidor com rede lança', async () => {
    __definirRpc('pacote_de_alertas', { data: null, error: { message: 'permission denied', status: 403 } });
    await expect(atualizarAlertas()).rejects.toThrow('permission denied');
  });

  it('só atualiza se o cache está velho', async () => {
    __definirRpc('pacote_de_alertas', { data: PACOTE, error: null });
    expect(await atualizarAlertasSeVelho(24)).not.toBeNull();
    expect(await atualizarAlertasSeVelho(24)).toBeNull();
    const chamadas = __chamadas().filter((c: { metodo: string }) => c.metodo === "rpc");
    expect(chamadas).toHaveLength(1);
  });
});

describe('abrirAlerta', () => {
  const cache = { pacote: PACOTE, atualizadoEm: '2026-08-22T12:00:00Z' };

  it('recorta o contexto do alerta', () => {
    const aberto = abrirAlerta(cache, 2);
    expect(aberto?.alerta.properties.alerta_id).toBe(2);
    expect(aberto?.contexto.features.map((f) => f.properties.camada)).toEqual(['embargo']);
  });

  it('alerta fora do pacote devolve null', () => {
    expect(abrirAlerta(cache, 99)).toBeNull();
  });
});

describe('achadosDoAlerta', () => {
  it('tira o que repete a ficha e põe maiúscula', () => {
    const { achados, notaImovel } = achadosDoAlerta([
      'alerta recente: 8 dias',
      'área grande: 888 ha',
      'o alerta está dentro de área embargada pelo IBAMA',
      'cruza 4 imóveis com CAR; análise cobre o de maior sobreposição',
    ]);
    expect(achados).toEqual(['Alerta dentro de área embargada pelo IBAMA']);
    expect(notaImovel).toMatch(/^cruza 4/);
  });

  it('aceita null', () => {
    expect(achadosDoAlerta(null)).toEqual({ achados: [], notaImovel: null });
  });
});

describe('idadeHoras', () => {
  it('sem carimbo é infinito', () => {
    expect(idadeHoras(null)).toBe(Number.POSITIVE_INFINITY);
  });
  it('conta horas', () => {
    expect(idadeHoras('2026-08-22T00:00:00Z', Date.parse('2026-08-22T06:00:00Z'))).toBe(6);
  });
});
