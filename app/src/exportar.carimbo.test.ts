// ⚠ O que sai do aplicativo sai CARIMBADO, e o que fica no processo continua
// CRU. As duas metades desta frase são a regra, e este arquivo existe para
// nenhuma delas cair sem alguém perceber:
//
//   - carimbado: sem lugar e hora dentro da imagem, a foto de mata que chega no
//     WhatsApp não prova nada para quem recebe (Flávio, 26/08)
//   - cru: queimar texto nos pixels recodifica a imagem e muda os bytes, o que
//     invalidaria o hash SHA-256 gravado na captura
//
// Por isso `prepararMidias` COPIA de outro arquivo quando existe a cópia
// carimbada: em nenhum caminho ele escreve por cima do original.
import * as FileSystem from 'expo-file-system/legacy';

import { prepararMidias } from './exportar';
import type { Evidencia } from './bd/evidencias';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
  copyAsync: jest.fn(async () => {}),
  writeAsStringAsync: jest.fn(async () => {}),
  readAsStringAsync: jest.fn(async () => 'AAAA'),
}));

const copiar = FileSystem.copyAsync as jest.Mock;

function foto(extra: Partial<Evidencia> = {}): Evidencia {
  return {
    id: 'e1',
    ocorrencia_id: 'o1',
    tipo: 'foto',
    tipo_documento: null,
    documento_id: null,
    tipo_documento_outro: null,
    numero_documento: null,
    pagina: null,
    uri: 'file:///evidencias/original.jpg',
    mime: 'image/jpeg',
    capturada_em: '2026-08-26T02:00:00.000Z',
    lat: -1.43,
    lon: -48.47,
    precisao_m: 27,
    origem_coordenada: 'camera',
    hash_sha256: 'abc',
    tamanho_bytes: 10,
    status_midia: 'local',
    sync_status: 'pendente',
    ultimo_erro_midia: null,
    duracao_ms: null,
    descricao: null,
    carimbo_x: null,
    carimbo_y: null,
    carimbo_giro: null,
    carimbo_escala: null,
    orientacao: null,
    criado_em: '2026-08-26T02:00:00.000Z',
    atualizado_em: '2026-08-26T02:00:00.000Z',
    ...extra,
  };
}

describe('o que vai para o menu de compartilhar', () => {
  beforeEach(() => copiar.mockClear());

  it('sai da cópia carimbada quando ela existe', async () => {
    await prepararMidias([foto()], { e1: 'file:///cache/carimbada.jpg' });

    expect(copiar).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'file:///cache/carimbada.jpg' })
    );
  });

  it('⚠ o original nunca é o DESTINO de nada: ele só é lido', async () => {
    await prepararMidias([foto()], { e1: 'file:///cache/carimbada.jpg' });

    const destinos = copiar.mock.calls.map((c) => c[0].to);
    expect(destinos.every((d: string) => !d.includes('evidencias/original.jpg'))).toBe(true);
  });

  it('sem cópia carimbada, vai o arquivo como está', async () => {
    await prepararMidias([foto()], {});

    expect(copiar).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'file:///evidencias/original.jpg' })
    );
  });

  it('a página de documento não é carimbada, e por isso sai crua', async () => {
    // o carimbador nem devolve entrada para documento (`levaCarimbo`), então o
    // mapa chega vazio para ela
    await prepararMidias([foto({ tipo: 'documento', tipo_documento: 'auto_infracao' })], {});

    expect(copiar).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'file:///evidencias/original.jpg' })
    );
  });
});
