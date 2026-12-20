// O aviso rápido tem três obrigações, e as três são o motivo de ele existir:
// não aparecer antes da hora, aparecer no ato do gatilho, e SUMIR sozinho.
// Confirmação que fica na tela vira sujeira sobre o enquadramento da próxima
// foto, que é exatamente o que a câmera não pode ter.
//
// ⚠ Relógio de verdade, e não `useFakeTimers`. No Jest o motor do Animated
// roda no temporizador REAL (o falso do `@react-native/jest-preset`), então
// adiantar o relógio falso não faz a animação andar, e o que sobra pendente
// estoura depois que o ambiente do teste já foi desmontado. Por isso aqui se
// espera de verdade, e cada teste desmonta o componente no fim.
import { render, screen, waitFor } from '@testing-library/react-native';

import AvisoRapido from './AvisoRapido';

describe('AvisoRapido', () => {
  it('fica fora da tela enquanto nada aconteceu', async () => {
    const tela = await render(<AvisoRapido texto="Foto salva" gatilho={0} />);

    expect(screen.queryByTestId('aviso-rapido')).toBeNull();
    tela.unmount();
  });

  it('aparece com a frase quando o gatilho anda', async () => {
    const tela = await render(<AvisoRapido texto="Foto salva" gatilho={0} />);

    tela.rerender(<AvisoRapido texto="Foto salva" gatilho={1} />);

    await waitFor(() => expect(screen.getByTestId('aviso-rapido')).toBeTruthy());
    expect(screen.getByText('Foto salva')).toBeTruthy();
    tela.unmount();
  });

  it('esmaece e sai da tela sozinho, sem ninguém fechar', async () => {
    const tela = await render(<AvisoRapido texto="Foto salva" gatilho={1} />);
    await waitFor(() => expect(screen.getByTestId('aviso-rapido')).toBeTruthy());

    // entrada, espera e saída somam pouco mais de 1,5 s
    await waitFor(() => expect(screen.queryByTestId('aviso-rapido')).toBeNull(), {
      timeout: 4000,
    });
    tela.unmount();
  });

  it('não recebe toque: o dedo continua chegando no disparador', async () => {
    const tela = await render(<AvisoRapido texto="Foto salva" gatilho={1} />);

    await waitFor(() =>
      expect(screen.getByTestId('aviso-rapido').props.pointerEvents).toBe('none')
    );
    tela.unmount();
  });
});
