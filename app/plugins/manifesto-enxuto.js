// Config plugin: tira do manifesto final as permissões que nenhuma linha deste
// produto usa, e que entram sozinhas pela porta dos fundos.
//
// De onde elas vêm: o `expo-dev-client` (e com ele o `expo-dev-launcher` e o
// `expo-dev-menu`) é dependência normal do projeto, e o merge de manifesto do
// Android soma as permissões de TODA biblioteca ligada, inclusive no release.
// Conferido em 24/08 no AAB: `expo/modules/devlauncher` e `expo/modules/devmenu`
// aparecem no dex, e o manifesto trazia SYSTEM_ALERT_WINDOW e DUMP.
//
// Por que importa: SYSTEM_ALERT_WINDOW é "desenhar sobre outros aplicativos".
// É permissão sensível, aparece para quem instala e é o tipo de coisa que a
// revisão da Play pergunta. Num aplicativo de fiscalização que não desenha
// sobre nada, não existe resposta boa para essa pergunta. DUMP é permissão de
// sistema, nunca concedida a aplicativo comum: é só sujeira.
//
// ⚠ Isto limpa o MANIFESTO, não o binário: as classes do dev launcher seguem
// no dex. Tirá-las de lá é outro trabalho (excluir o módulo do autolinking no
// release), e tem o risco de levar junto o dev client que sustenta o ciclo de
// trabalho de interface. Permissão é o que o usuário e a revisão veem; o peso
// morto fica para depois.
const { withAndroidManifest } = require('expo/config-plugins');

// `tools:node="remove"` é a instrução do merge de manifesto do Android: em vez
// de declarar a permissão, declara que ela deve sair do resultado final, mesmo
// que uma biblioteca peça.
const A_REMOVER = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.DUMP',
];

module.exports = function manifestoEnxuto(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifesto = cfg.modResults.manifest;

    // sem o namespace declarado, `tools:node` é atributo desconhecido e o
    // merge falha em vez de remover
    manifesto.$ = manifesto.$ || {};
    manifesto.$['xmlns:tools'] = 'http://schemas.android.com/tools';

    manifesto['uses-permission'] = manifesto['uses-permission'] || [];

    for (const nome of A_REMOVER) {
      const existente = manifesto['uses-permission'].find(
        (p) => p.$ && p.$['android:name'] === nome
      );
      if (existente) {
        existente.$['tools:node'] = 'remove';
      } else {
        manifesto['uses-permission'].push({
          $: { 'android:name': nome, 'tools:node': 'remove' },
        });
      }
    }

    return cfg;
  });
};
