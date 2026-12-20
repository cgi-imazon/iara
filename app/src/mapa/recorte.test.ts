// O aviso de recorte defasado (04/09) depende só desta régua: acima de 24h
// avisa, abaixo não. A régua é pura de propósito, para o limiar ser testável
// sem montar a tela.
import { HORAS_ATE_AVISAR_RECORTE, idadeDoRecorteHoras } from './recorte';

const AGORA = new Date('2026-09-04T12:00:00.000Z');

describe('idadeDoRecorteHoras', () => {
  it('recorte de agora tem idade zero', () => {
    expect(idadeDoRecorteHoras('2026-09-04T12:00:00.000Z', AGORA)).toBe(0);
  });

  it('recorte de ontem passa do limiar; o de hoje cedo não', () => {
    expect(idadeDoRecorteHoras('2026-09-03T11:00:00.000Z', AGORA)).toBeGreaterThan(
      HORAS_ATE_AVISAR_RECORTE
    );
    expect(idadeDoRecorteHoras('2026-09-04T06:00:00.000Z', AGORA)).toBeLessThan(
      HORAS_ATE_AVISAR_RECORTE
    );
  });

  it('carimbo ilegível conta como infinitamente velho, nunca como fresco', () => {
    expect(idadeDoRecorteHoras('nao-e-data', AGORA)).toBe(Number.POSITIVE_INFINITY);
  });
});
