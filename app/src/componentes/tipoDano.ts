// Como cada tipo de dano se apresenta: palavra, ícone e cor.
//
// A cor aqui identifica O CRIME, e é a única linguagem de cor do cartão que faz
// isso. O estado de envio usa outra linguagem, sempre verde e graduada (ver
// EtapasSync): se as duas usassem a mesma escala, terracota de "desmatamento"
// e terracota de "no aparelho" se confundiriam no mesmo cartão.
//
// Por isso nenhum tipo é verde, e o tijolo da queimada só colide com o vermelho
// da falha em um caso, que vem sempre acompanhado da palavra "Falhou".
//
// ⚠ Os seis valores são EXATAMENTE o enum `tipo_dano` do servidor (migração
// 0044). Até 23/08 o aplicativo oferecia três e jogava garimpo e exploração
// madeireira em `campos_extras.tipo_outro`, por causa de um comentário que
// dizia que o enum tinha três valores. Não tinha: tinha estes seis desde
// sempre, e o dado nascia mal classificado, sem chance de filtro na web.
// Tipo novo aqui exige `alter type` no servidor, que é migração com deploy
// coordenado; o que não couber nos seis continua indo em `tipo_outro`.
import { cores } from '../tema';
import type { NomeIcone } from './Icone';

export type TipoDano =
  | 'desmatamento'
  | 'queimada'
  | 'exploracao_madeireira'
  | 'mineracao'
  | 'ocupacao_irregular'
  | 'outro';

export const APRESENTACAO_TIPO: Record<
  TipoDano,
  { rotulo: string; icone: NomeIcone; cor: string }
> = {
  // terra exposta
  desmatamento: { rotulo: 'Desmatamento', icone: 'forest', cor: cores.categoria },
  // fogo
  queimada: { rotulo: 'Queimada', icone: 'local_fire_department', cor: cores.categoria },
  // tronco cortado: madeira em pé que virou madeira deitada
  exploracao_madeireira: {
    rotulo: 'Exploração madeireira',
    icone: 'carpenter',
    cor: cores.categoria,
  },
  // terra revolvida: é assim que o garimpo aparece de cima
  mineracao: {
    rotulo: 'Mineração',
    icone: 'landslide',
    cor: cores.categoria,
  },
  // aglomerado de casas onde não devia haver
  ocupacao_irregular: {
    rotulo: 'Ocupação irregular',
    icone: 'holiday_village',
    cor: cores.categoria,
  },
  // sem cor própria: o que não se nomeou não ganha destaque
  outro: { rotulo: 'Outro', icone: 'report_problem', cor: cores.sobreSuperficieVariante },
};
