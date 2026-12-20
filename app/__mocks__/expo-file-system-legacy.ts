// Sistema de arquivos em memória para os testes (substitui expo-file-system/legacy).
const arquivos = new Map<string, string>();

export const documentDirectory = 'file:///doc/';

export async function makeDirectoryAsync(_caminho: string, _opcoes?: object) {}

export async function writeAsStringAsync(caminho: string, conteudo: string, _opcoes?: object) {
  arquivos.set(caminho, conteudo);
}

export async function readAsStringAsync(caminho: string, _opcoes?: object): Promise<string> {
  if (!arquivos.has(caminho)) throw new Error(`Arquivo não existe: ${caminho}`);
  return arquivos.get(caminho)!;
}

export async function moveAsync({ from, to }: { from: string; to: string }) {
  arquivos.set(to, arquivos.get(from) ?? '');
  arquivos.delete(from);
}

// como no real: apagar diretório leva junto o que está dentro
export async function deleteAsync(caminho: string, _opcoes?: object) {
  for (const chave of [...arquivos.keys()]) {
    if (chave === caminho || chave.startsWith(caminho)) arquivos.delete(chave);
  }
}

export async function getInfoAsync(caminho: string) {
  return { exists: arquivos.has(caminho), uri: caminho, isDirectory: false };
}

// downloadAsync de teste: busca via fetch (que os testes mockam) e grava em memória
export async function downloadAsync(url: string, destino: string) {
  const resposta = await fetch(url);
  const corpo = await resposta.text();
  if (resposta.status === 200) arquivos.set(destino, corpo);
  return { status: resposta.status, uri: destino };
}

export function __limparArquivos() {
  arquivos.clear();
}

export function __arquivos() {
  return arquivos;
}
