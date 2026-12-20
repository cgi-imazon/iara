// O que este teste protege: que a seta de voltar não leve embora um documento
// sem tipo em silêncio (APP-04). As páginas já estão gravadas e na fila desde a
// captura; o único momento em que dá para cobrar o tipo é a saída da tela.
import { render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TelaDocumento from './TelaDocumento';
import { __zerarConexao } from '../bd/conexao';
import { registrarEvidencia } from '../bd/evidencias';
import { criarOcorrencia } from '../bd/ocorrencias';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');
jest.mock('../supabase');

// fora de um navegador `useFocusEffect` não existe; aqui vira `useEffect`
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: (efeito: () => void | (() => void)) =>
    require('react').useEffect(efeito, [efeito]),
}));

const { __limparBancos } = jest.requireMock('expo-sqlite');

type OuvinteBeforeRemove = (e: {
  preventDefault: () => void;
  data: { action: { type: string } };
}) => void;

let alertar: jest.SpyInstance;

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
  alertar = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertar.mockRestore());

const MOLDURA = { x: 0, y: 0, width: 390, height: 844 };
const MARGENS = { top: 47, left: 0, right: 0, bottom: 34 };

// A navegação falsa guarda o ouvinte de `beforeRemove` para o teste disparar a
// saída como a seta de voltar dispararia.
function abrir(params: Record<string, unknown>) {
  let ouvinte: OuvinteBeforeRemove | null = null;
  const navigation = {
    addListener: jest.fn((evento: string, cb: OuvinteBeforeRemove) => {
      if (evento === 'beforeRemove') ouvinte = cb;
      return () => {
        if (ouvinte === cb) ouvinte = null;
      };
    }),
    dispatch: jest.fn(),
    navigate: jest.fn(),
    popTo: jest.fn(),
  };
  render(
    <SafeAreaProvider initialMetrics={{ frame: MOLDURA, insets: MARGENS }}>
      <TelaDocumento
        route={{ key: 'k', name: 'Documento', params } as never}
        navigation={navigation as never}
      />
    </SafeAreaProvider>
  );
  return { navigation, sair: () => ouvinte };
}

async function paginaSemTipo() {
  const o = await criarOcorrencia('teste');
  const p = await registrarEvidencia({
    ocorrenciaId: o.id,
    tipo: 'documento',
    uri: 'file:///evidencias/1.jpg',
    base64: 'YWJj',
    tipoDocumento: '',
    documentoId: 'doc-1',
    pagina: 1,
  });
  return { ocorrenciaId: o.id, documentoId: p.documento_id as string };
}

function evento() {
  return { preventDefault: jest.fn(), data: { action: { type: 'GO_BACK' } } };
}

test('com página e sem tipo, voltar é interceptado e oferece sair mesmo assim', async () => {
  const { ocorrenciaId, documentoId } = await paginaSemTipo();
  const { navigation, sair } = abrir({ ocorrenciaId, documentoId });
  await waitFor(() => expect(screen.getByTestId('pagina-1')).toBeTruthy());

  const e = evento();
  sair()?.(e);

  expect(e.preventDefault).toHaveBeenCalled();
  expect(alertar).toHaveBeenCalledWith(
    'Falta dizer que documento é este',
    expect.any(String),
    expect.arrayContaining([
      expect.objectContaining({ text: 'Escolher o tipo' }),
      expect.objectContaining({ text: 'Sair sem tipo' }),
    ])
  );
  expect(navigation.dispatch).not.toHaveBeenCalled();

  // "Sair sem tipo" redespacha a MESMA ação: o fiscal ainda consegue sair
  const botoes = alertar.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  botoes.find((b) => b.text === 'Sair sem tipo')?.onPress?.();
  expect(navigation.dispatch).toHaveBeenCalledWith(e.data.action);
});

test('com tipo escolhido, voltar segue sem aviso', async () => {
  const { ocorrenciaId, documentoId } = await paginaSemTipo();
  const { sair } = abrir({ ocorrenciaId, documentoId, tipoInicial: 'notificacao' });
  await waitFor(() => expect(screen.getByTestId('pagina-1')).toBeTruthy());

  const e = evento();
  sair()?.(e);

  expect(e.preventDefault).not.toHaveBeenCalled();
  expect(alertar).not.toHaveBeenCalled();
});

test('sem página nenhuma, voltar segue sem aviso', async () => {
  const o = await criarOcorrencia('teste');
  const { sair } = abrir({ ocorrenciaId: o.id });
  await waitFor(() => expect(screen.getByTestId('tipo-documento')).toBeTruthy());

  const e = evento();
  sair()?.(e);

  expect(e.preventDefault).not.toHaveBeenCalled();
  expect(alertar).not.toHaveBeenCalled();
});
