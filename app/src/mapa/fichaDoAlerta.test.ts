import {
  areaHa,
  dataBR,
  diasDesde,
  etiquetaDoMotivo,
  etiquetasDoAlerta,
  idade,
  nomeDaClasse,
  notaDoCar,
} from './fichaDoAlerta';

// As frases são as de recalcular_prioridade (migração 0042), letra por letra.
const TODAS = [
  'alerta de 42 dias',
  'área grande: 51 ha',
  'o alerta está dentro de área embargada pelo IBAMA',
  'o imóvel tem embargo registrado',
  'embargo lavrado depois do alerta: pode já ter sido trabalhado',
  'imóvel já autuado 3 vez(es) antes deste alerta',
  'houve 1 autuação(ões) no imóvel depois deste alerta: pode já ter sido trabalhado',
  'cruza 2 imóveis com CAR; análise cobre o de maior sobreposição',
  'fora de imóvel com CAR',
  'atenção: há autorização de supressão vigente (SINAFLOR)',
];

describe('etiquetas do alerta', () => {
  it('cada frase do servidor vira etiqueta curta, no tom do que significa', () => {
    expect(etiquetasDoAlerta(TODAS).map((e) => [e.tom, e.texto])).toEqual([
      ['agrava', 'Dentro de embargo do IBAMA'],
      ['agrava', 'Imóvel com embargo'],
      ['feito', 'Embargado depois do alerta'],
      ['agrava', 'Autuado 3 vezes antes'],
      ['feito', '1 autuação depois'],
      ['atencao', 'Autorização SINAFLOR vigente'],
    ]);
  });

  it('idade, área e "cruza" não viram etiqueta: são campo e nota', () => {
    expect(etiquetaDoMotivo('alerta antigo: 107 dias')).toBeNull();
    expect(etiquetaDoMotivo('alerta recente: 8 dias')).toBeNull();
    expect(etiquetaDoMotivo('área de 19 ha')).toBeNull();
    expect(
      etiquetaDoMotivo('cruza 3 imóveis com CAR; análise cobre o de maior sobreposição')
    ).toBeNull();
  });

  it('a frase inteira, com plural certo, fica para o leitor de tela', () => {
    expect(etiquetaDoMotivo('imóvel já autuado 1 vez(es) antes deste alerta')?.frase).toBe(
      'Imóvel já autuado 1 vez antes deste alerta'
    );
    expect(
      etiquetaDoMotivo('o alerta está dentro de área embargada pela secretaria do município')?.texto
    ).toBe('Dentro de embargo da secretaria');
  });

  it('frase que ninguém previu não some: vira etiqueta neutra com o texto inteiro', () => {
    expect(etiquetaDoMotivo('algo novo do servidor')).toMatchObject({
      tom: 'contexto',
      texto: 'Algo novo do servidor',
    });
  });

  it('a nota do CAR sai da frase do "cruza"', () => {
    expect(notaDoCar(TODAS)).toBe('Cruza 2 imóveis; vale o de maior sobreposição');
    expect(notaDoCar(['fora de imóvel com CAR'])).toBeNull();
  });
});

describe('formatos da tabela', () => {
  it('classe pelo nome, como na web', () => {
    expect(nomeDaClasse('DESMATAMENTO_CR')).toBe('Desmatamento com corte raso');
    expect(nomeDaClasse('CLASSE_NOVA')).toBe('Classe nova');
    expect(nomeDaClasse(null)).toBe('Alerta');
  });

  it('área e data à brasileira', () => {
    expect(areaHa(50.51)).toBe('50,5 ha');
    expect(areaHa(19)).toBe('19 ha');
    expect(areaHa(null)).toBeNull();
    expect(dataBR('2026-10-22')).toBe('22/10/2026');
    expect(dataBR('2026-10-22T03:00:00Z')).toBe('22/10/2026');
  });

  it('idade em dias de calendário', () => {
    const hoje = new Date(2026, 11, 3, 1, 30);
    expect(diasDesde('2026-10-22', hoje)).toBe(42);
    expect(idade(diasDesde('2026-12-03', hoje))).toBe('hoje');
    expect(idade(1)).toBe('há 1 dia');
    expect(idade(107)).toBe('há 107 dias');
  });
});
