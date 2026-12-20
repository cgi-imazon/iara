// Vocabulário oficial de sincronização (CLAUDE.md): sempre estas palavras.
// Nunca escrever "Pendente" nem "Sincronizado" no lugar delas.
//
// A pílula do canvas Orvalho da Mata desenha o rótulo em caixa alta; a
// capitalização das palavras fica como o CLAUDE.md fixou, para quando o mesmo
// rótulo aparecer fora da pílula (título de seção, menu lateral, ajustes).
import type { StatusSync } from '../bd/ocorrencias';
import Pilula, { TomPilula } from './Pilula';
import type { NomeIcone } from './Icone';
import { cores } from '../tema';

export const APRESENTACAO_SYNC: Record<
  StatusSync,
  { texto: string; tom: TomPilula; icone: NomeIcone; cor: string }
> = {
  pendente: { texto: 'No Aparelho', tom: 'atencao', icone: 'sd_card', cor: cores.secundaria },
  enviando: { texto: 'Enviando...', tom: 'verde', icone: 'cloud_sync', cor: cores.primariaEscura },
  sincronizado: { texto: 'No Servidor', tom: 'sucesso', icone: 'cloud_done', cor: cores.primariaProfunda },
  falha: { texto: 'Falhou', tom: 'erro', icone: 'error', cor: cores.erro },
};

export function ChipSync({ status }: { status: StatusSync }) {
  const a = APRESENTACAO_SYNC[status];
  return <Pilula texto={a.texto} tom={a.tom} icone={a.icone} />;
}
