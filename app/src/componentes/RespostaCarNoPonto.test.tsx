// A resposta de "em que CAR eu estou?": o que aparece em cada caso e a ação
// devolvendo o código certo.
import { fireEvent, render, screen } from '@testing-library/react-native';

import type { CarNoPonto } from '../mapa/carNoPonto';
import type { RespostaOndeEstou } from '../mapa/ondeEstou';
import RespostaCarNoPonto from './RespostaCarNoPonto';

const POSICAO = { lat: -3, lon: -47.35, precisaoM: 8 };

function car(cod: string, distanciaM = 100, area_ha: number | null = 10): CarNoPonto {
  return { cod_imovel: cod, situacao: 'validado', area_ha, distanciaM };
}

function pronto(
  resultado: Partial<{ dentro: CarNoPonto[]; divisa: CarNoPonto[]; maisProximo: CarNoPonto | null }>,
  precisaoM = 8
): RespostaOndeEstou {
  return {
    tipo: 'pronto',
    posicao: { ...POSICAO, precisaoM },
    resultado: { dentro: [], divisa: [], maisProximo: null, ...resultado },
  };
}

describe('RespostaCarNoPonto', () => {
  it('mostra o imóvel, a situação e devolve o código na ação', async () => {
    const aoTocar = jest.fn();
    await render(
      <RespostaCarNoPonto
        resposta={pronto({ dentro: [car('PA-1505502-AAAA', 100, 12.5)] })}
        acao={{ titulo: 'Usar este CAR', aoTocar }}
      />
    );
    expect(screen.getByText('PA-1505502-AAAA')).toBeTruthy();
    expect(screen.getByText('CAR validado')).toBeTruthy();
    expect(screen.getByText('12,5 ha')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('car-acao-0'));
    expect(aoTocar).toHaveBeenCalledWith('PA-1505502-AAAA');
    expect(screen.queryByTestId('car-divisa')).toBeNull();
  });

  it('avisa sobreposição e divisa', async () => {
    await render(
      <RespostaCarNoPonto
        resposta={pronto({ dentro: [car('A'), car('B')], divisa: [car('VIZINHO', 12)] })}
        acao={{ titulo: 'Usar este CAR', aoTocar: jest.fn() }}
      />
    );
    expect(screen.getByText(/O ponto cai em 2 imóveis/)).toBeTruthy();
    expect(screen.getByTestId('car-divisa')).toBeTruthy();
    expect(screen.getByText('VIZINHO')).toBeTruthy();
  });

  it('fora de qualquer imóvel: mostra o mais próximo e nenhuma ação', async () => {
    await render(
      <RespostaCarNoPonto
        resposta={pronto({ maisProximo: car('PERTO', 230) })}
        acao={{ titulo: 'Usar este CAR', aoTocar: jest.fn() }}
      />
    );
    expect(screen.getByTestId('car-fora')).toBeTruthy();
    expect(screen.getByText(/230 m/)).toBeTruthy();
    expect(screen.queryByTestId('car-acao-0')).toBeNull();
  });

  it('GPS impreciso ganha aviso', async () => {
    await render(
      <RespostaCarNoPonto
        resposta={pronto({ dentro: [car('A')] }, 45)}
        acao={{ titulo: 'Usar este CAR', aoTocar: jest.fn() }}
      />
    );
    expect(screen.getByText(/GPS impreciso/)).toBeTruthy();
  });

  it('sem malha no aparelho, diz como baixar', async () => {
    await render(
      <RespostaCarNoPonto resposta={{ tipo: 'semMalha' }} acao={{ titulo: 'x', aoTocar: jest.fn() }} />
    );
    expect(screen.getByTestId('car-sem-malha')).toBeTruthy();
  });
});
