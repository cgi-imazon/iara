// O seletor troca cinco chips por uma linha, e a troca só vale se ele
// continuar dizendo em voz alta o que está escolhido. O caso que importa é o
// travado: ele nasceu de uma confusão em campo (trocar o tipo do documento
// esvaziava a fita de páginas), e travar sem explicar seria a mesma confusão
// com outra roupa.
import { render, screen, userEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import Seletor from './Seletor';

const MEDIDAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 34 },
};

const OPCOES = [
  { valor: 'auto_infracao', nome: 'Auto de infração' },
  { valor: 'notificacao', nome: 'Notificação' },
  { valor: 'outro', nome: 'Outro' },
];

async function montar(props: Partial<React.ComponentProps<typeof Seletor>> = {}) {
  const aoEscolher = jest.fn();
  const tela = await render(
    <SafeAreaProvider initialMetrics={MEDIDAS}>
      <Seletor
        rotulo="Tipo do documento"
        valor="auto_infracao"
        opcoes={OPCOES}
        aoEscolher={aoEscolher}
        testID="tipo-documento"
        {...props}
      />
    </SafeAreaProvider>
  );
  return { tela, aoEscolher };
}

describe('Seletor', () => {
  it('mostra o que está escolhido sem abrir nada', async () => {
    await montar();

    expect(screen.getByText('Auto de infração')).toBeTruthy();
    expect(screen.queryByTestId('tipo-documento-opcao-notificacao')).toBeNull();
  });

  it('abre a folha e devolve a opção escolhida', async () => {
    const usuario = userEvent.setup();
    const { aoEscolher } = await montar();

    await usuario.press(screen.getByTestId('tipo-documento'));
    await usuario.press(screen.getByTestId('tipo-documento-opcao-notificacao'));

    expect(aoEscolher).toHaveBeenCalledWith('notificacao');
  });

  it('travado, continua mostrando o valor e diz por que não muda', async () => {
    const usuario = userEvent.setup();
    const { aoEscolher } = await montar({
      travado: true,
      ajuda: 'Este documento já tem página.',
    });

    expect(screen.getByText('Auto de infração')).toBeTruthy();
    expect(screen.getByText('Este documento já tem página.')).toBeTruthy();

    await usuario.press(screen.getByTestId('tipo-documento'));

    expect(screen.queryByTestId('tipo-documento-opcao-notificacao')).toBeNull();
    expect(aoEscolher).not.toHaveBeenCalled();
  });

  it('o nome livre de "Outro" ganha do rótulo da opção', async () => {
    await montar({ valor: 'outro', nomeExibido: 'Termo de doação' });

    expect(screen.getByText('Termo de doação')).toBeTruthy();
  });
});
