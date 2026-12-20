// Régua da situação do CAR (16/09): status decide, e dentro de "ativo" a
// condição da análise separa o validado do que só foi declarado.
import { situacaoDoImovel } from './recorte';

describe('situacaoDoImovel', () => {
  it('lê o status antes da condição', () => {
    expect(situacaoDoImovel('CA', 'Analisado sem pendências')).toBe('cancelado');
    expect(situacaoDoImovel('SU', 'Aguardando análise')).toBe('suspenso');
    expect(situacaoDoImovel('PE', 'Analisado sem pendências')).toBe('pendente');
  });
  it('ativo vira validado só com análise sem pendência ou em conformidade', () => {
    expect(situacaoDoImovel('AT', 'Analisado sem pendências')).toBe('validado');
    expect(situacaoDoImovel('AT', 'Analisado, em conformidade com a Lei nº 12.651/2012')).toBe('validado');
    expect(situacaoDoImovel('AT', 'Aguardando análise')).toBe('ativo');
    expect(situacaoDoImovel('AT', 'Analisado, aguardando atendimento a notificação')).toBe('ativo');
  });
  it('não inventa situação para dado ausente', () => {
    expect(situacaoDoImovel(null, null)).toBe('desconhecido');
    expect(situacaoDoImovel('XX', '')).toBe('desconhecido');
  });
});
