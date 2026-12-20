// Cliente Supabase do aplicativo.
//
// Duas decisões que não são cosméticas:
//
// 1. A sessão é guardada em `expo-secure-store` (Keystore do Android), e não no
//    AsyncStorage, que é o padrão do supabase-js e NÃO É CIFRADO. O TdR §12 exige
//    "armazenamento local criptografado no dispositivo para dados sensíveis e
//    credenciais", e o par de tokens é exatamente isso.
//
// 2. O SecureStore avisa acima de 2048 bytes por valor, e a sessão do Supabase
//    (access token, refresh token e o objeto de usuário) passa disso com folga.
//    Por isso o adaptador quebra o valor em pedaços. Sem isso o login "funciona"
//    e a sessão some no próximo boot, que é o tipo de bug que custa uma tarde.
import 'react-native-url-polyfill/auto';

import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const chave = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !chave) {
  throw new Error('Faltam EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_ANON_KEY no app/.env');
}

// Margem confortável sobre o limite de 2048 bytes do SecureStore no Android.
const LIMITE_PEDACO = 1800;

const armazenamentoSeguro = {
  async getItem(chave: string): Promise<string | null> {
    const total = await SecureStore.getItemAsync(`${chave}.partes`);
    if (total === null) {
      // valor antigo, gravado antes do fatiamento
      return SecureStore.getItemAsync(chave);
    }
    const partes: string[] = [];
    for (let i = 0; i < Number(total); i++) {
      const pedaco = await SecureStore.getItemAsync(`${chave}.${i}`);
      if (pedaco === null) return null; // gravação incompleta: melhor tratar como ausente
      partes.push(pedaco);
    }
    return partes.join('');
  },

  async setItem(chave: string, valor: string): Promise<void> {
    await limparPedacos(chave);
    const partes = Math.max(1, Math.ceil(valor.length / LIMITE_PEDACO));
    for (let i = 0; i < partes; i++) {
      await SecureStore.setItemAsync(`${chave}.${i}`, valor.slice(i * LIMITE_PEDACO, (i + 1) * LIMITE_PEDACO));
    }
    // o contador vai por último: se algo falhar no meio, a leitura não encontra
    // um valor pela metade
    await SecureStore.setItemAsync(`${chave}.partes`, String(partes));
  },

  async removeItem(chave: string): Promise<void> {
    await limparPedacos(chave);
    await SecureStore.deleteItemAsync(chave).catch(() => undefined);
  },
};

async function limparPedacos(chave: string): Promise<void> {
  const total = await SecureStore.getItemAsync(`${chave}.partes`);
  if (total === null) return;
  for (let i = 0; i < Number(total); i++) {
    await SecureStore.deleteItemAsync(`${chave}.${i}`).catch(() => undefined);
  }
  await SecureStore.deleteItemAsync(`${chave}.partes`).catch(() => undefined);
}

export const supabase = createClient(url, chave, {
  // O servidor guarda um município ativo por CLIENTE (migração 0083): sem este
  // cabeçalho o aparelho e a web dividiriam a mesma escolha, e trocar de
  // município na web mudaria em silêncio onde o aplicativo grava.
  global: { headers: { 'x-cliente': 'app' } },
  auth: {
    storage: armazenamentoSeguro,
    autoRefreshToken: true,
    persistSession: true,
    // não há navegador nem URL de retorno em aplicativo nativo
    detectSessionInUrl: false,
  },
});

// O relógio de renovação do supabase-js é um timer de JavaScript, e o
// JavaScript CONGELA quando o Android manda o aplicativo para segundo plano.
// Um aparelho no bolso a tarde inteira volta com o token de uma hora vencido e
// o relógio parado, e a próxima chamada sai como `anon`: é o
// "permission denied for function aplicar_mutacoes" de 23/08. Ligar e desligar
// o relógio junto com o ciclo de vida é a recomendação do próprio Supabase para
// React Native.
AppState.addEventListener('change', (estado) => {
  if (estado === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
