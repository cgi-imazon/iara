// A faixa é o que impede o fiscal de duvidar do aplicativo em campo. As regras
// que ela precisa cumprir: aparecer sem sinal, NÃO aparecer na dúvida, e o
// aviso de volta ter hora para acabar.
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import FaixaConexao, { SEGUNDOS_DE_VOLTA } from './FaixaConexao';

// o prefixo `mock` é o que o Jest permite referenciar de dentro da fábrica
const mockOuvintes: ((estado: { isConnected: boolean | null }) => void)[] = [];
const mockEstado = { inicial: null as boolean | null };

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: () => Promise.resolve({ isConnected: mockEstado.inicial }),
    addEventListener: (f: (estado: { isConnected: boolean | null }) => void) => {
      mockOuvintes.push(f);
      return () => {};
    },
  },
}));

const MEDIDAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 34 },
};

async function montar() {
  return render(
    <SafeAreaProvider initialMetrics={MEDIDAS}>
      <FaixaConexao />
    </SafeAreaProvider>
  );
}

async function avisarRede(conectado: boolean) {
  await act(async () => {
    mockOuvintes.forEach((f) => f({ isConnected: conectado }));
  });
}

describe('FaixaConexao', () => {
  beforeEach(() => {
    mockOuvintes.length = 0;
    mockEstado.inicial = null;
  });

  it('sem sinal, diz onde o registro ficou e que ele sobe depois', async () => {
    mockEstado.inicial = false;
    await montar();
    await avisarRede(false);
    expect(screen.getByTestId('faixa-conexao-offline')).toBeTruthy();
    expect(screen.getByText(/enviado quando houver sinal/i)).toBeTruthy();
  });

  // "ainda não sei" não é "sem sinal": piscar o aviso no primeiro quadro
  // ensina o fiscal a ignorar a faixa.
  it('com sinal, não ocupa espaço nenhum', async () => {
    mockEstado.inicial = true;
    await montar();
    await avisarRede(true);
    expect(screen.queryByTestId('faixa-conexao-offline')).toBeNull();
    expect(screen.queryByTestId('faixa-conexao-de-volta')).toBeNull();
  });

  // No mapa a faixa EMPURRA, e não cobre: por cima, ela caía justamente sobre
  // a barra de busca, que é o primeiro alvo de toque da tela.
  it('sem cabeçalho, continua no fluxo e desconta a barra de status', async () => {
    mockEstado.inicial = false;
    await render(
      <SafeAreaProvider initialMetrics={MEDIDAS}>
        <FaixaConexao semCabecalho />
      </SafeAreaProvider>
    );
    await avisarRede(false);
    const faixa = screen.getByTestId('faixa-conexao-offline');
    const estilo = Array.isArray(faixa.props.style)
      ? Object.assign({}, ...faixa.props.style.filter(Boolean))
      : faixa.props.style;
    expect(estilo.position).toBeUndefined();
    expect(estilo.paddingTop).toBe(MEDIDAS.insets.top + 8);
  });

  it('quando a internet volta, avisa e some sozinha', async () => {
    jest.useFakeTimers();
    try {
      mockEstado.inicial = false;
      await montar();
      await avisarRede(false);
      await avisarRede(true);
      expect(screen.getByTestId('faixa-conexao-de-volta')).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(SEGUNDOS_DE_VOLTA * 1000 + 50);
      });
      expect(screen.queryByTestId('faixa-conexao-de-volta')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
