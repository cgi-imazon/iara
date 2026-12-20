// Plataforma e versão do aplicativo, para a coluna `evento_uso.dispositivo`.
//
// Pedido do Guilherme (handoff de 02/12/2026): o Android versionCode 7 ficou
// semanas devolvendo 409 no envio de eventos, e só deu para achar pelo user
// agent dos logs da API, porque essa coluna ia vazia. Com ela preenchida, o
// banco diz direto qual aparelho e qual build está mandando o quê.
// Ex.: "android 14 · 1.0.0 (8)". Nada de modelo ou identificador do aparelho:
// só o que serve para achar versão velha.
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export function descreverAparelho(): string {
  const config = Constants.expoConfig;
  const versao = config?.version ?? '?';
  const build =
    Platform.OS === 'android'
      ? String(config?.android?.versionCode ?? '?')
      : String(config?.ios?.buildNumber ?? '?');
  return `${Platform.OS} ${String(Platform.Version)} · ${versao} (${build})`;
}
