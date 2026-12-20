// Celular compartilhado (03/12/2026): o que uma pessoa registrou não aparece
// nem sobe na conta de outra, e espera intacto a dona voltar.
import { __zerarConexao, obterBanco } from './conexao';
import { adotarSemDono, definirDono } from './dono';
import { contarFila, listarEventos, listarFila, registrarEvento } from './fila';
import { criarOcorrencia, listarOcorrencias } from './ocorrencias';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');

const { __limparBancos } = jest.requireMock('expo-sqlite');

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
  definirDono(null);
});

it('a fiscal sai, a coordenadora entra: não vê nem envia o que é da fiscal', async () => {
  definirDono('fiscal');
  const daFiscal = await criarOcorrencia('da fiscal');
  await registrarEvento('ocorrencia_criada');
  expect(await contarFila()).toBeGreaterThan(0);

  definirDono('coordenadora');
  expect(await listarOcorrencias()).toEqual([]);
  expect(await listarFila()).toEqual([]);
  expect(await listarEventos()).toEqual([]);
  expect(await contarFila()).toBe(0);

  const daCoordenadora = await criarOcorrencia('da coordenadora');
  expect((await listarOcorrencias()).map((o) => o.id)).toEqual([daCoordenadora.id]);

  definirDono('fiscal');
  expect((await listarOcorrencias()).map((o) => o.id)).toEqual([daFiscal.id]);
  expect((await listarFila()).every((i) => i.entidade_id === daFiscal.id)).toBe(true);
  // criarOcorrencia já registra o próprio evento: os dois da fiscal, nenhum da coordenadora
  expect((await listarEventos()).map((e) => (e as { dono?: string }).dono)).toEqual([
    'fiscal',
    'fiscal',
  ]);
});

it('o que já estava no aparelho antes desta versão é adotado por quem entra', async () => {
  const antiga = await criarOcorrencia('sem dono');
  const db = await obterBanco();
  expect(
    (await db.getFirstAsync<{ dono: string | null }>('SELECT dono FROM ocorrencia'))?.dono
  ).toBeNull();

  await adotarSemDono('fiscal');
  definirDono('fiscal');
  expect((await listarOcorrencias()).map((o) => o.id)).toEqual([antiga.id]);
});

it('"Apagar dados locais" apaga só o de quem está logado', async () => {
  const { apagarDadosLocais } = jest.requireActual('./conexao');
  definirDono('fiscal');
  const daFiscal = await criarOcorrencia('da fiscal');
  definirDono('coordenadora');
  await criarOcorrencia('da coordenadora');

  await apagarDadosLocais('coordenadora');
  expect(await listarOcorrencias()).toEqual([]);

  definirDono('fiscal');
  expect((await listarOcorrencias()).map((o) => o.id)).toEqual([daFiscal.id]);
  expect((await listarFila()).length).toBeGreaterThan(0);
});
