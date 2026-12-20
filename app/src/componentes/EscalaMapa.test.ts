// A régua sai dos LIMITES que o mapa informa, e não do zoom por fórmula: a
// fórmula depende de tamanho de tile e densidade de tela, e erra em silêncio.
import { calcularEscala } from './EscalaMapa';

// Em Paragominas (perto do equador), 1 grau de longitude é ~111 km.
const UM_GRAU: [number, number, number, number] = [-47.5, -3.5, -46.5, -2.5];

describe('escala do mapa', () => {
  it('escolhe uma distância redonda que cabe na barra', () => {
    const escala = calcularEscala(UM_GRAU, 400);
    expect(escala).not.toBeNull();
    // 111 km em 400 dp dá ~278 m/dp; a maior redonda que cabe em 96 dp é 20 km
    expect(escala!.rotulo).toBe('20 km');
    expect(escala!.larguraDp).toBeLessThanOrEqual(96);
  });

  it('em zoom de quintal, a régua desce para metros', () => {
    const quarteirao: [number, number, number, number] = [-47.5, -3.5, -47.4955, -3.4955];
    const escala = calcularEscala(quarteirao, 400);
    expect(escala!.rotulo).toMatch(/ m$/);
  });

  it('largura de tela inválida não vira régua torta', () => {
    expect(calcularEscala(UM_GRAU, 0)).toBeNull();
  });

  it('o rótulo em quilômetros usa vírgula, como todo número do aplicativo', () => {
    const escala = calcularEscala([-47.5, -3.5, -47.47, -3.47], 400);
    expect(escala!.rotulo).not.toMatch(/\./);
  });
});
