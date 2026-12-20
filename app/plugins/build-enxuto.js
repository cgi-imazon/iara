// Config plugin: corta do APK o que não serve a este produto. Roda a cada
// prebuild, porque `android/` é gerado e não vai para o repositório.
//
// O corte vem da autópsia de 20/08 (docs/peso-do-aplicativo.md), num APK de
// release de 170 MB: as quatro arquiteturas iam no mesmo pacote, e `x86` e
// `x86_64` só existem em emulador Intel. Nenhum celular de campo é x86: eram
// 80 MB de código nativo que não ia executar em aparelho nenhum.
//
// `armeabi-v7a` fica: cobre o aparelho antigo e barato que ainda aparece em
// campo. Quem publicar na Play Store deve subir AAB, e aí a loja entrega uma
// arquitetura por aparelho, sem essa decisão.
//
// Para um build de desenvolvimento mais rápido, dá para estreitar mais ainda na
// linha de comando, sem mexer aqui:
//   ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
//
// ⚠ NÃO adiante `expo.camera.barcode-scanner-enabled=false` aqui. A propriedade
// existe no `build.gradle` do expo-camera, mas neste projeto ela não tem efeito:
// no release o módulo é resolvido como artefato Maven pré-compilado
// (`host.exp.exponent:expo.modules.camera`), e a condicional do código-fonte
// nunca é avaliada. Conferido em 20/08 com `gradlew :app:dependencies
// --configuration releaseRuntimeClasspath`, que continua trazendo
// `com.google.mlkit:barcode-scanning`. Propriedade que não muda o binário é
// exatamente o tipo de configuração decorativa que este repositório não guarda.
const { withGradleProperties } = require('expo/config-plugins');

const PROPRIEDADES = {
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a',
};

module.exports = function buildEnxuto(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [chave, valor] of Object.entries(PROPRIEDADES)) {
      const existente = cfg.modResults.find(
        (item) => item.type === 'property' && item.key === chave
      );
      if (existente) {
        existente.value = valor;
      } else {
        cfg.modResults.push({ type: 'property', key: chave, value: valor });
      }
    }
    return cfg;
  });
};
