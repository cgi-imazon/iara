// O que a caixa do alerta (e do imóvel e do embargo) mostra no mapa: a forma
// escolhida em 03/12/2026, variação V2 de uxui/redesign-iara/caixa-do-alerta.html.
//
// O servidor manda os achados como FRASES (`motivos`, de recalcular_prioridade,
// migração 0042), escritas para a web. Aqui elas viram três coisas:
//   - etiqueta curta, agrupada pelo que significa (pesa contra o imóvel, pode já
//     ter sido trabalhado, atenção);
//   - campo da tabela, quando só repetem um dado (idade e área do alerta, que
//     antes apareciam duas vezes e com números diferentes);
//   - nota do CAR ("cruza 2 imóveis").
// Frase que ninguém previu não some: vira etiqueta neutra com o texto inteiro.
import type { NomeIcone } from '../componentes/Icone';

// Mesmos nomes da web (web/src/casca/camadas.ts, nomeDaClasse).
const CLASSE: Record<string, string> = {
  DESMATAMENTO_CR: 'Desmatamento com corte raso',
  DESMATAMENTO_VEG: 'Desmatamento com vegetação remanescente',
  CICATRIZ_DE_QUEIMADA: 'Cicatriz de queimada',
  DEGRADACAO: 'Degradação florestal',
  CS_DESORDENADO: 'Corte seletivo desordenado',
  CS_GEOMETRICO: 'Corte seletivo geométrico',
  MINERACAO: 'Mineração',
};

export function nomeDaClasse(classe: string | null | undefined): string {
  if (!classe) return 'Alerta';
  return maiuscula(CLASSE[classe] ?? classe.replace(/_/g, ' ').toLowerCase());
}

export function maiuscula(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// O banco escreve plural de formulário ("2 vez(es)"); a web corrige com frase().
export function plural(s: string): string {
  return s
    .replace(/(\d+) vez\(es\)/g, (_, n) => `${n} ${n === '1' ? 'vez' : 'vezes'}`)
    .replace(/(\d+) autuação\(ões\)/g, (_, n) => `${n} ${n === '1' ? 'autuação' : 'autuações'}`);
}

export type TomEtiqueta = 'agrava' | 'feito' | 'atencao' | 'contexto';

export interface Etiqueta {
  tom: TomEtiqueta;
  icone: NomeIcone;
  /** o que cabe na etiqueta */
  texto: string;
  /** a frase inteira, para o leitor de tela */
  frase: string;
}

/** null: a frase não é achado (idade, área, "cruza"), vira campo ou nota. */
export function etiquetaDoMotivo(motivo: string): Etiqueta | null {
  const m = motivo.trim();
  const frase = maiuscula(plural(m));
  let r: RegExpMatchArray | null;
  if (/^(alerta recente|alerta de|alerta antigo)\b/.test(m)) return null;
  if (/^(área grande|área de)\b/.test(m)) return null;
  if (/^cruza /.test(m)) return null;
  if ((r = m.match(/^o alerta está dentro de área embargada (.*)$/))) {
    const quem = /secretaria/.test(r[1]) ? 'da secretaria' : 'do IBAMA';
    return { tom: 'agrava', icone: 'block', texto: `Dentro de embargo ${quem}`, frase };
  }
  if (/^o imóvel tem embargo registrado/.test(m))
    return { tom: 'agrava', icone: 'block', texto: 'Imóvel com embargo', frase };
  if ((r = m.match(/^imóvel já autuado (\d+)/)))
    return { tom: 'agrava', icone: 'gavel', texto: plural(`Autuado ${r[1]} vez(es) antes`), frase };
  if (/^embargo lavrado depois do alerta/.test(m))
    return { tom: 'feito', icone: 'check', texto: 'Embargado depois do alerta', frase };
  if ((r = m.match(/^houve (\d+) autuação/)))
    return { tom: 'feito', icone: 'check', texto: plural(`${r[1]} autuação(ões) depois`), frase };
  if (/^atenção: há autorização de supressão/.test(m))
    return { tom: 'atencao', icone: 'description', texto: 'Autorização SINAFLOR vigente', frase };
  if (/^fora de imóvel com CAR/.test(m))
    return { tom: 'contexto', icone: 'place', texto: 'Fora do CAR', frase };
  return { tom: 'contexto', icone: 'info', texto: frase, frase };
}

/** As etiquetas do topo da caixa. "Fora do CAR" fica de fora: a tabela já diz. */
export function etiquetasDoAlerta(motivos: string[] | null | undefined): Etiqueta[] {
  return (motivos ?? [])
    .map(etiquetaDoMotivo)
    .filter((e): e is Etiqueta => e != null && e.texto !== 'Fora do CAR');
}

/** "cruza 2 imóveis com CAR; ..." vira nota curta embaixo do código do CAR. */
export function notaDoCar(motivos: string[] | null | undefined): string | null {
  const m = (motivos ?? []).find((x) => x.startsWith('cruza '));
  if (!m) return null;
  const n = m.match(/^cruza (\d+)/)?.[1];
  return n ? `Cruza ${n} imóveis; vale o de maior sobreposição` : maiuscula(m);
}

/** 50.51 vira "50,5 ha"; 19 vira "19 ha". */
export function areaHa(n: number | null | undefined): string | null {
  if (n == null || Number.isNaN(Number(n))) return null;
  const v = Math.round(Number(n) * 10) / 10;
  return `${String(v).replace('.', ',')} ha`;
}

/** "2026-10-22" (ou ISO com hora) vira "22/10/2026". */
export function dataBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Dias inteiros entre a data do alerta e hoje, no calendário. */
export function diasDesde(iso: string | null | undefined, hoje = new Date()): number | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const dia = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const agora = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.max(0, Math.round((agora - dia) / 86_400_000));
}

export function idade(dias: number | null): string | null {
  if (dias == null) return null;
  if (dias === 0) return 'hoje';
  return dias === 1 ? 'há 1 dia' : `há ${dias} dias`;
}

export interface LinhaDaTabela {
  rotulo: string;
  valor: string;
  /** detalhe embaixo do valor, em texto comum */
  nota?: string | null;
  /** código (CAR, número): fonte de dado */
  codigo?: boolean;
}
