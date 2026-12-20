// Os tipos de ocorrência que o fiscal pode escolher: os três da V1 mais os que
// ele mesmo criou.
//
// Por que existe: nem os seis valores do enum do servidor cobrem o município.
// Paragominas tem transporte de madeira sem documento, que não é nenhum dos
// seis; e "Outro" sozinho é o campo onde a informação morre, porque ninguém
// consegue filtrar por "outro".
//
// ⚠ Garimpo e exploração madeireira SAÍRAM daqui em 23/08: os dois existem no
// enum do servidor (`mineracao`, `exploracao_madeireira`) e viravam texto
// livre à toa, por causa de um comentário errado no código.
//
// O que se escreve uma vez vira opção nas próximas ocorrências. É catálogo
// local, do aparelho: não entra na fila de sincronização, porque é vocabulário
// de trabalho e não evidência. O nome escolhido sobe junto com a constatação
// que o usa, dentro de `campos_extras.tipo_outro`, e é lá que a web vai
// encontrá-lo quando for hora de consolidar o vocabulário no servidor.
import { BancoLocal, obterBanco } from './conexao';
import type { TipoDano } from '../componentes/tipoDano';

export interface TipoPersonalizado {
  nome: string;
  criado_em: string;
  usos: number;
}

/** Os seis de fábrica, que são o enum `tipo_dano` do servidor. `outro` fica por
 *  último e é o que abre o campo livre. */
export const TIPOS_DE_FABRICA: TipoDano[] = [
  'desmatamento',
  'queimada',
  'exploracao_madeireira',
  'mineracao',
  'ocupacao_irregular',
  'outro',
];

// Nome normalizado: o que separa "Garimpo", "garimpo" e "  Garimpo  " é só
// digitação, e três linhas iguais no catálogo é o começo do lixo.
export function normalizarNome(bruto: string): string {
  const limpo = bruto.trim().replace(/\s+/g, ' ');
  if (limpo === '') return '';
  return limpo[0].toLocaleUpperCase('pt-BR') + limpo.slice(1);
}

export async function listarTiposPersonalizados(banco?: BancoLocal): Promise<TipoPersonalizado[]> {
  const db = banco ?? (await obterBanco());
  // mais usados primeiro: em campo, a lista tem que começar pelo provável
  return db.getAllAsync<TipoPersonalizado>(
    'SELECT * FROM tipo_personalizado ORDER BY usos DESC, nome'
  );
}

/** Guarda o nome no catálogo (ou conta mais um uso) e devolve o nome normalizado. */
export async function registrarTipoPersonalizado(
  bruto: string,
  banco?: BancoLocal
): Promise<string> {
  const nome = normalizarNome(bruto);
  if (nome === '') return '';
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    `INSERT INTO tipo_personalizado (nome, criado_em, usos) VALUES (?, ?, 1)
     ON CONFLICT (nome) DO UPDATE SET usos = usos + 1`,
    [nome, new Date().toISOString()]
  );
  return nome;
}

/** Tira do catálogo. O que já foi gravado em constatação não muda: o tipo de
 *  uma ocorrência é o que estava escrito no dia, e não o vocabulário de hoje. */
export async function esquecerTipoPersonalizado(nome: string, banco?: BancoLocal): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync('DELETE FROM tipo_personalizado WHERE nome = ?', [nome]);
}
