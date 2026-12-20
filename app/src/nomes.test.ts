import { nomeCurto } from './nomes';

it('primeiro e último nome; longo vira inicial; ligação não conta', () => {
  expect(nomeCurto('Ana Souza')).toBe('Ana Souza');
  expect(nomeCurto('Maria das Graças Conceição da Silva')).toBe('Maria Silva');
  expect(nomeCurto('Raimundo Nonato Albuquerque')).toBe('Raimundo A.');
  expect(nomeCurto('Flávio')).toBe('Flávio');
  expect(nomeCurto('  ')).toBe('');
  expect(nomeCurto(null)).toBe('');
});
