import * as FileSystem from 'expo-file-system/legacy';

// O aparelho guarda a mídia com caminho absoluto, e no iOS a pasta do
// aplicativo muda de nome a cada reinstalação (o UUID do container). Sem
// isso, toda foto tirada antes de uma atualização falhava ao subir (22/08).
export function resolverUri(uri: string): string {
  const raiz = FileSystem.documentDirectory;
  const marca = '/Documents/';
  const i = uri.indexOf(marca);
  if (!raiz || i < 0) return uri;
  const relativo = uri.slice(i + marca.length);
  return `${raiz}${relativo}`;
}

