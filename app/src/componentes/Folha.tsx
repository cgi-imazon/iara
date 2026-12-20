// Folha que sobe de baixo, sem cobrir a tela inteira.
//
// Por que não é tela: o fiscal está no meio da ocorrência, olhando a linha do
// tempo, e o que ele vai fazer (escolher o que registrar, escrever a área)
// dura três segundos. Empilhar uma tela por cima para isso custa o contexto:
// ele volta e não sabe onde estava. A folha deixa a linha do tempo visível
// atrás, e o toque fora fecha.
//
// Vive num <Modal>, então a margem inferior tem que vir de `useEspacoInferior`
// com `emModal`, senão o último botão nasce embaixo da barra do Android.
import { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useEspacoInferior } from '../margens';
import { cores, espacamento, raio, tipografia } from '../tema';

interface Props {
  visivel: boolean;
  titulo: string;
  aoFechar: () => void;
  children: ReactNode;
  testID?: string;
}

export default function Folha({ visivel, titulo, aoFechar, children, testID }: Props) {
  const espacoInferior = useEspacoInferior({ emModal: true, extra: 20 });

  return (
    <Modal visible={visivel} transparent animationType="slide" onRequestClose={aoFechar}>
      <View style={estilos.fundo}>
        <Pressable style={estilos.veu} onPress={aoFechar} testID="veu-folha" />
        <View style={[estilos.folha, { paddingBottom: espacoInferior }]} testID={testID}>
          <View style={estilos.puxador} />
          <Text style={estilos.titulo}>{titulo}</Text>
          <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, justifyContent: 'flex-end' },
  veu: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(35,60,49,0.44)',
  },
  folha: {
    backgroundColor: cores.superficie,
    borderTopLeftRadius: raio.gaveta,
    borderTopRightRadius: raio.gaveta,
    // teto de 82%: a folha nunca vira tela cheia, para a linha do tempo
    // continuar aparecendo atrás e o fiscal não perder onde estava
    maxHeight: '82%',
  },
  puxador: {
    width: 40,
    height: 4,
    borderRadius: raio.total,
    backgroundColor: cores.contorno,
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 8,
  },
  titulo: {
    ...tipografia.tituloSerifP,
    color: cores.sobreSuperficie,
    paddingHorizontal: espacamento.margemTela,
    paddingBottom: 12,
  },
  conteudo: { paddingHorizontal: espacamento.margemTela, paddingTop: 2, gap: 10 },
});
