import { __zerarConexao, obterBanco } from './conexao';
import {
  apagarFotoAgente,
  obterOnboarding,
  salvarOnboarding,
  apagarSede,
  obterFotoAgente,
  obterSede,
  salvarFotoAgente,
  salvarSede,
  sedeLocalizada,
} from './preferencias';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');

const { __limparBancos } = jest.requireMock('expo-sqlite');

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
});

describe('sede da secretaria', () => {
  it('começa inexistente', async () => {
    expect(await obterSede()).toBeNull();
  });

  it('guarda e devolve o endereço com a coordenada e a origem', async () => {
    await salvarSede({
      endereco: 'Rua da Mata, 100, Paragominas, PA',
      lat: -2.9959,
      lon: -47.3556,
      origem: 'gps',
    });
    const sede = await obterSede();
    expect(sede?.endereco).toBe('Rua da Mata, 100, Paragominas, PA');
    expect(sede?.lat).toBeCloseTo(-2.9959);
    expect(sede?.origem).toBe('gps');
  });

  it('gravar de novo substitui, não duplica', async () => {
    await salvarSede({ endereco: 'primeira', lat: 1, lon: 1, origem: 'gps' });
    await salvarSede({ endereco: 'segunda', lat: 2, lon: 2, origem: 'endereco' });
    const sede = await obterSede();
    expect(sede?.endereco).toBe('segunda');
    expect(sede?.origem).toBe('endereco');
  });

  it('endereço sem coordenada não localiza a sede: o filtro por distância fica indisponível', () => {
    expect(sedeLocalizada(null)).toBe(false);
    expect(sedeLocalizada({ endereco: 'só o texto', lat: null, lon: null, origem: null })).toBe(
      false
    );
    expect(sedeLocalizada({ endereco: '', lat: -2.9, lon: -47.3, origem: 'gps' })).toBe(true);
  });

  it('remover a sede a apaga de verdade', async () => {
    await salvarSede({ endereco: 'some daqui', lat: 1, lon: 1, origem: 'gps' });
    await apagarSede();
    expect(await obterSede()).toBeNull();
  });
});

describe('foto do agente', () => {
  it('guarda, devolve e apaga o caminho da foto', async () => {
    expect(await obterFotoAgente()).toBeNull();
    await salvarFotoAgente('file:///perfil/agente-1.jpg');
    expect(await obterFotoAgente()).toBe('file:///perfil/agente-1.jpg');
    await salvarFotoAgente('file:///perfil/agente-2.jpg');
    expect(await obterFotoAgente()).toBe('file:///perfil/agente-2.jpg');
    await apagarFotoAgente();
    expect(await obterFotoAgente()).toBeNull();
  });
});

describe('onboarding', () => {
  it('aparelho novo não tem dica vista nem convite dispensado', async () => {
    const estado = await obterOnboarding();

    expect(estado).toEqual({ vistas: [], pulou: false, conviteMapaDispensado: false });
  });

  it('guarda o que já foi visto entre uma abertura e outra', async () => {
    await salvarOnboarding({ vistas: ['salvo'], pulou: false, conviteMapaDispensado: true });
    __zerarConexao();

    const estado = await obterOnboarding();

    expect(estado.vistas).toEqual(['salvo']);
    expect(estado.conviteMapaDispensado).toBe(true);
    expect(estado.pulou).toBe(false);
  });

  // valor corrompido (versão antiga, escrita interrompida) não pode derrubar a
  // lista de ocorrências: o pior caso é o fiscal ver a dica de novo
  it('valor ilegível volta como aparelho novo', async () => {
    const banco = await obterBanco();
    await banco.runAsync(
      'INSERT INTO preferencia (chave, valor, atualizado_em) VALUES (?, ?, ?)',
      ['onboarding', '{isto não é json', new Date().toISOString()]
    );

    await expect(obterOnboarding()).resolves.toEqual({
      vistas: [],
      pulou: false,
      conviteMapaDispensado: false,
    });
  });
});
