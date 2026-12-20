import NetInfo from '@react-native-community/netinfo';

import { buscarAbertasPerto, descreverRegistros, haQuanto } from './ocorrenciasPerto';

jest.mock('./supabase');
const { __definirRpc, __limpar, __chamadas } = jest.requireMock('./supabase');

const SIRLENE = {
  id: 'e0000000-0000-0000-0000-00000000000a',
  titulo: 'Ocorrência 07/11 09:12',
  autor_nome: 'Sirlene',
  tipo_dano: 'desmatamento',
  tipo_outro: null,
  cod_imovel: null,
  criada_em: '2026-11-07T12:12:00Z',
  distancia_m: 80.4,
};

beforeEach(() => {
  __limpar();
  jest.restoreAllMocks();
});

describe('aviso de ocorrência aberta perto (F2)', () => {
  it('sem sinal não pergunta ao servidor', async () => {
    __definirRpc('ocorrencias_abertas_perto', { data: [SIRLENE] });
    expect(await buscarAbertasPerto()).toEqual([]);
    expect(__chamadas().some((c: { alvo: string }) => c.alvo === 'ocorrencias_abertas_perto')).toBe(false);
  });

  it('com sinal manda a posição e devolve o que o servidor achou', async () => {
    jest.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: true } as never);
    __definirRpc('ocorrencias_abertas_perto', (args: { p_lat: number; p_lon: number }) => {
      expect(args).toEqual({ p_lat: -2.9959, p_lon: -47.3556 });
      return { data: [SIRLENE] };
    });
    expect(await buscarAbertasPerto()).toEqual([SIRLENE]);
  });

  it('erro do servidor vira lista vazia, e o registro segue', async () => {
    jest.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: true } as never);
    __definirRpc('ocorrencias_abertas_perto', { error: { message: 'function does not exist' } });
    expect(await buscarAbertasPerto()).toEqual([]);
  });

  it('servidor lento não segura o botão além do prazo', async () => {
    jest.spyOn(NetInfo, 'fetch').mockReturnValue(new Promise(() => {}) as never);
    const inicio = Date.now();
    expect(await buscarAbertasPerto(50)).toEqual([]);
    expect(Date.now() - inicio).toBeLessThan(1000);
  });

  it('diz a idade em minutos ou horas', () => {
    const agora = new Date('2026-11-07T12:29:00Z');
    expect(haQuanto('2026-11-07T12:12:00Z', agora)).toBe('há 17 min');
    expect(haQuanto('2026-11-07T09:29:00Z', agora)).toBe('há 3 h');
    expect(haQuanto('2026-11-07T12:29:00Z', agora)).toBe('agora há pouco');
  });

  it('descreve o que o colega já registrou, em português', () => {
    expect(descreverRegistros({ nota: 2, ponto: 2, foto: 1 })).toBe('1 foto, 2 notas e 2 pontos');
    expect(descreverRegistros({ audio: 1 })).toBe('1 áudio');
    expect(descreverRegistros({})).toBeNull();
    expect(descreverRegistros(undefined)).toBeNull();
  });
});
