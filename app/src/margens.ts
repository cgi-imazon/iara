// Margem inferior segura, num lugar só.
//
// O problema, que já mordeu três vezes: no Android a barra de navegação do
// sistema (os três botões, ou a barra de gestos) fica POR CIMA do aplicativo.
// Qualquer coisa encostada no fundo da tela nasce embaixo dela: o botão aparece
// pela metade e não recebe toque. Aconteceu com "Apagar dados do aparelho",
// depois com "Guardar no aparelho" e com "Salvar no aparelho".
//
// Corrigir tela a tela não funciona, sempre sobra uma. Por isso toda tela usa
// `useEspacoInferior()`, e `src/margens.test.ts` varre `src/telas/` e falha se
// alguma parar de usar.
//
// Duas sutilezas que fazem a conta errar em silêncio:
//
//   1. Quando a barra de abas está visível, ela já consome a margem do sistema.
//      A tela não pode somar de novo, senão sobra um vão. Daí `sobBarraDeAbas`.
//   2. `Modal` do React Native renderiza FORA da árvore do navegador, e ali o
//      contexto de margens pode chegar zerado mesmo com a barra do sistema
//      presente. Daí `emModal`, que cai para a medida da janela.
import { useSafeAreaInsets, useSafeAreaFrame } from 'react-native-safe-area-context';
import { Dimensions } from 'react-native';

interface Opcoes {
  /** A barra de abas está visível sob esta tela? Ver SEM_BARRA em BarraDeAbas. */
  sobBarraDeAbas?: boolean;
  /** O conteúdo vive dentro de um <Modal>, fora da árvore do navegador. */
  emModal?: boolean;
  /** Respiro adicional além da barra do sistema, em pixels. */
  extra?: number;
}

export function useEspacoInferior({
  sobBarraDeAbas = false,
  emModal = false,
  extra = 0,
}: Opcoes = {}): number {
  const margens = useSafeAreaInsets();
  const quadro = useSafeAreaFrame();

  if (sobBarraDeAbas) return extra;

  let base = margens.bottom;
  if (emModal) {
    // O que a janela tem de altura menos o que a área segura ocupa é o espaço
    // que o sistema reservou para as barras. Não separa topo de rodapé, então
    // serve só como piso, e nunca para diminuir o que o contexto já sabe.
    const alturaDaTela = Dimensions.get('screen').height;
    const reservado = Math.max(0, alturaDaTela - quadro.height - margens.top);
    base = Math.max(base, reservado);
  }
  return base + extra;
}
