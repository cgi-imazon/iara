// O aviso de versão beta aparece em dois lugares, com a MESMA frase e pesos
// visuais diferentes: nas boas-vindas ele é notícia (cor de atenção), no menu
// é consulta (caixa embutida). O que ele carrega em ambos é a versão, que é o
// que o fiscal precisa informar quando algo der errado em campo.
import { render, screen } from '@testing-library/react-native';

import AvisoBeta, { versaoDoAplicativo } from './AvisoBeta';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.2.0', android: { versionCode: 9 } } },
}));

describe('AvisoBeta', () => {
  it('diz a versão, sem o número de build, que é interno da loja', () => {
    expect(versaoDoAplicativo()).toBe('v1.2.0');
  });

  it('no primeiro uso, declara a condição da versão em uma frase', async () => {
    await render(<AvisoBeta variante="cartao" />);

    expect(screen.getByTestId('aviso-beta')).toBeTruthy();
    expect(screen.getByText('Versão beta · v1.2.0')).toBeTruthy();
    expect(screen.getByText('Em evolução, sujeita a alterações.')).toBeTruthy();
  });

  it('no menu, a frase é a mesma', async () => {
    await render(<AvisoBeta variante="menu" />);

    expect(screen.getByText('Versão beta · v1.2.0')).toBeTruthy();
    expect(screen.getByText('Em evolução, sujeita a alterações.')).toBeTruthy();
  });
});
