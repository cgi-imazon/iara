// O ícone com a faixa DEV é só da variante de teste: o build de produção
// (sem APP_VARIANT) tem que sair com o ícone e o pacote de sempre.
const config = require('./app.config');

describe('app.config', () => {
  const antes = process.env.APP_VARIANT;
  afterEach(() => {
    if (antes === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = antes;
  });

  it('produção sai com o ícone normal e o pacote org.exemplo.iara', () => {
    delete process.env.APP_VARIANT;
    const { expo } = config();
    expect(expo.icon).toBe('./assets/icon.png');
    expect(expo.android.adaptiveIcon.foregroundImage).toBe('./assets/android-icon-foreground.png');
    expect(expo.ios.bundleIdentifier).toBe('org.exemplo.iara');
    expect(expo.android.package).toBe('org.exemplo.iara');
  });

  it('a variante dev leva a faixa DEV e o pacote org.exemplo.iara.dev', () => {
    process.env.APP_VARIANT = 'dev';
    const { expo } = config();
    expect(expo.icon).toBe('./assets/icon-dev.png');
    expect(expo.android.package).toBe('org.exemplo.iara.dev');
  });
});
