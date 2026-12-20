// A folha agrupa por tipo de mídia: "Foto 1" e "Foto 2" não dizem a ninguém
// qual é qual sem abrir, e essa era a confusão.
import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Evidencia } from '../bd/evidencias';
import FolhaCompartilhar from './FolhaCompartilhar';

const CRIADO = '2026-08-23T17:35:00.000Z';

function evidencia(extra: Partial<Evidencia> = {}): Evidencia {
  return {
    id: 'e1',
    ocorrencia_id: 'o1',
    tipo: 'foto',
    tipo_documento: null,
    documento_id: null,
    tipo_documento_outro: null,
    numero_documento: null,
    pagina: null,
    uri: 'file:///evidencias/1.jpg',
    mime: 'image/jpeg',
    capturada_em: CRIADO,
    lat: null,
    lon: null,
    precisao_m: null,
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
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  } as Evidencia;
}

const MEDIDAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 34 },
};

function montar(evidencias: Evidencia[]) {
  return render(
    <SafeAreaProvider initialMetrics={MEDIDAS}>
      <FolhaCompartilhar
        visivel
        evidencias={evidencias}
        preparando={null}
        aoEscolher={() => {}}
        aoFechar={() => {}}
      />
    </SafeAreaProvider>
  );
}

describe('FolhaCompartilhar', () => {
  it('agrupa por tipo, com a contagem, e diz que vai em zip', async () => {
    await montar([
      evidencia({ id: 'a' }),
      evidencia({ id: 'b' }),
      evidencia({ id: 'c', tipo: 'audio', mime: 'audio/m4a', uri: 'file:///e/1.m4a' }),
    ]);
    expect(screen.getByText('As fotos (2)')).toBeTruthy();
    expect(screen.getByText('O áudio')).toBeTruthy();
    expect(screen.queryByText(/Foto 1/)).toBeNull();
  });

  // Ponto marcado é evidência sem bytes: não há o que compartilhar como
  // arquivo, e ele viaja dentro do resumo.
  it('ponto marcado não vira opção de mídia', async () => {
    await montar([evidencia({ id: 'p', tipo: 'ponto', uri: '', mime: 'application/geo+json' })]);
    expect(screen.queryByText(/fotos/i)).toBeNull();
    expect(screen.getByTestId('compartilhar-pacote')).toBeTruthy();
  });
});
