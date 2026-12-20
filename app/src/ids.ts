// UUIDs nascem no aparelho: nada no domínio depende de id sequencial do servidor.
import * as Crypto from 'expo-crypto';

export function gerarId(): string {
  return Crypto.randomUUID();
}
