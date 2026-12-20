// A área de transferência é módulo nativo e não existe no Jest. Guarda o
// último texto, para o teste conferir o que a tela copiou.
let ultimo = '';

export async function setStringAsync(texto: string): Promise<boolean> {
  ultimo = texto;
  return true;
}

export async function getStringAsync(): Promise<string> {
  return ultimo;
}
