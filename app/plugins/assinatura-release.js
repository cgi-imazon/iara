// Config plugin: injeta a assinatura de release no build.gradle a cada prebuild,
// para o projeto nativo poder ser regenerado (inclusive com --clean) sem perder
// a configuração. A chave fica fora do repositório (~/samauma-chaves/); sem as
// variáveis SAMAUMA_* no ambiente, o release sai com a chave de debug (só dev).
const { withAppBuildGradle } = require('expo/config-plugins');

const BLOCO_ASSINATURA = `        release {
            if (System.getenv('SAMAUMA_KEYSTORE')) {
                storeFile file(System.getenv('SAMAUMA_KEYSTORE'))
                storePassword System.getenv('SAMAUMA_KEYSTORE_SENHA')
                keyAlias System.getenv('SAMAUMA_KEY_ALIAS') ?: 'samauma'
                keyPassword System.getenv('SAMAUMA_KEY_SENHA') ?: System.getenv('SAMAUMA_KEYSTORE_SENHA')
            }
        }`;

function injetarAssinatura(conteudo) {
  if (conteudo.includes('SAMAUMA_KEYSTORE')) return conteudo; // já aplicado

  const marcaConfigs = `        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }`;
  if (!conteudo.includes(marcaConfigs)) {
    throw new Error('assinatura-release: bloco signingConfigs.debug não encontrado no build.gradle');
  }
  conteudo = conteudo.replace(marcaConfigs, `${marcaConfigs}\n${BLOCO_ASSINATURA}`);

  const marcaRelease = 'signingConfig signingConfigs.debug\n            def enableShrinkResources';
  if (!conteudo.includes(marcaRelease)) {
    throw new Error('assinatura-release: buildTypes.release não encontrado no build.gradle');
  }
  return conteudo.replace(
    marcaRelease,
    "signingConfig System.getenv('SAMAUMA_KEYSTORE') ? signingConfigs.release : signingConfigs.debug\n            def enableShrinkResources"
  );
}

module.exports = function assinaturaRelease(config) {
  return withAppBuildGradle(config, (configuracao) => {
    configuracao.modResults.contents = injetarAssinatura(configuracao.modResults.contents);
    return configuracao;
  });
};
