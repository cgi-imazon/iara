// Legenda do mapa enquanto um alerta está aberto. Mesmas cores que TelaMapa
// pinta: cor sem legenda é enfeite (decisão de 21/08, igual à web).
import { StyleSheet, Text, View } from 'react-native';

import { cores, elevacao, raio, tipografia } from '../tema';

export const CORES_MAPA = {
  alertaAberto: '#F2C744',
  outrosAlertas: '#FFFFFF',
  imovel: '#C67C4E',
  imovelDoAlerta: '#F2C744',
  embargo: '#C026D3',
  desembargo: '#2B7FB8',
};

const ITENS: { rotulo: string; cor: string; tracejado?: boolean; contorno?: boolean }[] = [
  { rotulo: 'alerta aberto', cor: CORES_MAPA.alertaAberto },
  { rotulo: 'outros alertas', cor: CORES_MAPA.outrosAlertas, contorno: true },
  { rotulo: 'imóvel do alerta (CAR)', cor: CORES_MAPA.imovelDoAlerta, tracejado: true },
  { rotulo: 'área embargada', cor: CORES_MAPA.embargo },
  { rotulo: 'área desembargada', cor: CORES_MAPA.desembargo },
];

export default function LegendaMapa() {
  return (
    <View style={estilos.caixa} accessibilityLabel="Legenda do mapa" testID="legenda-mapa">
      {ITENS.map((item) => (
        <View key={item.rotulo} style={estilos.linha}>
          <View
            style={[
              estilos.chip,
              item.contorno
                ? { borderColor: item.cor, backgroundColor: 'transparent' }
                : item.tracejado
                  ? { borderColor: item.cor, borderStyle: 'dashed', backgroundColor: 'transparent' }
                  : { borderColor: item.cor, backgroundColor: item.cor, opacity: 0.75 },
            ]}
          />
          <Text style={estilos.texto}>{item.rotulo}</Text>
        </View>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    backgroundColor: cores.superficie,
    borderRadius: raio.medio,
    ...elevacao.sobreMapa,
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 4,
  },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { width: 14, height: 14, borderRadius: 3, borderWidth: 2 },
  texto: { ...tipografia.apoio, color: cores.sobreSuperficie },
});
