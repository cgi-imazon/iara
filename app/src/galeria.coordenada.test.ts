import { coordenadaDoExif } from './galeria';

// O bug que estes testes prendem: o Android devolve GPSLatitude 0 e
// GPSLongitude 0 para foto SEM GPS, em vez de omitir as chaves. A foto entrava
// como evidência com coordenada 0,0 e procedência `exif`, ou seja, o app
// afirmava que a câmera gravou aquele lugar.
describe('coordenadaDoExif', () => {
  it('aplica o hemisfério: foto do Pará não vira hemisfério norte', () => {
    expect(
      coordenadaDoExif({
        GPSLatitude: 3.046398,
        GPSLatitudeRef: 'S',
        GPSLongitude: 48.690242,
        GPSLongitudeRef: 'W',
      }),
    ).toEqual({ lat: -3.046398, lon: -48.690242 });
  });

  it('recusa o par 0,0, que é campo vazio do Android e não lugar', () => {
    expect(
      coordenadaDoExif({
        GPSLatitude: 0,
        GPSLatitudeRef: 'N',
        GPSLongitude: 0,
        GPSLongitudeRef: 'E',
      }),
    ).toEqual({ lat: null, lon: null });
  });

  it('recusa 0,0 também quando a referência vem em sul e oeste', () => {
    // -0 e 0 são o mesmo número em JavaScript: a comparação tem que pegar os dois.
    expect(
      coordenadaDoExif({
        GPSLatitude: 0,
        GPSLatitudeRef: 'S',
        GPSLongitude: 0,
        GPSLongitudeRef: 'W',
      }),
    ).toEqual({ lat: null, lon: null });
  });

  it('aceita latitude zero quando a longitude é real: o equador corta o Pará', () => {
    expect(
      coordenadaDoExif({
        GPSLatitude: 0,
        GPSLatitudeRef: 'N',
        GPSLongitude: 51.07,
        GPSLongitudeRef: 'W',
      }),
    ).toEqual({ lat: 0, lon: -51.07 });
  });

  it('aceita longitude zero quando a latitude é real: Greenwich existe', () => {
    expect(
      coordenadaDoExif({
        GPSLatitude: 51.48,
        GPSLatitudeRef: 'N',
        GPSLongitude: 0,
        GPSLongitudeRef: 'E',
      }),
    ).toEqual({ lat: 51.48, lon: 0 });
  });

  it('sem EXIF, e com EXIF sem GPS, devolve nulo nos dois', () => {
    expect(coordenadaDoExif(null)).toEqual({ lat: null, lon: null });
    expect(coordenadaDoExif({ Orientation: 1 })).toEqual({ lat: null, lon: null });
  });

  it('valor não numérico não vira coordenada', () => {
    expect(
      coordenadaDoExif({ GPSLatitude: 'sem', GPSLongitude: 'nada' }),
    ).toEqual({ lat: null, lon: null });
  });
});
