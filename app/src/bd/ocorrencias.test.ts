import { __zerarConexao, obterBanco } from './conexao';
import {
  abrirOcorrenciaAlheia,
  apagarOcorrencia,
  arquivarOcorrencia,
  atualizarOcorrencia,
  contarRegistros,
  criarOcorrencia,
  descartarSeVazia,
  descartarVaziasAntigas,
  listarOcorrencias,
  obterConstatacao,
  obterOcorrencia,
  salvarConstatacao,
  tituloAutomatico,
} from './ocorrencias';

import { registrarPonto } from './evidencias';
import { listarExclusoes, listarFila, marcarStatusEntidade } from './fila';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');

const { __limparBancos } = jest.requireMock('expo-sqlite');

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
});

describe('ocorrência local (E2, modo avião)', () => {
  it('cria com 1 toque usando título automático', async () => {
    const ocorrencia = await criarOcorrencia();
    expect(ocorrencia.titulo).toMatch(/^Ocorrência \d{2}\/\d{2} \d{2}:\d{2}$/);
    expect(ocorrencia.status).toBe('aberta');
    expect(ocorrencia.sync_status).toBe('pendente');
  });

  it('lista da mais recente para a mais antiga', async () => {
    await criarOcorrencia('Primeira');
    await new Promise((r) => setTimeout(r, 5));
    await criarOcorrencia('Segunda');
    const lista = await listarOcorrencias();
    expect(lista.map((o) => o.titulo)).toEqual(['Segunda', 'Primeira']);
  });

  it('edita título, CAR e conclusão', async () => {
    const { id } = await criarOcorrencia('Fazenda Canaã');
    await atualizarOcorrencia(id, { car: 'PA-1504208-XYZ', status: 'concluida' });
    const editada = await obterOcorrencia(id);
    expect(editada?.car).toBe('PA-1504208-XYZ');
    expect(editada?.status).toBe('concluida');
  });

  it('o ciclo completo persiste no banco (sobrevive à reabertura da conexão)', async () => {
    const { id } = await criarOcorrencia('Vicinal km 38');
    await salvarConstatacao(id, { tipo_dano: 'desmatamento', area_estimada_ha: 4.2 });
    // reabre a conexão sem limpar o armazenamento: os dados continuam lá
    __zerarConexao();
    await obterBanco();
    const deNovo = await obterOcorrencia(id);
    expect(deNovo?.titulo).toBe('Vicinal km 38');
    const constatacao = await obterConstatacao(id);
    expect(constatacao?.tipo_dano).toBe('desmatamento');
  });
});

describe('constatação (F5)', () => {
  it('salva rascunho sem nada obrigatório', async () => {
    const { id } = await criarOcorrencia();
    const rascunho = await salvarConstatacao(id, {});
    expect(rascunho.tipo_dano).toBeNull();
    expect(rascunho.descricao).toBeNull();
  });

  it('edições sucessivas atualizam o mesmo registro', async () => {
    const { id } = await criarOcorrencia();
    const primeira = await salvarConstatacao(id, { tipo_dano: 'queimada' });
    const segunda = await salvarConstatacao(id, { descricao: 'foco extinto na chegada' });
    expect(segunda.id).toBe(primeira.id);
    expect(segunda.tipo_dano).toBe('queimada');
    expect(segunda.descricao).toBe('foco extinto na chegada');
  });

  it('guarda o ponto GPS quando disponível', async () => {
    const { id } = await criarOcorrencia();
    await salvarConstatacao(id, { lat: -2.9959, lon: -47.3556, precisao_m: 4 });
    const constatacao = await obterConstatacao(id);
    expect(constatacao?.lat).toBeCloseTo(-2.9959);
    expect(constatacao?.precisao_m).toBe(4);
  });
});

describe('arquivar e apagar (23/08)', () => {
  it('arquiva com data e desarquiva sem perder o status', async () => {
    const { id } = await criarOcorrencia('Fazenda Canaã');
    await atualizarOcorrencia(id, { status: 'concluida' });

    await arquivarOcorrencia(id, true);
    const arquivada = await obterOcorrencia(id);
    expect(arquivada?.arquivada_em).toEqual(expect.any(String));
    expect(arquivada?.status).toBe('concluida');

    await arquivarOcorrencia(id, false);
    const devolvida = await obterOcorrencia(id);
    expect(devolvida?.arquivada_em).toBeNull();
    // desarquivar devolve ao que era, e não a "aberta": é o motivo de o dado
    // ser a data do arquivamento e não um valor a mais em status
    expect(devolvida?.status).toBe('concluida');
  });

  it('o arquivamento viaja na fila para o servidor', async () => {
    const { id } = await criarOcorrencia();
    await arquivarOcorrencia(id, true);
    const fila = await listarFila();
    const ultima = JSON.parse(fila[fila.length - 1].dados);
    expect(ultima.arquivada_em).toEqual(expect.any(String));
  });

  it('apaga a ocorrência inteira enquanto ela não subiu, com a fila junto', async () => {
    const { id } = await criarOcorrencia();
    await salvarConstatacao(id, { tipo_dano: 'queimada', descricao: 'foco na vicinal' });

    const { resultado } = await apagarOcorrencia(id);
    expect(resultado).toBe('apagada');
    expect(await obterOcorrencia(id)).toBeNull();
    expect(await obterConstatacao(id)).toBeNull();
    // nada da ocorrência apagada pode continuar tentando subir para sempre
    const fila = await listarFila();
    expect(fila.filter((i) => i.entidade_id === id)).toHaveLength(0);
  });

  it('apaga o que já está no servidor e manda o recado para apagar lá', async () => {
    const { id } = await criarOcorrencia();
    await marcarStatusEntidade('ocorrencia', id, 'sincronizado');

    const { resultado } = await apagarOcorrencia(id);

    // "deleção é um ato tal qual edição" (Flávio, 23/08): o aparelho apaga na
    // hora, o servidor obedece quando houver rede, e a auditoria registra
    expect(resultado).toBe('apagada');
    expect(await obterOcorrencia(id)).toBeNull();
    const exclusoes = await listarExclusoes();
    expect(exclusoes).toHaveLength(1);
    expect(exclusoes[0].entidade).toBe('ocorrencia');
  });
});

describe('tituloAutomatico', () => {
  it('formata dia/mês hora:minuto', () => {
    expect(tituloAutomatico(new Date(2026, 6, 6, 9, 5))).toBe('Ocorrência 06/07 09:05');
  });
});

// ⚠ Isto APAGA ocorrência sem perguntar, então cada caso aqui é uma garantia:
// o que tem qualquer coisa dentro não pode ser levado junto (Flávio, 25/08:
// "não faz sentido ficar salvando vazio", mas salvar é o ofício do resto).
describe('descarte da ocorrência vazia', () => {
  it('a ocorrência aberta e abandonada sem nada some', async () => {
    const o = await criarOcorrencia();

    expect(await descartarSeVazia(o.id)).toBe(true);
    expect(await obterOcorrencia(o.id)).toBeNull();
  });

  it('⚠ categoria escolhida NÃO salva do descarte: classificar não é registrar', async () => {
    const o = await criarOcorrencia();
    await salvarConstatacao(o.id, { tipo_dano: 'desmatamento' });

    expect(await descartarSeVazia(o.id)).toBe(true);
    expect(await obterOcorrencia(o.id)).toBeNull();
  });

  it('nota, área, CAR e alerta seguram a ocorrência', async () => {
    const comNota = await criarOcorrencia();
    await salvarConstatacao(comNota.id, { descricao: 'trator no barranco' });
    const comArea = await criarOcorrencia();
    await salvarConstatacao(comArea.id, { area_estimada_ha: 4.2 });
    const comCar = await criarOcorrencia();
    await atualizarOcorrencia(comCar.id, { car: 'PA-1500107-ABC' });
    const doAlerta = await criarOcorrencia(undefined, undefined, { alerta_id: 390424 });

    for (const o of [comNota, comArea, comCar, doAlerta]) {
      expect(await descartarSeVazia(o.id)).toBe(false);
      expect(await obterOcorrencia(o.id)).not.toBeNull();
    }
  });

  it('a varredura de abertura recolhe só as vazias', async () => {
    await criarOcorrencia();
    await criarOcorrencia();
    const comConteudo = await criarOcorrencia();
    await salvarConstatacao(comConteudo.id, { descricao: 'auto lavrado' });

    expect(await descartarVaziasAntigas()).toBe(2);

    const restantes = await listarOcorrencias();
    expect(restantes.map((o) => o.id)).toEqual([comConteudo.id]);
  });

  it('o descarte avisa o servidor: não fica esqueleto lá', async () => {
    const o = await criarOcorrencia();
    // como se já tivesse subido: é o caso em que apagar só no aparelho deixaria
    // a ocorrência viva do outro lado para sempre
    await marcarStatusEntidade('ocorrencia', o.id, 'sincronizado');

    await descartarSeVazia(o.id);

    const exclusoes = await listarExclusoes();
    expect(exclusoes.map((e) => e.entidade_id)).toContain(o.id);
  });
});

// A conta que decide se a lista confirma "Ocorrência salva" quando o fiscal
// volta do detalhe (Flávio, 26/08). Ela mede a mesma coisa que `temAlgumRegistro`
// mede na lista, e por isso as duas precisam concordar sobre o que é registro.
describe('contarRegistros (o que a visita rendeu)', () => {
  it('ocorrência recém-aberta não tem registro nenhum', async () => {
    const o = await criarOcorrencia();
    expect(await contarRegistros(o.id)).toBe(0);
  });

  it('⚠ categoria não conta: classificar não é registrar', async () => {
    const o = await criarOcorrencia();
    await salvarConstatacao(o.id, { tipo_dano: 'desmatamento' });
    expect(await contarRegistros(o.id)).toBe(0);
  });

  it('cada evidência conta uma, e nota, área, CAR e alerta contam junto', async () => {
    const o = await criarOcorrencia(undefined, undefined, { alerta_id: 390424 });
    expect(await contarRegistros(o.id)).toBe(1);

    await registrarPonto(o.id, { lat: -2.99, lon: -47.35 });
    await registrarPonto(o.id, { lat: -2.98, lon: -47.34 });
    expect(await contarRegistros(o.id)).toBe(3);

    await salvarConstatacao(o.id, { descricao: 'trator no barranco', area_estimada_ha: 4.2 });
    await atualizarOcorrencia(o.id, { car: 'PA-1500107-ABC' });
    expect(await contarRegistros(o.id)).toBe(6);
  });

  it('ocorrência que não existe mais conta zero, e não estoura', async () => {
    const o = await criarOcorrencia();
    await apagarOcorrencia(o.id);
    expect(await contarRegistros(o.id)).toBe(0);
  });
});

describe('ocorrência de outro fiscal, aberta pelo aviso de perto (F2)', () => {
  const DA_SIRLENE = {
    id: 'e0000000-0000-0000-0000-00000000000a',
    titulo: 'Ocorrência 07/11 09:12',
    autor_nome: 'Sirlene',
    cod_imovel: 'PA-1505502-ABC',
    criada_em: '2026-11-07T12:12:00Z',
  };

  it('nasce No Servidor, sem nada na fila, e abrir de novo devolve a mesma', async () => {
    const o = await abrirOcorrenciaAlheia(DA_SIRLENE);
    expect(o).toMatchObject({ id: DA_SIRLENE.id, alheia_de: 'Sirlene', sync_status: 'sincronizado', car: 'PA-1505502-ABC' });
    expect(await listarFila()).toEqual([]);
    await abrirOcorrenciaAlheia({ ...DA_SIRLENE, autor_nome: 'Outra' });
    expect((await obterOcorrencia(DA_SIRLENE.id))?.alheia_de).toBe('Sirlene');
    await abrirOcorrenciaAlheia({ ...DA_SIRLENE, registros: { foto: 2 } });
    expect((await obterOcorrencia(DA_SIRLENE.id))?.alheia_registros).toBe('{"foto":2}');
  });

  it('o ponto sobe como registro; cabeçalho e arquivamento ficam no aparelho', async () => {
    await abrirOcorrenciaAlheia(DA_SIRLENE);
    await registrarPonto(DA_SIRLENE.id, { lat: -3, lon: -47 });
    await salvarConstatacao(DA_SIRLENE.id, { descricao: 'tentativa' });
    await arquivarOcorrencia(DA_SIRLENE.id, true);
    const fila = await listarFila();
    expect(fila.map((i) => i.entidade)).toEqual(['evidencia']);
    expect((await obterOcorrencia(DA_SIRLENE.id))?.sync_status).toBe('sincronizado');
    // a ficha local não fica "No Aparelho" para sempre esperando uma subida que não vem
    expect((await obterConstatacao(DA_SIRLENE.id))?.sync_status).toBe('sincronizado');
  });

  it('apagar tira do aparelho e só pede ao servidor as evidências deste fiscal', async () => {
    await abrirOcorrenciaAlheia(DA_SIRLENE);
    const ponto = await registrarPonto(DA_SIRLENE.id, { lat: -3, lon: -47 });
    await marcarStatusEntidade('evidencia', ponto.id, 'sincronizado');
    await apagarOcorrencia(DA_SIRLENE.id);
    expect(await obterOcorrencia(DA_SIRLENE.id)).toBeNull();
    const exclusoes = await listarExclusoes();
    expect(exclusoes.map((e) => [e.entidade, e.entidade_id])).toEqual([['evidencia', ponto.id]]);
  });

  it('a ocorrência deste fiscal continua indo para a fila', async () => {
    const minha = await criarOcorrencia();
    await salvarConstatacao(minha.id, { descricao: 'nota' });
    const entidades = (await listarFila()).map((i) => i.entidade);
    expect(entidades).toEqual(expect.arrayContaining(['ocorrencia', 'constatacao']));
  });
});
