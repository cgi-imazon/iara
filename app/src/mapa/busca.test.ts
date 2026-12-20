import type { Ocorrencia } from '../bd/ocorrencias';
import type { ColecaoAlertas, ColecaoContexto } from './alertas';
import { buscar, LIMITE_RESULTADOS, normalizar, type FontesBusca } from './busca';
import type { PropriedadesEmbargo } from './recorte';

const POLIGONO: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
};

const ALERTAS: ColecaoAlertas = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: POLIGONO,
      properties: {
        alerta_id: 1234,
        classe: 'CS_DESORDENADO',
        data_alerta: '2026-08-13',
        area_ha: 10.5,
        motivos: ['alerta recente: 8 dias', 'o alerta está dentro de área embargada pelo IBAMA'],
        cod_imovel: 'PA-1505502-AAAA',
        lon: 0.5,
        lat: 0.5,
      },
    },
    {
      type: 'Feature',
      geometry: POLIGONO,
      properties: {
        alerta_id: 12,
        classe: 'MINERACAO',
        data_alerta: '2025-08-13',
        area_ha: null,
        motivos: null,
        cod_imovel: null,
        lon: 0.5,
        lat: 0.5,
      },
    },
  ],
};

const CONTEXTO: ColecaoContexto = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: POLIGONO,
      properties: {
        camada: 'imovel',
        rotulo: 'PA-1505502-AAAA',
        fonte: null,
        data: null,
        alerta_ids: [1234, 12],
      },
    },
    {
      type: 'Feature',
      geometry: POLIGONO,
      properties: {
        camada: 'embargo',
        rotulo: 'TAD 999 AAAA',
        fonte: 'IBAMA',
        data: '2024-01-01',
        alerta_ids: [1234],
      },
    },
  ],
};

const EMBARGOS: GeoJSON.FeatureCollection<GeoJSON.Geometry, PropriedadesEmbargo> = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: POLIGONO,
      properties: { rotulo: 'TAD 777', fonte: 'IBAMA', data: '2024-05-10', cod_car: 'PA-1505502-BBBB' },
    },
  ],
};

const OCORRENCIAS: Ocorrencia[] = [
  {
    id: 'oc-1',
    titulo: 'Ocorrência 20/08 09:15',
    car: 'PA-1505502-CCCC',
    alerta_id: 1234,
    alerta_dados: null,
    car_em: null,
    status: 'aberta',
    arquivada_em: null,
    sync_status: 'pendente',
    criado_em: '2026-08-20T12:15:00Z',
    atualizado_em: '2026-08-20T12:15:00Z',
  },
  {
    id: 'oc-2',
    titulo: 'Queimada na vicinal',
    car: null,
    alerta_id: null,
    alerta_dados: null,
    car_em: null,
    status: 'concluida',
    arquivada_em: null,
    sync_status: 'sincronizado',
    criado_em: '2026-08-19T12:15:00Z',
    atualizado_em: '2026-08-19T12:15:00Z',
  },
];

const FONTES: FontesBusca = {
  alertas: ALERTAS,
  contexto: CONTEXTO,
  embargos: EMBARGOS,
  ocorrencias: OCORRENCIAS,
};

describe('normalizar', () => {
  test('tira acento, caixa e espaço nas pontas', () => {
    expect(normalizar('  Ocorrência QUEIMADA ')).toBe('ocorrencia queimada');
    expect(normalizar(null)).toBe('');
  });
});

describe('buscar', () => {
  test('termo vazio não devolve nada', () => {
    expect(buscar('', FONTES)).toEqual([]);
    expect(buscar('   ', FONTES)).toEqual([]);
  });

  test('id exato de alerta vem antes do prefixo', () => {
    const r = buscar('12', FONTES).filter((x) => x.tipo === 'alerta');
    expect(r.map((x) => x.id)).toEqual(['12', '1234']);
    expect(r[0]).toMatchObject({ titulo: 'Alerta 12', alertaId: 12, geometry: POLIGONO });
  });

  test('alerta por classe ignora caixa e por motivo ignora acento', () => {
    expect(buscar('desordenado', FONTES).map((x) => x.id)).toContain('1234');
    expect(buscar('AREA EMBARGADA', FONTES).map((x) => x.id)).toContain('1234');
  });

  test('alerta por cod_imovel junto com o imóvel e a ocorrência do mesmo CAR', () => {
    const r = buscar('1505502', FONTES);
    expect(r.map((x) => x.tipo)).toEqual(['alerta', 'imovel', 'embargo', 'ocorrencia']);
    expect(r[1]).toMatchObject({ id: 'PA-1505502-AAAA', sub: '2 alertas' });
    expect(r[2]).toMatchObject({ id: 'TAD 777', sub: 'IBAMA · 10/05/2024 · PA-1505502-BBBB' });
  });

  test('data nos três formatos', () => {
    const ids = (termo: string) =>
      buscar(termo, FONTES)
        .filter((x) => x.tipo === 'alerta')
        .map((x) => x.id);
    expect(ids('2026-08-13')).toEqual(['1234']);
    expect(ids('13/08/2026')).toEqual(['1234']);
    // sem ano pega os dois anos
    expect(ids('13/08')).toEqual(['1234', '12']);
    expect(ids('13/8')).toEqual(['1234', '12']);
    expect(ids('14/08')).toEqual([]);
  });

  test('sub do alerta mostra classe, data, área e CAR', () => {
    const [r] = buscar('1234', FONTES);
    expect(r.sub).toBe('CS_DESORDENADO · 13/08/2026 · 10,5 ha · PA-1505502-AAAA');
  });

  test('imóvel só vem da camada imovel do contexto', () => {
    const r = buscar('tad 999', FONTES);
    expect(r).toEqual([]);
  });

  test('embargo por rótulo e por cod_car', () => {
    expect(buscar('tad 777', FONTES)[0]).toMatchObject({ tipo: 'embargo', id: 'TAD 777' });
    expect(buscar('bbbb', FONTES)[0]).toMatchObject({ tipo: 'embargo', geometry: POLIGONO });
  });

  test('ocorrência por título, CAR e alerta_id', () => {
    expect(buscar('queimada', FONTES)[0]).toMatchObject({
      tipo: 'ocorrencia',
      id: 'oc-2',
      sub: 'concluída',
    });
    expect(buscar('cccc', FONTES)[0]).toMatchObject({ tipo: 'ocorrencia', id: 'oc-1' });
    const porAlerta = buscar('1234', FONTES).find((x) => x.tipo === 'ocorrencia');
    expect(porAlerta).toMatchObject({
      id: 'oc-1',
      alertaId: 1234,
      sub: 'PA-1505502-CCCC · alerta 1234',
    });
    expect(buscar('queimada', FONTES)[0].geometry).toBeUndefined();
  });

  test('fontes ausentes não quebram', () => {
    expect(buscar('1234', {})).toEqual([]);
    expect(buscar('1234', { alertas: null, ocorrencias: null })).toEqual([]);
  });

  test('corta em 30 resultados', () => {
    const muitos: ColecaoAlertas = {
      type: 'FeatureCollection',
      features: Array.from({ length: 50 }, (_, i) => ({
        type: 'Feature' as const,
        geometry: POLIGONO,
        properties: {
          alerta_id: 1000 + i,
          classe: 'CS_DESORDENADO',
          data_alerta: null,
          area_ha: null,
          motivos: null,
          cod_imovel: null,
          lon: null,
          lat: null,
        },
      })),
    };
    expect(buscar('10', { alertas: muitos })).toHaveLength(LIMITE_RESULTADOS);
  });
  describe('malha completa do CAR', () => {
    const MALHA: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: POLIGONO, properties: { cod_imovel: 'PA-1505502-AAAA', situacao: 'ativo', area_ha: 3 } },
        { type: 'Feature', geometry: POLIGONO, properties: { cod_imovel: 'PA-1508126-SEMALERTA', situacao: 'validado', area_ha: 96.1 } },
      ],
    };

    it('acha imóvel que não cruza alerta', () => {
      const r = buscar('semalerta', { car: MALHA });
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ tipo: 'imovel', id: 'PA-1508126-SEMALERTA', geometry: POLIGONO });
      expect(r[0].sub).toBe('CAR validado · 96,1 ha');
    });

    it('não duplica o imóvel que o pacote de alertas já trouxe', () => {
      const r = buscar('PA-1505502-AAAA', { contexto: CONTEXTO, car: MALHA }).filter((x) => x.tipo === 'imovel');
      expect(r).toHaveLength(1);
      expect(r[0].sub).toBe('2 alertas');
    });
  });
});
