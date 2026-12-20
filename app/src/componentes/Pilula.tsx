// Pílula de status. Arredondamento total é reservado a isto, a emblemas e ao
// botão de "TENTAR AGORA", para nunca ser confundida com um botão comum.
import { StyleSheet, Text, View, ViewStyle } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from './Icone';

export type TomPilula = 'neutro' | 'atencao' | 'sucesso' | 'erro' | 'verde';

interface Props {
  texto: string;
  tom?: TomPilula;
  icone?: NomeIcone;
  caixaAlta?: boolean;
  style?: ViewStyle;
  testID?: string;
}

const TONS: Record<TomPilula, { cor: string; fundo: string; borda: string }> = {
  neutro: {
    cor: cores.sobreSuperficieVariante,
    fundo: cores.superficieBaixa,
    borda: cores.contorno,
  },
  // terracota: fila guardada no aparelho
  atencao: {
    cor: cores.sobreSecundariaContainer,
    fundo: cores.secundariaContainer,
    borda: cores.secundariaContainerBorda,
  },
  // verde claro: subindo agora
  verde: {
    cor: cores.sobrePrimariaContainer,
    fundo: cores.primariaContainer,
    borda: cores.primariaContainerBorda,
  },
  // verde profundo em contorno: confirmado no servidor
  sucesso: {
    cor: cores.primariaProfunda,
    fundo: cores.superficieBaixa,
    borda: cores.primariaProfunda,
  },
  // tijolo sólido: falhou. É o único estado que grita.
  erro: { cor: cores.sobreErro, fundo: cores.erro, borda: cores.erro },
};

export default function Pilula({
  texto,
  tom = 'neutro',
  icone,
  caixaAlta = true,
  style,
  testID,
}: Props) {
  const paleta = TONS[tom];
  return (
    <View
      testID={testID}
      style={[
        estilos.pilula,
        { backgroundColor: paleta.fundo, borderColor: paleta.borda },
        style,
      ]}
    >
      {icone ? <Icone nome={icone} cor={paleta.cor} tamanho={16} /> : null}
      <Text
        style={[caixaAlta ? estilos.texto : estilos.textoNormal, { color: paleta.cor }]}
        numberOfLines={2}
      >
        {texto}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  pilula: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: raio.total,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 8,
    flexShrink: 1,
  },
  texto: { ...tipografia.pilula, flexShrink: 1 },
  textoNormal: { ...tipografia.rotuloP, flexShrink: 1 },
});
