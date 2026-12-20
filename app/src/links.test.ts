// O link da política de privacidade não é enfeite: é exigência da Play para
// aplicativo que toca dado pessoal, e some sem fazer barulho numa refatoração
// da tela de Ajustes. Mesma disciplina de `margens.test.ts`, que varre as
// telas e falha quando uma para de usar `useEspacoInferior`.
import { readFileSync } from 'fs';
import { join } from 'path';

import { POLITICA_DE_PRIVACIDADE, TERMOS_DE_USO } from './links';

describe('política de privacidade', () => {
  it('é um endereço https, que é o que a Play aceita', () => {
    expect(POLITICA_DE_PRIVACIDADE).toMatch(/^https:\/\//);
  });

  it('aponta para a página que a web publica', () => {
    expect(POLITICA_DE_PRIVACIDADE).toContain('/privacidade');
  });

  it('está alcançável pela tela de Ajustes', () => {
    const tela = readFileSync(join(__dirname, 'telas', 'TelaAjustes.tsx'), 'utf8');
    expect(tela).toContain('POLITICA_DE_PRIVACIDADE');
    expect(tela).toContain('testID="link-privacidade"');
  });
});

describe('termos de uso', () => {
  it('é um endereço https da página que a web publica', () => {
    expect(TERMOS_DE_USO).toMatch(/^https:\/\/.*\/termos$/);
  });

  it('aparece no login, que é onde se concorda, e nos Ajustes, onde se relê', () => {
    const login = readFileSync(join(__dirname, 'telas', 'TelaLogin.tsx'), 'utf8');
    expect(login).toContain('TERMOS_DE_USO');
    expect(login).toContain('POLITICA_DE_PRIVACIDADE');
    const ajustes = readFileSync(join(__dirname, 'telas', 'TelaAjustes.tsx'), 'utf8');
    expect(ajustes).toContain('testID="link-termos"');
  });
});
