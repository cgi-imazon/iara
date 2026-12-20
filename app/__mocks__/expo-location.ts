// Posição fixa de teste (sede de Paragominas, aproximada).
export async function requestForegroundPermissionsAsync() {
  return { status: 'granted' };
}

export async function getForegroundPermissionsAsync() {
  return { status: 'granted', granted: true };
}

export async function getCurrentPositionAsync() {
  return {
    coords: {
      latitude: -2.9959,
      longitude: -47.3556,
      accuracy: 4,
    },
    timestamp: Date.now(),
  };
}

// A tela de áudio e a câmera acompanham a posição enquanto estão abertas.
export async function watchPositionAsync(
  _opcoes: unknown,
  aoMudar: (posicao: unknown) => void
) {
  aoMudar(await getCurrentPositionAsync());
  return { remove: () => {} };
}

// Geocodificação da sede da secretaria: precisa de rede no aparelho de verdade.
export async function geocodeAsync(endereco: string) {
  if (!endereco.trim()) return [];
  return [{ latitude: -2.9959, longitude: -47.3556, accuracy: 100 }];
}

export const Accuracy = { Balanced: 3, High: 4, Highest: 5 };
