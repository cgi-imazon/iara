import { __zerarConexao } from './bd/conexao';
import { listarEvidencias, registrarEvidencia } from './bd/evidencias';
import {
  contarFila,
  listarEventos,
  listarExclusoes,
  listarFila,
  marcarStatusEntidade,
  registrarEvento,
} from './bd/fila';
import { apagarOcorrencia, criarOcorrencia, obterOcorrencia, salvarConstatacao } from './bd/ocorrencias';
import { sincronizar } from './sync';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');
jest.mock('expo-secure-store');
jest.mock('./supabase');
jest.mock('expo-file-system/legacy', () =>
  jest.requireActual('../__mocks__/expo-file-system-legacy')
);

const { __limparBancos } = jest.requireMock('expo-sqlite');
const { setItemAsync, __limpar: __limparSegredos } = jest.requireMock('expo-secure-store');
const { writeAsStringAsync, __limparArquivos } = jest.requireMock('expo-file-system/legacy');
const {
  __limpar: __limparSupabase,
  __definirRpc,
  __definirSessao,
  __definirUpload,
  __definirUpdate,
  __chamadas,
  ERRO_DE_REDE,
} = jest.requireMock('./supabase');

const SESSAO = {
  usuarioId: 'abc',
  nome: 'Fiscal',
  papel: 'fiscal',
  tenantId: 'tenant-paragominas',
  orgaoSlug: 'paragominas',
  orgaoNome: 'SEMMA Paragominas',
};

/** Faz a RPC responder o mesmo veredito para todo item do lote. */
function loteResponde(resultado: string, motivo?: string) {
  __definirRpc('aplicar_mutacoes', (args: { mutacoes: { id: string }[] }) => ({
    data: { resultados: args.mutacoes.map((m) => ({ id: m.id, resultado, motivo })) },
    error: null,
  }));
}

beforeEach(async () => {
  __limparBancos();
  __zerarConexao();
  __limparSegredos();
  __limparArquivos();
  __limparSupabase();
  await setItemAsync('sumauma.identidade', JSON.stringify(SESSAO));
});

describe('fila de mutações', () => {
  it('cada escrita de campo entra na fila', async () => {
    const ocorrencia = await criarOcorrencia('Fazenda Canaã');
    await salvarConstatacao(ocorrencia.id, { tipo_dano: 'desmatamento' });
    const fila = await listarFila();
    expect(fila.map((i) => i.entidade)).toEqual(['ocorrencia', 'constatacao']);
    // telemetria local também registra a criação
    const eventos = await listarEventos();
    expect(eventos.map((e) => e.evento)).toContain('ocorrencia_criada');
  });
});

describe('sessão vencida (23/08)', () => {
  it('sem token, nada sobe e a fila NÃO é marcada como falha', async () => {
    const ocorrencia = await criarOcorrencia('Fazenda Canaã');
    // é o que o supabase-js devolve quando o refresh venceu: sessão nenhuma
    __definirSessao({ data: { session: null }, error: null });

    const resumo = await sincronizar();

    expect(resumo?.precisaEntrar).toBe(true);
    expect(resumo?.falhas).toBe(0);
    // a fila continua inteira e a ocorrência continua "No Aparelho": não há
    // nada de errado com ela, falta autorização
    expect(await contarFila()).toBe(1);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('pendente');
    // e nem chegou a chamar a RPC: perguntar antes é mais barato que apanhar
    expect(__chamadas().filter((c: { metodo: string }) => c.metodo === 'rpc')).toHaveLength(0);
  });

  it('"permission denied" do servidor é sessão, não falha da fila', async () => {
    const ocorrencia = await criarOcorrencia('Fazenda Canaã');
    __definirRpc('aplicar_mutacoes', () => ({
      data: null,
      error: { message: 'permission denied for function aplicar_mutacoes', code: '42501' },
    }));

    const resumo = await sincronizar();

    expect(resumo?.precisaEntrar).toBe(true);
    expect(resumo?.falhas).toBe(0);
    expect(await contarFila()).toBe(1);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('pendente');
  });
});

describe('sincronizar', () => {
  it('sucesso esvazia a fila e marca as entidades como no servidor', async () => {
    const ocorrencia = await criarOcorrencia('Sobe tudo');
    loteResponde('aplicada');

    const resumo = await sincronizar();
    expect(resumo?.enviadas).toBe(1);
    expect(await contarFila()).toBe(0);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('sincronizado');
    // eventos de telemetria também subiram
    expect(await listarEventos()).toHaveLength(0);
  });

  it('propriedades do evento sobrevivem à ida local e sobem parseadas, com origem app', async () => {
    await registrarEvento('sync_falhou', { motivo: 'servidor' });
    await registrarEvento('alerta_aberto');

    // no aparelho: JSON serializado (coluna TEXT) ou null
    const locais = await listarEventos();
    expect(locais.find((e) => e.evento === 'sync_falhou')?.propriedades).toBe(
      '{"motivo":"servidor"}'
    );
    expect(locais.find((e) => e.evento === 'alerta_aberto')?.propriedades).toBeNull();

    await sincronizar();

    const envio = __chamadas().find(
      (c: { metodo: string; alvo: string }) => c.metodo === 'upsert' && c.alvo === 'evento_uso'
    );
    const linhas = envio.argumentos[0] as { evento: string; propriedades: unknown; origem: string }[];
    expect(linhas.find((l) => l.evento === 'sync_falhou')?.propriedades).toEqual({
      motivo: 'servidor',
    });
    expect(linhas.find((l) => l.evento === 'alerta_aberto')?.propriedades).toBeNull();
    expect(linhas.every((l) => l.origem === 'app')).toBe(true);
    // plataforma e versão vão junto (handoff do Guilherme, 02/12): é o que diz,
    // pelo banco, qual build está mandando o quê
    expect(
      (linhas as unknown as { dispositivo: string }[]).every((l) => /^\S+ \S+ · .+ \(.+\)$/.test(l.dispositivo))
    ).toBe(true);
    // e o envio é upsert que ignora repetido: o 409 do versionCode 7 não volta
    expect(envio.argumentos[1]).toEqual({ onConflict: 'id', ignoreDuplicates: true });
    expect(await listarEventos()).toHaveLength(0);
  });

  it('o lote vai para aplicar_mutacoes, e o tenant nunca é enviado pelo cliente', async () => {
    await criarOcorrencia('Confere o contrato');
    loteResponde('aplicada');

    await sincronizar();
    const chamada = __chamadas().find((c: { metodo: string }) => c.metodo === 'rpc');
    expect(chamada.alvo).toBe('aplicar_mutacoes');
    const enviado = JSON.stringify(chamada.argumentos[0]);
    expect(enviado).not.toContain('tenant_id');
  });

  it('a evidência vai ao servidor com o nome "registro", que é o que aplicar_mutacoes aceita', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
    });
    loteResponde('aplicada');

    await sincronizar();
    const chamada = __chamadas().find((c: { metodo: string }) => c.metodo === 'rpc');
    const entidades = chamada.argumentos[0].mutacoes.map((m: { entidade: string }) => m.entidade);
    expect(entidades).toContain('registro');
    expect(entidades).not.toContain('evidencia');
  });

  it('a evidência vai com "capturado_em", a coluna NOT NULL do servidor', async () => {
    const ocorrencia = await criarOcorrencia();
    await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
    });
    loteResponde('aplicada');

    await sincronizar();
    const chamada = __chamadas().find((c: { metodo: string }) => c.metodo === 'rpc');
    const registro = chamada.argumentos[0].mutacoes.find(
      (m: { entidade: string }) => m.entidade === 'registro'
    );
    // a fila local guarda `capturada_em`; se ele passar direto, o insert do
    // servidor viola not-null e a foto reenvia para sempre
    expect(registro.dados.capturado_em).toBeTruthy();
    expect(registro.dados).not.toHaveProperty('capturada_em');
  });

  it('sem rede, nada se perde e tudo volta a "no aparelho"', async () => {
    const ocorrencia = await criarOcorrencia('Fica no aparelho');
    __definirRpc('aplicar_mutacoes', { data: null, error: ERRO_DE_REDE });

    const resumo = await sincronizar();
    expect(resumo?.semRede).toBe(true);
    expect(await contarFila()).toBe(1);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('pendente');
  });

  it('reenvio após resposta perdida: duplicadas contam como sucesso', async () => {
    await criarOcorrencia('Idempotente');
    loteResponde('duplicada');

    const resumo = await sincronizar();
    expect(resumo?.duplicadas).toBe(1);
    expect(await contarFila()).toBe(0);
  });

  it('conflito descartado sai da fila: o perdedor ficou na auditoria do servidor', async () => {
    const ocorrencia = await criarOcorrencia('Perdeu para versão mais nova');
    loteResponde('conflito_descartada');

    const resumo = await sincronizar();
    expect(resumo?.conflitos).toBe(1);
    expect(await contarFila()).toBe(0);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('sincronizado');
  });

  it('falha por item marca a entidade e mantém o item na fila com motivo', async () => {
    const ocorrencia = await criarOcorrencia('Vai falhar');
    loteResponde('falha', 'violacao de chave estrangeira');

    const resumo = await sincronizar();
    expect(resumo?.falhas).toBe(1);
    const fila = await listarFila();
    expect(fila).toHaveLength(1);
    expect(fila[0].tentativas).toBe(1);
    expect(fila[0].ultimo_erro).toBe('violacao de chave estrangeira');
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('falha');
  });

  it('erro do servidor com rede marca falha, e não fica fingindo que foi offline', async () => {
    const ocorrencia = await criarOcorrencia('Erro de verdade');
    __definirRpc('aplicar_mutacoes', {
      data: null,
      error: { message: 'sem sessao ou sem perfil neste orgao', status: 400 },
    });

    const resumo = await sincronizar();
    expect(resumo?.semRede).toBe(false);
    expect(resumo?.falhas).toBe(1);
    expect((await obterOcorrencia(ocorrencia.id))?.sync_status).toBe('falha');
  });
});

describe('exclusão (23/08)', () => {
  it('o que o fiscal apagou aqui sai também do servidor', async () => {
    const ocorrencia = await criarOcorrencia('Some daqui e de lá');
    await marcarStatusEntidade('ocorrencia', ocorrencia.id, 'sincronizado');
    await apagarOcorrencia(ocorrencia.id);
    __definirRpc('apagar_entidade', () => ({ data: { apagadas: 1 }, error: null }));

    const resumo = await sincronizar();

    expect(resumo?.apagadas).toBe(1);
    const chamada = __chamadas().find(
      (c: { metodo: string; alvo: string }) => c.metodo === 'rpc' && c.alvo === 'apagar_entidade'
    );
    const argumentos = chamada.argumentos[0] as { p_entidade: string; p_id: string };
    expect(argumentos.p_entidade).toBe('ocorrencia');
    expect(argumentos.p_id).toBe(ocorrencia.id);
    // recado entregue, fila vazia
    expect(await listarExclusoes()).toHaveLength(0);
  });

  it('sem rede, o recado de apagar espera: nada se perde', async () => {
    const ocorrencia = await criarOcorrencia();
    await marcarStatusEntidade('ocorrencia', ocorrencia.id, 'sincronizado');
    await apagarOcorrencia(ocorrencia.id);
    __definirRpc('apagar_entidade', () => ({ data: null, error: ERRO_DE_REDE }));

    const resumo = await sincronizar();

    expect(resumo?.semRede).toBe(true);
    expect(await listarExclusoes()).toHaveLength(1);
  });
});

describe('upload de mídia (F3/F17)', () => {
  async function prepararEvidencia() {
    const ocorrencia = await criarOcorrencia('Com foto para subir');
    const evidencia = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'foto',
      uri: 'file:///evidencias/1.jpg',
      base64: 'YWJj',
    });
    await writeAsStringAsync('file:///evidencias/1.jpg', 'YWJj');
    loteResponde('aplicada');
    return evidencia;
  }

  it('depois do metadado, o binário sobe e vira "armazenada"', async () => {
    const evidencia = await prepararEvidencia();

    const resumo = await sincronizar();
    expect(resumo?.midias).toBe(1);

    const [salva] = await listarEvidencias(evidencia.ocorrencia_id);
    expect(salva.status_midia).toBe('armazenada');
    expect(salva.sync_status).toBe('sincronizado');
  });

  it('o áudio sobe com a extensão do mime, não como .jpg', async () => {
    const ocorrencia = await criarOcorrencia();
    const audio = await registrarEvidencia({
      ocorrenciaId: ocorrencia.id,
      tipo: 'audio',
      uri: 'file:///evidencias/1.m4a',
      base64: 'YWJj',
      mime: 'audio/m4a',
      duracaoMs: 42000,
    });
    await writeAsStringAsync('file:///evidencias/1.m4a', 'YWJj');
    loteResponde('aplicada');
    await sincronizar();

    const envio = __chamadas().find((c: { metodo: string }) => c.metodo === 'upload');
    expect(envio.alvo).toBe(
      `evidencias/${SESSAO.tenantId}/${ocorrencia.id}/${audio.id}.m4a`
    );
  });

  it('o objeto vai para a pasta do tenant, que é o que a política do bucket fecha', async () => {
    const evidencia = await prepararEvidencia();
    await sincronizar();

    const envio = __chamadas().find((c: { metodo: string }) => c.metodo === 'upload');
    expect(envio.alvo).toBe(
      `evidencias/${SESSAO.tenantId}/${evidencia.ocorrencia_id}/${evidencia.id}.jpg`
    );
  });

  it('metadado ainda não chegou: a mídia fica para a próxima sync', async () => {
    const evidencia = await prepararEvidencia();
    __definirUpdate({ data: [] }); // nenhuma linha de registro para amarrar

    const resumo = await sincronizar();
    expect(resumo?.midias).toBe(0);
    const [salva] = await listarEvidencias(evidencia.ocorrencia_id);
    expect(salva.status_midia).toBe('local');
  });

  it('recusa do storage marca falha com motivo', async () => {
    const evidencia = await prepararEvidencia();
    __definirUpload({ error: { message: 'objeto excede o tamanho permitido', status: 413 } });

    const resumo = await sincronizar();
    expect(resumo?.falhas).toBe(1);
    const [salva] = await listarEvidencias(evidencia.ocorrencia_id);
    expect(salva.status_midia).toBe('falha');
    expect(salva.ultimo_erro_midia).toBe('objeto excede o tamanho permitido');
  });

  it('objeto já no storage (a confirmação se perdeu da outra vez): só amarra', async () => {
    const evidencia = await prepararEvidencia();
    __definirUpload({ error: { message: 'The resource already exists', statusCode: '409' } });

    const resumo = await sincronizar();
    expect(resumo?.falhas).toBe(0);
    expect(resumo?.midias).toBe(1);
    const [salva] = await listarEvidencias(evidencia.ocorrencia_id);
    expect(salva.status_midia).toBe('armazenada');
  });

  it('sem rede no upload, a mídia volta a "no aparelho"', async () => {
    const evidencia = await prepararEvidencia();
    __definirUpload({ error: ERRO_DE_REDE });

    const resumo = await sincronizar();
    expect(resumo?.semRede).toBe(true);
    const [salva] = await listarEvidencias(evidencia.ocorrencia_id);
    expect(salva.status_midia).toBe('local');
  });
});
