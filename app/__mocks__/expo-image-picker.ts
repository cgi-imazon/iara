// Seletor de imagem: módulo nativo, e o retorno depende de uma tela do sistema
// que não existe no Jest. O padrão do mock é "o usuário cancelou", que é o
// caminho em que a tela não pode quebrar nem sujar o disco.
export type ImagePickerOptions = Record<string, unknown>;

export async function requestCameraPermissionsAsync() {
  return { granted: true, status: 'granted' };
}

export async function requestMediaLibraryPermissionsAsync() {
  return { granted: true, status: 'granted' };
}

export async function launchCameraAsync() {
  return { canceled: true, assets: null };
}

export async function launchImageLibraryAsync() {
  return { canceled: true, assets: null };
}
