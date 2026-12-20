// A faixa que diz que o aparelho está sem internet, logo abaixo do cabeçalho.
//
// Por que ela existe: em campo o fiscal registra dezenas de coisas sem sinal, e
// a única prova de que nada se perdeu era ir até a fila de envio. Quem não
// confia no aplicativo tira foto pelo aplicativo da câmera "por garantia", e aí
// a evidência nasce fora do processo, sem hash e sem coordenada.
//
// Desenho que Flávio indicou em 23/08 (modelo A com a cor do C): faixa
// LARGURA CHEIA, que empurra o conteúdo em vez de cobrir, mas em tom claro da
// paleta com filete de cor, e não em terracota sólido. Sem internet não é erro,
// é a condição normal do trabalho: berrar em vermelho ensina o fiscal a ignorar
// avisos.
//
// Ao voltar o sinal a faixa fica verde por alguns segundos e some sozinha. Uma
// faixa permanente dizendo "tem internet" seria ruído: o normal não se anuncia.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTemSinal } from '../rede';
import { cores, espacamento, tipografia } from '../tema';
import Icone from './Icone';

/** Quanto tempo o aviso verde fica na tela depois que a internet volta. */
export const SEGUNDOS_DE_VOLTA = 4;

interface Props {
  /**
   * A tela não tem cabeçalho próprio (o mapa). A faixa continua EMPURRANDO o
   * conteúdo, e não flutuando por cima: no mapa ela cobria a barra de busca,
   * que é o primeiro alvo de toque da tela. Aqui ela só precisa descontar a
   * barra de status sozinha, já que não há cabeçalho fazendo isso por ela.
   */
  semCabecalho?: boolean;
  /** Abre a fila de envio, que é o lugar onde o fiscal confere o que falta subir. */
  aoVerFila?: () => void;
}

/**
 * O que a faixa está dizendo agora, ou `null` quando ela não está na tela.
 *
 * É hook, e não estado interno, porque quem desenha por baixo precisa saber:
 * o mapa não tem cabeçalho e posiciona a barra de busca contando a barra de
 * status; com a faixa presente, esse desconto já foi feito por ela, e somar de
 * novo abre um vão.
 */
export function useAvisoDeConexao(): 'offline' | 'de-volta' | null {
  const temSinal = useTemSinal();
  const [mostrandoVolta, setMostrandoVolta] = useState(false);
  // guarda o estado anterior para saber que houve uma VOLTA, e não uma primeira
  // leitura: abrir o aplicativo com sinal não é notícia
  const anterior = useRef<boolean | null>(null);

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = temSinal;
    if (antes === false && temSinal === true) {
      setMostrandoVolta(true);
      const relogio = setTimeout(() => setMostrandoVolta(false), SEGUNDOS_DE_VOLTA * 1000);
      return () => clearTimeout(relogio);
    }
    return undefined;
  }, [temSinal]);

  // `null` é "ainda não sei": não se pisca aviso no primeiro quadro
  if (temSinal === false) return 'offline';
  return mostrandoVolta ? 'de-volta' : null;
}

export default function FaixaConexao({ semCabecalho = false, aoVerFila }: Props) {
  const aviso = useAvisoDeConexao();
  const margens = useSafeAreaInsets();

  if (!aviso) return null;

  const online = aviso === 'de-volta';

  return (
    <View
      style={[
        estilos.faixa,
        online ? estilos.faixaOnline : estilos.faixaOffline,
        semCabecalho && { paddingTop: margens.top + 8 },
      ]}
      testID={online ? 'faixa-conexao-de-volta' : 'faixa-conexao-offline'}
    >
      <Icone
        nome={online ? 'cloud_done' : 'cloud_off'}
        cor={online ? cores.primaria : cores.secundariaEscura}
        tamanho={19}
      />
      <View style={estilos.textos}>
        <Text style={estilos.titulo}>{online ? 'Internet de volta' : 'Sem internet'}</Text>
        <Text style={estilos.linha} numberOfLines={1}>
          {online
            ? 'Enviando o que ficou no aparelho.'
            : 'Salvo no aparelho, enviado quando houver sinal.'}
        </Text>
      </View>
      {!online && aoVerFila ? (
        <Pressable
          onPress={aoVerFila}
          hitSlop={8}
          accessibilityRole="button"
          testID="faixa-conexao-ver-fila"
        >
          <Text style={estilos.acao}>Ver fila</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  faixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: espacamento.margemTela,
    paddingVertical: 8,
  },
  // Só o tom claro e o ícone dizem o estado; a tarja lateral saiu (B3, 03/12:
  // nada de caixa com tarja colorida à esquerda).
  faixaOffline: { backgroundColor: cores.secundariaContainer },
  faixaOnline: { backgroundColor: cores.primariaContainer },
  textos: { flex: 1 },
  titulo: { ...tipografia.rotuloP, color: cores.sobreSuperficie },
  linha: { ...tipografia.apoio, color: cores.sobreSuperficieVariante, marginTop: 1 },
  acao: { ...tipografia.rotuloP, color: cores.secundariaEscura },
});
