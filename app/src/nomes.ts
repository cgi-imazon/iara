// O nome que cabe numa pílula (autoria da ocorrência, versão C escolhida pelo
// Flávio em 03/12/2026). Nome do Pará é longo ("Maria das Graças Conceição da
// Silva"), e com a fonte do sistema no máximo a pílula estouraria o cartão.
// A régua tem três degraus, e a tela ainda corta com reticências se precisar:
//   1. primeiro e último nome: "Maria Silva";
//   2. passou de 16 letras, primeiro nome e inicial do último: "Maria S.";
//   3. um nome só e comprido demais fica inteiro; quem corta é a tela.
// O nome inteiro continua no leitor de tela e no detalhe.
const LIGACOES = new Set(['da', 'das', 'de', 'do', 'dos', 'e']);
const TETO = 16;

export function nomeCurto(nome: string | null | undefined): string {
  const partes = (nome ?? '')
    .trim()
    .split(/\s+/)
    .filter((p) => p && !LIGACOES.has(p.toLowerCase()));
  if (partes.length === 0) return '';
  if (partes.length === 1) return partes[0];
  const primeiro = partes[0];
  const ultimo = partes[partes.length - 1];
  const dois = `${primeiro} ${ultimo}`;
  return dois.length <= TETO ? dois : `${primeiro} ${ultimo[0].toUpperCase()}.`;
}
