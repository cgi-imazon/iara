import {
  azimuteGraus,
  centroide,
  comprimentoTrilhaMetros,
  distanciaMetros,
  formatarCoordenada,
  formatarDistancia,
  formatarLatitude,
  rumoCardinal,
} from './geo';

describe('distanciaMetros', () => {
  it('1 grau de longitude no equador tem ~111,2 km', () => {
    const d = distanciaMetros(0, -47, 0, -48);
    expect(d).toBeGreaterThan(111000);
    expect(d).toBeLessThan(111500);
  });

  it('mesmo ponto dá zero', () => {
    expect(distanciaMetros(-2.9959, -47.3556, -2.9959, -47.3556)).toBe(0);
  });
});

describe('azimuteGraus', () => {
  it('norte é 0, leste é 90, sul é 180, oeste é 270', () => {
    expect(Math.round(azimuteGraus(-3, -47, -2, -47))).toBe(0);
    expect(Math.round(azimuteGraus(0, -47, 0, -46))).toBe(90);
    expect(Math.round(azimuteGraus(-2, -47, -3, -47))).toBe(180);
    expect(Math.round(azimuteGraus(0, -46, 0, -47))).toBe(270);
  });
});

describe('rumoCardinal', () => {
  it('mapeia os 8 rumos', () => {
    expect(rumoCardinal(0)).toBe('N');
    expect(rumoCardinal(45)).toBe('NE');
    expect(rumoCardinal(128)).toBe('SE');
    expect(rumoCardinal(359)).toBe('N');
  });
});

describe('formatarDistancia', () => {
  it('metros abaixo de 1 km; km com vírgula acima', () => {
    expect(formatarDistancia(480)).toBe('480 m');
    expect(formatarDistancia(1520)).toBe('1,5 km');
  });
});

describe('comprimentoTrilhaMetros', () => {
  it('soma os trechos da trilha', () => {
    const comprimento = comprimentoTrilhaMetros([
      [-47.0, 0, 1],
      [-47.01, 0, 2],
      [-47.02, 0, 3],
    ]);
    expect(comprimento).toBeGreaterThan(2200);
    expect(comprimento).toBeLessThan(2260);
  });
});

describe('centroide', () => {
  it('centro de um quadrado', () => {
    const ponto = centroide({
      type: 'Polygon',
      coordinates: [
        [
          [-47, -3],
          [-46, -3],
          [-46, -2],
          [-47, -2],
          [-47, -3],
        ],
      ],
    });
    expect(ponto?.lon).toBeCloseTo(-46.6, 1);
    expect(ponto?.lat).toBeCloseTo(-2.6, 1);
  });
});

describe('formatarCoordenada', () => {
  it('escreve em graus, minutos e segundos com o hemisfério em letra', () => {
    // Paragominas, o município do piloto
    expect(formatarCoordenada(-2.99, -47.35)).toBe('2°59\'24"S 47°21\'00"O');
  });

  it('usa N e L no hemisfério positivo', () => {
    expect(formatarCoordenada(10.5, 20.25)).toBe('10°30\'00"N 20°15\'00"L');
  });

  it('não deixa 60 segundos aparecerem: sobe para o minuto', () => {
    // 1,499999° são 1°29'59,996", que arredondado viraria 1°29'60"
    expect(formatarLatitude(1.499999)).toBe('1°30\'00"N');
  });

  it('sobe também o grau quando o minuto fecha em 60', () => {
    expect(formatarLatitude(1.999999)).toBe('2°00\'00"N');
  });

  it('trata o zero como hemisfério positivo, sem sinal', () => {
    expect(formatarCoordenada(0, 0)).toBe('0°00\'00"N 0°00\'00"L');
  });
});
