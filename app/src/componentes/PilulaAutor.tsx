// Quem abriu a ocorrência, numa pílula (versão C do simulador de autoria,
// escolhida pelo Flávio em 03/12/2026: entregas-sumauma/10-contas-e-acesso).
// Um nome só por ocorrência: quem abriu (decisão da F2). "Você" em
// verde-limão destaca o que é do próprio fiscal.
//
// Nome longo não estoura o cartão em três camadas: `nomeCurto` (primeiro e
// último nome, ou inicial), largura máxima com reticências, e o rodapé que
// quebra linha, que põe a pílula embaixo do estado de envio quando a fonte do
// sistema está no máximo. O nome inteiro vai para o leitor de tela.
import { StyleSheet, Text, View } from 'react-native';

import { nomeCurto } from '../nomes';
import { cores, raio, tipografia } from '../tema';

interface Props {
  /** Nome de quem abriu; nulo quando é o próprio fiscal. */
  nome: string | null | undefined;
  testID?: string;
}

export default function PilulaAutor({ nome, testID }: Props) {
  const eu = !nome;
  const texto = eu ? 'Você' : nomeCurto(nome) || 'Colega';
  return (
    <View
      style={[estilos.pilula, eu && estilos.eu]}
      accessible
      accessibilityLabel={eu ? 'Aberta por você' : `Aberta por ${nome}`}
      testID={testID}
    >
      <Text style={[estilos.texto, eu && estilos.textoEu]} numberOfLines={1} ellipsizeMode="tail">
        {texto}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  pilula: {
    maxWidth: '62%',
    flexShrink: 1,
    borderRadius: raio.total,
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: cores.superficieBaixa,
  },
  eu: { backgroundColor: cores.chamada },
  texto: { ...tipografia.rotuloP, fontSize: 13, color: cores.sobreSuperficie },
  textoEu: { color: cores.sobreChamada },
});
