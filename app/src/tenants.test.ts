import { __zerarConexao } from './bd/conexao';
import { obterTenants } from './bd/preferencias';
import { escolherTenant, sincronizarTenants } from './tenants';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');
jest.mock('./supabase');
jest.mock('expo-file-system/legacy', () =>
  jest.requireActual('../__mocks__/expo-file-system-legacy'),
);

const { __limparBancos } = jest.requireMock('expo-sqlite');
const { __limparArquivos } = jest.requireMock('expo-file-system/legacy');
const {
  __limpar: __limparSupabase,
  __definirRpc,
  __chamadas,
} = jest.requireMock('./supabase');

const LISTA = [
  {
    id: 'a',
    nome: 'Altamira',
    slug: 'altamira',
    cod_municipio_ibge: '1500602',
    ativo: false,
  },
  {
    id: 'p',
    nome: 'Paragominas',
    slug: 'paragominas',
    cod_municipio_ibge: '1505502',
    ativo: true,
  },
];

beforeEach(() => {
  __limparBancos();
  __limparArquivos();
  __limparSupabase();
  __zerarConexao();
});

describe('sincronizarTenants', () => {
  it('grava a lista do servidor no cache', async () => {
    __definirRpc('meus_tenants', { data: LISTA, error: null });
    expect(await sincronizarTenants()).toEqual(LISTA);
    expect(await obterTenants()).toEqual(LISTA);
  });

  it('sem rede devolve o cache em vez de falhar', async () => {
    __definirRpc('meus_tenants', { data: LISTA, error: null });
    await sincronizarTenants();
    __definirRpc('meus_tenants', {
      data: null,
      error: { message: 'Network request failed' },
    });
    expect(await sincronizarTenants()).toEqual(LISTA);
  });
});

describe('escolherTenant', () => {
  it('chama a RPC com o tenant e devolve a lista nova', async () => {
    __definirRpc('escolher_tenant', { data: null, error: null });
    __definirRpc('meus_tenants', {
      data: LISTA.map((t) => ({ ...t, ativo: t.id === 'a' })),
      error: null,
    });
    const lista = await escolherTenant('a');
    expect(lista.find((t) => t.ativo)?.id).toBe('a');
    const chamada = __chamadas().find(
      (c: { alvo: string }) => c.alvo === 'escolher_tenant',
    );
    expect(chamada.argumentos[0]).toEqual({ p_tenant_id: 'a' });
  });

  it('sem acesso ao tenant propaga o erro do servidor', async () => {
    __definirRpc('escolher_tenant', {
      data: null,
      error: { message: 'sem acesso a este tenant' },
    });
    await expect(escolherTenant('x')).rejects.toThrow(
      'sem acesso a este tenant',
    );
  });
});
