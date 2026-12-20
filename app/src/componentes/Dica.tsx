// Balão de dica do onboarding (opção C, 24/08).
//
// Não é modal nem tela: mora na própria coluna do conteúdo, colado ao elemento
// que explica, com um bico apontando para ele. Modal roubaria o contexto, que é
// exatamente o que esta forma de onboarding existe para preservar.
//
// Fundo em verde profundo, e não em papel: a dica precisa se distinguir de um
// cartão da linha do tempo à primeira vista, senão o fiscal a lê como mais um
// registro. Sai da tela com "Entendi" e nunca mais volta; "pular dicas" apaga
// as três de uma vez.
//
// Sem "1 de 3": a terceira dica mora no mapa, e o fiscal pode nunca abrir
// aquela aba. Contagem que não fecha na mesma tela promete um balão que não
// vem, e isso é pior do que não numerar.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';

interface Props {
  titulo: string;
  texto: string;
  aoEntender: () => void;
  aoPular: () => void;
  /** o bico aponta para o vizinho de cima; 'nenhum' quando ela não é sobre um */
  bico?: 'cima' | 'nenhum';
  testID?: string;
}

export default function Dica({
  titulo,
  texto,
  aoEntender,
  aoPular,
  bico = 'cima',
  testID,
}: Props) {
  return (
    <View style={estilos.envelope} testID={testID}>
      {bico === 'cima' ? <View style={[estilos.bico, estilos.bicoCima]} /> : null}
      <View style={estilos.balao}>
        <Text style={estilos.titulo}>{titulo}</Text>
        <Text style={estilos.texto}>{texto}</Text>
        <View style={estilos.acoes}>
          <Pressable
            onPress={aoPular}
            accessibilityRole="button"
            accessibilityLabel="Pular as dicas"
            testID="dica-pular"
            hitSlop={8}
            style={estilos.alvoPular}
          >
            <Text style={estilos.pular}>pular dicas</Text>
          </Pressable>
          <Pressable
            onPress={aoEntender}
            accessibilityRole="button"
            testID="dica-entendi"
            style={({ pressed }) => [estilos.entendi, pressed && estilos.entendiPressionado]}
          >
            <Text style={estilos.entendiTexto}>Entendi</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const LADO_BICO = 9;

const estilos = StyleSheet.create({
  // sem margem própria: o encaixe é de quem usa. Dentro da linha do tempo ela
  // encosta no registro que explica; sobre o mapa ela ocupa a faixa do cartão
  // do alvo, e uma margem embutida desalinharia os dois
  envelope: {},
  // triângulo pela borda: no React Native não há clip-path, e o quadrado
  // rotacionado deixaria um canto do balão aparecendo por baixo
  bico: {
    width: 0,
    height: 0,
    marginLeft: 22,
    borderLeftWidth: LADO_BICO,
    borderRightWidth: LADO_BICO,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  bicoCima: { borderBottomWidth: LADO_BICO, borderBottomColor: cores.superficieInversa },
  balao: {
    backgroundColor: cores.superficieInversa,
    borderRadius: raio.grande,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
  },
  titulo: { ...tipografia.tituloSerifMini, color: cores.sobreSuperficieInversa },
  texto: {
    ...tipografia.corpoP,
    color: cores.primariaContainer,
    marginTop: 5,
  },
  acoes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  // o alvo cresce para 44 sem empurrar o texto: o padding é vertical
  alvoPular: { minHeight: 40, justifyContent: 'center', paddingRight: 12 },
  pular: { ...tipografia.rotuloP, fontSize: 13, color: cores.sobreSuperficieSuave },
  entendi: {
    minHeight: 40,
    minWidth: 104,
    paddingHorizontal: 18,
    borderRadius: raio.total,
    backgroundColor: cores.primariaContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entendiPressionado: { backgroundColor: cores.primariaContainerBorda },
  entendiTexto: { ...tipografia.rotulo, fontSize: 15, color: cores.sobrePrimariaContainer },
});
