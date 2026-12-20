// Barramento mínimo de eventos locais do aplicativo. Existe por um motivo só:
// o banco do aparelho é a verdade, e quem escreve nele (a captura, a ficha, a
// sincronização) quase nunca é quem mostra o resultado na tela.
//
// Sem isto, a lista de ocorrências só descobria que a fila subiu quando o
// fiscal saía da tela e voltava: os cartões ficavam "No Aparelho" com o
// registro já confirmado no servidor. `useFocusEffect` recarrega ao FOCAR, e
// ficar parado olhando a tela não é focar de novo.
//
// De propósito não é EventEmitter do Node nem biblioteca: são poucos eventos, e
// o que importa é que a assinatura devolva o cancelamento, para nenhuma tela
// desmontada continuar recarregando em segundo plano.

import { useEffect } from 'react';

export type EventoLocal =
  // algo entrou ou saiu da fila de sincronização (captura, ficha, exclusão)
  | 'fila-mudou'
  // o motor de sincronização mexeu no estado das entidades (enviando, no
  // servidor, falhou): quem desenha estado de envio precisa reler o banco
  | 'sync-mudou'
  // a identidade em cache mudou (troca de município em Ajustes): quem mostra
  // órgão ou tenant precisa reler a sessão
  | 'sessao-mudou'
  // o fiscal saiu do detalhe de uma ocorrência que ganhou registro novo
  // durante a visita: a lista confirma com o aviso rápido "Ocorrência salva".
  // É a única resposta que ele tem de que voltar não perdeu nada, e por isso
  // ela nasce de quem SAIU da tela, não de quem escreveu no banco
  | 'ocorrencia-salva';

const ouvintes: Record<EventoLocal, Set<() => void>> = {
  'fila-mudou': new Set(),
  'sync-mudou': new Set(),
  'sessao-mudou': new Set(),
  'ocorrencia-salva': new Set(),
};

export function assinar(evento: EventoLocal, ouvinte: () => void): () => void {
  ouvintes[evento].add(ouvinte);
  return () => {
    ouvintes[evento].delete(ouvinte);
  };
}

export function emitir(evento: EventoLocal): void {
  for (const ouvinte of [...ouvintes[evento]]) {
    try {
      ouvinte();
    } catch {
      // ouvinte quebrado não pode derrubar quem emitiu: o emissor costuma ser
      // uma escrita no banco no meio do campo
    }
  }
}

// Só para testes: garante que nenhuma assinatura vaze de um caso para o outro.
export function __limparOuvintes(): void {
  for (const conjunto of Object.values(ouvintes)) conjunto.clear();
}

// Açúcar para as telas: recarrega quando o evento acontece e cancela sozinho ao
// desmontar. `aoAcontecer` precisa ser estável (useCallback), como em qualquer
// efeito.
export function useEventoLocal(evento: EventoLocal, aoAcontecer: () => void): void {
  useEffect(() => assinar(evento, aoAcontecer), [evento, aoAcontecer]);
}
