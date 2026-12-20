// Os modelos fixos das secretarias desta instalação: o papel de cada uma,
// recriado à mão, e qual código IBGE usa qual. Começa vazio.
//
// Para pôr o papel da sua secretaria:
//   1. copie ../exemplo.ts para esta pasta (ex.: `minha-cidade.ts`) e recrie
//      nele o seu documento oficial, medida a medida (ver ../LEIA-ME.md);
//   2. registre abaixo, em MODELOS_DOS_MUNICIPIOS e em MODELO_DO_MUNICIPIO
//      (o código IBGE do município do órgão, `tenant.cod_municipio_ibge`);
//   3. confira com `npx tsc -b` e `npm test` (o teste gera o .docx de todo
//      modelo registrado).
//
// Sem modelo registrado, a secretaria usa o modelo enviado pela tela de
// relatórios (caminho genérico).

import type { Modelo } from '../tipos.ts'
import type { Entrada, FotoEntrada } from '../resolver.ts'

export const MODELOS_DOS_MUNICIPIOS: Record<string, Modelo> = {}

/** Código IBGE do município do órgão para o id do modelo. */
export const MODELO_DO_MUNICIPIO: Record<string, string> = {}

/** Prévia (`previa-modelos.html`): dados fictícios próprios de um modelo,
 *  quando os genéricos de `../ficticio.ts` não servem. */
export const ENTRADAS_DA_PREVIA: Record<string, (fotos: FotoEntrada[]) => Entrada> = {}

/** Prévia: variantes de um modelo que não entram no registro. */
export const VARIANTES_DA_PREVIA: Record<string, Modelo> = {}
