import { __zerarConexao } from './conexao';
import {
  apagarEvidencia,
  hashDeBase64,
  listarEvidencias,
  listarMidiasPendentes,
  marcarMidia,
  registrarEvidencia,
  registrarPonto,
  trocarTipoDoDocumento,
} from './evidencias';
import { listarEventos, listarExclusoes, listarFila, marcarStatusEntidade } from './fila';
import { criarOcorrencia } from './ocorrencias';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');

const { __limparBancos } = jest.requireMock('expo-sqlite');

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
});

describe('hashDeBase64', () => {
  it('calcula o SHA-256 dos BYTES, igual ao servidor', () => {
    // base64 de "abc"; vetor de teste clássico do SHA-256
    const { hash, tamanho } = hashDeBase64('YWJj');
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(tamanho).toBe(3);
  });
});

describe('registrarEvidencia', () => {
  it('foto nasce dentro da ocorrência, com hash, geo e fila de sync', async () => {
    const ocorrencia = await criarOcorrencia('Com foto');
    const evidencia = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
      lat: -2.9959,
      lon: -47.3556,
      precisaoM: 4,
    });
    expect(evidencia.hash_sha256).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(evidencia.status_midia).toBe('local');
    expect(evidencia.sync_status).toBe('pendente');

    const lista = await listarEvidencias(ocorrencia.id);
    expect(lista).toHaveLength(1);

    const fila = await listarFila();
    expect(fila.map((i) => i.entidade)).toEqual(['ocorrencia', 'evidencia']);
    const dados = JSON.parse(fila[1].dados);
    expect(dados.hash_sha256).toBe(evidencia.hash_sha256);
    expect(dados.mime).toBe('image/jpeg');

    const eventos = await listarEventos();
    expect(eventos.map((e) => e.evento)).toContain('foto_capturada');
  });

  it('documento multi-página guarda tipo, número e página', async () => {
    const ocorrencia = await criarOcorrencia('Com documento');
    for (const pagina of [1, 2]) {
      await registrarEvidencia({
        ocorrenciaId: ocorrencia.id,
        tipo: 'documento',
        uri: `file:///evidencias/doc-${pagina}.jpg`,
        base64: 'YWJj',
        tipoDocumento: 'auto_infracao',
        numeroDocumento: '0342/2026',
        pagina,
      });
    }
    const lista = await listarEvidencias(ocorrencia.id);
    expect(lista.map((e) => e.pagina)).toEqual([1, 2]);
    expect(lista[0].tipo_documento).toBe('auto_infracao');
    const eventos = await listarEventos();
    expect(eventos.filter((e) => e.evento === 'documento_capturado')).toHaveLength(2);
  });
});

describe('áudio como evidência', () => {
  it('grava com o mime e a duração, e entra na fila como qualquer evidência', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'audio',
      uri: 'file:///evidencias/fala.m4a',
      base64: 'YWJj',
      mime: 'audio/m4a',
      duracaoMs: 42_000,
      lat: -2.9959,
      lon: -47.3556,
      precisaoM: 4,
    });

    const [salva] = await listarEvidencias(ocorrencia.id);
    expect(salva.tipo).toBe('audio');
    expect(salva.mime).toBe('audio/m4a');
    expect(salva.duracao_ms).toBe(42_000);
    expect(salva.hash_sha256).toHaveLength(64);

    const fila = await listarFila();
    expect(fila.map((i) => i.entidade)).toContain('evidencia');
  });

  it('a foto continua nascendo como image/jpeg, sem duração', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
    });
    const [salva] = await listarEvidencias(ocorrencia.id);
    expect(salva.mime).toBe('image/jpeg');
    expect(salva.duracao_ms).toBeNull();
  });

  it('cada tipo registra o seu evento de telemetria', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'audio',
      uri: 'file:///evidencias/fala.m4a',
      base64: 'YWJj',
      mime: 'audio/m4a',
    });
    const eventos = await listarEventos();
    expect(eventos.map((e) => e.evento)).toContain('audio_gravado');
  });
});

describe('apagar evidência individual', () => {
  async function comDuasFotos() {
    const ocorrencia = await criarOcorrencia();
    const a = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
    });
    const b = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/2.jpg',
      base64: 'YWJj',
    });
    return { ocorrencia, a, b };
  }

  it('apaga uma foto e deixa a outra do grupo em paz', async () => {
    const { ocorrencia, a, b } = await comDuasFotos();
    expect(await apagarEvidencia(a.id)).toBe(true);

    const restantes = await listarEvidencias(ocorrencia.id);
    expect(restantes.map((e) => e.id)).toEqual([b.id]);
  });

  it('leva junto a mutação que ainda não subiu: a fila não persegue foto apagada', async () => {
    const { a } = await comDuasFotos();
    await apagarEvidencia(a.id);

    const fila = await listarFila();
    expect(fila.map((i) => i.entidade_id)).not.toContain(a.id);
  });

  it('apaga o que já está no servidor, e enfileira o recado para apagar lá', async () => {
    const { ocorrencia, a } = await comDuasFotos();
    await marcarMidia(a.id, 'armazenada');

    // até 23/08 isto era recusado, e o fiscal ficava com a foto errada para
    // sempre. Agora sai daqui na hora e sai de lá quando houver rede.
    expect(await apagarEvidencia(a.id)).toBe(true);
    expect((await listarEvidencias(ocorrencia.id)).map((e) => e.id)).not.toContain(a.id);
    const exclusoes = await listarExclusoes();
    expect(exclusoes.map((e) => e.entidade_id)).toContain(a.id);
  });
});

describe('ponto marcado (23/08)', () => {
  it('cada marcação é um registro próprio: dois pontos, duas linhas', async () => {
    const { id } = await criarOcorrencia();
    await registrarPonto(id, { lat: -1.4311, lon: -48.4731, precisaoM: 26 });
    await new Promise((r) => setTimeout(r, 5));
    await registrarPonto(id, { lat: -1.4315, lon: -48.4728, precisaoM: 24 });

    const pontos = (await listarEvidencias(id)).filter((e) => e.tipo === 'ponto');
    expect(pontos).toHaveLength(2);
    expect(pontos[0].lat).not.toBe(pontos[1].lat);
    // cada um com a hora da SUA marcação, não a da ficha: o fiscal pode voltar
    // ao local dias depois e a linha do tempo tem que dizer isso
    expect(new Date(pontos[1].capturada_em).getTime()).toBeGreaterThan(
      new Date(pontos[0].capturada_em).getTime()
    );
  });

  it('ponto não entra na fila de upload: não há arquivo para subir', async () => {
    const { id } = await criarOcorrencia();
    await registrarPonto(id, { lat: -1.4311, lon: -48.4731 });
    expect(await listarMidiasPendentes()).toHaveLength(0);
  });

  it('sobe sem hash e sem mime: hash de zero byte não prova nada', async () => {
    const { id } = await criarOcorrencia();
    await registrarPonto(id, { lat: -1.4311, lon: -48.4731 });
    const fila = await listarFila();
    const dados = JSON.parse(fila[fila.length - 1].dados);
    expect(dados.tipo).toBe('ponto');
    expect(dados.hash_sha256).toBeNull();
    expect(dados.mime).toBeNull();
    expect(dados.lat).toBeCloseTo(-1.4311);
  });
});

// ⚠ O tipo do documento se troca quantas vezes o fiscal quiser (Flávio, 26/08:
// a trava caiu). O que não pode acontecer é o documento ficar com o tipo NOVO
// na tela e o ANTIGO no cartão da linha do tempo e no servidor: quem carrega
// `tipo_documento` até lá são as páginas, uma a uma.
describe('trocar o tipo de um documento já começado', () => {
  it('reescreve TODAS as páginas daquele documento, e só delas', async () => {
    const ocorrencia = await criarOcorrencia();
    const base = {
      ocorrenciaId: ocorrencia.id,
      tipo: 'documento' as const,
      base64: 'AAAA',
      lat: null,
      lon: null,
      precisaoM: null,
    };
    await registrarEvidencia({
      ...base,
      uri: 'file:///a.jpg',
      documentoId: 'doc-1',
      tipoDocumento: 'auto_infracao',
      pagina: 1,
    });
    await registrarEvidencia({
      ...base,
      uri: 'file:///b.jpg',
      documentoId: 'doc-1',
      tipoDocumento: 'auto_infracao',
      pagina: 2,
    });
    // outro documento, do mesmo tipo: não pode ser arrastado junto
    await registrarEvidencia({
      ...base,
      uri: 'file:///c.jpg',
      documentoId: 'doc-2',
      tipoDocumento: 'auto_infracao',
      pagina: 1,
    });

    await trocarTipoDoDocumento('doc-1', 'termo_embargo', null);

    const todas = await listarEvidencias(ocorrencia.id);
    const porDocumento = (id: string) =>
      todas.filter((e) => e.documento_id === id).map((e) => e.tipo_documento);
    expect(porDocumento('doc-1')).toEqual(['termo_embargo', 'termo_embargo']);
    expect(porDocumento('doc-2')).toEqual(['auto_infracao']);
  });

  it('a troca sobe: cada página vira mutação pendente', async () => {
    const ocorrencia = await criarOcorrencia();
    const pagina = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'documento',
      uri: 'file:///a.jpg',
      base64: 'AAAA',
      lat: null,
      lon: null,
      precisaoM: null,
      documentoId: 'doc-3',
      tipoDocumento: 'notificacao',
      pagina: 1,
    });
    await marcarStatusEntidade('evidencia', pagina.id, 'sincronizado');

    await trocarTipoDoDocumento('doc-3', 'termo_apreensao', null);

    const fila = await listarFila();
    const dela = fila.filter((m) => m.entidade_id === pagina.id);
    expect(dela.length).toBeGreaterThan(0);
    expect(JSON.parse(dela[dela.length - 1].dados).tipo_documento).toBe('termo_apreensao');
  });

  it('o nome livre do tipo "Outro" viaja junto', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'documento',
      uri: 'file:///a.jpg',
      base64: 'AAAA',
      lat: null,
      lon: null,
      precisaoM: null,
      documentoId: 'doc-4',
      tipoDocumento: 'auto_infracao',
      pagina: 1,
    });

    await trocarTipoDoDocumento('doc-4', 'outro', 'Termo de doação');

    const [p] = (await listarEvidencias(ocorrencia.id)).filter((e) => e.documento_id === 'doc-4');
    expect(p.tipo_documento).toBe('outro');
    expect(p.tipo_documento_outro).toBe('Termo de doação');
  });
});
