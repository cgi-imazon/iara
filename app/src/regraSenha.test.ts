import { erroDoAuth, problemaDaSenha } from './regraSenha';

describe('problemaDaSenha', () => {
  it('cobra 8 caracteres, maiúscula, minúscula e número, e as duas iguais', () => {
    expect(problemaDaSenha('abc123', 'abc123')).toMatch(/8 caracteres/);
    expect(problemaDaSenha('abcdefgh', 'abcdefgh')).toMatch(/maiúscula/);
    expect(problemaDaSenha('12345678', '12345678')).toMatch(/maiúscula/);
    expect(problemaDaSenha('mata2026', 'mata2026')).toMatch(/maiúscula/);
    expect(problemaDaSenha('MATA2026', 'MATA2026')).toMatch(/minúscula/);
    expect(problemaDaSenha('Mata2026', 'Mata2027')).toMatch(/não são iguais/);
    expect(problemaDaSenha('Mata2026', 'Mata2026')).toBeNull();
  });
});

describe('erroDoAuth', () => {
  it('traduz as recusas que a pessoa provoca', () => {
    expect(erroDoAuth('New password should be different from the old password.')).toMatch(
      /diferente/
    );
    expect(
      erroDoAuth('Password is known to be weak and easy to guess, please choose a different one.')
    ).toMatch(/vazadas/);
    expect(erroDoAuth('Password should be at least 8 characters.')).toMatch(/fraca/);
  });
});
