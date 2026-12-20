import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import * as SecureStore from 'expo-secure-store';

import TelaEquipe from './TelaEquipe';

jest.mock('expo-secure-store');
jest.mock('../supabase');
jest.mock('expo-clipboard');

const { __limpar: __limparSegredos } = jest.requireMock('expo-secure-store');
const { __limpar, __definirSelect, __definirFuncao, __chamadas } = jest.requireMock('../supabase');
const Clipboard = jest.requireMock('expo-clipboard');

const ANA = { id: 'ana', nome: 'Ana Fiscal', papel: 'fiscal', ativo: true };
const BETO = { id: 'beto', nome: 'Beto Fiscal', papel: 'fiscal', ativo: true };

function sessaoDe(papel: string) {
  return SecureStore.setItemAsync(
    'sumauma.identidade',
    JSON.stringify({
      usuarioId: 'eu',
      nome: 'Coordenação',
      papel,
      tenantId: 't',
      orgaoSlug: null,
      orgaoNome: null,
    })
  );
}

beforeEach(async () => {
  __limparSegredos();
  __limpar();
  await sessaoDe('coordenador');
  __definirSelect('perfil', { data: [ANA, BETO], error: null });
  __definirFuncao('admin-usuarios', (corpo: { acao: string }) => {
    if (corpo.acao === 'listar')
      return {
        data: {
          pessoas: [
            {
              id: 'ana',
              email: 'ana@semma.pa.gov.br',
              provisoria_ate: null,
              varios_orgaos: false,
              removivel: false,
            },
            {
              id: 'beto',
              email: 'beto@semma.pa.gov.br',
              provisoria_ate: null,
              varios_orgaos: false,
              removivel: true,
            },
          ],
        },
        error: null,
      };
    if (corpo.acao === 'resetar') return { data: { ok: true, senha: 'Gato3asa' }, error: null };
    if (corpo.acao === 'criar') return { data: { ok: true, senha: 'Rio7mata' }, error: null };
    return { data: { ok: true }, error: null };
  });
});

async function abrir() {
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <NavigationContainer>
        <TelaEquipe />
      </NavigationContainer>
    </SafeAreaProvider>
  );
  await waitFor(() => expect(screen.getByText('ana@semma.pa.gov.br')).toBeTruthy());
  return userEvent.setup();
}

it('gera a senha provisória e copia com um toque', async () => {
  const usuario = await abrir();
  await usuario.press(screen.getByTestId('pessoa-ana'));
  await usuario.press(screen.getByTestId('opcao-senha'));

  await waitFor(() => expect(screen.getByTestId('senha-gerada')).toBeTruthy());
  await usuario.press(screen.getByTestId('copiar-senha'));
  expect(await Clipboard.getStringAsync()).toBe('Gato3asa');
  expect(screen.getByText('Copiada')).toBeTruthy();
});

it('"Remover" só aparece para quem nunca registrou nada', async () => {
  const usuario = await abrir();
  await usuario.press(screen.getByTestId('pessoa-ana'));
  expect(screen.queryByTestId('opcao-remover')).toBeNull();
  expect(screen.getByTestId('opcao-desativar')).toBeTruthy();
  await usuario.press(screen.getByTestId('veu-folha'));

  await usuario.press(screen.getByTestId('pessoa-beto'));
  expect(screen.getByTestId('opcao-remover')).toBeTruthy();
  const acoes = __chamadas()
    .filter((c: { metodo: string }) => c.metodo === 'invoke')
    .map((c: { argumentos: { acao: string }[] }) => c.argumentos[0].acao);
  expect(acoes).not.toContain('remover');
});

it('coordenação cria acesso no próprio celular e copia a senha', async () => {
  const usuario = await abrir();
  await usuario.press(screen.getByTestId('abrir-criar-acesso'));
  await usuario.type(screen.getByTestId('campo-novo-nome'), 'Carla Dias');
  await usuario.type(screen.getByTestId('campo-novo-email'), 'carla@semma.pa.gov.br');
  await usuario.press(screen.getByTestId('criar-acesso'));

  await waitFor(() => expect(screen.getByText('Senha provisória de Carla Dias')).toBeTruthy());
  const criar = __chamadas().find(
    (c: { metodo: string; argumentos: { acao: string }[] }) =>
      c.metodo === 'invoke' && c.argumentos[0].acao === 'criar'
  );
  expect(criar.argumentos[0]).toEqual({
    acao: 'criar',
    nome: 'Carla Dias',
    email: 'carla@semma.pa.gov.br',
    papel: 'fiscal',
  });
});

it('fiscal vê a equipe, sem ações e sem pedir nada à função', async () => {
  __limparSegredos();
  await sessaoDe('fiscal');
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <NavigationContainer>
        <TelaEquipe />
      </NavigationContainer>
    </SafeAreaProvider>
  );
  await waitFor(() => expect(screen.getByText('Ana Fiscal')).toBeTruthy());
  expect(screen.queryByTestId('abrir-criar-acesso')).toBeNull();
  expect(screen.getByTestId('pessoa-ana').props.accessibilityState.disabled).toBe(true);
  expect(__chamadas().some((c: { metodo: string }) => c.metodo === 'invoke')).toBe(false);
});
