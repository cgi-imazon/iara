// Substituto do expo-secure-store para os testes (armazenamento em memória).
const memoria = new Map<string, string>();

export async function setItemAsync(chave: string, valor: string) {
  memoria.set(chave, valor);
}

export async function getItemAsync(chave: string) {
  return memoria.get(chave) ?? null;
}

export async function deleteItemAsync(chave: string) {
  memoria.delete(chave);
}

export function __limpar() {
  memoria.clear();
}
