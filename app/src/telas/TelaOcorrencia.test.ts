// O que cada cartão da linha do tempo DIZ.
//
// O cartão do documento dizia "1 página fotografada" com a miniatura da página
// logo abaixo, contando o que já se vê, enquanto a nota que o fiscal escreveu
// sobre aquele documento não aparecia em tela nenhuma (Flávio, 25/08). Texto
// gravado e invisível é indistinguível de texto perdido, que é a mesma régua
// que trouxe a descrição da foto para a linha do tempo em 23/08.
import type { Evidencia } from '../bd/evidencias';
import type { Ocorrencia } from '../bd/ocorrencias';
import { montarLinha } from './TelaOcorrencia';

const OCORRENCIA: Ocorrencia = {
  id: 'o1',
  titulo: 'Ocorrência de 25/08',
  car: null,
  alerta_id: null,
  alerta_dados: null,
  car_em: null,
  status: 'aberta',
  arquivada_em: null,
  sync_status: 'pendente',
  criado_em: '2026-08-25T14:30:00.000Z',
  atualizado_em: '2026-08-25T14:30:00.000Z',
};

function pagina(extra: Partial<Evidencia> = {}): Evidencia {
  return {
    id: 'e1',
    ocorrencia_id: 'o1',
    tipo: 'documento',
    tipo_documento: 'notificacao',
    documento_id: null,
    tipo_documento_outro: null,
    numero_documento: null,
    pagina: 1,
    uri: 'file:///evidencias/1.jpg',
    mime: 'image/jpeg',
    capturada_em: '2026-08-25T14:39:00.000Z',
    lat: null,
    lon: null,
    precisao_m: null,
    origem_coordenada: 'camera',
    hash_sha256: 'abc',
    tamanho_bytes: 10,
    status_midia: 'local',
    sync_status: 'sincronizado',
    ultimo_erro_midia: null,
    duracao_ms: null,
    descricao: null,
    carimbo_x: null,
    carimbo_y: null,
    carimbo_giro: null,
    carimbo_escala: null,
    orientacao: null,
    criado_em: '2026-08-25T14:39:00.000Z',
    atualizado_em: '2026-08-25T14:39:00.000Z',
    ...extra,
  };
}

function cartaoDoDocumento(paginas: Evidencia[]) {
  return montarLinha(OCORRENCIA, null, paginas).find((i) => i.chave.startsWith('doc-'));
}

describe('cartão do documento na linha do tempo', () => {
  it('mostra a nota escrita sobre o documento', () => {
    const cartao = cartaoDoDocumento([pagina({ descricao: 'Lavrado no barracão, sem o autuado' })]);

    expect(cartao?.sub).toBe('Lavrado no barracão, sem o autuado');
  });

  it('⚠ documento que saiu sem tipo diz isso no título, e pede atenção (APP-04)', () => {
    // Página nasce com tipo vazio e sobe assim se o fiscal sair pela seta de
    // voltar. "Documento" a seco escondia o erro até o servidor.
    const vazio = cartaoDoDocumento([pagina({ tipo_documento: '' })]);
    const nulo = cartaoDoDocumento([pagina({ tipo_documento: null })]);

    expect(vazio?.titulo).toBe('Documento sem tipo');
    expect(vazio?.atencao).toBe(true);
    expect(nulo?.titulo).toBe('Documento sem tipo');
    expect(nulo?.atencao).toBe(true);
  });

  it('documento com tipo continua com o nome do tipo, sem atenção', () => {
    const cartao = cartaoDoDocumento([pagina()]);

    expect(cartao?.titulo).toBe('Notificação');
    expect(cartao?.atencao).toBe(false);
  });

  it('sem nota, volta a contar as páginas', () => {
    const cartao = cartaoDoDocumento([pagina(), pagina({ id: 'e2', pagina: 2 })]);

    expect(cartao?.sub).toBe('2 páginas fotografadas');
  });

  it('a nota vale para o documento inteiro, e qualquer página a carrega', () => {
    const cartao = cartaoDoDocumento([
      pagina(),
      pagina({ id: 'e2', pagina: 2, descricao: 'Duas vias, uma entregue' }),
    ]);

    expect(cartao?.sub).toBe('Duas vias, uma entregue');
  });

  it('nota longa é cortada por linha, não por caractere', () => {
    const longa = 'Termo lavrado com o proprietário ausente, '.repeat(6);
    const cartao = cartaoDoDocumento([pagina({ descricao: longa })]);

    // o texto sobe inteiro e quem corta é o `numberOfLines` do rótulo: contar
    // caracteres aqui daria reticências no meio de uma linha vazia num
    // aparelho mais largo
    expect(cartao?.sub).toBe(longa.trim());
    expect(cartao?.subLinhas).toBe(2);
  });

  it('⚠ dois documentos do MESMO tipo são dois cartões, não um', () => {
    // O defeito de 25/08: a chave era tipo + número, então o segundo termo de
    // embargo do dia abria com as páginas do primeiro dentro. O fiscal lavra
    // dois autos parecidos na mesma diligência, e quem decide que são o mesmo
    // papel é ele, não o aplicativo.
    const linha = montarLinha(OCORRENCIA, null, [
      pagina({ id: 'a1', documento_id: 'doc-1', tipo_documento: 'termo_embargo' }),
      pagina({ id: 'b1', documento_id: 'doc-2', tipo_documento: 'termo_embargo' }),
      pagina({ id: 'b2', documento_id: 'doc-2', tipo_documento: 'termo_embargo', pagina: 2 }),
    ]);
    const cartoes = linha.filter((i) => i.chave.startsWith('doc-'));

    expect(cartoes).toHaveLength(2);
    expect(cartoes.map((c) => c.pecas.length).sort()).toEqual([1, 2]);
  });

  it('página capturada antes da coluna existir continua agrupando pelo par', () => {
    // Sem isso, todo documento já no aparelho viraria uma página solta por vez.
    const linha = montarLinha(OCORRENCIA, null, [
      pagina({ id: 'v1', documento_id: null, numero_documento: '123' }),
      pagina({ id: 'v2', documento_id: null, numero_documento: '123', pagina: 2 }),
    ]);
    const cartoes = linha.filter((i) => i.chave.startsWith('doc-'));

    expect(cartoes).toHaveLength(1);
    expect(cartoes[0].pecas).toHaveLength(2);
  });

  it('o nome livre vem de qualquer página, não só da primeira', () => {
    // Quem batiza o documento DEPOIS da primeira foto só marca as seguintes, e
    // o cartão dizia "Documento" com o nome gravado ao lado.
    const linha = montarLinha(OCORRENCIA, null, [
      pagina({ id: 'p1', documento_id: 'doc-3', tipo_documento: 'outro' }),
      pagina({
        id: 'p2',
        documento_id: 'doc-3',
        tipo_documento: 'outro',
        tipo_documento_outro: 'Termo de doação',
        pagina: 2,
      }),
    ]);

    expect(linha.find((i) => i.chave.startsWith('doc-'))?.titulo).toBe('Termo de doação');
  });

  it('nota só de espaço não vale por nota', () => {
    const cartao = cartaoDoDocumento([pagina({ descricao: '   ' })]);

    expect(cartao?.sub).toBe('1 página fotografada');
  });
});


