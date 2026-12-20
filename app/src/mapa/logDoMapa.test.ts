import { ehFalhaDeTile } from './logDoMapa';

it('falha de tile pela rede é rotina; o resto continua erro', () => {
  expect(
    ehFalhaDeTile(
      '[Style]: Failed to load tile 8/94/131=>8 for source satelite: Content-Length (15664) and stream length (14893) disagree'
    )
  ).toBe(true);
  expect(
    ehFalhaDeTile(
      'Request failed due to a permanent error: Content-Length (15664) and stream length (14893) disagree'
    )
  ).toBe(true);
  expect(
    ehFalhaDeTile('[Style]: Failed to load glyph range 0-255 for font stack Open Sans Bold')
  ).toBe(false);
});
