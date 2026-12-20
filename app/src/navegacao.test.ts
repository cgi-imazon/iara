// Guarda do mesmo tipo do `margens.test.ts`, e pelo mesmo motivo: a faixa de
// "sem internet" entra pela navegação, não tela a tela, porque consertar tela a
// tela é o jeito de sempre sobrar uma. A que sobra é a que o fiscal está usando
// quando o sinal cai.
//
// O que dá para garantir num teste é a disciplina: toda pilha embrulha suas
// telas com `screenLayout`, e as exceções estão declaradas por nome.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FONTE = readFileSync(join(__dirname, 'navegacao.tsx'), 'utf8');

describe('faixa de conexão na navegação', () => {
  it('toda pilha embrulha as telas com screenLayout', () => {
    const navegadores = [...FONTE.matchAll(/<(\w+)\.Navigator/g)].map((m) => m[1]);
    const pilhas = navegadores.filter((n) => n.includes('Pilha'));
    expect(pilhas.length).toBeGreaterThan(1);
    const embrulhos = FONTE.split('screenLayout=').length - 1;
    expect(embrulhos).toBe(pilhas.length);
  });

  it('as exceções são declaradas, e são só as duas conhecidas', () => {
    expect(FONTE).toMatch(/const SEM_FAIXA = \['Camera'\]/);
    expect(FONTE).toMatch(/const SEM_CABECALHO = \['MapaBase'\]/);
  });

  it('as telas da gaveta, que não estão em pilha, trazem a faixa na mão', () => {
    // Fila de envio e Ajustes são filhas diretas da gaveta: se alguém acrescentar
    // outra ali, esta conta muda e o teste cobra a faixa junto.
    const filhasDaGaveta = FONTE.split('<Gaveta.Screen').length - 1;
    const faixasNaMao = FONTE.split('<FaixaConexao />').length - 1;
    // "Abas" não conta: as telas dela vêm pelas pilhas
    expect(faixasNaMao).toBe(filhasDaGaveta - 1);
  });
});
