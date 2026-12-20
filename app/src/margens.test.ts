// Guarda contra o bug que voltou três vezes: botão nascendo embaixo da barra de
// navegação do Android, invisível e sem receber toque.
//
// Não dá para pegar isso em teste de render: no Jest as margens do sistema são
// zero, e a tela passa igual quebrada ou consertada. O que dá para garantir é a
// disciplina: toda tela chama `useEspacoInferior`, e o valor sai em algum lugar
// do layout. É teste de convenção, e é assunto de convenção mesmo: o erro é
// sempre alguém esquecer, nunca alguém calcular errado.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PASTA = join(__dirname, 'telas');

// ⚠ Só as TELAS. O `.test.tsx` que entrou em 20/09 (o do fluxo de lavrar) mora
// na mesma pasta e não é tela: cobrar dele `useEspacoInferior` fazia a suíte
// falhar por uma convenção que não se aplica a arquivo de teste.
function telas(): string[] {
  return readdirSync(PASTA).filter((a) => a.endsWith('.tsx') && !a.endsWith('.test.tsx'));
}

describe('margem inferior', () => {
  it('existe tela para conferir', () => {
    expect(telas().length).toBeGreaterThan(5);
  });

  it.each(telas())('%s pede o espaço inferior', (arquivo) => {
    const fonte = readFileSync(join(PASTA, arquivo), 'utf8');
    expect(fonte).toContain("from '../margens'");
    expect(fonte).toMatch(/useEspacoInferior\(/);
  });

  it.each(telas())('%s usa o valor que pediu, e não só calcula', (arquivo) => {
    const fonte = readFileSync(join(PASTA, arquivo), 'utf8');
    // a chamada guarda numa constante; o nome dela tem que reaparecer no JSX
    const nomes = [...fonte.matchAll(/const (\w+) = useEspacoInferior\(/g)].map((m) => m[1]);
    expect(nomes.length).toBeGreaterThan(0);
    for (const nome of nomes) {
      const usos = fonte.split(new RegExp(`\\b${nome}\\b`)).length - 1;
      // uma ocorrência é a própria declaração; precisa de pelo menos mais uma
      expect(usos).toBeGreaterThan(1);
    }
  });

  it('nenhuma tela calcula a margem por conta própria', () => {
    for (const arquivo of telas()) {
      const fonte = readFileSync(join(PASTA, arquivo), 'utf8');
      // `margens.bottom` solto foi como o bug nasceu: cada tela com a sua conta
      expect(fonte).not.toMatch(/margens\.bottom/);
    }
  });
});
