// O que a lista pode e não pode dizer em cada linha do cartão.
import { describe, expect, it } from '@jest/globals';

import type { Constatacao, Ocorrencia } from '../bd/ocorrencias';
import { tituloAutomatico } from '../bd/ocorrencias';
import {
  combinaComBusca,
  descreverLugar,
  temAlgumRegistro,
  tituloDoCartao,
} from './TelaOcorrencias';

const CRIADO = '2026-08-21T21:45:00.000Z';

function ocorrencia(extra: Partial<Ocorrencia> = {}): Ocorrencia {
  return {
    id: 'o1',
    titulo: tituloAutomatico(new Date(CRIADO)),
    car: null,
    alerta_id: null,
    alerta_dados: null,
    car_em: null,
    status: 'aberta',
    arquivada_em: null,
    sync_status: 'pendente',
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  };
}

function ficha(extra: Partial<Constatacao> = {}): Constatacao {
  return {
    id: 'c1',
    ocorrencia_id: 'o1',
    tipo_dano: null,
    tipo_outro: null,
    descricao: null,
    descricao_em: null,
    area_em: null,
    endereco: null,
    bairro: null,
    cep: null,
    area_estimada_ha: null,
    lat: null,
    lon: null,
    precisao_m: null,
    sync_status: 'pendente',
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  };
}

describe('título do cartão', () => {
  it('o tipo de dano manda, com a área ao lado', () => {
    const t = tituloDoCartao(ocorrencia(), ficha({ tipo_dano: 'desmatamento', area_estimada_ha: 4.2 }));
    expect(t.texto).toBe('Desmatamento');
    expect(t.area).toBe('· 4,2 ha');
    expect(t.semFicha).toBe(false);
  });

  it('sem tipo, o título escrito pelo fiscal vale mais que o automático', () => {
    const t = tituloDoCartao(ocorrencia({ titulo: 'Fazenda Canaã' }), null);
    expect(t.texto).toBe('Fazenda Canaã');
    expect(t.semFicha).toBe(false);
  });

  it('sem tipo e sem título próprio, o cartão diz o que falta escolher', () => {
    const t = tituloDoCartao(ocorrencia(), null);
    expect(t.texto).toBe('Sem categoria selecionada');
    expect(t.semFicha).toBe(true);
  });

  // O tipo escrito pelo fiscal viaja em `tipo_outro`, porque `tipo_dano` no
  // servidor é enum de três valores: mostrar "Outro" apagava a palavra dele.
  it('categoria escrita pelo fiscal ganha do rótulo "Outro"', () => {
    const t = tituloDoCartao(
      ocorrencia(),
      ficha({ tipo_dano: 'outro', tipo_outro: 'Garimpo', area_estimada_ha: 69.5 })
    );
    expect(t.texto).toBe('Garimpo');
    expect(t.area).toBe('· 69,5 ha');
  });
});

describe('linha do lugar', () => {
  const sede = { endereco: 'Sede', lat: -3.0, lon: -47.35, origem: 'gps' as const };

  it('NUNCA mostra coordenada: ninguém reconhece um lugar por grau e minuto', () => {
    const linha = descreverLugar(ocorrencia(), ficha({ lat: -3.1, lon: -47.4 }), null);
    expect(linha).toBeNull();
  });

  it('com sede localizada, diz a distância', () => {
    const linha = descreverLugar(ocorrencia(), ficha({ lat: -3.1, lon: -47.35 }), sede);
    expect(linha).toMatch(/km da sede$/);
  });

  it('o CAR entra porque é nome, não coordenada', () => {
    const linha = descreverLugar(ocorrencia({ car: 'PA-1503606-ABC' }), null, null);
    expect(linha).toBe('CAR PA-1503606-ABC');
  });

  it('sem nada honesto a dizer, a linha some', () => {
    expect(descreverLugar(ocorrencia(), null, null)).toBeNull();
  });
});

// ⚠ Que ocorrência merece um cartão na lista (Flávio, 25/08).
//
// O botão do meio cria a ocorrência ANTES de o fiscal registrar qualquer coisa
// (o registro precisa de um dono para existir), e o preço disso era um toque
// errado virar um cartão "Sem categoria selecionada" para sempre.
describe('temAlgumRegistro', () => {
  it('ocorrência recém-aberta, sem nada dentro, fica fora da lista', () => {
    expect(temAlgumRegistro(ocorrencia(), null, 0)).toBe(false);
  });

  it('⚠ categoria escolhida NÃO é registro: classificar não é registrar', () => {
    expect(temAlgumRegistro(ocorrencia(), ficha({ tipo_dano: 'desmatamento' }), 0)).toBe(false);
    expect(
      temAlgumRegistro(ocorrencia(), ficha({ tipo_dano: 'outro', tipo_outro: 'Garimpo' }), 0)
    ).toBe(false);
  });

  it('uma foto, um ponto ou um documento bastam', () => {
    expect(temAlgumRegistro(ocorrencia(), null, 1)).toBe(true);
  });

  it('o que vive na ficha também conta: nota e área', () => {
    expect(temAlgumRegistro(ocorrencia(), ficha({ descricao: 'trator no barranco' }), 0)).toBe(
      true
    );
    expect(temAlgumRegistro(ocorrencia(), ficha({ area_estimada_ha: 4.2 }), 0)).toBe(true);
    // nota apagada volta a ser ocorrência vazia
    expect(temAlgumRegistro(ocorrencia(), ficha({ descricao: '' }), 0)).toBe(false);
  });

  it('CAR e alerta de origem contam: os dois aparecem na linha do tempo', () => {
    expect(temAlgumRegistro(ocorrencia({ car: 'PA-1500107-ABC' }), null, 0)).toBe(true);
    expect(temAlgumRegistro(ocorrencia({ alerta_id: 390424 }), null, 0)).toBe(true);
  });
});

// ⚠ A busca procurava em `ocorrencia.titulo`, que é invisível desde 23/08: o
// cartão é batizado pela CATEGORIA, e o título virou carimbo de data. O fiscal
// digitava "garimpo", via "Garimpo" na tela e não achava nada (Flávio, 26/08).
describe('busca da lista', () => {
  const SEDE = null;

  it('acha pela categoria de fábrica, que é o que o cartão mostra', () => {
    const o = ocorrencia();
    const f = ficha({ tipo_dano: 'desmatamento' });

    expect(combinaComBusca('desmat', o, f, SEDE)).toBe(true);
    expect(combinaComBusca('queimada', o, f, SEDE)).toBe(false);
  });

  it('acha pela categoria que o próprio fiscal escreveu', () => {
    const f = ficha({ tipo_dano: 'outro', tipo_outro: 'Garimpo' });

    expect(combinaComBusca('garimpo', ocorrencia(), f, SEDE)).toBe(true);
  });

  it('sem acento e sem caixa: em campo se digita com luva', () => {
    const f = ficha({ tipo_dano: 'exploracao_madeireira' });

    expect(combinaComBusca('EXPLORACAO', ocorrencia(), f, SEDE)).toBe(true);
    expect(combinaComBusca('exploração', ocorrencia(), f, SEDE)).toBe(true);
  });

  it('acha pelo CAR e pela nota escrita na ficha', () => {
    const o = ocorrencia({ car: 'PA-1500107-ABC123' });
    const f = ficha({ descricao: 'trator no barranco do ramal' });

    expect(combinaComBusca('1500107', o, f, SEDE)).toBe(true);
    expect(combinaComBusca('barranco', o, f, SEDE)).toBe(true);
  });

  it('a data do carimbo automático continua valendo', () => {
    const o = ocorrencia();

    expect(combinaComBusca('21/08', o, null, SEDE)).toBe(true);
  });

  it('busca vazia não esconde nada', () => {
    expect(combinaComBusca('   ', ocorrencia(), null, SEDE)).toBe(true);
  });
});
