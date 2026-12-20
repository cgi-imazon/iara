// Data e hora SEMPRE no fuso de Belém (UTC-3 fixo, sem horário de verão).
//
// O registro é probatório: a hora que vale é a do fato, no fuso onde o fato
// aconteceu. Quem olha de outro fuso (coordenação viajando, desenvolvimento
// nos EUA) tem que ver a MESMA hora que o fiscal viu no campo. Decisão do
// Guilherme em 04/09/2026; a web já fazia isso no carimbo do DETER.
//
// Feito à mão, sem Intl com timeZone: o ICU do Hermes no Android é reduzido e
// fuso nomeado ali é aposta, não garantia. UTC-3 fixo é aritmética.

const DESLOCAMENTO_BELEM_MS = -3 * 3_600_000;

function p(n: number): string {
  return String(n).padStart(2, '0');
}

function relogioDeBelem(iso: string | Date): Date {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  // Date deslocado para os getUTC* lerem o relógio de parede de Belém.
  return new Date(d.getTime() + DESLOCAMENTO_BELEM_MS);
}

/** dd/mm/aaaa hh:mm em Belém. */
export function dataHoraBelem(iso: string | Date): string {
  const d = relogioDeBelem(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** hh:mm em Belém. */
export function horaBelem(iso: string | Date): string {
  const d = relogioDeBelem(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** dd/mm em Belém. */
export function dataCurtaBelem(iso: string | Date): string {
  const d = relogioDeBelem(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`;
}
