// Barra de escala do mapa, no feitio da do Google Maps: um traço com serifas
// nas pontas e a distância que ele representa.
//
// A conta NÃO sai do zoom por fórmula (156543 * cos(lat) / 2^z). Aquela
// fórmula depende do tamanho do tile e da densidade da tela, e erra em
// silêncio no aparelho: numa tela de 3x, a barra dizia 500 m para 1,5 km. Aqui
// a medida vem dos LIMITES que o próprio mapa informa a cada movimento, contra
// a largura real da tela em dp. É exata por construção.
//
// Em fiscalização isso importa mais que estética: a escala é o que dá noção de
// tamanho da área desmatada antes de medir.
import { StyleSheet, Text, View } from 'react-native';

import { distanciaMetros } from '../geo';
import { tipografia } from '../tema';

// Larguras "redondas" que a barra pode assumir. A régua nunca mostra 137 m.
const PASSOS = [
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000,
  500000, 1000000,
];

const LARGURA_MAXIMA = 96;

export interface Escala {
  larguraDp: number;
  rotulo: string;
}

/**
 * Escolhe a maior distância redonda que cabe em `LARGURA_MAXIMA` dp e devolve
 * o tamanho do traço junto do rótulo.
 */
export function calcularEscala(
  limites: [number, number, number, number],
  larguraDaTelaDp: number
): Escala | null {
  const [oeste, sul, leste, norte] = limites;
  if (larguraDaTelaDp <= 0) return null;
  const latitudeDoMeio = (sul + norte) / 2;
  const metrosNaTela = distanciaMetros(latitudeDoMeio, oeste, latitudeDoMeio, leste);
  if (!Number.isFinite(metrosNaTela) || metrosNaTela <= 0) return null;
  const metrosPorDp = metrosNaTela / larguraDaTelaDp;

  const cabe = metrosPorDp * LARGURA_MAXIMA;
  const passo = [...PASSOS].reverse().find((p) => p <= cabe) ?? PASSOS[0];
  return {
    larguraDp: Math.round(passo / metrosPorDp),
    rotulo: passo >= 1000 ? `${(passo / 1000).toLocaleString('pt-BR')} km` : `${passo} m`,
  };
}

export default function EscalaMapa({ escala }: { escala: Escala }) {
  return (
    <View style={estilos.tudo} testID="escala-mapa" pointerEvents="none">
      <Text style={estilos.rotulo}>{escala.rotulo}</Text>
      <View style={[estilos.barra, { width: escala.larguraDp }]} />
    </View>
  );
}

const estilos = StyleSheet.create({
  tudo: { alignItems: 'flex-end', gap: 2 },
  rotulo: {
    ...tipografia.apoio,
    fontSize: 11,
    color: '#ffffff',
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // três lados, como a régua do Google: as serifas dizem onde o traço começa
  // e onde termina
  barra: {
    height: 7,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: '#ffffff',
    opacity: 0.9,
  },
});
