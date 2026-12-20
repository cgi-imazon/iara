// O olho do campo de senha: existe só onde faz sentido, e nasce oculto.
import { render, screen, userEvent } from '@testing-library/react-native';

import Campo from './Campo';

describe('Campo', () => {
  it('campo comum não tem botão de ver senha', async () => {
    await render(<Campo rotulo="E-mail" testID="campo" />);
    expect(screen.queryByTestId('botao-ver-senha')).toBeNull();
  });

  it('senha nasce oculta e o olho revela', async () => {
    const usuario = userEvent.setup();
    await render(<Campo rotulo="Senha" secureTextEntry testID="campo" />);

    const entrada = screen.getByTestId('campo');
    expect(entrada.props.secureTextEntry).toBe(true);

    await usuario.press(screen.getByTestId('botao-ver-senha'));
    expect(screen.getByTestId('campo').props.secureTextEntry).toBe(false);

    await usuario.press(screen.getByTestId('botao-ver-senha'));
    expect(screen.getByTestId('campo').props.secureTextEntry).toBe(true);
  });
});
