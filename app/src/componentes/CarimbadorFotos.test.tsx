// ⚠ Este arquivo nasceu de um travamento no aparelho (Flávio, 26/08): tocar em
// "As fotos" deixava a folha em "preparando..." para sempre e engasgava o
// celular. A captura esperava um SEGUNDO `onLoad` da imagem, que nunca chega
// (mudar o estilo não recarrega a imagem), e a promessa ficava pendurada.
//
// Promessa que não resolve é o pior tipo de defeito de interface: não há erro
// para mostrar, e o fiscal fica olhando um rótulo que nunca muda. Os dois casos
// abaixo são os dois jeitos de ela ter que terminar: com a captura pronta, e no
// teto de tempo quando a imagem nem carrega.
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { posicaoNaCopia, useCarimbador } from './CarimbadorFotos';
import { medidasDoCarimbo } from './VisorFoto';
import type { Evidencia } from '../bd/evidencias';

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
    uri: 'file:///evidencias/a.jpg',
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

// Componente de teste: expõe o `carimbar` do hook para o caso exercitar.
let pedir: ((e: Evidencia[]) => Promise<Record<string, string>>) | null = null;
function Tela() {
  const { carimbar, elemento } = useCarimbador();
  pedir = carimbar;
  return elemento;
}

describe('carimbador de fotos', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    pedir = null;
  });
  afterEach(() => jest.useRealTimers());

  it('⚠ termina quando a imagem carrega, e não fica em "preparando..."', async () => {
    // relógio de verdade neste caso: a captura passa por efeito, temporizador e
    // promessa do módulo nativo, e o relógio falso não move a corrente toda
    jest.useRealTimers();
    await render(<Tela />);
    // o hook só desenha o quadro depois de aceitar a fila
    let promessa!: Promise<Record<string, string>>;
    await act(async () => {
      promessa = pedir!([foto()]);
    });

    await act(async () => {
      fireEvent(screen.getByTestId('foto-a-carimbar'), 'load', {
        nativeEvent: { source: { width: 1200, height: 1600 } },
      });
      await new Promise((ok) => setTimeout(ok, 400));
    });

    await expect(promessa).resolves.toEqual({ e1: 'file:///tmp/carimbada.jpg' });
  });

  it('⚠ termina no teto de tempo mesmo se a imagem nunca carregar', async () => {
    await render(<Tela />);
    let promessa!: Promise<Record<string, string>>;
    await act(async () => {
      promessa = pedir!([foto()]);
    });

    // nenhum `onLoad`: arquivo apagado do disco, memória curta, o que for
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });

    // entrega vazio, e o compartilhar segue com a foto crua
    await expect(promessa).resolves.toEqual({});
  });

  it('documento não é carimbado, então nem entra na fila', async () => {
    await render(<Tela />);

    await expect(
      pedir!([foto({ tipo: 'documento', tipo_documento: 'auto_infracao' })])
    ).resolves.toEqual({});
  });
});

describe('o carimbo na cópia', () => {
  it('a fração vira pixel no tamanho da cópia, com giro e tamanho', () => {
    const p = posicaoNaCopia(
      foto({ carimbo_x: -0.25, carimbo_y: 0.5, carimbo_giro: 90, carimbo_escala: 1.5 }),
      1080,
      1440
    );

    expect(p).toEqual({ x: -270, y: 720, giro: 90, escala: 1.5 });
  });

  it('foto que ninguém tocou fica no canto, sem giro e no tamanho natural', () => {
    expect(posicaoNaCopia(foto(), 1080, 1440)).toEqual({ x: 0, y: 0, giro: 0, escala: 1 });
  });
});

// ⚠ A cópia carimbada tem que ser a TELA AMPLIADA, e nada mais (Flávio, 26/08:
// "tem de haver fidelidade nisso"). O defeito era este: a pílula tinha letra e
// margem fixas na tela e proporcionais na cópia, então ela mudava de tamanho
// entre uma e outra; como é ancorada pelo canto, a mudança arrastava consigo a
// posição, o centro do giro e a escala. Em foto deitada o carimbo saía do
// quadro.
describe('a régua do carimbo é a mesma na tela e na cópia', () => {
  it('tudo cresce junto com a largura da foto, na mesma razão', () => {
    const naTela = medidasDoCarimbo(400);
    const naCopia = medidasDoCarimbo(1080);
    const fator = 1080 / 400;

    expect(naCopia.fonte).toBeCloseTo(naTela.fonte * fator, 5);
    expect(naCopia.margem).toBeCloseTo(naTela.margem * fator, 5);
    expect(naCopia.padHorizontal).toBeCloseTo(naTela.padHorizontal * fator, 5);
    expect(naCopia.padVertical).toBeCloseTo(naTela.padVertical * fator, 5);
  });

  it('a letra não desce abaixo do legível numa moldura estreita', () => {
    // a proporcionalidade cede aqui, e cede de propósito: carimbo ilegível na
    // tela é pior do que carimbo levemente maior do que o da cópia
    expect(medidasDoCarimbo(120).fonte).toBe(9);
  });

  it('na tela de campo a letra fica na medida de sempre', () => {
    // ~411 de largura no S24: a régua devolve o mesmo 11 que era fixo antes
    expect(medidasDoCarimbo(411).fonte).toBeCloseTo(11.4, 1);
  });
});
