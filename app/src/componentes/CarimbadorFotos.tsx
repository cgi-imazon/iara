// Gera a CÓPIA carimbada da foto, para o que sai do aplicativo.
//
// ⚠ Relatado por Flávio, 26/08: "na hora que o usuário compartilha a foto, os
// carimbos têm de estar registrados nas fotos". Até aqui o carimbo era só
// camada de leitura do visor, e o que chegava no WhatsApp era a foto crua, sem
// lugar nem hora: para quem recebe, uma foto de mata sem coordenada não prova
// nada.
//
// ⚠ O ORIGINAL NÃO É TOCADO, e essa é a parte que não se negocia. Queimar texto
// nos pixels recodifica a imagem e muda os bytes, o que invalidaria o hash
// SHA-256 gravado na captura, que é o que sustenta a integridade da evidência.
// Então: o arquivo do processo continua cru e íntegro, e quem recebe a cópia
// recebe a foto com o carimbo dentro. É a saída que o CLAUDE.md já previa
// ("gerar uma cópia carimbada para o relatório e manter o original íntegro").
//
// Como funciona: a foto é desenhada fora da tela, no tamanho de captura, com o
// carimbo no lugar em que o fiscal o deixou, e `captureRef` devolve um arquivo
// novo. Uma de cada vez, porque capturar várias imagens grandes ao mesmo tempo
// é o caminho conhecido para o Android matar o aplicativo por memória.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, StyleSheet, Text, View } from 'react-native';

import { resolverUri } from '../arquivos';
import type { Evidencia } from '../bd/evidencias';
import { brasaoLocal } from '../mapa/recorte';
import { raio, tipografia } from '../tema';
import {
  OPACIDADE_BRASAO,
  levaBrasao,
  levaCarimbo,
  medidasDoBrasao,
  medidasDoCarimbo,
  textoDoCarimbo,
} from './VisorFoto';

// ⚠ `react-native-view-shot` é NATIVO, e por isso ele é pedido em tempo de
// execução e não no topo do arquivo. Um dev client antigo (ou um build feito
// antes de 26/08) não tem a classe nativa, e o import direto derrubaria a tela
// da ocorrência inteira por causa de uma funcionalidade que só entra em cena na
// hora de compartilhar. Sem o módulo, a foto sai CRUA: menos do que se quer,
// mas o compartilhar continua funcionando.
function capturador(): ((ref: unknown, opcoes: object) => Promise<string>) | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-view-shot').captureRef ?? null;
  } catch {
    return null;
  }
}

// Largura da cópia. 1080 é o que um celular de campo fotografa e o que o
// WhatsApp entrega sem reprocessar demais; acima disso a captura fica pesada
// sem ninguém ver diferença na tela de quem recebe.
const LARGURA_COPIA = 1080;

// Teto por foto. Passado ele, o compartilhar segue com o que já tiver: melhor
// entregar foto crua do que deixar a folha em "preparando..." para sempre.
const TETO_MS = 6000;

// ⚠ A régua do carimbo é a MESMA da tela (`medidasDoCarimbo`), aplicada à
// largura da cópia. Era aqui que a fidelidade se perdia: a tela usava letra e
// margem fixas em pixels, e a cópia usava outras proporções, então a pílula
// mudava de tamanho e, ancorada pelo canto, arrastava consigo posição, giro e
// escala. Uma régua só nos dois lados, e a cópia vira a tela ampliada.
const MEDIDAS = medidasDoCarimbo(LARGURA_COPIA);
const MEDIDAS_BRASAO = medidasDoBrasao(LARGURA_COPIA);

/** Onde o carimbo fica na cópia, a partir da fração guardada na evidência. */
export function posicaoNaCopia(
  evidencia: Evidencia,
  largura: number,
  altura: number
): { x: number; y: number; giro: number; escala: number } {
  return {
    x: (evidencia.carimbo_x ?? 0) * largura,
    y: (evidencia.carimbo_y ?? 0) * altura,
    giro: evidencia.carimbo_giro ?? 0,
    escala: evidencia.carimbo_escala ?? 1,
  };
}

/**
 * Devolve o que compartilhar: para cada evidência que leva carimbo, o caminho
 * da cópia carimbada; o resto sai como está.
 *
 * Usa-se assim: `const { carimbar, elemento } = useCarimbador()`, com
 * `{elemento}` na árvore da tela e `await carimbar(fotos)` antes de entregar
 * os arquivos ao menu do sistema.
 */
export function useCarimbador() {
  const [fila, setFila] = useState<Evidencia[]>([]);
  const [indice, setIndice] = useState(0);
  const [proporcao, setProporcao] = useState<number | null>(null);
  const quadro = useRef<View>(null);
  const prontas = useRef<Record<string, string>>({});
  const resolver = useRef<((mapa: Record<string, string>) => void) | null>(null);
  // Brasão do órgão na cópia (pedido de Tailândia, 04/09): baixado junto com o
  // recorte; sem arquivo, a cópia sai como sempre saiu. O original nunca leva
  // brasão nem carimbo, pelo mesmo motivo de sempre: o hash. Desde 19/10 ele
  // só entra na foto em que foi ligado no visor (`levaBrasao`), no lugar e no
  // tamanho escolhidos lá.
  const [brasao, setBrasao] = useState<string | null>(null);
  useEffect(() => {
    brasaoLocal().then(setBrasao).catch(() => setBrasao(null));
  }, []);

  const carimbar = useCallback(
    (evidencias: Evidencia[]): Promise<Record<string, string>> => {
      const carimbaveis = evidencias.filter((e) => e.uri !== '' && levaCarimbo(e));
      if (carimbaveis.length === 0 || capturador() == null) return Promise.resolve({});
      prontas.current = {};
      setProporcao(null);
      setIndice(0);
      setFila(carimbaveis);
      return new Promise((ok) => {
        resolver.current = ok;
      });
    },
    []
  );

  function terminar() {
    const mapa = prontas.current;
    setFila([]);
    setIndice(0);
    resolver.current?.(mapa);
    resolver.current = null;
  }

  // ⚠ AQUI ESTAVA O TRAVAMENTO (26/08, achado por Flávio no aparelho): o
  // "preparando..." não saía nunca. A captura esperava um SEGUNDO `onLoad` da
  // imagem, que jamais chega: o primeiro define a proporção, e mudar só o
  // estilo não recarrega a imagem. A promessa ficava pendurada para sempre, e
  // com ela a folha de compartilhar.
  //
  // Agora quem dispara a captura é este efeito, um quadro depois de a proporção
  // ser conhecida (o tempo de o layout aplicar o tamanho novo).
  useEffect(() => {
    if (fila.length === 0 || proporcao == null) return;
    // 250 ms: a altura da moldura muda quando a proporção chega, e capturar
    // antes de o layout aplicar devolve o quadro velho
    const relogio = setTimeout(() => capturarAtual(), 250);
    return () => clearTimeout(relogio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fila, indice, proporcao]);

  // ⚠ E este é o cinto de segurança: se a imagem não carregar (arquivo apagado
  // do disco, memória curta), nada dispara e o fiscal fica olhando
  // "preparando..." sem saída. Passado o teto, entrega o que tiver.
  useEffect(() => {
    if (fila.length === 0) return;
    const relogio = setTimeout(() => {
      if (resolver.current) terminar();
    }, TETO_MS * fila.length);
    return () => clearTimeout(relogio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fila]);

  async function capturarAtual() {
    const atual = fila[indice];
    if (!atual) return;
    try {
      const capturar = capturador();
      if (!capturar) throw new Error('sem view-shot neste build');
      const arquivo = await capturar(quadro, { format: 'jpg', quality: 0.9 });
      prontas.current[atual.id] = arquivo.startsWith('file://') ? arquivo : `file://${arquivo}`;
    } catch {
      // se a captura falhar, a foto vai crua: é melhor entregar sem carimbo do
      // que não entregar nada
    }
    if (indice + 1 < fila.length) {
      setProporcao(null);
      setIndice(indice + 1);
    } else {
      terminar();
    }
  }

  const atual = fila[indice] ?? null;
  const razao = proporcao ?? 3 / 4;
  const alturaCopia = LARGURA_COPIA / razao;
  const posicao = atual ? posicaoNaCopia(atual, LARGURA_COPIA, alturaCopia) : null;

  const elemento =
    atual == null ? null : (
      // Modal transparente e fora da tela: precisa estar DESENHADO para ser
      // capturado (view não montada devolve imagem vazia), e não pode piscar na
      // frente do fiscal no meio do compartilhar.
      <Modal visible transparent animationType="none" onRequestClose={() => {}}>
        <View style={estilos.foraDaTela} pointerEvents="none">
          <View
            ref={quadro}
            collapsable={false}
            style={{ width: LARGURA_COPIA, height: alturaCopia }}
          >
            <Image
              testID="foto-a-carimbar"
              source={{ uri: resolverUri(atual.uri) }}
              style={{ width: LARGURA_COPIA, height: alturaCopia }}
              // ⚠ `contain` e não `cover`: se a proporção medida errar por
              // qualquer motivo, `cover` CORTA a foto em silêncio (foi o que
              // entregou uma cópia ampliada e sem o carimbo, em 26/08).
              // Com `contain` o pior caso é sobrar tarja, e não sumir prova.
              resizeMode="contain"
              onLoad={(evento) => {
                const { width: w, height: h } = evento.nativeEvent.source;
                // só a proporção: quem captura é o efeito, um quadro depois
                setProporcao(w > 0 && h > 0 ? w / h : 3 / 4);
              }}
              onError={() => setProporcao(3 / 4)}
            />
            {brasao && levaBrasao(atual) ? (
              <Image
                testID="brasao-na-copia"
                source={{ uri: resolverUri(brasao) }}
                style={[
                  estilos.brasao,
                  {
                    opacity: OPACIDADE_BRASAO,
                    // tamanho por largura e altura, nunca `scale`: ver o visor
                    width: MEDIDAS_BRASAO.lado * (atual.brasao_escala ?? 1),
                    height: MEDIDAS_BRASAO.lado * (atual.brasao_escala ?? 1),
                    transform: [
                      { translateX: (atual.brasao_x ?? 0) * LARGURA_COPIA },
                      { translateY: (atual.brasao_y ?? 0) * alturaCopia },
                    ],
                  },
                ]}
                resizeMode="contain"
                resizeMethod="scale"
              />
            ) : null}
            {posicao ? (
              <View
                style={[
                  estilos.carimbo,
                  {
                    transform: [
                      { translateX: posicao.x },
                      { translateY: posicao.y },
                      { rotate: `${posicao.giro}deg` },
                      { scale: posicao.escala },
                    ],
                  },
                ]}
              >
                <Text style={estilos.carimboTexto} numberOfLines={1}>
                  {textoDoCarimbo(atual)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    );

  return { carimbar, elemento, carimbando: atual != null };
}

const estilos = StyleSheet.create({
  // longe da área visível: o quadro tem 1080 de largura e não cabe na tela de
  // ninguém, e ele não é para ser visto
  foraDaTela: { position: 'absolute', top: -20000, left: -20000 },
  // canto superior ESQUERDO: o carimbo mora no direito, e os dois convivem.
  // A régua é a do visor (`medidasDoBrasao`), para a cópia ser a tela ampliada.
  brasao: {
    position: 'absolute',
    top: MEDIDAS_BRASAO.margem,
    left: MEDIDAS_BRASAO.margem,
    width: MEDIDAS_BRASAO.lado,
    height: MEDIDAS_BRASAO.lado,
  },
  carimbo: {
    position: 'absolute',
    top: MEDIDAS.margem,
    right: MEDIDAS.margem,
    maxWidth: '99%',
    backgroundColor: 'rgba(35,60,49,0.78)',
    borderRadius: raio.pequeno,
    paddingHorizontal: MEDIDAS.padHorizontal,
    paddingVertical: MEDIDAS.padVertical,
  },
  carimboTexto: {
    ...tipografia.dado,
    fontSize: MEDIDAS.fonte,
    lineHeight: MEDIDAS.linha,
    color: '#ffffff',
  },
});
