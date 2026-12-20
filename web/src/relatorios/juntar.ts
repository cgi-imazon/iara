import type { Campo } from './tipos.ts'

/** Os candidatos que vão ao banco. A IA acrescenta candidatos no servidor
 *  (`registrar_leitura_ia`, sempre no FIM da lista); uma aba que leu o campo
 *  antes disso tem a lista velha, e gravar a lista dela apagava a leitura paga
 *  (revisão de 20/10/2026, QA-01). Se a lista do servidor começa igual à da aba
 *  e é maior, vale a do servidor; `escolhido` é índice e continua apontando
 *  para o mesmo candidato. Qualquer outra diferença é escolha da aba, e vale a
 *  da aba, como antes. */
export function juntarCandidatos(daAba: Campo['candidatos'], doServidor?: Campo['candidatos'] | null): Campo['candidatos'] {
  const s = doServidor ?? []
  if (s.length > daAba.length && daAba.every((k, i) => k.valor === s[i]?.valor)) return s
  return daAba
}
