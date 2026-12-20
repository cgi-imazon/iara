// Variante do aplicativo por variável de ambiente, para dev e estável coexistirem
// no mesmo aparelho (pedido do Guilherme, 17/09).
//
//   APP_VARIANT=dev  -> "Iara Dev", o identificador do app.json + ".dev"
//   (sem variável)   -> "Iara", exatamente como o app.json
//
// O identificador manda em tudo que o iOS e o Android isolam por aplicativo:
// SQLite, secure store, permissões e ícone na tela. Duas variantes, dois dados.
// A pasta ios/ é gerada (prebuild); trocar de variante exige regenerar com
// --clean, o que o script rodar-teste-branch.sh já faz quando precisa.
const base = require('./app.json');

module.exports = () => {
  const expo = JSON.parse(JSON.stringify(base.expo));
  if (process.env.APP_VARIANT === 'dev') {
    expo.name = 'Iara Dev';
    expo.ios.bundleIdentifier = `${base.expo.ios.bundleIdentifier}.dev`;
    expo.android.package = `${base.expo.android.package}.dev`;
    // Faixa vermelha "DEV" no ícone, para não confundir com o estável na tela.
    expo.icon = './assets/icon-dev.png';
    expo.android.adaptiveIcon.foregroundImage = './assets/android-icon-foreground-dev.png';
  }
  return { expo };
};
