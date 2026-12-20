import { orientacaoDoExif } from './galeria';

// Orientation do EXIF é 1-8 (padrão EXIF de rotação/espelhamento). Fora dessa
// faixa, ou sem o campo, a função devolve null: o carimbo usa o giro padrão.
describe('orientacaoDoExif', () => {
  it('aceita todos os valores válidos, 1 a 8', () => {
    for (let valor = 1; valor <= 8; valor++) {
      expect(orientacaoDoExif({ Orientation: valor })).toBe(valor);
    }
  });

  it('aceita string numérica ("6")', () => {
    expect(orientacaoDoExif({ Orientation: '6' })).toBe(6);
  });

  it('aceita a chave em minúsculo quando a maiúscula não existe', () => {
    expect(orientacaoDoExif({ orientation: 3 })).toBe(3);
  });

  it('a chave maiúscula tem prioridade sobre a minúscula', () => {
    expect(orientacaoDoExif({ Orientation: 5, orientation: 2 })).toBe(5);
  });

  it('0 é fora da faixa e devolve null', () => {
    expect(orientacaoDoExif({ Orientation: 0 })).toBeNull();
  });

  it('9 é fora da faixa e devolve null', () => {
    expect(orientacaoDoExif({ Orientation: 9 })).toBeNull();
  });

  it('exif null devolve null', () => {
    expect(orientacaoDoExif(null)).toBeNull();
  });

  it('exif undefined devolve null', () => {
    expect(orientacaoDoExif(undefined)).toBeNull();
  });

  it('exif sem a chave de orientação devolve null', () => {
    expect(orientacaoDoExif({})).toBeNull();
  });

  it('valor não numérico devolve null', () => {
    expect(orientacaoDoExif({ Orientation: 'girado' })).toBeNull();
  });

  it('valor decimal (não inteiro) devolve null', () => {
    expect(orientacaoDoExif({ Orientation: 3.5 })).toBeNull();
  });

  it('valor negativo devolve null', () => {
    expect(orientacaoDoExif({ Orientation: -1 })).toBeNull();
  });
});
